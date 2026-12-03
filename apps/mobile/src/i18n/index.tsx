import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getLocales } from 'expo-localization';
import { storage } from '@/storage';
import { en } from './en';
import { kz } from './kz';
import { ru, type Dict } from './ru';
import type { Lang } from './format';
export * from './format';

export const LANGS: { code: Lang; label: string }[] = [
  { code: 'kz', label: 'KZ' },
  { code: 'ru', label: 'RU' },
  { code: 'en', label: 'EN' },
];

const dicts: Record<Lang, Dict> = { ru, kz, en };

/** Язык по умолчанию — язык телефона, если это казахский, русский или английский; иначе русский (ТЗ, вопрос 1). */
export function deviceLang(): Lang {
  const code = getLocales()[0]?.languageCode ?? 'ru';
  if (code === 'kk') return 'kz';
  if (code === 'en') return 'en';
  return 'ru';
}

export function fill(text: string, params?: Record<string, string | number>) {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
}

// ─── Контекст языка ────────────────────────────────────────────────

interface I18n {
  lang: Lang;
  t: Dict;
  setLang: (l: Lang) => void;
  ready: boolean;
  chosen: boolean;
  /** Подстановка: tr(t.home.title, { city }) */
  tr: typeof fill;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const l = deviceLang();
    setApiLang(l);
    return l;
  });
  const [ready, setReady] = useState(false);
  const [chosen, setChosen] = useState(false);

  useEffect(() => {
    storage.get('lang').then((saved) => {
      if (saved === 'kz' || saved === 'ru' || saved === 'en') {
        setApiLang(saved);
        setLangState(saved);
        setChosen(true);
      }
      setReady(true);
    });
  }, []);

  const setLang = useCallback((l: Lang) => {
    setApiLang(l);
    setLangState(l);
    setChosen(true);
    storage.set('lang', l);
  }, []);

  const value = useMemo(() => ({ lang, t: dicts[lang], setLang, ready, chosen, tr: fill }), [lang, setLang, ready, chosen]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}

/** Язык для запросов к серверу вне компонентов. */
let currentLang: Lang = 'ru';
export function setApiLang(l: Lang) {
  currentLang = l;
}
export function apiLang() {
  return currentLang;
}
