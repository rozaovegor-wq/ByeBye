import { useEffect, useState } from 'react';

/** Обратный отсчёт «24:59» до срока (например, ответа оператора). */
export function useCountdown(deadline: string | null | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const sec = Math.max(0, Math.floor((Date.parse(deadline) - now) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
