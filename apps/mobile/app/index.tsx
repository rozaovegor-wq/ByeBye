import { Redirect } from 'expo-router';
import { Loading } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useSession } from '@/state/session';

/** При первом запуске — выбор языка, дальше — сразу горящие туры. Смотреть туры можно без входа. */
export default function Index() {
  const { ready, chosen } = useI18n();
  const session = useSession();
  if (!ready || !session.ready) return <Loading />;
  return <Redirect href={chosen ? '/(tabs)' : '/welcome'} />;
}
