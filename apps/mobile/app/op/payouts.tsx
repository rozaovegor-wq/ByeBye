import { FlatList, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { PayoutItem } from '@/api/types';
import { OpHeader } from '@/components/OpHeader';
import { OperatorGate } from '@/components/OperatorGate';
import { destLabel } from '@/components/TourCard';
import { Badge, Card, Empty, ErrorView, Loading, Note, SectionTitle, T, styles } from '@/components/ui';
import { count, formatDay, formatMoney, useI18n, type Lang } from '@/i18n';
import { colors } from '@/theme';

const monthNames: Record<Lang, string[]> = {
  ru: ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'],
  kz: ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

/** Выплаты (ТЗ, раздел 5.5). */
export default function OpPayouts() {
  const { t, tr, lang } = useI18n();
  const q = useQuery({
    queryKey: ['op-payouts'],
    queryFn: () => api.get<{ month: string; paidKzt: number; items: PayoutItem[] }>('/operator/payouts'),
  });
  const month = q.data ? monthNames[lang][Number(q.data.month.slice(5, 7)) - 1] : '';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <OpHeader title={t.op.payouts.title} />
      <OperatorGate>
        {q.isLoading ? (
          <Loading />
        ) : q.isError ? (
          <ErrorView error={q.error} onRetry={() => q.refetch()} />
        ) : (
          <FlatList
            data={q.data?.items}
            keyExtractor={(p) => p.id}
            contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 12 }}
            refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.primary} />}
            ListHeaderComponent={
              <View style={{ gap: 14, paddingBottom: 6 }}>
                <Card style={{ backgroundColor: colors.navy, borderColor: colors.navy }}>
                  <T size={13} style={{ color: '#C9DBEE' }}>{tr(t.op.payouts.received, { month })}</T>
                  <T size={30} weight="700" style={{ color: colors.white }}>{formatMoney(q.data?.paidKzt ?? 0)}</T>
                  <T size={12} style={{ color: '#C9DBEE' }}>{t.op.payouts.feeZero}</T>
                </Card>
                <Note>{t.op.payouts.note}</Note>
                <SectionTitle>{t.op.payouts.history}</SectionTitle>
              </View>
            }
            renderItem={({ item: p }) => (
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T weight="600">{destLabel(p.destination)}</T>
                  <T muted size={12}>{[formatDay((p.paidAt ?? p.createdAt).slice(0, 10), lang), count(p.travelersCount, 'travelers', lang), `№ ${p.orderNumber}`].join(' · ')}</T>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <T weight="700">{formatMoney(p.amountKzt)}</T>
                  <Badge label={t.op.payouts.status[p.status]} tone={p.status === 'paid' ? 'success' : p.status === 'on_hold' ? 'danger' : 'info'} />
                </View>
              </Card>
            )}
            ListEmptyComponent={<Empty title={t.op.payouts.empty} />}
          />
        )}
      </OperatorGate>
    </SafeAreaView>
  );
}
