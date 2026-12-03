import { Redirect, Tabs } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { ChatSummary, OperatorOrder } from '@/api/types';
import { Icon, type IconName } from '@/components/Icon';
import { Loading } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

const icon = (name: IconName) => ({ color }: { color: unknown }) => <Icon name={name} color={String(color)} />;

/** Кабинет оператора (ТЗ, раздел 5): своё нижнее меню — Заявки · Туры · Выплаты · Чаты · Профиль. */
export default function OperatorLayout() {
  const { t } = useI18n();
  const { ready, signedIn, me } = useSession();
  const isOperator = !!me?.operator;
  const pending = useQuery({
    queryKey: ['op-orders', 'pending'],
    queryFn: () => api.get<{ items: OperatorOrder[] }>('/operator/orders?tab=pending'),
    enabled: isOperator,
    refetchInterval: 30_000,
  });
  const chats = useQuery({ queryKey: ['op-chats'], queryFn: () => api.get<{ items: ChatSummary[] }>('/chats?as=operator'), enabled: isOperator });

  if (!ready) return <Loading />;
  if (!signedIn) return <Redirect href={{ pathname: '/login', params: { next: '/op' } }} />;
  if (!me) return <Loading />;
  if (!isOperator) return <Redirect href="/onboarding" />;

  const newRequests = pending.data?.items.length ?? 0;
  const unread = chats.data?.items.reduce((s, c) => s + c.unreadCount, 0) ?? 0;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { borderTopColor: colors.border, height: 76, paddingTop: 8 },
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
        tabBarBadgeStyle: { backgroundColor: colors.hot },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t.op.tabs.requests, tabBarIcon: icon('bag'), tabBarBadge: newRequests || undefined }} />
      <Tabs.Screen name="tours" options={{ title: t.op.tabs.tours, tabBarIcon: icon('hotel') }} />
      <Tabs.Screen name="payouts" options={{ title: t.op.tabs.payouts, tabBarIcon: icon('file') }} />
      <Tabs.Screen name="chats" options={{ title: t.op.tabs.chats, tabBarIcon: icon('chat'), tabBarBadge: unread || undefined }} />
      <Tabs.Screen name="profile" options={{ title: t.op.tabs.profile, tabBarIcon: icon('user') }} />
    </Tabs>
  );
}
