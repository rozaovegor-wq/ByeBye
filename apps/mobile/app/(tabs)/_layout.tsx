import { Tabs } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { ChatSummary } from '@/api/types';
import { Icon, type IconName } from '@/components/Icon';
import { useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

const icon = (name: IconName) => ({ color }: { color: unknown }) => <Icon name={name} color={String(color)} />;

export default function TabsLayout() {
  const { t } = useI18n();
  const { signedIn } = useSession();
  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api.get<{ items: ChatSummary[] }>('/chats'), enabled: signedIn });
  const unread = chats.data?.items.reduce((s, c) => s + c.unreadCount, 0) ?? 0;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { borderTopColor: colors.border, height: 76, paddingTop: 8 },
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t.tabs.hot, tabBarIcon: icon('flame') }} />
      <Tabs.Screen name="favorites" options={{ title: t.tabs.favorites, tabBarIcon: icon('heart') }} />
      <Tabs.Screen name="orders" options={{ title: t.tabs.orders, tabBarIcon: icon('bag') }} />
      <Tabs.Screen
        name="chats"
        options={{ title: t.tabs.chats, tabBarIcon: icon('chat'), tabBarBadge: unread > 0 ? unread : undefined, tabBarBadgeStyle: { backgroundColor: colors.hot } }}
      />
      <Tabs.Screen name="profile" options={{ title: t.tabs.profile, tabBarIcon: icon('user') }} />
    </Tabs>
  );
}
