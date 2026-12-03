import { Alert, FlatList, Platform, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/api/client';
import type { OperatorTour, TourStatus } from '@/api/types';
import { OpHeader } from '@/components/OpHeader';
import { OperatorGate } from '@/components/OperatorGate';
import { destLabel } from '@/components/TourCard';
import { Badge, Button, Card, Empty, ErrorView, Loading, Note, T, styles } from '@/components/ui';
import { formatDateTime, formatMoney, formatRange, useI18n } from '@/i18n';
import { colors } from '@/theme';

const tone: Record<TourStatus, 'success' | 'info' | 'warn' | 'muted' | 'danger'> = {
  on_sale: 'success',
  moderation: 'info',
  changes_requested: 'warn',
  draft: 'muted',
  sold_out: 'muted',
  expired: 'muted',
  withdrawn: 'muted',
};

function ask(message: string, yes: string, no: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message));
  return new Promise((r) => Alert.alert('', message, [{ text: no, style: 'cancel', onPress: () => r(false) }, { text: yes, style: 'destructive', onPress: () => r(true) }]));
}

/** Мои туры (ТЗ, раздел 5.2). */
export default function OpTours() {
  const { t, tr, lang } = useI18n();
  const qc = useQueryClient();
  const tours = useQuery({ queryKey: ['op-tours'], queryFn: () => api.get<{ counts: Partial<Record<TourStatus, number>>; items: OperatorTour[] }>('/operator/tours') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['op-tours'] });
  const onError = (e: unknown) => Alert.alert('', e instanceof ApiError ? e.message : 'Error');
  const withdraw = useMutation({ mutationFn: (id: string) => api.post(`/operator/tours/${id}/withdraw`), onSuccess: refresh, onError });
  const copy = useMutation({
    mutationFn: (id: string) => api.post<OperatorTour>(`/operator/tours/${id}/copy`),
    onSuccess: (n) => {
      refresh();
      router.push(`/tour-edit/${n.id}`);
    },
    onError,
  });
  const c = tours.data?.counts ?? {};

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <OpHeader title={t.op.tours.title} right={<Button small title={t.op.tours.newTour} icon="plus" onPress={() => router.push('/tour-edit/new')} />} />
      <OperatorGate>
        {tours.isLoading ? (
          <Loading />
        ) : tours.isError ? (
          <ErrorView error={tours.error} onRetry={() => tours.refetch()} />
        ) : (
          <FlatList
            data={tours.data?.items}
            keyExtractor={(i) => i.id}
            contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 14 }}
            refreshControl={<RefreshControl refreshing={tours.isRefetching} onRefresh={() => { tours.refetch(); }} tintColor={colors.primary} />}
            ListHeaderComponent={
              <View style={{ flexDirection: 'row', gap: 10, paddingBottom: 4 }}>
                {[
                  [(c.on_sale ?? 0) + (c.sold_out ?? 0), t.op.tours.counts.on_sale],
                  [(c.moderation ?? 0) + (c.changes_requested ?? 0), t.op.tours.counts.moderation],
                  [(c.expired ?? 0) + (c.withdrawn ?? 0), t.op.tours.counts.expired],
                ].map(([n, label]) => (
                  <Card key={String(label)} style={{ flex: 1, gap: 2, padding: 12 }}>
                    <T size={22} weight="700">{n}</T>
                    <T muted size={12}>{label}</T>
                  </Card>
                ))}
              </View>
            }
            renderItem={({ item: tour }) => {
              const live = tour.status === 'on_sale' || tour.status === 'sold_out';
              const ended = tour.status === 'expired' || tour.status === 'withdrawn' || tour.status === 'sold_out';
              return (
                <Card>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Badge label={t.op.tours.status[tour.status]} tone={tone[tour.status]} />
                    {tour.offerValidUntil && live ? <T muted size={12}>{tr(t.card.until, { date: formatDateTime(tour.offerValidUntil, lang) })}</T> : null}
                  </View>
                  <T size={16} weight="600">
                    {[destLabel(tour.destination) || tour.hotelName || '—', formatRange(tour.departureDate, tour.returnDate, lang)].filter(Boolean).join(' · ')}
                  </T>
                  {tour.status === 'moderation' && <T muted size={13}>{t.op.tours.moderationNote}</T>}
                  {tour.status === 'changes_requested' && tour.moderationComment ? <Note tone="warn">{tour.moderationComment}</Note> : null}
                  {tour.operatorPriceKzt ? (
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      {[
                        [formatMoney(tour.operatorPriceKzt), t.op.tours.yourPrice],
                        [`${tour.seatsSold} / ${tour.seatsTotal ?? '—'}`, t.op.tours.seatsSold],
                        [String(tour.viewsCount), t.op.tours.views],
                      ].map(([v, k]) => (
                        <View key={k} style={{ flex: 1, gap: 2 }}>
                          <T weight="700">{v}</T>
                          <T muted size={12}>{k}</T>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
                    {!['expired', 'withdrawn'].includes(tour.status) && (
                      <Button small title={t.op.tours.edit} kind="secondary" onPress={() => router.push(`/tour-edit/${tour.id}`)} style={{ flex: 1 }} />
                    )}
                    {live && (
                      <Button
                        small
                        title={t.op.tours.withdraw}
                        kind="secondary"
                        onPress={async () => (await ask(t.op.tours.withdrawConfirm, t.op.tours.withdraw, t.common.cancel)) && withdraw.mutate(tour.id)}
                        style={{ flex: 1 }}
                      />
                    )}
                  </View>
                  {ended && <Button small title={t.op.tours.repeat} kind="ghost" loading={copy.isPending && copy.variables === tour.id} onPress={() => copy.mutate(tour.id)} />}
                </Card>
              );
            }}
            ListEmptyComponent={<Empty title={t.op.tours.empty} action={<Button title={t.op.tours.newTour} onPress={() => router.push('/tour-edit/new')} style={{ marginTop: 8 }} />} />}
          />
        )}
      </OperatorGate>
    </SafeAreaView>
  );
}
