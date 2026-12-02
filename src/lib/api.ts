const TOKEN_KEY = 'miku_pos_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export async function api<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const res = await fetch(`${API_URL}/api${normalizedPath}`, {
    ...options,
    headers,
  });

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

  return data as T;
}