import { Redirect } from 'expo-router';
import { Loading } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { useMode } from '@/state/mode';

/** При первом запуске — выбор языка, дальше — сразу горящие туры. Смотреть туры можно без входа. */
export default function Index() {
  const { ready, chosen } = useI18n();
  const session = useSession();
  const { mode, ready: modeReady } = useMode();
  if (!ready || !session.ready || !modeReady) return <Loading />;
  if (!chosen) return <Redirect href="/welcome" />;
  // Оператор, который в прошлый раз работал в кабинете, сразу попадает туда.
  if (mode === 'operator' && session.signedIn) return <Redirect href="/op" />;
  return <Redirect href="/(tabs)" />;
}
