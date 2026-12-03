import type { Database, Transaction } from '@tursodatabase/sync-wasm';
import {
  getOrCreateClientId,
  getToken,
  isOpfsSynced,
  markOpfsSynced,
} from './authStorage';

export interface SyncStatusState {
  supported: boolean;
  ready: boolean;
  syncing: boolean;
  online: boolean;
  pendingChanges: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

let dbInstance: Database | null = null;
let connectPromise: Promise<Database | null> | null = null;
let syncPromise: Promise<boolean> | null = null;
let pullTimer: number | null = null;

const state: SyncStatusState = {
  supported:
    typeof window !== 'undefined' &&
    typeof SharedArrayBuffer !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'storage' in navigator,
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  ready: false,
  syncing: false,
  pendingChanges: 0,
  lastSyncAt: localStorage.getItem('miku_pos_last_sync') || null,
  lastError: null,
};

const listeners = new Set<(s: SyncStatusState) => void>();

function emitState() {
  const snapshot = { ...state };
  listeners.forEach((fn) => fn(snapshot));
}

export function getSyncState(): SyncStatusState {
  return { ...state };
}

export function subscribeSyncState(fn: (s: SyncStatusState) => void): () => void {
  listeners.add(fn);
  fn(getSyncState());
  return () => {
    listeners.delete(fn);
  };
}

function sanitizeArgs(args: any[]): any[] {
  return args.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
}

function normalizeRow(row: any): any {
  if (!row || typeof row !== 'object') return row;
  const out: Record<string, any> = {};
  for (const key of Object.keys(row)) {
    const val = row[key];
    out[key] = typeof val === 'bigint' ? Number(val) : val;
  }
  return out;
}

export interface LocalDbExecutor {
  get<T = any>(sql: string, ...args: any[]): Promise<T | undefined>;
  all<T = any>(sql: string, ...args: any[]): Promise<T[]>;
  run(sql: string, ...args: any[]): Promise<{ changes: number; lastInsertRowid: number }>;
}

function wrapDbOrTx(target: Database | Transaction): LocalDbExecutor {
  return {
    async get<T = any>(sql: string, ...args: any[]): Promise<T | undefined> {
      const row = await target.get(sql, ...sanitizeArgs(args));
      return row ? (normalizeRow(row) as T) : undefined;
    },
    async all<T = any>(sql: string, ...args: any[]): Promise<T[]> {
      const rows = await target.all(sql, ...sanitizeArgs(args));
      return rows.map(normalizeRow) as T[];
    },
    async run(sql: string, ...args: any[]) {
      const res = await target.run(sql, ...sanitizeArgs(args));
      return {
        changes: Number(res.changes || 0),
        lastInsertRowid: Number(res.lastInsertRowid || 0),
      };
    },
  };
}

async function refreshPendingStats(db: Database) {
  try {
    const stats = await db.stats();
    state.pendingChanges = Number(stats.cdcOperations || 0);
    emitState();
  } catch {
    // ignore stats errors when offline or uninitialized
  }
}

function getSyncUrl(): string | null {
  if (!navigator.onLine) return null;
  const token = getToken();
  if (!token || token.startsWith('offline.')) return null;
  return `${API_URL || window.location.origin}/api/sync`;
}

export async function ensureOfflineDb(): Promise<Database | null> {
  if (!state.supported) {
    state.lastError =
      'Browser tidak mendukung SharedArrayBuffer / OPFS (pastikan akses melalui HTTPS atau localhost dengan header COOP/COEP).';
    emitState();
    return null;
  }

  if (dbInstance) return dbInstance;

  // Avoid bootstrapping empty DB before first authenticated online session
  const canBootstrap = Boolean(getSyncUrl());
  if (!canBootstrap && !isOpfsSynced()) {
    return null;
  }

  if (!connectPromise) {
    connectPromise = (async () => {
      state.syncing = true;
      state.lastError = null;
      emitState();
      try {
        const mod = await import('@tursodatabase/sync-wasm/vite');
        const db = await mod.connect({
          path: 'miku-pos-v1.db',
          url: () => getSyncUrl(),
          authToken: async () => getToken() || '',
          clientName: getOrCreateClientId(),
          fetch: mod.retryFetch({ attempts: 2, delayMs: 400 }),
        });

        dbInstance = db;
        state.ready = true;
        markOpfsSynced();
        if (navigator.onLine && getSyncUrl()) {
          state.lastSyncAt = new Date().toISOString();
          localStorage.setItem('miku_pos_last_sync', state.lastSyncAt);
        }
        await refreshPendingStats(db);
        return db;
      } catch (err: any) {
        state.lastError = err?.message || 'Gagal membuka database offline Turso Sync-WASM.';
        return null;
      } finally {
        state.syncing = false;
        connectPromise = null;
        emitState();
      }
    })();
  }

  return connectPromise;
}

export async function syncOfflineDatabase(): Promise<boolean> {
  if (!state.supported || !navigator.onLine) return false;
  if (!getSyncUrl()) return false;
  if (syncPromise) return syncPromise;

  syncPromise = (async () => {
    state.syncing = true;
    state.lastError = null;
    emitState();
    try {
      const db = await ensureOfflineDb();
      if (!db) return false;

      const statsBefore = await db.stats();
      if (Number(statsBefore.cdcOperations || 0) > 0) {
        await db.push();
      }
      await db.pull();
      markOpfsSynced();
      state.lastSyncAt = new Date().toISOString();
      localStorage.setItem('miku_pos_last_sync', state.lastSyncAt);
      await refreshPendingStats(db);
      return true;
    } catch (err: any) {
      state.lastError = err?.message || 'Sinkronisasi ke Turso gagal.';
      return false;
    } finally {
      state.syncing = false;
      syncPromise = null;
      emitState();
    }
  })();

  return syncPromise;
}

export function scheduleBackgroundPull() {
  if (!state.supported || !navigator.onLine || !getSyncUrl()) return;
  if (pullTimer !== null) window.clearTimeout(pullTimer);
  pullTimer = window.setTimeout(() => {
    pullTimer = null;
    syncOfflineDatabase().catch(() => {});
  }, 800);
}

export function hasPendingOfflineChanges(): boolean {
  return state.pendingChanges > 0;
}

export async function getLocalDb(): Promise<LocalDbExecutor> {
  const db = await ensureOfflineDb();
  if (!db) {
    throw new Error(
      state.lastError ||
        'Database offline belum tersedia. Buka aplikasi minimal 1x saat online setelah login.'
    );
  }
  return wrapDbOrTx(db);
}

export async function runLocalTransaction<T>(fn: (tx: LocalDbExecutor) => Promise<T>): Promise<T> {
  const db = await ensureOfflineDb();
  if (!db) {
    throw new Error(
      state.lastError ||
        'Database offline belum tersedia. Buka aplikasi minimal 1x saat online setelah login.'
    );
  }
  const runner = db.transactionAsync(async (tx: Transaction) => {
    return fn(wrapDbOrTx(tx));
  });
  const result = await runner();
  await refreshPendingStats(db);
  return result;
}

export async function notifyLocalWrite() {
  if (dbInstance) {
    await refreshPendingStats(dbInstance);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    state.online = true;
    emitState();
    syncOfflineDatabase().then((synced) => {
      if (synced) {
        window.dispatchEvent(new CustomEvent('miku:sync-completed'));
      }
    });
  });

  window.addEventListener('offline', () => {
    state.online = false;
    emitState();
  });
}
