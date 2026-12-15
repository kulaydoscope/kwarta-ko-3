import { parseBackupJson } from '../lib/financeMath';
import type { LegacyLocalBundle, PendingSyncOperation } from '../types/finance';

const LEGACY_IDB_NAME = 'peso_ledger_db';
const LEGACY_FALLBACK_KEY = 'peso_ledger_fallback_v1';
const LEGACY_THEME_KEY = 'peso_ledger_theme';
const SYNC_DB_NAME = 'kwartako_sync_db';
const SYNC_DB_VERSION = 1;
const PENDING_OPS_STORE = 'pending_ops';

function openSyncDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SYNC_DB_NAME, SYNC_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PENDING_OPS_STORE)) {
        const store = db.createObjectStore(PENDING_OPS_STORE, { keyPath: 'opId' });
        store.createIndex('userId', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open sync DB'));
  });
}

export async function loadPendingOpsForUser(userId: string): Promise<PendingSyncOperation[]> {
  try {
    const db = await openSyncDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_OPS_STORE, 'readonly');
      const store = tx.objectStore(PENDING_OPS_STORE);
      const index = store.index('userId');
      const req = index.getAll(userId);
      req.onsuccess = () => {
        const items = (req.result as PendingSyncOperation[] | undefined) ?? [];
        items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        db.close();
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function savePendingOp(op: PendingSyncOperation): Promise<void> {
  try {
    const db = await openSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PENDING_OPS_STORE, 'readwrite');
      tx.objectStore(PENDING_OPS_STORE).put(op);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Fallback ignored if IndexedDB is unavailable
  }
}

export async function removePendingOp(opId: string): Promise<void> {
  try {
    const db = await openSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PENDING_OPS_STORE, 'readwrite');
      tx.objectStore(PENDING_OPS_STORE).delete(opId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore
  }
}

export async function clearPendingOpsForUser(userId: string): Promise<void> {
  const ops = await loadPendingOpsForUser(userId);
  if (ops.length === 0) return;
  try {
    const db = await openSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PENDING_OPS_STORE, 'readwrite');
      const store = tx.objectStore(PENDING_OPS_STORE);
      for (const op of ops) {
        if (op.userId === userId) store.delete(op.opId);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore
  }
}

function readAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve([]);
      return;
    }
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => resolve([]);
  });
}

/**
 * Inspects existing browser-local KwartaKo / PesoLedger records (`peso_ledger_db` IndexedDB
 * or `peso_ledger_fallback_v1` localStorage) strictly read-only without modifying or deleting them.
 */
export async function inspectLegacyLocalData(): Promise<LegacyLocalBundle | null> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const dbList =
        typeof indexedDB.databases === 'function' ? await indexedDB.databases() : null;
      const hasLegacyDb = dbList ? dbList.some((d) => d.name === LEGACY_IDB_NAME) : true;

      if (hasLegacyDb) {
        const db = await new Promise<IDBDatabase | null>((resolve) => {
          const req = indexedDB.open(LEGACY_IDB_NAME);
          let createdEmpty = false;
          req.onupgradeneeded = () => {
            // Do not create empty legacy stores if none existed
            createdEmpty = true;
            req.transaction?.abort();
          };
          req.onsuccess = () => {
            if (createdEmpty) {
              req.result.close();
              resolve(null);
            } else {
              resolve(req.result);
            }
          };
          req.onerror = () => resolve(null);
        });

        if (db) {
          try {
            const [transactions, deliveries, futureExpenses, categories, prefRows] = await Promise.all([
              readAllFromStore<Record<string, unknown>>(db, 'transactions'),
              readAllFromStore<Record<string, unknown>>(db, 'deliveries'),
              readAllFromStore<Record<string, unknown>>(db, 'futureExpenses'),
              readAllFromStore<Record<string, unknown>>(db, 'categories'),
              readAllFromStore<{ key: string; value: unknown }>(db, 'preferences'),
            ]);
            db.close();

            const themePref = prefRows.find((p) => p.key === 'theme')?.value ?? 'light';
            const budgetPref = prefRows.find((p) => p.key === 'monthlyBudgetCentavos')?.value ?? null;
            const customCategories = categories.filter((c) => !c.isDefault);
            const hasRecords =
              transactions.length > 0 ||
              deliveries.length > 0 ||
              futureExpenses.length > 0 ||
              customCategories.length > 0 ||
              (typeof budgetPref === 'number' && budgetPref > 0);

            if (hasRecords) {
              const normalized = parseBackupJson(
                JSON.stringify({
                  version: 1,
                  exportedAt: new Date().toISOString(),
                  transactions,
                  deliveries,
                  futureExpenses,
                  categories,
                  preferences: { theme: themePref, monthlyBudgetCentavos: budgetPref },
                })
              );
              return { ...normalized, sourceName: 'indexeddb' };
            }
          } catch {
            db.close();
          }
        }
      }
    } catch {
      // fall through to localStorage fallback check
    }
  }

  try {
    const rawFallback = localStorage.getItem(LEGACY_FALLBACK_KEY);
    if (rawFallback) {
      const parsed = JSON.parse(rawFallback) as Record<string, unknown>;
      const normalized = parseBackupJson(JSON.stringify({ ...parsed, version: 1 }));
      const hasRecords =
        normalized.transactions.length > 0 ||
        normalized.deliveries.length > 0 ||
        normalized.futureExpenses.length > 0 ||
        normalized.categories.some((c) => !c.isDefault) ||
        normalized.preferences.monthlyBudgetCentavos != null;
      if (hasRecords) {
        return { ...normalized, sourceName: 'localstorage' };
      }
    }
  } catch {
    // ignore malformed legacy fallback
  }

  return null;
}

/**
 * Preserves a recoverable snapshot copy of the local legacy data before migration starts.
 */
export function savePreMigrationRecoveryCopy(bundle: LegacyLocalBundle, batchId: string): string {
  const key = `kwartako_pre_migration_backup_${batchId}`;
  try {
    localStorage.setItem(key, JSON.stringify(bundle));
  } catch {
    // ignore storage quota errors
  }
  return key;
}

/**
 * Optional manual cleanup ONLY invoked explicitly by the user after verified migration.
 */
export async function clearLegacyLocalDataAfterVerification(): Promise<void> {
  try {
    localStorage.removeItem(LEGACY_FALLBACK_KEY);
  } catch {
    // ignore
  }
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(LEGACY_IDB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }
}

export function saveThemeCache(theme: 'light' | 'dark' | 'black'): void {
  try {
    localStorage.setItem(LEGACY_THEME_KEY, theme);
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.remove('dark', 'black');
    if (theme === 'dark') root.classList.add('dark');
    else if (theme === 'black') root.classList.add('dark', 'black');
  }
}

export function readThemeCache(): 'light' | 'dark' | 'black' {
  try {
    const val = localStorage.getItem(LEGACY_THEME_KEY);
    if (val === 'dark' || val === 'black' || val === 'light') return val;
  } catch {
    // ignore
  }
  return 'light';
}
