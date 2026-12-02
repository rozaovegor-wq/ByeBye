import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { ChatSummary, Order } from '@/api/types';
import { GuestPrompt } from '@/components/GuestPrompt';
import { destLabel } from '@/components/TourCard';
import { Badge, Button, Card, Empty, ErrorView, Loading, T, styles } from '@/components/ui';
import { count, formatDay, formatMoney, formatRange, useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { colors } from '@/theme';
import { OrderCard } from '@/components/OrderCard';

export default function Orders() {
  const { t } = useI18n();
  const { signedIn } = useSession();
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const orders = useQuery({
    queryKey: ['orders', tab],
    queryFn: () => api.get<{ items: Order[] }>(`/orders?tab=${tab}`),
    enabled: signedIn,
  });

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={{ padding: 20, paddingBottom: 8, gap: 14 }}>
        <T size={26} weight="700">{t.orders.title}</T>
        <View style={{ flexDirection: 'row', backgroundColor: colors.bgSoft, borderRadius: 14, padding: 4 }}>
          {(['upcoming', 'past'] as const).map((k) => (
            <Pressable
              key={k}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === k }}
              onPress={() => setTab(k)}
              style={{ flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === k ? colors.white : 'transparent' }}
            >
              <T weight={tab === k ? '600' : '500'} style={{ color: tab === k ? colors.text : colors.muted }}>{t.orders[k]}</T>
            </Pressable>
          ))}
        </View>
      </View>
      {!signedIn ? (
        <GuestPrompt next="/(tabs)/orders" />
      ) : orders.isLoading ? (
        <Loading />
      ) : orders.isError ? (
        <ErrorView error={orders.error} onRetry={() => orders.refetch()} />
      ) : (
        <FlatList
          data={orders.data?.items}
          keyExtractor={(o) => o.id}
          renderItem={({ item }) => <OrderCard o={item} />}
          ItemSeparatorComponent={() => <View style={{ height: 14 }} />}
          contentContainerStyle={{ padding: 20, paddingTop: 8 }}
          refreshControl={<RefreshControl refreshing={orders.isRefetching} onRefresh={() => { orders.refetch(); }} tintColor={colors.primary} />}
          ListEmptyComponent={<Empty title={tab === 'upcoming' ? t.orders.empty : t.orders.emptyPast} action={tab === 'upcoming' ? <Button title={t.favorites.browse} kind="secondary" onPress={() => router.navigate('/(tabs)')} /> : undefined} />}
        />
      )}
    </SafeAreaView>
  );
}
