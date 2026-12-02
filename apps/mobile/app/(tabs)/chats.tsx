import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { ChatSummary } from '@/api/types';
import { GuestPrompt } from '@/components/GuestPrompt';
import { destLabel } from '@/components/TourCard';
import { Empty, ErrorView, Loading, T, styles } from '@/components/ui';
import { formatDay, formatRange, formatTime, useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { colors } from '@/theme';
import { Avatar } from '@/components/Avatar';

function when(iso: string, lang: 'kz' | 'ru' | 'en', yesterday: string) {
  const kz = (d: string) => new Date(Date.parse(d) + 5 * 3_600_000).toISOString().slice(0, 10);
  const today = kz(new Date().toISOString());
  const day = kz(iso);
  if (day === today) return formatTime(iso);
  if (Date.parse(today) - Date.parse(day) === 86_400_000) return yesterday;
  return formatDay(day, lang);
}

export default function Chats() {
  const { t, lang } = useI18n();
  const { signedIn } = useSession();
  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api.get<{ items: ChatSummary[] }>('/chats'), enabled: signedIn });
  const items = (chats.data?.items ?? []).slice().sort((a, b) => (a.kind === 'support' ? 1 : 0) - (b.kind === 'support' ? 1 : 0) || 0);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={{ padding: 20, paddingBottom: 8 }}>
        <T size={26} weight="700">{t.chats.title}</T>
      </View>
      {!signedIn ? (
        <GuestPrompt next="/(tabs)/chats" />
      ) : chats.isLoading ? (
        <Loading />
      ) : chats.isError ? (
        <ErrorView error={chats.error} onRetry={() => chats.refetch()} />
      ) : (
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
            items.some((c) => c.kind === 'support') ? undefined : (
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
      )}
    </SafeAreaView>
  );
}
