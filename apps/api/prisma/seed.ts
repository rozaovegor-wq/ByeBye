/**
 * Начальные данные: города вылета и направления. Безопасно запускать повторно.
 * С флагом --demo добавляет демо-оператора и три тура из прототипа (только для разработки).
 *
 * Переводы на казахский нужно проверить носителю языка перед запуском (ТЗ, раздел «Важные условия» плана).
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const cities: [code: string, kz: string, ru: string, en: string, featured: boolean][] = [
  ['ALA', 'Алматы', 'Алматы', 'Almaty', true],
  ['NQZ', 'Астана', 'Астана', 'Astana', true],
  ['CIT', 'Шымкент', 'Шымкент', 'Shymkent', true],
  ['KGF', 'Қарағанды', 'Караганда', 'Karaganda', false],
  ['AKX', 'Ақтөбе', 'Актобе', 'Aktobe', false],
  ['GUW', 'Атырау', 'Атырау', 'Atyrau', false],
  ['SCO', 'Ақтау', 'Актау', 'Aktau', false],
  ['UKK', 'Өскемен', 'Усть-Каменогорск', 'Oskemen', false],
  ['PWQ', 'Павлодар', 'Павлодар', 'Pavlodar', false],
  ['KSN', 'Қостанай', 'Костанай', 'Kostanay', false],
  ['KZO', 'Қызылорда', 'Кызылорда', 'Kyzylorda', false],
  ['DMB', 'Тараз', 'Тараз', 'Taraz', false],
  ['URA', 'Орал', 'Уральск', 'Oral', false],
  ['HSA', 'Түркістан', 'Туркестан', 'Turkistan', false],
  ['PLX', 'Семей', 'Семей', 'Semey', false],
];

type Dest = [code: string, countryKz: string, countryRu: string, countryEn: string, resortKz: string | null, resortRu: string | null, resortEn: string | null];
const destinations: Dest[] = [
  ['TR-AYT', 'Түркия', 'Турция', 'Turkey', 'Анталья', 'Анталья', 'Antalya'],
  ['TR-ALN', 'Түркия', 'Турция', 'Turkey', 'Алания', 'Аланья', 'Alanya'],
  ['TR-KMR', 'Түркия', 'Турция', 'Turkey', 'Кемер', 'Кемер', 'Kemer'],
  ['TR-IST', 'Түркия', 'Турция', 'Turkey', 'Стамбұл', 'Стамбул', 'Istanbul'],
  ['EG-SSH', 'Мысыр', 'Египет', 'Egypt', 'Шарм-эш-Шейх', 'Шарм-эль-Шейх', 'Sharm El Sheikh'],
  ['EG-HRG', 'Мысыр', 'Египет', 'Egypt', 'Хургада', 'Хургада', 'Hurghada'],
  ['AE-DXB', 'БАӘ', 'ОАЭ', 'UAE', 'Дубай', 'Дубай', 'Dubai'],
  ['AE-AUH', 'БАӘ', 'ОАЭ', 'UAE', 'Әбу-Даби', 'Абу-Даби', 'Abu Dhabi'],
  ['TH-HKT', 'Тайланд', 'Таиланд', 'Thailand', 'Пхукет', 'Пхукет', 'Phuket'],
  ['TH-PTY', 'Тайланд', 'Таиланд', 'Thailand', 'Паттайя', 'Паттайя', 'Pattaya'],
  ['VN-NHA', 'Вьетнам', 'Вьетнам', 'Vietnam', 'Нячанг', 'Нячанг', 'Nha Trang'],
  ['VN-PQC', 'Вьетнам', 'Вьетнам', 'Vietnam', 'Фукуок', 'Фукуок', 'Phu Quoc'],
  ['MV', 'Мальдив аралдары', 'Мальдивы', 'Maldives', null, null, null],
  ['LK', 'Шри-Ланка', 'Шри-Ланка', 'Sri Lanka', null, null, null],
  ['ID-DPS', 'Индонезия', 'Индонезия', 'Indonesia', 'Бали', 'Бали', 'Bali'],
  ['CN-SYX', 'Қытай', 'Китай', 'China', 'Хайнань', 'Хайнань', 'Hainan'],
  ['MY', 'Малайзия', 'Малайзия', 'Malaysia', null, null, null],
  ['GE-BUS', 'Грузия', 'Грузия', 'Georgia', 'Батуми', 'Батуми', 'Batumi'],
  ['GE-TBS', 'Грузия', 'Грузия', 'Georgia', 'Тбилиси', 'Тбилиси', 'Tbilisi'],
  ['UZ-SKD', 'Өзбекстан', 'Узбекистан', 'Uzbekistan', 'Самарқанд', 'Самарканд', 'Samarkand'],
  ['KG-IK', 'Қырғызстан', 'Кыргызстан', 'Kyrgyzstan', 'Ыстықкөл', 'Иссык-Куль', 'Issyk-Kul'],
  ['ME', 'Черногория', 'Черногория', 'Montenegro', null, null, null],
];

async function main() {
  for (const [i, [code, nameKz, nameRu, nameEn, isFeatured]] of cities.entries()) {
    await prisma.city.upsert({
      where: { code },
      create: { code, nameKz, nameRu, nameEn, isFeatured, sortOrder: i },
      update: { nameKz, nameRu, nameEn, isFeatured, sortOrder: i },
    });
  }
  for (const [code, countryNameKz, countryNameRu, countryNameEn, resortNameKz, resortNameRu, resortNameEn] of destinations) {
    const searchText = [countryNameKz, countryNameRu, countryNameEn, resortNameKz, resortNameRu, resortNameEn].filter(Boolean).join(' ').toLowerCase();
    const data = { countryNameKz, countryNameRu, countryNameEn, resortNameKz, resortNameRu, resortNameEn, searchText };
    await prisma.destination.upsert({ where: { code }, create: { code, ...data }, update: data });
  }
  console.log(`Города: ${cities.length}, направления: ${destinations.length}`);

  if (process.argv.includes('--demo')) await seedDemo();
}

/** Демо-данные из прототипа: оператор и три горящих тура из Алматы. Не для продакшена. */
async function seedDemo() {
  const almaty = await prisma.city.findUniqueOrThrow({ where: { code: 'ALA' } });
  const day = (n: number) => {
    const d = new Date();
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n));
  };
  const op = await prisma.operator.upsert({
    where: { bin: '000000000000' },
    create: {
      companyName: 'Демо Тур (тестовый оператор)',
      bin: '000000000000',
      status: 'approved',
      approvedAt: new Date(),
      offerAcceptedAt: new Date(),
      insuranceValidUntil: day(365),
      toursSold: 126,
      completedOrders: 120,
      reviewsCount: 0,
    },
    update: { insuranceValidUntil: day(365), status: 'approved' },
  });
  const demoUser = await prisma.user.upsert({
    where: { phone: '+77000000001' },
    create: { phone: '+77000000001', name: 'Демо Оператор', termsAcceptedAt: new Date(), homeCityId: almaty.id },
    update: {},
  });
  await prisma.operatorMember.upsert({
    where: { operatorId_userId: { operatorId: op.id, userId: demoUser.id } },
    create: { operatorId: op.id, userId: demoUser.id, role: 'owner' },
    update: {},
  });

  await prisma.tour.deleteMany({ where: { operatorId: op.id, orders: { none: {} } } });
  const tours = [
    { dest: 'TR-AYT', hotel: 'Demo Resort Antalya', stars: 5, dep: 3, nights: 7, meal: 'all_inclusive', price: 400_000, seats: 5 },
    { dest: 'EG-SSH', hotel: 'Demo Beach Sharm', stars: 4, dep: 6, nights: 7, meal: 'all_inclusive', price: 280_000, seats: 4 },
    { dest: 'AE-DXB', hotel: 'Demo City Hotel Dubai', stars: 4, dep: 8, nights: 5, meal: 'breakfast', price: 350_000, seats: 4 },
  ] as const;
  for (const t of tours) {
    const destination = await prisma.destination.findUniqueOrThrow({ where: { code: t.dest } });
    const buyerPriceKzt = Math.round(t.price * 1.04);
    await prisma.tour.create({
      data: {
        operatorId: op.id,
        status: 'on_sale',
        destinationId: destination.id,
        departureCityId: almaty.id,
        hotelName: t.hotel,
        hotelStars: t.stars,
        departureDate: day(t.dep),
        returnDate: day(t.dep + t.nights),
        nights: t.nights,
        mealPlan: t.meal,
        included: ['flight', 'hotel', 'meals', 'transfer'],
        operatorPriceKzt: t.price,
        feeRate: 0.04,
        buyerPriceKzt,
        seatsTotal: t.seats,
        offerValidUntil: new Date(day(t.dep - 1).getTime() + 13 * 3_600_000),
        publishedAt: new Date(),
        priceHistory: { create: { buyerPriceKzt } },
      },
    });
  }
  console.log('Демо: оператор «Демо Тур» (вход +7 700 000 00 01) и 3 тура из Алматы');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
