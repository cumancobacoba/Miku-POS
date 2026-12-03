import { getToken, setToken } from './authStorage';
import { handleOfflineApi } from './offlineApi';
import {
  hasPendingOfflineChanges,
  isOpfsSyncedSafe,
  scheduleBackgroundPull,
  syncOfflineDatabase,
} from './offlineApiBridge';

export { getToken, setToken };

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export async function api<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const method = (options.method || 'GET').toUpperCase();
  const token = getToken();
  const isOfflineToken = Boolean(token && token.startsWith('offline.'));

  // Route directly to local Turso Sync-WASM when offline (or using an offline login session)
  if (!navigator.onLine || (isOfflineToken && normalizedPath !== '/auth/login')) {
    return handleOfflineApi<T>(normalizedPath, options);
  }

  // Push any pending offline CDC changes before querying online backend
  if (hasPendingOfflineChanges() && normalizedPath !== '/auth/login') {
    await syncOfflineDatabase().catch(() => {});
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${normalizedPath}`, {
      ...options,
      headers,
    });
  } catch (networkErr) {
    // Fallback cleanly to Turso Sync-WASM if network drops mid-request
    if (isOpfsSyncedSafe()) {
      return handleOfflineApi<T>(normalizedPath, options);
    }
    throw networkErr;
  }

  const text = await res.text();
  let data: any = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    if (res.status === 403 && data?.code === 'SYSTEM_CLOSED') {
      window.dispatchEvent(
        new CustomEvent('miku:system-closed', {
          detail: data.error || 'Web kasir sedang ditutup oleh Owner.',
        })
      );
    }
    throw new Error(data.error || `Request gagal (${res.status})`);
  }

  if (method !== 'GET') {
    scheduleBackgroundPull();
  }

  return data as T;
}
