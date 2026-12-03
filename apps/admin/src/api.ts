/**
 * Запросы админки к серверу. Токен сотрудника хранится только в sessionStorage:
 * закрыли вкладку — нужно войти снова. Токен действует 12 часов.
 */
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

const KEY = 'byebye-admin-token';
export const token = {
  get: () => sessionStorage.getItem(KEY),
  set: (t: string) => sessionStorage.setItem(KEY, t),
  clear: () => sessionStorage.removeItem(KEY),
};

let onUnauthorized: (() => void) | null = null;
export function setOnUnauthorized(cb: () => void) {
  onUnauthorized = cb;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const t = token.get();
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/admin/v1${path}`, {
      method,
      headers: {
        'Accept-Language': 'ru',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Нет связи с сервером');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (res.status === 401 && path !== '/auth/login') {
    token.clear();
    onUnauthorized?.();
  }
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'INTERNAL', data?.error?.message ?? 'Ошибка', data?.error?.details);
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b: unknown = {}) => request<T>('POST', p, b),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
};

/** Ссылка на файл (документ оператора, фото, вложение чата) с токеном сотрудника. Просмотр пишется в журнал. */
export function fileLink(url: string | null | undefined) {
  if (!url) return undefined;
  const t = token.get();
  return `${BASE}${url}${t ? `?token=${encodeURIComponent(t)}` : ''}`;
}

export function wsLink() {
  const t = token.get();
  if (!t) return null;
  const base = BASE || window.location.origin;
  return `${base.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(t)}`;
}
