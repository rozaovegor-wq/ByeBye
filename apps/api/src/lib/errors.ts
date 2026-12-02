import type { Lang } from './i18n.js';

/** Тексты ошибок на трёх языках. Код ошибки — для логики приложения, текст — для показа человеку. */
const messages: Record<string, Record<Lang, string>> = {
  VALIDATION: { ru: 'Проверьте введённые данные', kz: 'Енгізілген деректерді тексеріңіз', en: 'Please check the entered data' },
  UNAUTHORIZED: { ru: 'Нужно войти в приложение', kz: 'Қосымшаға кіру қажет', en: 'Please sign in' },
  FORBIDDEN: { ru: 'Нет доступа', kz: 'Қол жеткізу жоқ', en: 'Access denied' },
  NOT_FOUND: { ru: 'Не найдено', kz: 'Табылмады', en: 'Not found' },
  USER_BLOCKED: { ru: 'Аккаунт заблокирован. Напишите в поддержку', kz: 'Аккаунт бұғатталған. Қолдау қызметіне жазыңыз', en: 'Account is blocked. Please contact support' },
  OTP_RATE_LIMIT: { ru: 'Слишком много запросов кода. Попробуйте позже', kz: 'Код тым көп сұралды. Кейінірек көріңіз', en: 'Too many code requests. Try again later' },
  OTP_RESEND_TOO_EARLY: { ru: 'Новый код можно запросить чуть позже', kz: 'Жаңа кодты сәл кейінірек сұрауға болады', en: 'You can request a new code a bit later' },
  OTP_INVALID: { ru: 'Неверный код', kz: 'Код қате', en: 'Wrong code' },
  OTP_EXPIRED: { ru: 'Код устарел. Запросите новый', kz: 'Кодтың мерзімі өтті. Жаңасын сұраңыз', en: 'The code has expired. Request a new one' },
  OTP_TOO_MANY_ATTEMPTS: { ru: 'Слишком много попыток. Запросите новый код', kz: 'Тым көп әрекет. Жаңа код сұраңыз', en: 'Too many attempts. Request a new code' },
  TERMS_NOT_ACCEPTED: { ru: 'Нужно принять условия использования', kz: 'Пайдалану шарттарын қабылдау қажет', en: 'Please accept the terms of use' },
  PHONE_INVALID: { ru: 'Неверный номер телефона', kz: 'Телефон нөмірі қате', en: 'Invalid phone number' },
  REFRESH_INVALID: { ru: 'Сессия истекла. Войдите снова', kz: 'Сессия аяқталды. Қайта кіріңіз', en: 'Session expired. Please sign in again' },
  HAS_ACTIVE_ORDERS: { ru: 'Есть незавершённые заказы. Удалить аккаунт можно после них', kz: 'Аяқталмаған тапсырыстар бар', en: 'You have active orders. You can delete the account after they are finished' },
  TOUR_UNAVAILABLE: { ru: 'Тур больше недоступен', kz: 'Тур енді қолжетімсіз', en: 'This tour is no longer available' },
  NOT_ENOUGH_SEATS: { ru: 'Недостаточно свободных мест', kz: 'Бос орын жеткіліксіз', en: 'Not enough seats left' },
  PRICE_CHANGED: { ru: 'Цена изменилась. Проверьте новую сумму', kz: 'Баға өзгерді. Жаңа соманы тексеріңіз', en: 'The price has changed. Please check the new total' },
  PAYMENT_METHOD_UNAVAILABLE: { ru: 'Этот способ оплаты недоступен', kz: 'Бұл төлем тәсілі қолжетімсіз', en: 'This payment method is not available' },
  ORDER_WRONG_STATUS: { ru: 'Действие недоступно для заказа в этом статусе', kz: 'Бұл мәртебедегі тапсырыс үшін әрекет қолжетімсіз', en: 'This action is not available for the order in its current status' },
  DEADLINE_PASSED: { ru: 'Время на подтверждение истекло', kz: 'Растау уақыты өтті', en: 'The confirmation time has expired' },
  ORDER_NOT_COMPLETED: { ru: 'Отзыв можно оставить после поездки', kz: 'Пікірді сапардан кейін қалдыруға болады', en: 'You can leave a review after the trip' },
  REVIEW_EXISTS: { ru: 'Отзыв по этому заказу уже есть', kz: 'Бұл тапсырыс бойынша пікір бар', en: 'A review for this order already exists' },
  BIN_INVALID: { ru: 'Неверный БИН', kz: 'БСН қате', en: 'Invalid BIN' },
  BIN_TAKEN: { ru: 'Компания с этим БИН уже зарегистрирована', kz: 'Бұл БСН-мен компания тіркелген', en: 'A company with this BIN is already registered' },
  DOCUMENTS_MISSING: { ru: 'Загрузите все документы', kz: 'Барлық құжаттарды жүктеңіз', en: 'Please upload all documents' },
  OFFER_NOT_ACCEPTED: { ru: 'Нужно принять договор оферты', kz: 'Оферта шартын қабылдау қажет', en: 'Please accept the offer agreement' },
  OPERATOR_NOT_APPROVED: { ru: 'Публиковать туры можно после проверки документов', kz: 'Турларды құжаттар тексерілгеннен кейін жариялауға болады', en: 'You can publish tours after your documents are verified' },
  INSURANCE_EXPIRED: { ru: 'Срок страхового полиса истёк. Загрузите новый', kz: 'Сақтандыру полисінің мерзімі өтті. Жаңасын жүктеңіз', en: 'Your insurance policy has expired. Please upload a new one' },
  TOUR_NOT_EDITABLE: { ru: 'Этот тур нельзя изменить', kz: 'Бұл турды өзгертуге болмайды', en: 'This tour cannot be edited' },
  TOUR_INCOMPLETE: { ru: 'Заполните все поля тура', kz: 'Турдың барлық өрістерін толтырыңыз', en: 'Please fill in all tour fields' },
  FILE_TOO_LARGE: { ru: 'Файл слишком большой', kz: 'Файл тым үлкен', en: 'The file is too large' },
  FILE_TYPE_NOT_ALLOWED: { ru: 'Такой тип файла не поддерживается', kz: 'Файл түрі қолдау көрсетілмейді', en: 'This file type is not supported' },
  CHAT_EMPTY_MESSAGE: { ru: 'Сообщение пустое', kz: 'Хабарлама бос', en: 'The message is empty' },
  PAYMENT_ERROR: { ru: 'Ошибка оплаты. Попробуйте ещё раз', kz: 'Төлем қатесі. Қайталап көріңіз', en: 'Payment error. Please try again' },
  WEBHOOK_SIGNATURE: { ru: 'Неверная подпись', kz: 'Қолтаңба қате', en: 'Invalid signature' },
  ADMIN_LOGIN_FAILED: { ru: 'Неверная почта или пароль', kz: 'Пошта немесе құпия сөз қате', en: 'Wrong email or password' },
  INTERNAL: { ru: 'Что-то пошло не так. Попробуйте позже', kz: 'Бірдеңе дұрыс болмады. Кейінірек көріңіз', en: 'Something went wrong. Please try again later' },
};

export type ErrorCode = keyof typeof messages;

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number = 400,
    public readonly details?: unknown,
  ) {
    super(code);
  }
}

export function errorMessage(code: string, lang: Lang): string {
  return messages[code]?.[lang] ?? messages.INTERNAL[lang];
}

export const notFound = () => new AppError('NOT_FOUND', 404);
export const forbidden = () => new AppError('FORBIDDEN', 403);
