import { describe, expect, it } from 'vitest';
import { buyerPrice, orderAmounts } from '../src/lib/money.js';
import { isValidBin, normalizePhone } from '../src/lib/validation.js';
import { decrypt, encrypt, hashPassword, verifyPassword } from '../src/lib/crypto.js';
import { totpCode, verifyTotp, generateTotpSecret } from '../src/lib/totp.js';
import { looksOffPlatform } from '../src/services/chat.js';
import { validBin } from './helpers.js';

describe('деньги', () => {
  it('цена для покупателя = цена оператора + 4% (примеры из прототипа)', () => {
    expect(buyerPrice(400_000, 0.04)).toBe(416_000);
    expect(buyerPrice(280_000, 0.04)).toBe(291_200);
    expect(buyerPrice(350_000, 0.04)).toBe(364_000);
    expect(buyerPrice(123_457, 0.04)).toBe(128_395); // округление до тенге
  });

  it('сумма заказа делится на долю оператора и сбор без потерь', () => {
    const a = orderAmounts(400_000, 416_000, 2);
    expect(a).toEqual({ totalKzt: 832_000, operatorAmountKzt: 800_000, feeAmountKzt: 32_000 });
    expect(a.operatorAmountKzt + a.feeAmountKzt).toBe(a.totalKzt);
  });
});

describe('проверки', () => {
  it('номер телефона приводится к +7XXXXXXXXXX', () => {
    expect(normalizePhone('700 123 45 67')).toBe('+77001234567');
    expect(normalizePhone('+7 (700) 123-45-67')).toBe('+77001234567');
    expect(normalizePhone('87001234567')).toBe('+77001234567');
    expect(() => normalizePhone('123')).toThrow();
    expect(() => normalizePhone('+7 600 123 45 67')).toThrow();
  });

  it('БИН проверяется по контрольной цифре', () => {
    for (let i = 0; i < 20; i++) expect(isValidBin(validBin())).toBe(true);
    const bin = validBin();
    const broken = bin.slice(0, 11) + ((Number(bin[11]) + 1) % 10);
    expect(isValidBin(broken)).toBe(false);
    expect(isValidBin('12345')).toBe(false);
  });
});

describe('шифрование и пароли', () => {
  it('файл после шифрования не читается без ключа и восстанавливается', () => {
    const data = Buffer.from('паспорт N1234567');
    const enc = encrypt(data);
    expect(enc.includes(data)).toBe(false);
    expect(decrypt(enc).toString()).toBe('паспорт N1234567');
  });

  it('пароль сотрудника проверяется, хранится только хеш', () => {
    const h = hashPassword('correct horse battery');
    expect(h).not.toContain('correct');
    expect(verifyPassword('correct horse battery', h)).toBe(true);
    expect(verifyPassword('wrong', h)).toBe(false);
  });

  it('коды двухфакторной проверки совпадают с эталоном RFC 6238', () => {
    // Секрет "12345678901234567890" в base32, время 59 с → код 287082.
    expect(totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe('287082');
    const s = generateTotpSecret();
    expect(verifyTotp(s, totpCode(s))).toBe(true);
    expect(verifyTotp(s, '000000')).toBe(totpCode(s) === '000000');
  });
});

describe('чат', () => {
  it('замечает попытки увести сделку из приложения', () => {
    expect(looksOffPlatform('Напишите мне в ватсап')).toBe(true);
    expect(looksOffPlatform('мой номер +7 701 234 56 78')).toBe(true);
    expect(looksOffPlatform('t.me/sometour')).toBe(true);
    expect(looksOffPlatform('Трансфер входит в стоимость')).toBe(false);
    expect(looksOffPlatform('Вылет 5 декабря в 10:30')).toBe(false);
  });
});
