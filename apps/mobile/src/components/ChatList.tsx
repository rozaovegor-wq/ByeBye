import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { ChatSummary } from '@/api/types';
import { formatDay, formatRange, formatTime, useI18n } from '@/i18n';
import { colors } from '@/theme';
import { Avatar } from './Avatar';
import { Empty, ErrorView, Loading, T } from './ui';

function when(iso: string, lang: 'kz' | 'ru' | 'en', yesterday: string) {
  const kz = (d: string) => new Date(Date.parse(d) + 5 * 3_600_000).toISOString().slice(0, 10);
  const today = kz(new Date().toISOString());
  const day = kz(iso);
  if (day === today) return formatTime(iso);
  if (Date.parse(today) - Date.parse(day) === 86_400_000) return yesterday;
  return formatDay(day, lang);
}

/** Список чатов. as="operator" — переписка компании с покупателями (без чата поддержки покупателя). */
export function ChatList({ as = 'buyer' }: { as?: 'buyer' | 'operator' }) {
  const { t, lang } = useI18n();
  const chats = useQuery({
    queryKey: as === 'operator' ? ['op-chats'] : ['chats'],
    queryFn: () => api.get<{ items: ChatSummary[] }>(as === 'operator' ? '/chats?as=operator' : '/chats'),
  });
  const items = (chats.data?.items ?? []).slice().sort((a, b) => (a.kind === 'support' ? 1 : 0) - (b.kind === 'support' ? 1 : 0));
  if (chats.isLoading) return <Loading />;
  if (chats.isError) return <ErrorView error={chats.error} onRetry={() => chats.refetch()} />;
  return (
    <FlatList
          data={items}
          keyExtractor={(c) => c.id}
          refreshControl={<RefreshControl refreshing={chats.isRefetching} onRefresh={() => { chats.refetch(); }} tintColor={colors.primary} />}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border, marginLeft: 80 }} />}
          renderItem={({ item: c }) => {
            const support = c.kind === 'support';
            const name = support ? t.common.support : c.peer.name ?? '';
            const sub = support
              ? t.chats.supportSub
              : c.context
                ? `${c.context.destination?.resort ?? c.context.destination?.country ?? ''} · ${formatRange(c.context.departureDate, c.context.returnDate, lang)}`
                : '';
            const last = c.lastMessage ? `${c.lastMessage.mine ? `${t.common.you}: ` : ''}${c.lastMessage.text ?? `📎 ${t.chats.file}`}` : '';
            return (
              <Pressable accessibilityRole="button" onPress={() => router.push(`/chat/${c.id}`)} style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingVertical: 14 }}>
                <Avatar name={name} support={support} />
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <T weight="600" numberOfLines={1} style={{ flex: 1 }}>{name}</T>
                    <T muted size={12}>{when(c.lastMessageAt, lang, t.chats.yesterday)}</T>
                  </View>
                  {sub ? <T muted size={12} numberOfLines={1}>{sub}</T> : null}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                    <T size={14} numberOfLines={1} style={{ flex: 1, color: c.unreadCount ? colors.text : colors.muted }}>{last}</T>
                    {c.unreadCount > 0 && (
                      <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
                        <T size={12} weight="700" style={{ color: colors.white }}>{c.unreadCount}</T>
                      </View>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
          ListEmptyComponent={<Empty title={t.chats.empty} />}
          ListFooterComponent={
            as === 'operator' || items.some((c) => c.kind === 'support') ? undefined : (
              <Pressable accessibilityRole="button" onPress={() => router.push('/chat/support')} style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingVertical: 14, alignItems: 'center' }}>
                <Avatar name={t.common.support} support />
                <View style={{ flex: 1 }}>
                  <T weight="600">{t.common.support}</T>
                  <T muted size={12}>{t.chats.supportSub}</T>
                </View>
              </Pressable>
            )
          }
        />
  );
}
