const TOKEN_KEY = 'miku_pos_token';
const OFFLINE_USER_KEY = 'miku_pos_offline_user';
const OPFS_SYNCED_KEY = 'miku_pos_opfs_synced';
const CLIENT_ID_KEY = 'miku_pos_client_id';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getOfflineSessionUser<T = any>(): T | null {
  try {
    const raw = localStorage.getItem(OFFLINE_USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function setOfflineSessionUser(user: any | null) {
  if (user) localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(OFFLINE_USER_KEY);
}

export function isOpfsSynced(): boolean {
  return localStorage.getItem(OPFS_SYNCED_KEY) === '1';
}

export function markOpfsSynced() {
  localStorage.setItem(OPFS_SYNCED_KEY, '1');
}

export function getOrCreateClientId(): string {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = `miku-pwa-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}
