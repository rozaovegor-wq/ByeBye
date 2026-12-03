/** Режим приложения: покупатель или кабинет оператора. Запоминается на устройстве. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { storage } from '@/storage';

export type Mode = 'buyer' | 'operator';

interface ModeCtx {
  mode: Mode;
  ready: boolean;
  setMode: (m: Mode) => void;
}

const Ctx = createContext<ModeCtx | null>(null);

export function ModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<Mode>('buyer');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    storage.get('mode').then((m) => {
      if (m === 'operator') setModeState('operator');
      setReady(true);
    });
  }, []);
  const setMode = useCallback((m: Mode) => {
    setModeState(m);
    storage.set('mode', m);
  }, []);
  const value = useMemo(() => ({ mode, ready, setMode }), [mode, ready, setMode]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMode() {
  const v = useContext(Ctx);
  if (!v) throw new Error('ModeProvider missing');
  return v;
}
