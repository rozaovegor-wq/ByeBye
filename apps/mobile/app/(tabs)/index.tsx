import { useEffect } from 'react';
import { FlatList, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { City, Page, TourCard } from '@/api/types';
import { TourCardView } from '@/components/TourCard';
import { Chip, Empty, ErrorView, IconButton, Loading, T, styles } from '@/components/ui';
import { useI18n } from '@/i18n';
import { filtersActive, filtersToQuery, useSearch } from '@/state/search';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

export default function Home() {
  const { t, tr } = useI18n();
  const { me } = useSession();
  const { cityId, setCityId, filters } = useSearch();
  const cities = useQuery({ queryKey: ['cities'], queryFn: () => api.get<{ items: City[] }>('/cities') });

  // Город по умолчанию: из профиля, иначе первый (Алматы).
  useEffect(() => {
    if (cityId || !cities.data) return;
    const fromProfile = me?.homeCity?.id;
    setCityId(fromProfile ?? cities.data.items[0]?.id);
  }, [cityId, cities.data, me, setCityId]);

  const city = cities.data?.items.find((c) => c.id === cityId);
  const featured = cities.data?.items.filter((c) => c.isFeatured) ?? [];
  const shown = city && !featured.some((c) => c.id === city.id) ? [...featured, city] : featured;
  const query = filtersToQuery(filters, cityId);

  const tours = useInfiniteQuery({
    queryKey: ['tours', query],
    enabled: !!cityId,
    initialPageParam: '' as string,
    queryFn: ({ pageParam }) => api.get<Page<TourCard>>(`/tours?${query}${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = tours.data?.pages.flatMap((p) => p.items) ?? [];

  const header = (
    <View style={{ gap: 14, paddingBottom: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ gap: 2 }}>
          <T muted size={13}>{t.home.departFrom}</T>
          <T size={26} weight="700" style={{ letterSpacing: -0.5 }}>{city?.name ?? ' '}</T>
        </View>
        <View>
          <IconButton icon="sliders" label={t.home.filters} onPress={() => router.push('/filters')} />
          {filtersActive(filters) && (
            <View accessibilityLabel={t.home.filtersActive} style={{ position: 'absolute', top: 6, right: 6, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.hot }} />
          )}
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {shown.map((c) => (
          <Chip key={c.id} label={c.name} active={c.id === cityId} onPress={() => setCityId(c.id)} />
        ))}
        <Chip label={t.home.otherCity} dashed onPress={() => router.push('/city')} />
      </ScrollView>
      <View style={{ gap: 4, paddingTop: 8 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text }}>{tr(t.home.title, { city: city?.name ?? '' })}</Text>
        <T muted size={13}>{t.common.priceFinal}</T>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        renderItem={({ item }) => <TourCardView tour={item} />}
        ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
        ListHeaderComponent={header}
        contentContainerStyle={{ padding: 20, paddingBottom: 32 }}
        onEndReached={() => tours.hasNextPage && !tours.isFetchingNextPage && tours.fetchNextPage()}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={tours.isRefetching} onRefresh={() => { tours.refetch(); }} tintColor={colors.primary} />}
        ListEmptyComponent={
          cities.isError ? (
            <ErrorView error={cities.error} onRetry={() => cities.refetch()} />
          ) : tours.isLoading || !cityId ? (
            <View style={{ height: 240 }}>
              <Loading />
            </View>
          ) : tours.isError ? (
            <ErrorView error={tours.error} onRetry={() => tours.refetch()} />
          ) : (
            <Empty title={t.home.empty} sub={t.home.emptySub} />
          )
        }
      />
    </SafeAreaView>
  );
}
