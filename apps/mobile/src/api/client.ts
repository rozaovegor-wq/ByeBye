/**
 * Запросы к серверу ByeBye. Токен входа добавляется сам; когда он истекает (через 15 минут),
 * клиент один раз обновляет его по refresh-токену и повторяет запрос.
 */
import { Platform } from 'react-native';
import { apiLang } from '@/i18n';
import { storage } from '@/storage';
import type { ApiErrorBody } from './types';

const fromEnv = process.env.EXPO_PUBLIC_API_URL;
/**
 * Адрес сервера. «same-origin» — веб-версия открыта с того же адреса, что и сервер (тестовый сервер в интернете).
 */
function resolveApiUrl() {
  if (fromEnv === 'same-origin' && Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  return fromEnv && fromEnv.length > 0 && fromEnv !== 'same-origin' ? fromEnv : 'http://localhost:3000';
}
export const API_URL = resolveApiUrl().replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: any,
  ) {
    super(message);
  }
}

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

let tokens: Tokens | null = null;
let refreshing: Promise<boolean> | null = null;
let onSignedOut: (() => void) | null = null;

export async function loadTokens() {
  const raw = await storage.get('tokens');
  tokens = raw ? (JSON.parse(raw) as Tokens) : null;
  return tokens;
}

export async function setTokens(t: Tokens | null) {
  tokens = t;
  if (t) await storage.set('tokens', JSON.stringify(t));
  else await storage.remove('tokens');
}

export function getAccessToken() {
  return tokens?.accessToken ?? null;
}

export function onSessionExpired(cb: () => void) {
  onSignedOut = cb;
}

async function refresh(): Promise<boolean> {
  if (!tokens?.refreshToken) return false;
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${API_URL}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokens!.refreshToken }),
        });
        if (!res.ok) {
          await setTokens(null);
          onSignedOut?.();
          return false;
        }
        await setTokens((await res.json()) as Tokens);
        return true;
      } catch {
        return false;
      } finally {
        setTimeout(() => (refreshing = null), 0);
      }
    })();
  }
  return refreshing;
}

export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
  retried = false,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      method,
      headers: {
        'Accept-Language': apiLang(),
        ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', '');
  }
  if (res.status === 401 && tokens && !retried) {
    if (await refresh()) return request<T>(method, path, body, headers, true);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'INTERNAL', err?.message ?? '', err?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('POST', path, body ?? {}, headers),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};

/** Полный адрес картинки или файла с сервера. Закрытые файлы открываются с токеном. */
export function fileUri(url: string | null | undefined, withToken = false) {
  if (!url) return undefined;
  const full = url.startsWith('http') ? url : `${API_URL}${url}`;
  if (withToken && tokens) return `${full}?token=${encodeURIComponent(tokens.accessToken)}`;
  return full;
}

export function wsUrl() {
  if (!tokens) return null;
  return `${API_URL.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(tokens.accessToken)}`;
}

/** Загрузка файла (фото или PDF) — multipart. */
export async function uploadFile(purpose: 'chat_attachment' | 'tour_photo' | 'operator_document', file: { uri: string; name: string; type: string }) {
  const form = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(file.uri)).blob();
    form.append('file', blob, file.name);
  } else {
    form.append('file', file as unknown as Blob);
  }
  return request<{ id: string; url: string }>('POST', `/uploads?purpose=${purpose}`, form);
}
