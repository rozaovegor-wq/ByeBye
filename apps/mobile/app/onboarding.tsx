import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { api, ApiError, uploadFile } from '@/api/client';
import type { DocumentKind, OperatorAccount } from '@/api/types';
import { DateField } from '@/components/DateField';
import { Icon } from '@/components/Icon';
import { Button, Card, Field, Header, Loading, Note, SectionTitle, T, styles } from '@/components/ui';
import { fill, useI18n } from '@/i18n';
import { useMode } from '@/state/mode';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

const KINDS: DocumentKind[] = ['registration', 'license', 'insurance', 'bank_details'];

/** Регистрация оператора (ТЗ, раздел 5.1): компания, БИН, 4 документа, оферта, отправка на проверку. */
export default function Onboarding() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { signedIn, requireAuth, me } = useSession();
  const { setMode } = useMode();
  const acc = useQuery({
    queryKey: ['op-account'],
    // Пока у пользователя нет компании, запрашивать кабинет незачем.
    enabled: signedIn && !!me?.operator,
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      try {
        return await api.get<OperatorAccount>('/operator');
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) return null; // ещё не начинал регистрацию
        throw e;
      }
    },
  });
  const [company, setCompany] = useState('');
  const [bin, setBin] = useState('');
  const [insuranceDate, setInsuranceDate] = useState('');
  const [offer, setOffer] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!signedIn) requireAuth('/onboarding');
  }, [signedIn, requireAuth]);

  useEffect(() => {
    if (acc.data) {
      setCompany(acc.data.companyName);
      setBin(acc.data.bin);
    }
  }, [acc.data]);

  if (!signedIn || !me || (me.operator && acc.isLoading)) return <Loading />;
  const a = acc.data ?? null;
  const editable = !a || a.status === 'draft' || a.status === 'rejected';
  const docState = (k: DocumentKind) => a?.documents.find((d) => d.kind === k)?.status ?? 'missing';
  const uploadedCount = KINDS.filter((k) => ['uploaded', 'approved'].includes(docState(k))).length;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['op-account'] });
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      setError(e instanceof ApiError ? (e.code === 'NETWORK' ? t.common.noConnection : e.message) : t.common.error);
    } finally {
      setBusy(null);
    }
  };

  const saveCompany = () => run('company', async () => {
    await api.post('/operator/application', { companyName: company.trim(), bin: bin.trim() });
  });

  const upload = (kind: DocumentKind) =>
    run(kind, async () => {
      if (kind === 'insurance' && !/^\d{4}-\d{2}-\d{2}$/.test(insuranceDate)) throw new ApiError(400, 'VALIDATION', t.op.onboarding.validUntil);
      const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
      if (r.canceled) return;
      const f = r.assets[0];
      const up = await uploadFile('operator_document', { uri: f.uri, name: f.name, type: f.mimeType ?? 'application/pdf' });
      await api.put(`/operator/application/documents/${kind}`, { fileId: up.id, ...(kind === 'insurance' ? { validUntil: insuranceDate } : {}) });
    });

  const submit = () => run('submit', async () => {
    await api.post('/operator/application/submit', { offerAccepted: offer });
  });

  if (a && (a.status === 'pending_review' || a.status === 'approved')) {
    return (
      <SafeAreaView style={styles.screen}>
        <Header />
        <View style={{ flex: 1, padding: 24, gap: 14, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={a.status === 'approved' ? 'shield' : 'clock'} size={36} color={colors.primaryDark} />
          </View>
          <T size={22} weight="700" style={{ textAlign: 'center' }}>{a.status === 'approved' ? t.op.status.approved : t.op.onboarding.sentTitle}</T>
          {a.status === 'pending_review' && <T muted style={{ textAlign: 'center', lineHeight: 21 }}>{t.op.onboarding.sentSub}</T>}
          <Button
            title={t.op.onboarding.openCabinet}
            onPress={() => {
              setMode('operator');
              router.replace('/op');
            }}
            style={{ alignSelf: 'stretch', marginTop: 12 }}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <Header title={t.op.onboarding.title} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }} keyboardShouldPersistTaps="handled">
        {a?.status === 'rejected' && (
          <Note tone="warn">{`${t.op.onboarding.rejectedTitle}${a.rejectionReason ? `: ${a.rejectionReason}` : ''}`}</Note>
        )}
        <View style={{ gap: 6 }}>
          <T muted size={13}>{fill(t.op.onboarding.progress, { n: uploadedCount })}</T>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.bgSoft, overflow: 'hidden' }}>
            <View style={{ width: `${uploadedCount * 25}%`, height: 6, backgroundColor: colors.primary }} />
          </View>
        </View>

        <Field label={t.op.onboarding.company} value={company} onChangeText={setCompany} placeholder={t.op.onboarding.companyPlaceholder} editable={editable} />
        <Field label={t.op.onboarding.bin} value={bin} onChangeText={(v) => setBin(v.replace(/\D/g, '').slice(0, 12))} placeholder={t.op.onboarding.binPlaceholder} keyboardType="number-pad" editable={editable} />
        {editable && (
          <Button
            title={t.op.onboarding.saveCompany}
            kind={a ? 'secondary' : 'primary'}
            loading={busy === 'company'}
            disabled={company.trim().length < 2 || bin.length !== 12 || (a?.companyName === company.trim() && a?.bin === bin)}
            onPress={saveCompany}
          />
        )}

        {a && (
          <>
            <SectionTitle>{t.op.onboarding.docs}</SectionTitle>
            {KINDS.map((k) => {
              const state = docState(k);
              const done = state === 'uploaded' || state === 'approved';
              return (
                <Card key={k} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: done ? colors.successSoft : colors.bgSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={done ? 'check' : 'file'} size={20} color={done ? colors.success : colors.muted} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <T weight="600">{t.op.onboarding.doc[k][0]}</T>
                      <T muted size={12}>{state === 'rejected' ? t.op.onboarding.rejected : t.op.onboarding.doc[k][1]}</T>
                    </View>
                    <Button small title={done ? t.op.onboarding.uploaded : t.op.onboarding.upload} kind={done ? 'secondary' : 'primary'} loading={busy === k} onPress={() => upload(k)} />
                  </View>
                  {k === 'insurance' && !done && (
                    <DateField label={t.op.onboarding.validUntil} value={insuranceDate} onChange={setInsuranceDate} minimumDate={new Date()} />
                  )}
                </Card>
              );
            })}

            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: offer }} onPress={() => setOffer(!offer)} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
              <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: offer ? colors.primary : colors.borderStrong, backgroundColor: offer ? colors.primary : colors.white, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
                {offer && <Icon name="check" size={16} color={colors.white} strokeWidth={2.5} />}
              </View>
              <T size={14} style={{ flex: 1, lineHeight: 20 }}>{t.op.onboarding.offer}</T>
            </Pressable>
            <Pressable accessibilityRole="link" onPress={() => router.push('/doc/terms')}>
              <T size={13} style={{ color: colors.primary }}>{t.profile.terms}</T>
            </Pressable>
          </>
        )}
        {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      </ScrollView>
      {a && (
        <View style={styles.footer}>
          <Button title={uploadedCount < 4 ? t.op.onboarding.needAll : t.op.onboarding.submit} disabled={uploadedCount < 4 || !offer} loading={busy === 'submit'} onPress={submit} />
        </View>
      )}
    </SafeAreaView>
  );
}
