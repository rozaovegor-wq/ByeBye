import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/api/client';
import type { City, Me } from '@/api/types';
import { Button, Chip, Field, Header, T, styles } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { useSearch } from '@/state/search';
import { colors } from '@/theme';

type Step = 'phone' | 'code' | 'name';

/** «700 123 45 67» — как в прототипе. */
function formatPhoneInput(digits: string) {
  const d = digits.slice(0, 10);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 8), d.slice(8, 10)].filter(Boolean).join(' ');
}

export default function Login() {
  const { t, tr } = useI18n();
  const { signIn } = useSession();
  const { setCityId } = useSearch();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [step, setStep] = useState<Step>('phone');
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [cityId, setCity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());

  const cities = useQuery({ queryKey: ['cities'], queryFn: () => api.get<{ items: City[] }>('/cities'), enabled: step === 'name' });

  useEffect(() => {
    if (step !== 'code') return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [step]);

  const phone = `+7${digits}`;
  const left = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? (e.code === 'NETWORK' ? t.common.noConnection : e.message) : t.common.error);
    } finally {
      setBusy(false);
    }
  };

  const requestCode = () =>
    run(async () => {
      const r = await api.post<{ resendAfterSec: number }>('/auth/otp/request', { phone });
      setResendAt(Date.now() + r.resendAfterSec * 1000);
      setNow(Date.now());
      setStep('code');
    });

  const verify = () =>
    run(async () => {
      const r = await api.post<{ accessToken: string; refreshToken: string; isNew: boolean; user: Me }>('/auth/otp/verify', {
        phone,
        code,
        termsAccepted: true,
      });
      await signIn(r);
      if (r.isNew) {
        setStep('name');
        return;
      }
      if (r.user.homeCity) setCityId(r.user.homeCity.id);
      finish();
    });

  const saveName = () =>
    run(async () => {
      await api.patch('/me', { name: name.trim(), ...(cityId ? { homeCityId: cityId } : {}) });
      if (cityId) setCityId(cityId);
      finish();
    });

  const finish = () => {
    if (next) router.replace(next as never);
    else if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header onBack={step === 'code' ? () => setStep('phone') : undefined} />
        <ScrollView contentContainerStyle={{ padding: 24, gap: 20 }} keyboardShouldPersistTaps="handled">
          {step === 'phone' && (
            <>
              <Text style={{ fontSize: 22, fontWeight: '800', color: colors.navy }}>
                Bye<Text style={{ color: colors.primary }}>Bye</Text>
              </Text>
              <T muted>{t.login.tagline}</T>
              <T size={24} weight="700">{t.login.title}</T>
              <T muted style={{ lineHeight: 21 }}>{t.login.sub}</T>
              <View style={{ gap: 6 }}>
                <T size={13} weight="600">{t.login.phone}</T>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={[styles.input, { justifyContent: 'center', paddingHorizontal: 16 }]}>
                    <T size={16}>+7</T>
                  </View>
                  <Field
                    label=""
                    accessibilityLabel={t.login.phone}
                    value={formatPhoneInput(digits)}
                    onChangeText={(v) => setDigits(v.replace(/\D/g, '').slice(0, 10))}
                    keyboardType="phone-pad"
                    placeholder="700 123 45 67"
                    autoFocus
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
              <Button title={t.login.getCode} onPress={requestCode} loading={busy} disabled={digits.length !== 10} />
              <T muted size={12} style={{ lineHeight: 18 }}>
                {t.login.termsPrefix}
                <Text style={{ color: colors.primary }} onPress={() => router.push('/doc/terms')}>{t.login.terms}</Text>
                {t.login.and}
                <Text style={{ color: colors.primary }} onPress={() => router.push('/doc/privacy')}>{t.login.privacy}</Text>
              </T>
            </>
          )}

          {step === 'code' && (
            <>
              <T size={24} weight="700">{t.login.codeTitle}</T>
              <T muted>{tr(t.login.codeSent, { phone: `+7 ${formatPhoneInput(digits)}` })}</T>
              <Field
                label={t.login.code}
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))}
                keyboardType="number-pad"
                placeholder="• • • •"
                autoFocus
                maxLength={4}
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                style={{ fontSize: 24, letterSpacing: 8, textAlign: 'center' }}
              />
              {left > 0 ? (
                <T muted size={13}>{tr(t.login.resendIn, { time: `0:${String(left).padStart(2, '0')}` })}</T>
              ) : (
                <Pressable accessibilityRole="button" onPress={requestCode}>
                  <T size={14} weight="600" style={{ color: colors.primary }}>{t.login.resend}</T>
                </Pressable>
              )}
              <Button title={t.login.confirm} onPress={verify} loading={busy} disabled={code.length !== 4} />
              <Button title={t.login.changePhone} kind="ghost" onPress={() => { setStep('phone'); setCode(''); }} />
            </>
          )}

          {step === 'name' && (
            <>
              <T size={24} weight="700">{t.login.nameTitle}</T>
              <T muted style={{ lineHeight: 21 }}>{t.login.nameSub}</T>
              <Field label={t.login.name} value={name} onChangeText={setName} placeholder={t.login.namePlaceholder} autoFocus maxLength={60} />
              <T size={13} weight="600">{t.login.city}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(cities.data?.items ?? []).slice(0, 8).map((c) => (
                  <Chip key={c.id} label={c.name} active={cityId === c.id} onPress={() => setCity(c.id)} />
                ))}
              </View>
              <Button title={t.login.done} onPress={saveName} loading={busy} disabled={name.trim().length === 0} />
            </>
          )}

          {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
