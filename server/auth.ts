import crypto from 'node:crypto';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import type { NextFunction, Request, Response } from 'express';
import { getDb, rowToUserProfile, runInImmediateTx, seedUserDefaults } from './db.ts';
import {
  validatePassword,
  validateTrackerOwnerName,
  validateUsername,
} from '../src/lib/validation.ts';
import type { UserProfile } from '../src/types/finance.ts';

export const SESSION_COOKIE_NAME = 'kwartako_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface AuthenticatedContext {
  user: UserProfile;
  sessionId: string;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedContext;
    }
  }
}

export async function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2Verify(hash, password);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return req.secure;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractCookieToken(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = part.slice(eq + 1).trim();
      return val ? decodeURIComponent(val) : null;
    }
  }
  return null;
}

export function extractAuthToken(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, viaCookie: false };
  }
  const cookieToken = extractCookieToken(req);
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return { token: req.query.token.trim(), viaCookie: false };
  }
  return { token: null, viaCookie: false };
}

// Sliding-window rate limiter for auth endpoints
interface RateEntry {
  hits: number[];
}
const rateBuckets = new Map<string, RateEntry>();

export function checkRateLimit(bucketKey: string, maxAttempts: number, windowMs: number): number | null {
  const now = Date.now();
  const cutoff = now - windowMs;
  const entry = rateBuckets.get(bucketKey) ?? { hits: [] };
  entry.hits = entry.hits.filter((ts) => ts > cutoff);
  if (entry.hits.length >= maxAttempts) {
    const oldest = entry.hits[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(bucketKey, entry);
    return retryAfterSec;
  }
  entry.hits.push(now);
  rateBuckets.set(bucketKey, entry);
  return null;
}

export function clearRateLimitsForTests(): void {
  rateBuckets.clear();
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

export function verifyCsrfForCookieMutations(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const { viaCookie } = extractAuthToken(req);
  if (!viaCookie) {
    next();
    return;
  }
  // Cookie-authenticated mutations require our custom header OR matching Origin/Host
  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'KwartaKo') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }
  res.status(403).json({ error: 'Cross-site request validation failed.', code: 'CSRF_FORBIDDEN' });
}

export function resolveSession(rawToken: string): AuthenticatedContext | null {
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(`
      SELECT
        s.id AS session_id,
        s.token_version AS session_token_version,
        s.expires_at,
        s.revoked_at,
        u.id,
        u.username_normalized,
        u.username_display,
        u.tracker_owner_name,
        u.token_version AS user_token_version,
        u.created_at,
        u.updated_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (row.revoked_at != null) return null;
  if (String(row.expires_at) <= nowIso) return null;
  if (Number(row.session_token_version) !== Number(row.user_token_version)) return null;

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(nowIso, String(row.session_id));

  return {
    sessionId: String(row.session_id),
    tokenVersion: Number(row.user_token_version),
    user: rowToUserProfile(row),
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const { token } = extractAuthToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
    return;
  }
  const resolved = resolveSession(token);
  if (!resolved) {
    clearSessionCookie(req, res);
    res.status(401).json({
      error: 'Your session has expired or been revoked. Please sign in again.',
      code: 'SESSION_INVALID',
    });
    return;
  }
  req.auth = resolved;
  next();
}

export function createSessionRecord(
  userId: string,
  tokenVersion: number,
  userAgent: string | undefined
): { sessionId: string; rawToken: string; expiresAt: string } {
  const db = getDb();
  const sessionId = `ses_${crypto.randomUUID()}`;
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  const nowIso = now.toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, token_version, user_agent, created_at, last_seen_at, expires_at, revoked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `).run(sessionId, userId, tokenHash, tokenVersion, userAgent ?? null, nowIso, nowIso, expiresAt);
  return { sessionId, rawToken, expiresAt };
}

export type SessionRevocationNotifier = (userId: string, exceptSessionId?: string, reason?: string) => void;

export function registerAuthRoutes(
  app: import('express').Express,
  notifySessionRevoked: SessionRevocationNotifier
): void {
  app.get('/api/auth/session', (req, res) => {
    const { token } = extractAuthToken(req);
    if (!token) {
      res.json({ authenticated: false, user: null });
      return;
    }
    const resolved = resolveSession(token);
    if (!resolved) {
      clearSessionCookie(req, res);
      res.status(401).json({
        authenticated: false,
        user: null,
        code: 'SESSION_INVALID',
        error: 'Session expired or revoked.',
      });
      return;
    }
    res.json({ authenticated: true, user: resolved.user, sessionId: resolved.sessionId });
  });

  app.post('/api/auth/enter', (req, res) => {
    const ip = getClientIp(req);
    const retryAfter = checkRateLimit(`enter:${ip}`, 40, 5 * 60 * 1000);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: `Too many workspace requests. Please try again in ${retryAfter} seconds.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawName = typeof body?.name === 'string' ? body.name : body?.trackerOwnerName;
    const ownerCheck = validateTrackerOwnerName(rawName);
    if (!ownerCheck.valid) {
      res.status(400).json({ error: ownerCheck.error ?? 'Enter your name to continue.', code: 'INVALID_NAME' });
      return;
    }

    const db = getDb();
    const userId = `usr_${crypto.randomUUID()}`;
    const workspaceSlug = `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const now = new Date().toISOString();
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const sessionId = `ses_${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    const unmatchableSecret = `!passwordless_${crypto.randomBytes(24).toString('hex')}`;

    try {
      runInImmediateTx(db, () => {
        db.prepare(`
          INSERT INTO users (id, username_normalized, username_display, tracker_owner_name, password_hash, token_version, sync_seq, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)
        `).run(
          userId,
          workspaceSlug,
          ownerCheck.trimmed,
          ownerCheck.trimmed,
          unmatchableSecret,
          now,
          now
        );

        seedUserDefaults(db, userId, now);

        db.prepare(`
          INSERT INTO sessions (id, user_id, token_hash, token_version, user_agent, created_at, last_seen_at, expires_at, revoked_at)
          VALUES (?, ?, ?, 1, ?, ?, ?, ?, NULL)
        `).run(
          sessionId,
          userId,
          tokenHash,
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
          now,
          now,
          expiresAt
        );
      });
    } catch {
      res.status(500).json({ error: 'Unable to open your dashboard right now. Please try again.', code: 'ENTER_FAILED' });
      return;
    }

    setSessionCookie(req, res, rawToken);
    res.status(201).json({
      user: {
        id: userId,
        username: ownerCheck.trimmed,
        usernameNormalized: workspaceSlug,
        trackerOwnerName: ownerCheck.trimmed,
        createdAt: now,
        updatedAt: now,
      } satisfies UserProfile,
      sessionId,
      token: rawToken,
    });
  });

  app.post('/api/auth/register', async (req, res) => {
    const ip = getClientIp(req);
    const retryAfter = checkRateLimit(`reg:${ip}`, 25, 5 * 60 * 1000);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: `Too many registration attempts. Please try again in ${retryAfter} seconds.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const usernameCheck = validateUsername(body?.username);
    if (!usernameCheck.valid) {
      res.status(400).json({ error: usernameCheck.error, code: 'INVALID_USERNAME' });
      return;
    }
    const passwordCheck = validatePassword(body?.password);
    if (!passwordCheck.valid) {
      res.status(400).json({ error: passwordCheck.error, code: 'INVALID_PASSWORD' });
      return;
    }

    const rawOwner = typeof body?.trackerOwnerName === 'string' && body.trackerOwnerName.trim()
      ? body.trackerOwnerName
      : usernameCheck.trimmed;
    const ownerCheck = validateTrackerOwnerName(rawOwner);
    if (!ownerCheck.valid) {
      res.status(400).json({ error: ownerCheck.error, code: 'INVALID_OWNER_NAME' });
      return;
    }

    const passwordHash = await hashPassword(String(body?.password));
    const db = getDb();
    const userId = `usr_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const sessionId = `ses_${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    try {
      runInImmediateTx(db, () => {
        const existing = db
          .prepare('SELECT id FROM users WHERE username_normalized = ?')
          .get(usernameCheck.normalized);
        if (existing) {
          throw Object.assign(new Error('USERNAME_TAKEN'), { statusCode: 409 });
        }
        db.prepare(`
          INSERT INTO users (id, username_normalized, username_display, tracker_owner_name, password_hash, token_version, sync_seq, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)
        `).run(
          userId,
          usernameCheck.normalized,
          usernameCheck.trimmed,
          ownerCheck.trimmed,
          passwordHash,
          now,
          now
        );

        seedUserDefaults(db, userId, now);

        db.prepare(`
          INSERT INTO sessions (id, user_id, token_hash, token_version, user_agent, created_at, last_seen_at, expires_at, revoked_at)
          VALUES (?, ?, ?, 1, ?, ?, ?, ?, NULL)
        `).run(
          sessionId,
          userId,
          tokenHash,
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
          now,
          now,
          expiresAt
        );
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'USERNAME_TAKEN' || msg.includes('UNIQUE constraint failed')) {
        res.status(409).json({
          error: 'That username is already taken. Usernames are case-insensitive.',
          code: 'USERNAME_TAKEN',
        });
        return;
      }
      res.status(500).json({ error: 'Unable to create account right now. Please try again.', code: 'REGISTER_FAILED' });
      return;
    }

    setSessionCookie(req, res, rawToken);
    res.status(201).json({
      user: {
        id: userId,
        username: usernameCheck.trimmed,
        usernameNormalized: usernameCheck.normalized,
        trackerOwnerName: ownerCheck.trimmed,
        createdAt: now,
        updatedAt: now,
      } satisfies UserProfile,
      sessionId,
      token: rawToken,
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const usernameCheck = validateUsername(body?.username);
    const rawPassword = typeof body?.password === 'string' ? body.password : '';

    const ipLimit = checkRateLimit(`login-ip:${ip}`, 30, 5 * 60 * 1000);
    if (ipLimit !== null) {
      res.setHeader('Retry-After', String(ipLimit));
      res.status(429).json({
        error: `Too many login attempts. Please wait ${ipLimit} seconds and try again.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    if (!usernameCheck.valid || !rawPassword) {
      res.status(400).json({ error: 'Enter a valid username and password.', code: 'INVALID_INPUT' });
      return;
    }

    const userLimit = checkRateLimit(`login-user:${usernameCheck.normalized}`, 12, 5 * 60 * 1000);
    if (userLimit !== null) {
      res.setHeader('Retry-After', String(userLimit));
      res.status(429).json({
        error: `Too many login attempts for this account. Please wait ${userLimit} seconds.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    const db = getDb();
    const row = db
      .prepare('SELECT * FROM users WHERE username_normalized = ?')
      .get(usernameCheck.normalized) as Record<string, unknown> | undefined;

    if (!row) {
      // Constant-time mitigation: still run verify on dummy or reject uniformly
      res.status(401).json({ error: 'Invalid username or password.', code: 'INVALID_CREDENTIALS' });
      return;
    }

    const ok = await verifyPassword(String(row.password_hash), rawPassword);
    if (!ok) {
      res.status(401).json({ error: 'Invalid username or password.', code: 'INVALID_CREDENTIALS' });
      return;
    }

    const session = createSessionRecord(
      String(row.id),
      Number(row.token_version),
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
    );
    setSessionCookie(req, res, session.rawToken);

    res.json({
      user: rowToUserProfile(row),
      sessionId: session.sessionId,
      token: session.rawToken,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const { token } = extractAuthToken(req);
    if (token) {
      const db = getDb();
      const now = new Date().toISOString();
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(
        now,
        hashSessionToken(token)
      );
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/account/change-username', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const retryAfter = checkRateLimit(`chg-user:${auth.user.id}`, 10, 5 * 60 * 1000);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: `Too many attempts. Try again in ${retryAfter}s.`, code: 'RATE_LIMITED' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const newCheck = validateUsername(body?.newUsername);
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    if (!newCheck.valid) {
      res.status(400).json({ error: newCheck.error, code: 'INVALID_USERNAME' });
      return;
    }
    if (!currentPassword) {
      res.status(400).json({ error: 'Current password is required to change your username.', code: 'PASSWORD_REQUIRED' });
      return;
    }

    const db = getDb();
    const userRow = db
      .prepare('SELECT id, password_hash, username_normalized FROM users WHERE id = ?')
      .get(auth.user.id) as Record<string, unknown> | undefined;
    if (!userRow) {
      res.status(404).json({ error: 'Account not found.', code: 'NOT_FOUND' });
      return;
    }

    const pwOk = await verifyPassword(String(userRow.password_hash), currentPassword);
    if (!pwOk) {
      res.status(403).json({ error: 'Current password is incorrect.', code: 'INVALID_PASSWORD' });
      return;
    }

    const now = new Date().toISOString();
    try {
      runInImmediateTx(db, () => {
        const conflict = db
          .prepare('SELECT id FROM users WHERE username_normalized = ? AND id != ?')
          .get(newCheck.normalized, auth.user.id);
        if (conflict) {
          throw Object.assign(new Error('USERNAME_TAKEN'), { statusCode: 409 });
        }
        db.prepare(
          'UPDATE users SET username_normalized = ?, username_display = ?, updated_at = ? WHERE id = ?'
        ).run(newCheck.normalized, newCheck.trimmed, now, auth.user.id);
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'USERNAME_TAKEN' || msg.includes('UNIQUE constraint failed')) {
        res.status(409).json({ error: 'That username is already in use.', code: 'USERNAME_TAKEN' });
        return;
      }
      res.status(500).json({ error: 'Could not update username.', code: 'UPDATE_FAILED' });
      return;
    }

    const updated = db
      .prepare(
        'SELECT id, username_normalized, username_display, tracker_owner_name, created_at, updated_at FROM users WHERE id = ?'
      )
      .get(auth.user.id) as Record<string, unknown>;
    res.json({ user: rowToUserProfile(updated) });
  });

  app.post('/api/account/change-password', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const retryAfter = checkRateLimit(`chg-pw:${auth.user.id}`, 10, 5 * 60 * 1000);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: `Too many attempts. Try again in ${retryAfter}s.`, code: 'RATE_LIMITED' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const revokeAllSessions = Boolean(body?.revokeAllSessions);

    if (!currentPassword) {
      res.status(400).json({ error: 'Current password is required.', code: 'PASSWORD_REQUIRED' });
      return;
    }
    const pwCheck = validatePassword(newPassword);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error, code: 'INVALID_PASSWORD' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'New password must be different from your current password.', code: 'SAME_PASSWORD' });
      return;
    }

    const db = getDb();
    const userRow = db
      .prepare('SELECT id, password_hash, token_version FROM users WHERE id = ?')
      .get(auth.user.id) as Record<string, unknown> | undefined;
    if (!userRow) {
      res.status(404).json({ error: 'Account not found.', code: 'NOT_FOUND' });
      return;
    }

    const verified = await verifyPassword(String(userRow.password_hash), currentPassword);
    if (!verified) {
      res.status(403).json({ error: 'Current password is incorrect.', code: 'INVALID_PASSWORD' });
      return;
    }

    const newHash = await hashPassword(newPassword);
    const now = new Date().toISOString();
    const nextTokenVersion = Number(userRow.token_version) + 1;
    let rotatedToken: string | null = null;
    let rotatedSessionId: string | null = null;

    runInImmediateTx(db, () => {
      db.prepare('UPDATE users SET password_hash = ?, token_version = ?, updated_at = ? WHERE id = ?').run(
        newHash,
        nextTokenVersion,
        now,
        auth.user.id
      );

      // Revoke all existing sessions for this user immediately
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, auth.user.id);

      if (!revokeAllSessions) {
        // Rotate and issue a fresh session solely for the current verified request
        const fresh = createSessionRecord(
          auth.user.id,
          nextTokenVersion,
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
        );
        rotatedToken = fresh.rawToken;
        rotatedSessionId = fresh.sessionId;
      }
    });

    // Notify all other active SSE clients immediately so they drop out cleanly
    notifySessionRevoked(
      auth.user.id,
      revokeAllSessions ? undefined : auth.sessionId,
      'Your password was changed. Please sign in with your new password.'
    );

    if (revokeAllSessions) {
      clearSessionCookie(req, res);
      res.json({ ok: true, signedOutCurrent: true });
      return;
    }

    if (rotatedToken) {
      setSessionCookie(req, res, rotatedToken);
    }
    res.json({
      ok: true,
      signedOutCurrent: false,
      sessionId: rotatedSessionId,
      token: rotatedToken,
    });
  });

  app.post('/api/account/revoke-other-sessions', requireAuth, (req, res) => {
    const auth = req.auth!;
    const db = getDb();
    const now = new Date().toISOString();
    const result = db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL')
      .run(now, auth.user.id, auth.sessionId);

    notifySessionRevoked(auth.user.id, auth.sessionId, 'Signed out remotely from another device.');
    res.json({ ok: true, revokedCount: Number(result.changes ?? 0) });
  });

  const handleProfileUpdate = (req: Request, res: Response) => {
    const auth = req.auth!;
    const body = req.body as Record<string, unknown> | undefined;
    if (body?.userId && body.userId !== auth.user.id) {
      res.status(403).json({ error: 'Cannot modify another account profile.', code: 'FORBIDDEN_USER_ID' });
      return;
    }
    const ownerCheck = validateTrackerOwnerName(body?.trackerOwnerName);
    if (!ownerCheck.valid) {
      res.status(400).json({ error: ownerCheck.error, code: 'INVALID_OWNER_NAME' });
      return;
    }
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET tracker_owner_name = ?, updated_at = ?, sync_seq = sync_seq + 1 WHERE id = ?').run(
      ownerCheck.trimmed,
      now,
      auth.user.id
    );
    const updated = db
      .prepare(
        'SELECT id, username_normalized, username_display, tracker_owner_name, created_at, updated_at FROM users WHERE id = ?'
      )
      .get(auth.user.id) as Record<string, unknown>;
    res.json({ user: rowToUserProfile(updated) });
  };

  app.put('/api/account/profile', requireAuth, handleProfileUpdate);
  app.post('/api/account/profile', requireAuth, handleProfileUpdate);
}
