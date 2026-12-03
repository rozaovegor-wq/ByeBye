import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { api, loadTokens, onSessionExpired, setTokens } from '@/api/client';
import type { Me } from '@/api/types';
import { setApiLang, useI18n } from '@/i18n';

interface Session {
  ready: boolean;
  signedIn: boolean;
  me: Me | undefined;
  signIn: (t: { accessToken: string; refreshToken: string }) => Promise<void>;
  signOut: () => Promise<void>;
  /** Если не вошёл — отправляет на экран входа и возвращает false. */
  requireAuth: (next?: string) => boolean;
}

const Ctx = createContext<Session | null>(null);

/** Регистрирует телефон для push-уведомлений. Работает в сборке приложения, не в браузере. */
async function registerPush() {
  if (Platform.OS === 'web') return;
  try {
    const perm = await Notifications.requestPermissionsAsync();
    if (perm.status !== 'granted') return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await api.post('/me/push-tokens', { token: data, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
  } catch {
    /* push настраивается при сборке (EAS); без него приложение работает */
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { lang, setLang, chosen } = useI18n();
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  // Сменился язык — перезагружаем данные: названия стран, городов и системные сообщения приходят с сервера на этом языке.
  const firstLang = useRef(true);
  useEffect(() => {
    setApiLang(lang);
    if (firstLang.current) {
      firstLang.current = false;
      return;
    }
    qc.invalidateQueries();
  }, [lang, qc]);

  useEffect(() => {
    loadTokens().then((t) => {
      setSignedIn(!!t);
      setReady(true);
    });
    onSessionExpired(() => {
      setSignedIn(false);
      qc.clear();
    });
  }, [qc]);

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/me'),
    enabled: signedIn,
  });

  // Язык аккаунта и приложения совпадают: выбранный на устройстве сохраняем в профиль.
  useEffect(() => {
    if (meQuery.data && chosen && meQuery.data.language !== lang) {
      api.patch('/me', { language: lang }).then(() => qc.invalidateQueries({ queryKey: ['me'] }));
    }
  }, [meQuery.data, lang, chosen, qc]);

  useEffect(() => {
    if (signedIn) registerPush();
  }, [signedIn]);

  const signIn = useCallback(
    async (t: { accessToken: string; refreshToken: string }) => {
      await setTokens(t);
      setSignedIn(true);
      await qc.invalidateQueries();
    },
    [qc],
  );

  const signOut = useCallback(async () => {
    const raw = await loadTokens();
    if (raw?.refreshToken) api.post('/auth/logout', { refreshToken: raw.refreshToken }).catch(() => {});
    await setTokens(null);
    setSignedIn(false);
    qc.clear();
  }, [qc]);

  const requireAuth = useCallback(
    (next?: string) => {
      if (signedIn) return true;
      router.push({ pathname: '/login', params: next ? { next } : {} });
      return false;
    },
    [signedIn],
  );

  const value = useMemo(
    () => ({ ready, signedIn, me: meQuery.data, signIn, signOut, requireAuth }),
    [ready, signedIn, meQuery.data, signIn, signOut, requireAuth],
  );
  void setLang;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('SessionProvider missing');
  return v;
}
