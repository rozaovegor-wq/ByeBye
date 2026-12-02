import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { Order } from '@/api/types';
import { Card, ErrorView, Header, Loading, Row, T, styles } from '@/components/ui';
import { formatMoney, useI18n } from '@/i18n';
import { OrderCard } from '@/components/OrderCard';

export default function OrderDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, tr } = useI18n();
  const order = useQuery({ queryKey: ['order', id], queryFn: () => api.get<Order>(`/orders/${id}`) });
  if (order.isLoading) return <Loading />;
  if (!order.data) return <ErrorView error={order.error} onRetry={() => order.refetch()} />;
  const o = order.data;
  return (
    <SafeAreaView style={styles.screen}>
      <Header title={tr(t.orders.detailsTitle, { number: o.number })} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <OrderCard o={o} showDetails={false} />
        <Card style={{ gap: 12 }}>
          {[
            [t.orders.operator, o.operator.name],
            [t.orders.firstTraveler, o.firstTravelerName],
            [t.orders.paymentMethod, t.checkout.methods[o.paymentMethod]],
            [t.orders.total, formatMoney(o.totalKzt)],
          ].map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
              <T muted>{k}</T>
              <T weight="500" style={{ flexShrink: 1, textAlign: 'right' }}>{v}</T>
            </View>
          ))}
        </Card>
        {o.rejectionReason ? <T muted>{o.rejectionReason}</T> : null}
        <Card style={{ paddingVertical: 4 }}>
          <Row title={t.profile.writeSupport} onPress={() => router.push('/chat/support')} />
          <Row title={t.profile.refundRules} onPress={() => router.push('/doc/refunds')} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
