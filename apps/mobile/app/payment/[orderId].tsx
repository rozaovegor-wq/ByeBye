import { Platform, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { openPaymentInTab } from '@/payment';
import { api } from '@/api/client';
import type { ChatSummary, Order } from '@/api/types';
import { Icon } from '@/components/Icon';
import { destLabel } from '@/components/TourCard';
import { Button, Card, ErrorView, Loading, Note, T, styles } from '@/components/ui';
import { count, formatMoney, formatRange, useI18n } from '@/i18n';
import { colors } from '@/theme';
import { useCountdown } from '@/components/useCountdown';

function Step({ done, active, title, sub }: { done: boolean; active: boolean; title: string; sub: string }) {
  const color = done ? colors.success : active ? colors.primary : colors.borderStrong;
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: done ? colors.successSoft : active ? colors.primarySoft : colors.bgSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={done ? 'check' : 'clock'} size={18} color={color} />
      </View>
      <View style={{ flex: 1, gap: 2, paddingTop: 3 }}>
        <T weight="600" style={{ color: done || active ? colors.text : colors.muted }}>{title}</T>
        <T muted size={13}>{sub}</T>
      </View>
    </View>
  );
}

/** «Оплата прошла» (ТЗ, раздел 4.7): шкала из трёх шагов обновляется в реальном времени. */
export default function PaymentStatus() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const { t, tr, lang } = useI18n();
  const order = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => api.get<Order & { paymentUrl?: string | null }>(`/orders/${orderId}`),
    // Пока ждём оплату или ответ оператора — дополнительно проверяем раз в 5 секунд.
    refetchInterval: (q) => (q.state.data && ['created', 'awaiting_operator'].includes(q.state.data.status) ? 5000 : false),
  });
  const left = useCountdown(order.data?.status === 'awaiting_operator' ? order.data.operatorDeadlineAt : null);
  const chat = useMutation({
    mutationFn: () => api.post<ChatSummary>('/chats', { operatorId: order.data!.operator.id, tourId: order.data!.tour.id }),
    onSuccess: (c) => router.push(`/chat/${c.id}`),
  });

  if (order.isLoading) return <Loading />;
  if (!order.data) return <ErrorView error={order.error} onRetry={() => order.refetch()} />;
  const o = order.data;
  const paid = !['created', 'payment_failed'].includes(o.status);
  const confirmed = ['confirmed', 'completed'].includes(o.status);
  const closed = ['rejected', 'expired', 'cancelled_by_operator', 'cancelled_by_buyer'].includes(o.status);

  const title = o.status === 'payment_failed' ? t.payment.failedTitle : o.status === 'created' ? t.payment.waitingPay : confirmed ? t.payment.confirmed : closed ? t.orders.status[o.status] : t.payment.paidTitle;
  const sub = o.status === 'payment_failed' ? t.payment.failedSub : o.status === 'created' ? t.payment.waitingPaySub : confirmed ? t.payment.confirmedSub : closed ? t.orders.hint[o.status as 'rejected'] : t.payment.paidSub;

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 24 }}>
        <View style={{ alignItems: 'center', gap: 12, paddingTop: 24 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: o.status === 'payment_failed' || closed ? colors.dangerSoft : colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={o.status === 'payment_failed' || closed ? 'close' : paid ? 'check' : 'clock'} size={36} color={o.status === 'payment_failed' || closed ? colors.danger : colors.success} />
          </View>
          <T size={24} weight="700" style={{ textAlign: 'center' }}>{title}</T>
          <T muted style={{ textAlign: 'center', lineHeight: 21 }}>{sub}</T>
        </View>

        {o.status !== 'payment_failed' && !closed && (
          <Card style={{ gap: 18 }}>
            <Step done={paid} active={!paid} title={t.payment.held} sub={tr(t.payment.heldSub, { amount: formatMoney(o.totalKzt) })} />
            <Step
              done={confirmed}
              active={o.status === 'awaiting_operator'}
              title={t.payment.operatorConfirms}
              sub={left ? tr(t.payment.timeLeft, { time: left }) : ''}
            />
            <Step done={confirmed} active={false} title={t.payment.confirmed} sub={t.payment.confirmedSub} />
          </Card>
        )}

        {paid && !confirmed && !closed && <Note>{t.payment.refundNote}</Note>}

        <Card>
          <T weight="600" size={16}>{destLabel(o.tour.destination)}</T>
          <T muted size={13}>
            {tr(t.payment.orderLine, {
              dates: formatRange(o.tour.departureDate, o.tour.returnDate, lang),
              travelers: count(o.travelersCount, 'travelers', lang),
              number: o.number,
            })}
          </T>
        </Card>

        <View style={{ gap: 10 }}>
          {o.status === 'created' && o.paymentUrl && (
            <Button
              title={t.payment.openPayment}
              onPress={async () => {
                if (Platform.OS === 'web') return openPaymentInTab(o.paymentUrl!, o.id);
                await WebBrowser.openAuthSessionAsync(o.paymentUrl!, 'byebye://payment-result');
                order.refetch();
              }}
            />
          )}
          {o.status === 'payment_failed' && <Button title={t.common.retry} onPress={() => router.replace(`/checkout/${o.tour.id}`)} />}
          <Button title={t.payment.goOrder} kind={o.status === 'payment_failed' ? 'secondary' : 'primary'} onPress={() => router.replace(`/order/${o.id}`)} />
          {paid && <Button title={t.payment.writeOperator} kind="secondary" icon="chat" loading={chat.isPending} onPress={() => chat.mutate()} />}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
