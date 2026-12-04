import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { openPaymentInTab } from '@/payment';
import { api, ApiError } from '@/api/client';
import type { Order, PaymentMethod, TourDetails } from '@/api/types';
import { Icon } from '@/components/Icon';
import { destLabel } from '@/components/TourCard';
import { Button, Card, ErrorView, Field, Header, Loading, Note, SectionTitle, Stepper, T, styles } from '@/components/ui';
import { count, formatMoney, formatRange, useI18n } from '@/i18n';
import { colors } from '@/theme';

function newKey() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Способы оплаты, доступные на этом телефоне: Apple Pay — на iPhone, Google Pay — на Android. */
function methodsForDevice(all: PaymentMethod[]) {
  return all.filter((m) => (m === 'apple_pay' ? Platform.OS === 'ios' : m === 'google_pay' ? Platform.OS === 'android' : true));
}

export default function Checkout() {
  const { tourId } = useLocalSearchParams<{ tourId: string }>();
  const { t, tr, lang } = useI18n();
  const qc = useQueryClient();
  const [travelers, setTravelers] = useState(1);
  const [name, setName] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Один ключ на попытку оплаты: повторное нажатие не создаст второй заказ.
  const [idemKey, setIdemKey] = useState(newKey);

  const tour = useQuery({ queryKey: ['tour', tourId], queryFn: () => api.get<TourDetails>(`/tours/${tourId}`) });
  const config = useQuery({ queryKey: ['config'], queryFn: () => api.get<{ paymentMethods: PaymentMethod[]; maxTravelers: number }>('/config') });
  const methods = useMemo(() => methodsForDevice(config.data?.paymentMethods ?? ['card']), [config.data]);

  if (tour.isLoading) return <Loading />;
  if (!tour.data) return <ErrorView error={tour.error} onRetry={() => tour.refetch()} />;
  const d = tour.data;
  const maxT = Math.min(config.data?.maxTravelers ?? 6, d.seatsLeft ?? 6);
  const total = d.buyerPriceKzt * travelers;

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ order: Order; payment: { redirectUrl: string } }>(
        '/orders',
        { tourId, travelers, expectedTotalKzt: total, firstTravelerName: name.trim(), paymentMethod: method },
        { 'Idempotency-Key': idemKey },
      );
      qc.invalidateQueries({ queryKey: ['orders'] });
      // Страница оплаты провайдера; после неё возвращаемся в приложение по ссылке byebye://payment-result.
      // В браузере (Safari на iPhone не открывает новую вкладку после ожидания ответа сервера)
      // переходим на страницу оплаты в этой же вкладке, а она возвращает на экран оплаты заказа.
      if (Platform.OS === 'web') return openPaymentInTab(r.payment.redirectUrl, r.order.id);
      await WebBrowser.openAuthSessionAsync(r.payment.redirectUrl, 'byebye://payment-result');
      router.replace(`/payment/${r.order.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PRICE_CHANGED') {
        setError(tr(t.checkout.priceChanged, { amount: formatMoney(e.details?.totalKzt ?? 0) }));
        setIdemKey(newKey());
        qc.invalidateQueries({ queryKey: ['tour', tourId] });
      } else if (e instanceof ApiError) {
        setError(e.code === 'NETWORK' ? t.common.noConnection : e.message);
        if (e.status === 409) {
          setIdemKey(newKey());
          qc.invalidateQueries({ queryKey: ['tour', tourId] });
        }
      } else setError(t.common.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <Header title={t.checkout.title} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 4 }}>
          <T size={20} weight="700">{destLabel(d.destination)}</T>
          <T muted size={13}>
            {[formatRange(d.departureDate, d.returnDate, lang), d.nights ? count(d.nights, 'nights', lang) : null, d.mealPlan ? t.meals[d.mealPlan] : null].filter(Boolean).join(' · ')}
          </T>
        </View>

        <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ gap: 2 }}>
            <SectionTitle>{t.checkout.travelers}</SectionTitle>
            <T muted size={13}>{d.seatsLeft != null ? tr(t.checkout.seatsLeft, { n: d.seatsLeft }) : t.checkout.travelersSub}</T>
          </View>
          <Stepper label={t.checkout.travelers} value={travelers} min={1} max={Math.max(1, maxT)} onChange={setTravelers} />
        </Card>

        <View style={{ gap: 10 }}>
          <SectionTitle>{t.checkout.firstTraveler}</SectionTitle>
          <Field
            label={t.checkout.fullName}
            value={name}
            onChangeText={setName}
            placeholder={t.checkout.fullNamePlaceholder}
            autoCapitalize="characters"
            autoComplete="name"
            hint={t.checkout.passportNote}
          />
        </View>

        <Card>
          <SectionTitle>{t.checkout.cost}</SectionTitle>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T muted>{tr(t.checkout.tourTimes, { n: travelers, price: formatMoney(d.buyerPriceKzt) })}</T>
            <T>{formatMoney(total)}</T>
          </View>
          <View style={{ height: 1, backgroundColor: colors.border }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T weight="700" size={17}>{t.checkout.total}</T>
            <T weight="700" size={17}>{formatMoney(total)}</T>
          </View>
        </Card>

        <Note>{t.checkout.holdNote}</Note>

        <View style={{ gap: 10 }}>
          <SectionTitle>{t.checkout.payMethod}</SectionTitle>
          {methods.map((m) => (
            <Pressable
              key={m}
              accessibilityRole="radio"
              accessibilityState={{ checked: method === m }}
              onPress={() => setMethod(m)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: method === m ? colors.primary : colors.borderStrong }}
            >
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: method === m ? colors.primary : colors.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
                {method === m && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
              </View>
              <T weight="500">{t.checkout.methods[m]}</T>
            </Pressable>
          ))}
          {methods.includes('kaspi') && <T muted size={12}>{t.checkout.noKaspiRed}</T>}
        </View>

        {error ? (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <Icon name="close" size={18} color={colors.danger} />
            <T style={{ color: colors.danger, flex: 1 }}>{error}</T>
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button title={tr(t.checkout.pay, { amount: formatMoney(total) })} onPress={pay} loading={busy} disabled={name.trim().length < 2 || d.availability !== 'available'} />
      </View>
    </SafeAreaView>
  );
}

