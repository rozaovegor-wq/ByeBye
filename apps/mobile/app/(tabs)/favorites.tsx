import { FlatList, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { FavoriteTour } from '@/api/types';
import { GuestPrompt } from '@/components/GuestPrompt';
import { TourCardView } from '@/components/TourCard';
import { Badge, Button, Empty, ErrorView, Loading, T, styles } from '@/components/ui';
import { count, formatMoney, useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

export default function Favorites() {
  const { t, tr, lang } = useI18n();
  const { signedIn } = useSession();
  const favs = useQuery({ queryKey: ['favorites'], queryFn: () => api.get<{ items: FavoriteTour[] }>('/favorites'), enabled: signedIn });
  const items = favs.data?.items ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={{ padding: 20, paddingBottom: 8, gap: 4 }}>
        <T size={26} weight="700">{t.favorites.title}</T>
        {signedIn && favs.data ? <T muted size={13}>{items.length ? tr(t.favorites.count, { n: count(items.length, 'tours', lang) }) : t.favorites.none}</T> : null}
      </View>
      {!signedIn ? (
        <GuestPrompt next="/(tabs)/favorites" />
      ) : favs.isLoading ? (
        <Loading />
      ) : favs.isError ? (
        <ErrorView error={favs.error} onRetry={() => favs.refetch()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 16 }}
          refreshControl={<RefreshControl refreshing={favs.isRefetching} onRefresh={() => { favs.refetch(); }} tintColor={colors.primary} />}
          renderItem={({ item }) => (
            <View style={{ gap: 8 }}>
              {item.priceDropKzt > 0 && item.availability === 'available' && (
                <Badge label={tr(t.favorites.priceDrop, { amount: formatMoney(item.priceDropKzt) })} tone="success" />
              )}
              <View style={{ opacity: item.availability === 'available' ? 1 : 0.6 }}>
                <TourCardView
                  tour={item}
                  footer={
                    item.availability === 'available' ? (
                      <Button title={t.common.book} onPress={() => router.push(`/checkout/${item.id}`)} style={{ minHeight: 44 }} />
                    ) : (
                      <View style={{ gap: 8 }}>
                        <Badge label={t.tour.unavailable[item.availability]} tone="danger" />
                        <Button title={t.tour.similar} kind="secondary" onPress={() => router.push(`/similar/${item.id}`)} style={{ minHeight: 44 }} />
                      </View>
                    )
                  }
                />
              </View>
            </View>
          )}
          ListEmptyComponent={
            <Empty
              title={t.favorites.emptyTitle}
              sub={t.favorites.emptySub}
              action={<Button title={t.favorites.browse} kind="secondary" onPress={() => router.navigate('/(tabs)')} style={{ marginTop: 8 }} />}
            />
          }
          ListFooterComponent={items.length ? <T muted size={12} style={{ textAlign: 'center', paddingTop: 8 }}>{t.favorites.note}</T> : undefined}
        />
      )}
    </SafeAreaView>
  );
}
