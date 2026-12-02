import { View } from 'react-native';
import { router } from 'expo-router';
import { useI18n } from '@/i18n';
import { Button, T } from './ui';

/** Вкладки, где нужен вход: предлагаем войти, но не заставляем — смотреть туры можно без аккаунта. */
export function GuestPrompt({ next }: { next?: string }) {
  const { t } = useI18n();
  return (
    <View style={{ padding: 24, gap: 12, alignItems: 'center', paddingTop: 48 }}>
      <T size={20} weight="700" style={{ textAlign: 'center' }}>{t.profile.guestTitle}</T>
      <T muted style={{ textAlign: 'center', lineHeight: 21 }}>{t.profile.guestSub}</T>
      <Button title={t.common.login} onPress={() => router.push({ pathname: '/login', params: next ? { next } : {} })} style={{ alignSelf: 'stretch', marginTop: 8 }} />
    </View>
  );
}
