import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChatList } from '@/components/ChatList';
import { GuestPrompt } from '@/components/GuestPrompt';
import { T, styles } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useSession } from '@/state/session';

export default function Chats() {
  const { t } = useI18n();
  const { signedIn } = useSession();
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={{ padding: 20, paddingBottom: 8 }}>
        <T size={26} weight="700">{t.chats.title}</T>
      </View>
      {signedIn ? <ChatList /> : <GuestPrompt next="/(tabs)/chats" />}
    </SafeAreaView>
  );
}
