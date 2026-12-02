import { useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, fileUri } from '@/api/client';
import type { ChatSummary, TourDetails } from '@/api/types';
import { Icon } from '@/components/Icon';
import { destLabel, TourBadge, useToggleFavorite } from '@/components/TourCard';
import { Badge, Button, Card, ErrorView, IconButton, Loading, SectionTitle, T, styles } from '@/components/ui';
import { count, formatDateTime, formatDay, formatMoney, useI18n, type Lang } from '@/i18n';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

/** «3 года», «5 месяцев» — срок на платформе. */
function since(iso: string | null, lang: Lang) {
  if (!iso) return '—';
  const months = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / (30.4 * 86_400_000)));
  if (months >= 12) return count(Math.floor(months / 12), 'years', lang);
  return count(Math.max(1, months), 'months', lang);
}

function responseTime(sec: number | null, lang: Lang) {
  if (sec == null) return '—';
  return count(Math.max(1, Math.round(sec / 60)), 'minutes', lang);
}

export default function TourScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, tr, lang } = useI18n();
  const { requireAuth } = useSession();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [photo, setPhoto] = useState(0);
  const tour = useQuery({ queryKey: ['tour', id], queryFn: () => api.get<TourDetails>(`/tours/${id}`) });
  const fav = useToggleFavorite();
  const openChat = useMutation({
    mutationFn: () => api.post<ChatSummary>('/chats', { operatorId: tour.data!.operator.id, tourId: id }),
    onSuccess: (c) => router.push(`/chat/${c.id}`),
  });

  if (tour.isLoading) return <Loading />;
  if (tour.isError || !tour.data) {
    return (
      <SafeAreaView style={styles.screen}>
        <ErrorView error={tour.error} onRetry={() => tour.refetch()} />
      </SafeAreaView>
    );
  }
  const d = tour.data;
  const isFav = fav.isPending ? fav.variables.on : d.isFavorite;
  const meals = d.mealPlan ? t.meals[d.mealPlan] : '';
  const nights = d.nights ? count(d.nights, 'nights', lang) : '';
  const includedText: Record<string, string> = {
    flight: tr(t.tour.includedItems.flight, { from: d.departureCity?.name ?? '', to: d.destination?.resort ?? d.destination?.country ?? '' }),
    hotel: tr(t.tour.includedItems.hotel, { stars: d.hotelStars ?? '', nights }),
    meals: tr(t.tour.includedItems.meals, { meals }),
    transfer: t.tour.includedItems.transfer,
    insurance: t.tour.includedItems.insurance,
    visa: t.tour.includedItems.visa,
  };
  const included = [...d.included.map((k) => includedText[k]).filter(Boolean), ...(d.includedCustom ? [d.includedCustom] : [])];
  const photos = d.photos.length ? d.photos : [null];

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={{ height: 280, backgroundColor: colors.photo }}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => setPhoto(Math.round(e.nativeEvent.contentOffset.x / width))}
          >
            {photos.map((p, i) =>
              p ? (
                <Image key={i} source={{ uri: fileUri(p) }} style={{ width, height: 280 }} contentFit="cover" accessibilityLabel={d.hotelName ?? ''} />
              ) : (
                <View key={i} style={{ width, height: 280, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="hotel" size={56} color="#9DBBDB" />
                </View>
              ),
            )}
          </ScrollView>
          <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' }}>
            <IconButton filled icon="back" label={t.common.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
            <IconButton
              filled
              icon={isFav ? 'heartFilled' : 'heart'}
              color={isFav ? colors.hot : colors.text}
              label={isFav ? t.favorites.remove : t.favorites.add}
              onPress={() => requireAuth(`/tour/${id}`) && fav.mutate({ id, on: !isFav })}
            />
          </View>
          <View style={{ position: 'absolute', bottom: 12, left: 12 }}>
            <TourBadge tour={d} />
          </View>
          {photos.length > 1 && (
            <View style={{ position: 'absolute', bottom: 14, right: 14, flexDirection: 'row', gap: 5 }}>
              {photos.map((_, i) => (
                <View key={i} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: i === photo ? colors.white : 'rgba(255,255,255,0.5)' }} />
              ))}
            </View>
          )}
        </View>

        <View style={{ padding: 20, gap: 18 }}>
          <View style={{ gap: 6 }}>
            <T size={24} weight="700" style={{ letterSpacing: -0.4 }}>{destLabel(d.destination)}</T>
            {d.hotelName ? <T weight="600">{d.hotelName}</T> : null}
            <T muted size={13} style={{ lineHeight: 19 }}>
              {tr(t.tour.hotelLine, { stars: d.hotelStars ?? '', city: d.departureCity?.name ?? '', until: formatDateTime(d.offerValidUntil, lang) })}
            </T>
          </View>

          {d.availability !== 'available' && <Badge label={t.tour.unavailable[d.availability]} tone="danger" />}

          <Card style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 0, padding: 0 }}>
            {[
              [t.tour.departure, formatDay(d.departureDate, lang)],
              [t.tour.return, formatDay(d.returnDate, lang)],
              [t.tour.duration, nights],
              [t.tour.meals, d.mealPlan ? t.mealsTitle[d.mealPlan] : '—'],
            ].map(([k, v], i) => (
              <View key={k} style={{ width: '50%', padding: 14, gap: 2, borderColor: colors.border, borderRightWidth: i % 2 === 0 ? 1 : 0, borderBottomWidth: i < 2 ? 1 : 0 }}>
                <T muted size={12}>{k}</T>
                <T size={16} weight="600">{v}</T>
              </View>
            ))}
          </Card>

          {included.length > 0 && (
            <View style={{ gap: 10 }}>
              <SectionTitle>{t.tour.included}</SectionTitle>
              {included.map((line) => (
                <View key={line} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                  <Icon name="check" size={20} color={colors.success} />
                  <T style={{ flex: 1, lineHeight: 21 }}>{line}</T>
                </View>
              ))}
            </View>
          )}

          {d.description ? (
            <View style={{ gap: 8 }}>
              <SectionTitle>{t.tour.description}</SectionTitle>
              <T style={{ lineHeight: 22 }}>{d.description}</T>
            </View>
          ) : null}

          <Card>
            <T muted size={12}>{t.common.operator}</T>
            <Pressable accessibilityRole="button" onPress={() => router.push(`/operator/${d.operator.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <T weight="700" style={{ color: colors.primaryDark }}>{d.operator.name.replace(/^[^A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]+/, '').charAt(0)}</T>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="600">{d.operator.name}</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon name="shield" size={16} color={colors.success} />
                  <T size={12} style={{ color: colors.success }}>{d.operator.isNew ? t.common.newSeller : t.common.verified}</T>
                </View>
              </View>
              <Icon name="chevron" size={18} color={colors.muted} />
            </Pressable>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }}>
              {[
                [d.operator.ratingAvg ? `★ ${d.operator.ratingAvg.toFixed(1)}` : '—', t.tour.rating],
                [String(d.operator.toursSold), t.tour.sold],
                [since(d.operator.onPlatformSince, lang), t.tour.onPlatform],
                [responseTime(d.operator.responseTimeMedianSec, lang), t.tour.response],
              ].map(([v, k]) => (
                <View key={k} style={{ width: '50%', gap: 2 }}>
                  <T size={17} weight="700">{v}</T>
                  <T muted size={12}>{k}</T>
                </View>
              ))}
            </View>
            <Button title={t.tour.writeOperator} kind="secondary" icon="chat" loading={openChat.isPending} onPress={() => requireAuth(`/tour/${id}`) && openChat.mutate()} />
          </Card>

          {d.availability !== 'available' && (
            <Button title={t.tour.similar} kind="secondary" onPress={() => router.push(`/similar/${id}`)} />
          )}
        </View>
      </ScrollView>

      <View style={[styles.footer, { flexDirection: 'row', alignItems: 'center', gap: 16, paddingBottom: Math.max(12, insets.bottom) }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>{formatMoney(d.buyerPriceKzt)}</Text>
          <T muted size={12}>{t.common.perPersonFinal}</T>
        </View>
        <Button
          title={t.common.book}
          disabled={d.availability !== 'available'}
          onPress={() => requireAuth(`/checkout/${id}`) && router.push(`/checkout/${id}`)}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}
