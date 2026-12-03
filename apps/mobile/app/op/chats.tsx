import { SafeAreaView } from 'react-native-safe-area-context';
import { ChatList } from '@/components/ChatList';
import { OpHeader } from '@/components/OpHeader';
import { styles } from '@/components/ui';
import { useI18n } from '@/i18n';

export default function OpChats() {
  const { t } = useI18n();
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <OpHeader title={t.chats.title} />
      <ChatList as="operator" />
    </SafeAreaView>
  );
}
