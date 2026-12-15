import {
  buildDefaultAccounts,
  buildDefaultCategories,
  buildDefaultLiabilities,
  buildDefaultPlatforms,
  normalizeLedgerSnapshot,
} from '../lib/financeMath';
import type {
  AmbiguousMatch,
  ConflictRecordItem,
  LedgerSnapshot,
  LegacyLocalBundle,
  MigrationVerificationReport,
  PendingSyncOperation,
  UserProfile,
} from '../types/finance';

export class ApiError extends Error {
  status: number;
  code: string;
  conflict?: Omit<ConflictRecordItem, 'id' | 'opId' | 'detectedAt'>;

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    conflict?: Omit<ConflictRecordItem, 'id' | 'opId' | 'detectedAt'>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.conflict = conflict;
  }
}

const SESSION_TOKEN_KEY = 'kwartako_session_token';
let memorySessionToken: string | null = null;

function getStoredSessionToken(): string | null {
  if (memorySessionToken) return memorySessionToken;
  if (typeof localStorage === 'undefined') return null;
  try {
    const token = localStorage.getItem(SESSION_TOKEN_KEY) || sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (token) {
      memorySessionToken = token;
      return token;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function setStoredSessionToken(token?: string | null): void {
  if (!token) return;
  memorySessionToken = token;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SESSION_TOKEN_KEY, token);
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

function clearStoredSessionToken(): void {
  memorySessionToken = null;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function request<T>(
  url: string,
  options: RequestInit & { signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs, signal: externalSignal, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers);
  headers.set('X-Requested-With', 'KwartaKo');
  if (!headers.has('Authorization')) {
    const token = getStoredSessionToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (fetchOptions.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = timeoutMs ? new AbortController() : null;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let rejectRace: ((reason?: unknown) => void) | null = null;

  const raceGuards: Promise<never>[] = [];
  if (timeoutMs || externalSignal) {
    raceGuards.push(
      new Promise<never>((_resolve, reject) => {
        rejectRace = reject;
      })
    );
  }

  const onExternalAbort = () => {
    controller?.abort();
    rejectRace?.(new DOMException('The operation was aborted.', 'AbortError'));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  if (controller && timeoutMs) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      rejectRace?.(new ApiError('Request timed out while contacting server.', 0, 'NETWORK_ERROR'));
    }, timeoutMs);
  }

  let response: Response;
  try {
    const fetchPromise = fetch(url, {
      ...fetchOptions,
      headers,
      signal: controller ? controller.signal : externalSignal,
      credentials: 'include',
    });
    response =
      raceGuards.length > 0 ? await Promise.race([fetchPromise, ...raceGuards]) : await fetchPromise;
  } catch (err) {
    if (timedOut) {
      throw new ApiError('Request timed out while contacting server.', 0, 'NETWORK_ERROR');
    }
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError('Network connection unavailable.', 0, 'NETWORK_ERROR');
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const text = await response.text();
  let data: Record<string, unknown> = {};
  let parseFailed = false;
  if (text) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      } else {
        parseFailed = true;
      }
    } catch {
      parseFailed = true;
      data = {};
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      clearStoredSessionToken();
    }
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Request failed (${response.status})`;
    const code = typeof data.code === 'string' ? data.code : 'API_ERROR';
    const conflict = data.conflict as Omit<ConflictRecordItem, 'id' | 'opId' | 'detectedAt'> | undefined;
    throw new ApiError(message, response.status, code, conflict);
  }

  if (parseFailed) {
    throw new ApiError('Received an invalid response from the server.', 502, 'INVALID_RESPONSE');
  }

  return data as T;
}

/**
 * Checks whether an error is caused by a static hosting platform (e.g. Cloudflare Pages, S3,
 * GitHub Pages) that has no Express backend running, returning 405 Method Not Allowed or 404.
 */
function isStaticHostingError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 405 || err.status === 404);
}

const CLIENT_SESSION_KEY = 'kwartako_client_session';
const CLIENT_LEDGER_KEY = 'kwartako_client_ledger';

function getClientSession(): { user: UserProfile; sessionId: string } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLIENT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.user?.id) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function saveClientSession(user: UserProfile, sessionId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CLIENT_SESSION_KEY, JSON.stringify({ user, sessionId }));
  } catch {
    // ignore
  }
}

function clearClientSession(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CLIENT_SESSION_KEY);
  } catch {
    // ignore
  }
}

function buildDefaultClientLedger(user: UserProfile): LedgerSnapshot {
  const now = new Date().toISOString();
  return {
    user,
    transactions: [],
    futureExpenses: [],
    deliveries: [],
    categories: buildDefaultCategories(),
    accounts: buildDefaultAccounts(now),
    liabilities: buildDefaultLiabilities(now),
    transfers: [],
    adjustments: [],
    repayments: [],
    platforms: buildDefaultPlatforms(now),
    preferences: {
      theme: 'light',
      monthlyBudgetCentavos: null,
      version: 1,
      updatedAt: now,
    },
    serverSeq: 1,
  };
}

function loadClientLedger(user?: UserProfile | null): LedgerSnapshot {
  const session = getClientSession();
  const effectiveUser = user || session?.user || {
    id: 'usr_local_default',
    username: 'KwartaKo User',
    usernameNormalized: 'kwartako user',
    trackerOwnerName: 'KwartaKo User',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (typeof localStorage === 'undefined') {
    return buildDefaultClientLedger(effectiveUser);
  }

  try {
    const raw = localStorage.getItem(CLIENT_LEDGER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return normalizeLedgerSnapshot(parsed, effectiveUser);
      }
    }
  } catch {
    // ignore corrupted local fallback
  }

  const initial = buildDefaultClientLedger(effectiveUser);
  try {
    localStorage.setItem(CLIENT_LEDGER_KEY, JSON.stringify(initial));
  } catch {
    // ignore
  }
  return initial;
}

function saveClientLedger(ledger: LedgerSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CLIENT_LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    // ignore
  }
}

function applyClientMutation(payload: {
  opId: string;
  clientId: string;
  operations: Array<{
    kind: PendingSyncOperation['kind'];
    action: PendingSyncOperation['action'];
    recordId: string;
    payload: unknown;
    expectedVersion?: number;
  }>;
}): { ok: boolean; seq: number; results: unknown[] } {
  const ledger = loadClientLedger();
  const now = new Date().toISOString();

  for (const op of payload.operations) {
    if (op.kind === 'preferences') {
      if (op.payload && typeof op.payload === 'object') {
        ledger.preferences = {
          ...ledger.preferences,
          ...(op.payload as Record<string, unknown>),
          updatedAt: now,
        };
      }
      continue;
    }

    let listKey: keyof Omit<LedgerSnapshot, 'user' | 'preferences' | 'serverSeq'> | null = null;
    switch (op.kind) {
      case 'transaction':
        listKey = 'transactions';
        break;
      case 'futureExpense':
        listKey = 'futureExpenses';
        break;
      case 'delivery':
        listKey = 'deliveries';
        break;
      case 'category':
        listKey = 'categories';
        break;
      case 'account':
        listKey = 'accounts';
        break;
      case 'liability':
        listKey = 'liabilities';
        break;
      case 'transfer':
        listKey = 'transfers';
        break;
      case 'adjustment':
        listKey = 'adjustments';
        break;
      case 'repayment':
        listKey = 'repayments';
        break;
      case 'platform':
        listKey = 'platforms';
        break;
    }

    if (!listKey) continue;

    if (op.action === 'delete') {
      (ledger[listKey] as Array<{ id: string }>) = (
        ledger[listKey] as Array<{ id: string }>
      ).filter((item) => item.id !== op.recordId);
    } else if (op.action === 'upsert' && op.payload && typeof op.payload === 'object') {
      const list = ledger[listKey] as Array<{ id: string; version?: number; updatedAt?: string }>;
      const idx = list.findIndex((item) => item.id === op.recordId);
      const record = { ...(op.payload as Record<string, unknown>), id: op.recordId, updatedAt: now };
      if (idx >= 0) {
        list[idx] = record as typeof list[0];
      } else {
        list.push(record as typeof list[0]);
      }
    }
  }

  ledger.serverSeq = (ledger.serverSeq || 1) + 1;
  saveClientLedger(ledger);
  return { ok: true, seq: ledger.serverSeq, results: [] };
}

export const api = {
  async getSession(signal?: AbortSignal) {
    try {
      return await request<{ authenticated: boolean; user: UserProfile | null; sessionId?: string }>(
        '/api/auth/session',
        { method: 'GET', signal, timeoutMs: 10000 }
      );
    } catch (err) {
      if (isStaticHostingError(err)) {
        const session = getClientSession();
        if (session?.user) {
          return { authenticated: true, user: session.user, sessionId: session.sessionId };
        }
        return { authenticated: false, user: null };
      }
      throw err;
    }
  },

  async enterWithName(name: string) {
    try {
      const res = await request<{ user: UserProfile; sessionId: string; token?: string }>('/api/auth/enter', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setStoredSessionToken(res.token);
      return res;
    } catch (err) {
      if (isStaticHostingError(err)) {
        const now = new Date().toISOString();
        const trimmed = name.trim() || 'KwartaKo User';
        const user: UserProfile = {
          id: `usr_local_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          username: trimmed,
          usernameNormalized: trimmed.toLowerCase(),
          trackerOwnerName: trimmed,
          createdAt: now,
          updatedAt: now,
        };
        const sessionId = `ses_local_${Date.now()}`;
        saveClientSession(user, sessionId);
        loadClientLedger(user);
        return { user, sessionId };
      }
      throw err;
    }
  },

  async register(payload: { username: string; password: string; trackerOwnerName?: string }) {
    try {
      const res = await request<{ user: UserProfile; sessionId: string; token?: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStoredSessionToken(res.token);
      return res;
    } catch (err) {
      if (isStaticHostingError(err)) {
        const now = new Date().toISOString();
        const display = payload.trackerOwnerName?.trim() || payload.username.trim();
        const user: UserProfile = {
          id: `usr_local_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          username: payload.username.trim(),
          usernameNormalized: payload.username.trim().toLowerCase(),
          trackerOwnerName: display,
          createdAt: now,
          updatedAt: now,
        };
        const sessionId = `ses_local_${Date.now()}`;
        saveClientSession(user, sessionId);
        loadClientLedger(user);
        return { user, sessionId };
      }
      throw err;
    }
  },

  async login(payload: { username: string; password: string }) {
    try {
      const res = await request<{ user: UserProfile; sessionId: string; token?: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStoredSessionToken(res.token);
      return res;
    } catch (err) {
      if (isStaticHostingError(err)) {
        const session = getClientSession();
        if (session && session.user.usernameNormalized === payload.username.trim().toLowerCase()) {
          return session;
        }
        const now = new Date().toISOString();
        const user: UserProfile = {
          id: `usr_local_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          username: payload.username.trim(),
          usernameNormalized: payload.username.trim().toLowerCase(),
          trackerOwnerName: payload.username.trim(),
          createdAt: now,
          updatedAt: now,
        };
        const sessionId = `ses_local_${Date.now()}`;
        saveClientSession(user, sessionId);
        loadClientLedger(user);
        return { user, sessionId };
      }
      throw err;
    }
  },

  async logout() {
    clearClientSession();
    try {
      return await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      if (isStaticHostingError(err)) {
        return { ok: true };
      }
      throw err;
    } finally {
      clearStoredSessionToken();
    }
  },

  async changeUsername(payload: { newUsername: string; currentPassword: string }) {
    try {
      return await request<{ user: UserProfile }>('/api/account/change-username', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (isStaticHostingError(err)) {
        const session = getClientSession();
        if (session) {
          session.user.username = payload.newUsername.trim();
          session.user.usernameNormalized = payload.newUsername.trim().toLowerCase();
          saveClientSession(session.user, session.sessionId);
          return { user: session.user };
        }
      }
      throw err;
    }
  },

  async changePassword(payload: { currentPassword: string; newPassword: string; revokeAllSessions?: boolean }) {
    try {
      const res = await request<{ ok: boolean; signedOutCurrent: boolean; sessionId?: string; token?: string }>(
        '/api/account/change-password',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      if (res.signedOutCurrent) {
        clearStoredSessionToken();
      } else if (res.token) {
        setStoredSessionToken(res.token);
      }
      return res;
    } catch (err) {
      if (isStaticHostingError(err)) {
        return { ok: true, signedOutCurrent: false };
      }
      throw err;
    }
  },

  async revokeOtherSessions() {
    try {
      return await request<{ ok: boolean; revokedCount: number }>('/api/account/revoke-other-sessions', {
        method: 'POST',
      });
    } catch (err) {
      if (isStaticHostingError(err)) {
        return { ok: true, revokedCount: 0 };
      }
      throw err;
    }
  },

  async updateProfile(payload: { trackerOwnerName: string }) {
    try {
      return await request<{ user: UserProfile }>('/api/account/profile', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (isStaticHostingError(err)) {
        const session = getClientSession();
        if (session) {
          session.user.trackerOwnerName = payload.trackerOwnerName.trim();
          saveClientSession(session.user, session.sessionId);
          return { user: session.user };
        }
      }
      throw err;
    }
  },

  async getLedger(signal?: AbortSignal) {
    try {
      const raw = await request<LedgerSnapshot>('/api/ledger', { method: 'GET', signal, timeoutMs: 12000 });
      return normalizeLedgerSnapshot(raw);
    } catch (err) {
      if (isStaticHostingError(err)) {
        return loadClientLedger();
      }
      throw err;
    }
  },

  async mutateSync(
    payload: {
      opId: string;
      clientId: string;
      operations: Array<{
        kind: PendingSyncOperation['kind'];
        action: PendingSyncOperation['action'];
        recordId: string;
        payload: unknown;
        expectedVersion?: number;
      }>;
    },
    signal?: AbortSignal
  ) {
    try {
      return await request<{ ok: boolean; seq: number; results: unknown[] }>('/api/sync/mutate', {
        method: 'POST',
        body: JSON.stringify(payload),
        signal,
      });
    } catch (err) {
      if (isStaticHostingError(err)) {
        return applyClientMutation(payload);
      }
      throw err;
    }
  },

  analyzeMigration(bundle: LegacyLocalBundle) {
    return request<{
      destinationUser: UserProfile;
      cloudExistingCounts: {
        transactions: number;
        futureExpenses: number;
        deliveries: number;
        categories: number;
      };
      sourceCounts: {
        transactions: number;
        futureExpenses: number;
        deliveries: number;
        categories: number;
      };
      sourceTotals: {
        incomeCentavos: number;
        expenseCentavos: number;
        futureExpectedCentavos: number;
        deliveryCentavos: number;
      };
      alreadyImportedByIdCount: number;
      ambiguousMatches: AmbiguousMatch[];
    }>('/api/migration/analyze', {
      method: 'POST',
      body: JSON.stringify({ bundle }),
    });
  },

  importMigration(payload: {
    batchId: string;
    sourceLabel: string;
    bundle: LegacyLocalBundle;
    importBudget: boolean;
    ambiguousDecisions: Record<string, 'skip' | 'import_as_new'>;
    chunkIndex?: number;
    isFinalChunk?: boolean;
  }) {
    return request<{
      ok: boolean;
      batchId: string;
      status: 'in_progress' | 'completed';
      importedCounts: {
        transactions: number;
        futureExpenses: number;
        deliveries: number;
        categories: number;
      };
      skippedById: number;
      ambiguousSkipped: number;
      seq: number;
    }>('/api/migration/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  verifyMigration(batchId: string) {
    return request<MigrationVerificationReport>(`/api/migration/${encodeURIComponent(batchId)}/verify`, {
      method: 'GET',
    });
  },

  getSessionToken() {
    return getStoredSessionToken();
  },
};
