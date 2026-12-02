import { View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Chip, T, styles } from '@/components/ui';
import { LANGS, useI18n } from '@/i18n';

/** Экран «Старт» из прототипа: в приложении это выбор языка при первом запуске (ТЗ, раздел 4.1). */
export default function Welcome() {
  const { t, lang, setLang } = useI18n();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 28 }}>
        <Image source={require('../assets/logo-full.png')} style={{ width: 180, height: 180, alignSelf: 'center' }} contentFit="contain" accessibilityLabel="ByeBye" />
        <View style={{ gap: 10 }}>
          <T size={26} weight="700" style={{ textAlign: 'center', letterSpacing: -0.4 }}>
            {t.welcome.title}
          </T>
          <T muted style={{ textAlign: 'center' }}>{t.welcome.sub}</T>
        </View>
        <View style={{ gap: 10, alignItems: 'center' }}>
          <T muted size={13}>{t.welcome.language}</T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {LANGS.map((l) => (
              <Chip key={l.code} label={l.label} active={lang === l.code} onPress={() => setLang(l.code)} />
            ))}
          </View>
        </View>
      </View>
      <View style={{ padding: 24 }}>
        <Button
          title={t.welcome.start}
          onPress={() => {
            setLang(lang);
            router.replace('/(tabs)');
          }}
        />
      </View>
    </SafeAreaView>
  );
}
