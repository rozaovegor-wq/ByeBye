-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "redirectUrl" TEXT;

-- Места: занято не больше, чем есть, и не меньше нуля (защита от продажи лишнего места).
ALTER TABLE "Tour" ADD CONSTRAINT "tour_seats_check"
  CHECK ("seatsReserved" >= 0 AND ("seatsTotal" IS NULL OR "seatsReserved" <= "seatsTotal"));
-- Звёзды и рейтинг в допустимых пределах.
ALTER TABLE "Tour" ADD CONSTRAINT "tour_stars_check" CHECK ("hotelStars" IS NULL OR "hotelStars" BETWEEN 1 AND 5);
ALTER TABLE "Review" ADD CONSTRAINT "review_rating_check" CHECK ("rating" BETWEEN 1 AND 5);
-- Деньги заказа сходятся: сумма = выплата оператору + сбор платформы.
ALTER TABLE "Order" ADD CONSTRAINT "order_amounts_check" CHECK ("totalKzt" = "operatorAmountKzt" + "feeAmountKzt" AND "feeAmountKzt" >= 0);
-- Один чат поддержки на пользователя (у таких чатов нет оператора, обычный уникальный индекс их не ловит).
CREATE UNIQUE INDEX "chat_support_unique" ON "Chat" ("buyerId") WHERE "kind" = 'support';
