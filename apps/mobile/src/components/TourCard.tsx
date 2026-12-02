import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, fileUri } from '@/api/client';
import type { Destination, TourCard as Tour } from '@/api/types';
import { count, formatDateTime, formatDay, formatMoney, useI18n, type Lang } from '@/i18n';
import type { Dict } from '@/i18n/ru';
import { useSession } from '@/state/session';
import { colors, radius } from '@/theme';
import { Icon } from './Icon';
import { Badge, IconButton } from './ui';

export function destLabel(d: Destination | null | undefined) {
  if (!d) return '';
  return d.resort ? `${d.resort}, ${d.country}` : d.country ?? '';
}

/** «Вылет 5 декабря · всё включено · отель 5★» */
export function tourLine(t: Pick<Tour, 'departureDate' | 'mealPlan' | 'hotelStars'>, tt: Dict, lang: Lang, tr: (s: string, p?: Record<string, string | number>) => string) {
  const parts = [tr(tt.card.departure, { date: formatDay(t.departureDate, lang) })];
  if (t.mealPlan) parts.push(tt.meals[t.mealPlan]);
  if (t.hotelStars) parts.push(lang === 'kz' ? `${t.hotelStars}★ ${tt.common.hotel}` : `${tt.common.hotel} ${t.hotelStars}★`);
  return parts.join(' · ');
}

export function operatorLine(op: Tour['operator'], tt: Dict, lang: Lang, tr: (s: string, p?: Record<string, string | number>) => string) {
  if (op.isNew && !op.ratingAvg) return tt.common.newSeller;
  const tours = count(op.toursSold, 'tours', lang);
  return op.ratingAvg
    ? tr(tt.card.operatorLine, { rating: op.ratingAvg.toFixed(1).replace('.', lang === 'en' ? '.' : ','), count: tours })
    : tr(tt.card.noRating, { count: tours });
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => (on ? api.put(`/favorites/${id}`) : api.del(`/favorites/${id}`)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tours'] });
      qc.invalidateQueries({ queryKey: ['tour'] });
      qc.invalidateQueries({ queryKey: ['favorites'] });
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function TourPhoto({ url, height = 148, children }: { url: string | null; height?: number; children?: React.ReactNode }) {
  return (
    <View style={{ height, backgroundColor: colors.photo, position: 'relative', alignItems: 'center', justifyContent: 'center' }}>
      {url ? (
        <Image source={{ uri: fileUri(url) }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" transition={150} />
      ) : (
        <Icon name="hotel" size={40} color="#9DBBDB" />
      )}
      {children}
    </View>
  );
}

export function TourBadge({ tour }: { tour: Pick<Tour, 'lowSeats' | 'seatsLeft' | 'offerValidUntil'> }) {
  const { t, tr, lang } = useI18n();
  if (tour.lowSeats && tour.seatsLeft) return <Badge label={tr(t.card.seatsLeft, { n: count(tour.seatsLeft, 'seats', lang) })} tone="hot" />;
  if (tour.offerValidUntil && Date.parse(tour.offerValidUntil) - Date.now() < 48 * 3_600_000) {
    return <Badge label={tr(t.card.until, { date: formatDateTime(tour.offerValidUntil, lang) })} tone="danger" />;
  }
  return null;
}

export function TourCardView({ tour, footer }: { tour: Tour; footer?: React.ReactNode }) {
  const { t, tr, lang } = useI18n();
  const { requireAuth } = useSession();
  const fav = useToggleFavorite();
  const isFav = fav.isPending ? fav.variables.on : tour.isFavorite;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${destLabel(tour.destination)}, ${formatMoney(tour.buyerPriceKzt)}`}
      onPress={() => router.push(`/tour/${tour.id}`)}
      style={({ pressed }) => ({ opacity: pressed ? 0.92 : 1 })}
    >
      <View style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, overflow: 'hidden' }}>
        <TourPhoto url={tour.photoUrl}>
          <View style={{ position: 'absolute', top: 12, left: 12 }}>
            <TourBadge tour={tour} />
          </View>
          <View style={{ position: 'absolute', top: 8, right: 8 }}>
            <IconButton
              filled
              icon={isFav ? 'heartFilled' : 'heart'}
              color={isFav ? colors.hot : colors.text}
              label={isFav ? t.favorites.remove : t.favorites.add}
              onPress={() => requireAuth() && fav.mutate({ id: tour.id, on: !isFav })}
            />
          </View>
        </TourPhoto>
        <View style={{ padding: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
            <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text, flex: 1 }} numberOfLines={1}>
              {destLabel(tour.destination)}
            </Text>
            {tour.nights ? <Text style={{ fontSize: 13, color: colors.muted }}>{count(tour.nights, 'nights', lang)}</Text> : null}
          </View>
          <Text style={{ fontSize: 13, color: colors.muted }}>{tourLine(tour, t, lang, tr)}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, paddingTop: 4 }}>
            <View>
              <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text, letterSpacing: -0.2 }}>{formatMoney(tour.buyerPriceKzt)}</Text>
              <Text style={{ fontSize: 12, color: colors.muted }}>{t.common.perPerson}</Text>
            </View>
            <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'right', flexShrink: 1 }} numberOfLines={2}>
              {operatorLine(tour.operator, t, lang, tr)}
            </Text>
          </View>
          {footer}
        </View>
      </View>
    </Pressable>
  );
}
