import { Alert, Platform, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/api/client';
import type { ChatSummary, Order } from '@/api/types';
import { count, formatDay, formatMoney, formatRange, useI18n } from '@/i18n';
import { colors } from '@/theme';
import { destLabel } from './TourCard';
import { Badge, Button, Card, T } from './ui';
import { useCountdown } from './useCountdown';

const tones = {
  created: 'muted',
  payment_failed: 'muted',
  awaiting_operator: 'info',
  confirmed: 'success',
  completed: 'muted',
  rejected: 'danger',
  expired: 'danger',
  cancelled_by_operator: 'danger',
  cancelled_by_buyer: 'muted',
} as const;

function daysUntil(iso: string | null) {
  if (!iso) return 0;
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  return Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);
}

export function OrderCard({ o, showDetails = true }: { o: Order; showDetails?: boolean }) {
  const { t, tr, lang } = useI18n();
  const left = useCountdown(o.status === 'awaiting_operator' ? o.operatorDeadlineAt : null);
  const chat = useMutation({
    mutationFn: () => api.post<ChatSummary>('/chats', { operatorId: o.operator.id, tourId: o.tour.id }),
    onSuccess: (c) => router.push(`/chat/${c.id}`),
  });
  const qc = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => api.post<Order>(`/orders/${o.id}/cancel`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['order', o.id] });
    },
    onError: (e) => Alert.alert('', e instanceof ApiError && e.message ? e.message : t.common.error),
  });
  const askCancel = () => {
    if (Platform.OS === 'web') {
      if (window.confirm(t.orders.cancelConfirm)) cancel.mutate();
      return;
    }
    Alert.alert(t.orders.cancel, t.orders.cancelConfirm, [
      { text: t.common.close, style: 'cancel' },
      { text: t.orders.cancel, style: 'destructive', onPress: () => cancel.mutate() },
    ]);
  };
  const canCancel = o.status === 'awaiting_operator' || o.status === 'created';
  const days = daysUntil(o.tour.departureDate);
  const hint =
    o.status === 'awaiting_operator'
      ? tr(t.orders.hint.awaiting_operator, { time: left ?? '' })
      : o.status === 'confirmed'
        ? days <= 0
          ? t.orders.hint.confirmedToday
          : tr(t.orders.hint.confirmed, { days: count(days, 'days', lang) })
        : o.status === 'completed'
          ? tr(t.orders.hint.completed, { date: formatDay(o.tour.returnDate, lang) })
          : o.status in t.orders.hint
            ? t.orders.hint[o.status as 'rejected']
            : '';
  const held = o.status === 'awaiting_operator';
  const paidStatuses = ['awaiting_operator', 'confirmed', 'completed'];

  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/order/${o.id}`)}>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Badge label={t.orders.status[o.status]} tone={tones[o.status]} />
          {hint ? <T muted size={12} style={held ? { color: colors.primaryDark, fontWeight: '600' } : undefined}>{hint}</T> : null}
        </View>
        <T size={17} weight="600">{destLabel(o.tour.destination)}</T>
        <T muted size={13}>
          {[formatRange(o.tour.departureDate, o.tour.returnDate, lang), o.tour.nights ? count(o.tour.nights, 'nights', lang) : null, count(o.travelersCount, 'travelers', lang)]
            .filter(Boolean)
            .join(' · ')}
        </T>
        {paidStatuses.includes(o.status) && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T muted size={13}>{held ? t.orders.held : t.orders.paid}</T>
            <T weight="700">{formatMoney(o.totalKzt)}</T>
          </View>
        )}
        {held && <T muted size={12} style={{ lineHeight: 18 }}>{t.orders.awaitingNote}</T>}
        <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
          {o.canReview ? (
            <Button small title={t.orders.review} onPress={() => router.push(`/review/${o.id}`)} style={{ flex: 1 }} />
          ) : paidStatuses.includes(o.status) && o.status !== 'completed' ? (
            <Button small title={t.orders.chat} kind="secondary" icon="chat" loading={chat.isPending} onPress={() => chat.mutate()} style={{ flex: 1 }} />
          ) : null}
          {showDetails && <Button small title={t.orders.details} kind="secondary" onPress={() => router.push(`/order/${o.id}`)} style={{ flex: 1 }} />}
        </View>
        {canCancel && <Button small title={t.orders.cancel} kind="ghost" loading={cancel.isPending} onPress={askCancel} />}
      </Card>
    </Pressable>
  );
}
