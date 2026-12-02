import { FlatList, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { OperatorPublic, Review } from '@/api/types';
import { Icon } from '@/components/Icon';
import { destLabel } from '@/components/TourCard';
import { Card, Empty, ErrorView, Header, Loading, SectionTitle, T, styles } from '@/components/ui';
import { useI18n } from '@/i18n';
import { colors } from '@/theme';
import { Avatar } from '@/components/Avatar';

/** Публичный профиль оператора: статистика и отзывы покупателей (ТЗ, разделы 3.8 и 5.6). */
export default function OperatorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const op = useQuery({ queryKey: ['operator', id], queryFn: () => api.get<OperatorPublic>(`/operators/${id}`) });
  const reviews = useQuery({ queryKey: ['operator-reviews', id], queryFn: () => api.get<{ items: Review[] }>(`/operators/${id}/reviews`) });

  if (op.isLoading) return <Loading />;
  if (!op.data) return <ErrorView error={op.error} onRetry={() => op.refetch()} />;
  const o = op.data;

  return (
    <SafeAreaView style={styles.screen}>
      <Header />
      <FlatList
        data={reviews.data?.items ?? []}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: 20, gap: 12 }}
        ListHeaderComponent={
          <View style={{ gap: 16, paddingBottom: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Avatar name={o.name} />
              <View style={{ flex: 1, gap: 4 }}>
                <T size={20} weight="700">{o.name}</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon name="shield" size={16} color={colors.success} />
                  <T size={13} style={{ color: colors.success }}>{t.common.verified}</T>
                </View>
              </View>
            </View>
            <Card style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
              {[
                [o.ratingAvg ? `★ ${o.ratingAvg.toFixed(1)}` : '—', t.tour.rating],
                [String(o.toursSold), t.tour.sold],
                [`${Math.round(o.cancelRate * 100)}%`, t.tour.cancelRate],
                [String(o.reviewsCount), t.tour.reviews],
              ].map(([v, k]) => (
                <View key={k} style={{ width: '50%', gap: 2, paddingRight: 8 }}>
                  <T size={18} weight="700">{v}</T>
                  <T muted size={12}>{k}</T>
                </View>
              ))}
            </Card>
            <SectionTitle>{t.tour.reviews}</SectionTitle>
          </View>
        }
        renderItem={({ item: r }) => (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T weight="600">{r.authorName}</T>
              <T weight="600">★ {r.rating}</T>
            </View>
            {r.text ? <T style={{ lineHeight: 21 }}>{r.text}</T> : null}
            {r.tags.length ? <T muted size={12}>{r.tags.map((x) => t.review.tags[x as keyof typeof t.review.tags] ?? x).join(' · ')}</T> : null}
            <T muted size={12}>{destLabel(r.destination)}</T>
          </Card>
        )}
        ListEmptyComponent={reviews.isLoading ? <Loading /> : <Empty title={t.tour.noReviews} />}
      />
    </SafeAreaView>
  );
}
