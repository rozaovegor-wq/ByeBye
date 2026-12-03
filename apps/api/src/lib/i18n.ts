export type Lang = 'kz' | 'ru' | 'en';

export function parseLang(header: string | undefined): Lang {
  const v = (header ?? '').toLowerCase();
  if (v.startsWith('kz') || v.startsWith('kk')) return 'kz';
  if (v.startsWith('en')) return 'en';
  return 'ru';
}

/** Выбирает перевод из полей вида nameKz / nameRu / nameEn. */
export function pick<T extends Record<string, unknown>>(row: T, base: string, lang: Lang): string | null {
  const suffix = lang === 'kz' ? 'Kz' : lang === 'en' ? 'En' : 'Ru';
  const v = row[`${base}${suffix}`] ?? row[`${base}Ru`];
  return (v as string | null) ?? null;
}

/** Тексты системных сообщений в чате. */
export const systemMessages: Record<string, Record<Lang, string>> = {
  order_paid: {
    ru: 'Покупатель оплатил бронь №{number}. Деньги удержаны до подтверждения оператором.',
    kz: 'Сатып алушы №{number} броньды төледі. Ақша оператор растағанша ұсталады.',
    en: 'The traveller paid for booking No. {number}. The money is held until the operator confirms.',
  },
  order_confirmed: {
    ru: 'Бронь подтверждена оператором',
    kz: 'Бронь оператормен расталды',
    en: 'Booking confirmed by the operator',
  },
  passport_request_hint: {
    ru: 'Оператор запросит данные паспортов туристов в этом чате. Не отправляйте их в других мессенджерах.',
    kz: 'Оператор туристердің паспорт деректерін осы чатта сұрайды. Оларды басқа мессенджерлерге жібермеңіз.',
    en: 'The operator will ask for the travellers’ passport details in this chat. Do not send them via other messengers.',
  },
  order_rejected: {
    ru: 'Оператор не может подтвердить бронь. Деньги вернутся на карту автоматически.',
    kz: 'Оператор броньды раста алмайды. Ақша картаға автоматты түрде қайтарылады.',
    en: 'The operator cannot confirm the booking. The money will be returned automatically.',
  },
  order_expired: {
    ru: 'Оператор не подтвердил бронь вовремя. Деньги вернутся на карту автоматически.',
    kz: 'Оператор броньды уақытында растамады. Ақша картаға автоматты түрде қайтарылады.',
    en: 'The operator did not confirm in time. The money will be returned automatically.',
  },
  order_cancelled_by_operator: {
    ru: 'Оператор отменил подтверждённую бронь. Поддержка уже занимается возвратом.',
    kz: 'Оператор расталған броньды болдырмады. Қолдау қызметі ақшаны қайтарумен айналысуда.',
    en: 'The operator cancelled the confirmed booking. Support is already handling the refund.',
  },
  order_cancelled_by_buyer: {
    ru: 'Покупатель отменил бронь №{number} до подтверждения. Деньги разблокированы.',
    kz: 'Сатып алушы №{number} броньды растауға дейін болдырмады. Ақша босатылды.',
    en: 'The traveller cancelled booking No. {number} before confirmation. The money has been released.',
  },
  off_platform_warning: {
    ru: 'Договаривайтесь только в этом чате: так сделка остаётся под защитой платформы.',
    kz: 'Тек осы чатта келісіңіз: осылайша мәміле платформаның қорғауында болады.',
    en: 'Keep all arrangements in this chat so the deal stays protected by the platform.',
  },
};

export function renderSystemMessage(event: string, params: Record<string, unknown> | null, lang: Lang): string {
  let text = systemMessages[event]?.[lang] ?? event;
  for (const [k, v] of Object.entries(params ?? {})) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}
