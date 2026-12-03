import { prisma } from '../db.js';
import type { Lang } from '../lib/i18n.js';
import { notifyUser } from './notifications.js';
import { getSettings } from './settings.js';
import { destinationLabel } from './tours.js';

/**
 * Уведомления по избранному (ТЗ, раздел 3.11): цена снизилась или осталось мало мест.
 * Вызывается после изменения тура оператором.
 */
export async function notifyFavoritesAboutTour(
  tourId: string,
  previousPrice: number | null,
  previousSeatsLeft: number | null,
  excludeUserId?: string,
) {
  const tour = await prisma.tour.findUnique({
    where: { id: tourId },
    include: { destination: true, favorites: { include: { user: true } } },
  });
  if (!tour || tour.status !== 'on_sale' || tour.favorites.length === 0) return;
  const s = await getSettings();
  const seatsLeft = tour.seatsTotal != null ? tour.seatsTotal - tour.seatsReserved : null;
  const priceDropped = previousPrice != null && tour.buyerPriceKzt != null && tour.buyerPriceKzt < previousPrice;
  const becameLow =
    seatsLeft != null && seatsLeft > 0 && seatsLeft <= s.low_seats_threshold &&
    (previousSeatsLeft == null || previousSeatsLeft > s.low_seats_threshold);

  for (const f of tour.favorites) {
    if (f.userId === excludeUserId) continue;
    const lang = f.user.language as Lang;
    const dest = destinationLabel(tour.destination, lang);
    if (priceDropped) {
      await notifyUser(f.userId, 'favorite_price_drop', { dest, price: tour.buyerPriceKzt!.toLocaleString('ru-RU') }, 'favorites', { tourId });
    } else if (becameLow) {
      await notifyUser(f.userId, 'favorite_low_seats', { dest, seats: seatsLeft! }, 'favorites', { tourId });
    }
  }
}
