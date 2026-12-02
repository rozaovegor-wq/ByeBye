import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { consoleSms } from '../src/providers/messaging.js';
import { api, loginUser, uniquePhone } from './helpers.js';

describe('вход по SMS', () => {
  it('новый пользователь входит, указывает имя и город', async () => {
    const phone = uniquePhone();
    const r1 = await api('POST', '/api/v1/auth/otp/request', { body: { phone: phone.slice(2) } });
    expect(r1.status).toBe(200);
    expect(r1.body.resendAfterSec).toBe(45);
    const code = consoleSms.sent.at(-1)!.text.match(/\d{4}/)![0];

    const wrong = await api('POST', '/api/v1/auth/otp/verify', { body: { phone, code: code === '0000' ? '1111' : '0000', termsAccepted: true } });
    expect(wrong.body.error.code).toBe('OTP_INVALID');

    const ok = await api('POST', '/api/v1/auth/otp/verify', { body: { phone, code, termsAccepted: true } });
    expect(ok.status).toBe(200);
    expect(ok.body.isNew).toBe(true);

    // Код одноразовый.
    const again = await api('POST', '/api/v1/auth/otp/verify', { body: { phone, code, termsAccepted: true } });
    expect(again.status).toBe(400);

    const me = await api('PATCH', '/api/v1/me', { token: ok.body.accessToken, body: { name: 'Мадина' } });
    expect(me.body.name).toBe('Мадина');
  });

  it('без согласия с условиями новый аккаунт не создаётся', async () => {
    const phone = uniquePhone();
    await api('POST', '/api/v1/auth/otp/request', { body: { phone } });
    const code = consoleSms.sent.at(-1)!.text.match(/\d{4}/)![0];
    const r = await api('POST', '/api/v1/auth/otp/verify', { body: { phone, code } });
    expect(r.body.error.code).toBe('TERMS_NOT_ACCEPTED');
  });

  it('повторный код — не раньше чем через 45 секунд; после 5 ошибок код блокируется', async () => {
    const phone = uniquePhone();
    await api('POST', '/api/v1/auth/otp/request', { body: { phone } });
    const early = await api('POST', '/api/v1/auth/otp/request', { body: { phone } });
    expect(early.status).toBe(429);
    expect(early.body.error.code).toBe('OTP_RESEND_TOO_EARLY');

    const real = consoleSms.sent.at(-1)!.text.match(/\d{4}/)![0];
    const bad = real === '9999' ? '8888' : '9999';
    for (let i = 0; i < 5; i++) await api('POST', '/api/v1/auth/otp/verify', { body: { phone, code: bad, termsAccepted: true } });
    const blocked = await api('POST', '/api/v1/auth/otp/verify', { body: { phone, code: real, termsAccepted: true } });
    expect(blocked.body.error.code).toBe('OTP_TOO_MANY_ATTEMPTS');
  });

  it('сообщения об ошибках — на языке приложения', async () => {
    const r = await api('POST', '/api/v1/auth/otp/request', { body: { phone: '1' }, lang: 'kz' });
    expect(r.body.error.message).toBe('Телефон нөмірі қате');
    const e = await api('POST', '/api/v1/auth/otp/request', { body: { phone: '1' }, lang: 'en' });
    expect(e.body.error.message).toBe('Invalid phone number');
  });

  it('refresh-токен меняется при каждом обновлении, старый больше не работает', async () => {
    const u = await loginUser();
    const r1 = await api('POST', '/api/v1/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(r1.status).toBe(200);
    const r2 = await api('POST', '/api/v1/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(r2.status).toBe(401);
    const me = await api('GET', '/api/v1/me', { token: r1.body.accessToken });
    expect(me.body.id).toBe(u.userId);
  });

  it('удаление аккаунта обезличивает данные', async () => {
    const u = await loginUser();
    const r = await api('DELETE', '/api/v1/me', { token: u.token });
    expect(r.status).toBe(200);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.userId } });
    expect(row.phone).toBeNull();
    expect(row.name).toBeNull();
    expect(row.status).toBe('deleted');
    expect((await api('GET', '/api/v1/me', { token: u.token })).status).toBe(401);
  });
});
