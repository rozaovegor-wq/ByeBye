import { ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header, Note, T, styles } from '@/components/ui';
import { useI18n } from '@/i18n';

/**
 * Юридические документы. Тексты оферты, политики конфиденциальности и правил возврата
 * готовит юрист (план, раздел «Что делаете вы»); до этого показываем заглушку.
 */
export default function Doc() {
  const { kind } = useLocalSearchParams<{ kind: 'terms' | 'privacy' | 'refunds' }>();
  const { t } = useI18n();
  const title = kind === 'privacy' ? t.profile.privacy : kind === 'refunds' ? t.profile.refundRules : t.profile.terms;
  return (
    <SafeAreaView style={styles.screen}>
      <Header title={title} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <T size={22} weight="700">{title}</T>
        <Note tone="warn">{t.docs.soon}</Note>
      </ScrollView>
    </SafeAreaView>
  );
}
