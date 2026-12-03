import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { api, ApiError, uploadFile } from '@/api/client';
import type { Review } from '@/api/types';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { useOperatorAccount } from '@/components/OperatorGate';
import { destLabel } from '@/components/TourCard';
import { Badge, Button, Card, Chip, Field, ErrorView, Loading, Note, Row, SectionTitle, T, styles } from '@/components/ui';
import { count, fill, formatDay, LANGS, useI18n } from '@/i18n';
import { useMode } from '@/state/mode';
import { useSession } from '@/state/session';
import { colors } from '@/theme';

/** Профиль оператора (ТЗ, раздел 5.6): статистика, документы и полис, отзывы, переключение режимов. */
export default function OpProfile() {
  const { t, lang, setLang } = useI18n();
  const { signOut } = useSession();
  const { setMode } = useMode();
  const qc = useQueryClient();
  const acc = useOperatorAccount();
  const reviews = useQuery({
    queryKey: ['op-reviews', acc.data?.id],
    enabled: acc.data?.status === 'approved',
    queryFn: () => api.get<{ items: Review[] }>(`/operators/${acc.data!.id}/reviews?limit=10`),
  });
  const [policyDate, setPolicyDate] = useState('');
  const [uploading, setUploading] = useState(false);

  if (acc.isLoading) return <Loading />;
  if (!acc.data) return <ErrorView error={acc.error} onRetry={() => acc.refetch()} />;
  const a = acc.data;
  const insurance = a.documents.find((d) => d.kind === 'insurance');
  const showPolicyUpload = a.warnings.length > 0 || insurance?.status === 'rejected';

  const uploadPolicy = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(policyDate)) {
      Alert.alert('', t.op.onboarding.validUntil);
      return;
    }
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (r.canceled) return;
    setUploading(true);
    try {
      const f = r.assets[0];
      const up = await uploadFile('operator_document', { uri: f.uri, name: f.name, type: f.mimeType ?? 'application/pdf' });
      await api.put('/operator/application/documents/insurance', { fileId: up.id, validUntil: policyDate });
      qc.invalidateQueries({ queryKey: ['op-account'] });
    } catch (e) {
      Alert.alert('', e instanceof ApiError ? e.message : t.common.error);
    } finally {
      setUploading(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar name={a.companyName} />
          <View style={{ flex: 1, gap: 4 }}>
            <T size={20} weight="700">{a.companyName}</T>
            {a.status === 'approved' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name="shield" size={16} color={colors.success} />
                <T size={13} style={{ color: colors.success }}>{t.op.profile.verified}</T>
              </View>
            ) : (
              <Badge label={t.op.status[a.status]} tone="warn" />
            )}
          </View>
        </View>

        {a.status === 'approved' && (
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
              {[
                [a.stats.ratingAvg ? `★ ${a.stats.ratingAvg.toFixed(1)}` : '—', t.op.profile.ratingSub],
                [String(a.stats.toursSold), t.op.profile.sold],
                [`${Math.round(a.stats.cancelRate * 100)}%`, t.op.profile.cancelRate],
                [String(a.stats.reviewsCount), t.op.profile.reviews],
              ].map(([v, k]) => (
                <View key={k} style={{ width: '50%', gap: 2, paddingRight: 8 }}>
                  <T size={18} weight="700">{v}</T>
                  <T muted size={12}>{k}</T>
                </View>
              ))}
            </View>
            {a.stats.responseTimeMedianSec != null && (
              <T muted size={13}>{fill(t.op.profile.response, { time: count(Math.max(1, Math.round(a.stats.responseTimeMedianSec / 60)), 'minutes', lang) })}</T>
            )}
          </Card>
        )}

        <Card style={{ gap: 12 }}>
          <SectionTitle>{t.op.profile.documents}</SectionTitle>
          {a.documents.map((d) => (
            <View key={d.kind} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="500">{t.op.onboarding.doc[d.kind][0]}</T>
                {d.kind === 'insurance' && d.validUntil ? <T muted size={12}>{fill(t.op.profile.validUntil, { date: formatDay(d.validUntil, lang) })}</T> : null}
              </View>
              <Badge label={t.op.profile.docStatus[d.status]} tone={d.status === 'approved' ? 'success' : d.status === 'uploaded' ? 'info' : 'danger'} />
            </View>
          ))}
          {a.warnings.includes('insurance_expiring') && a.insuranceValidUntil && (
            <Note tone="warn">{fill(t.op.profile.insuranceExpiring, { date: formatDay(a.insuranceValidUntil, lang) })}</Note>
          )}
          {a.warnings.includes('insurance_expired') && <Note tone="warn">{t.op.profile.insuranceExpired}</Note>}
          {showPolicyUpload && (
            <View style={{ gap: 8 }}>
              <Field label={t.op.onboarding.validUntil} value={policyDate} onChangeText={setPolicyDate} placeholder={t.op.form.datePlaceholder} keyboardType="numbers-and-punctuation" />
              <Button title={t.op.profile.uploadPolicy} kind="secondary" loading={uploading} onPress={uploadPolicy} />
            </View>
          )}
          {a.status !== 'approved' && <Button title={t.op.onboarding.title} onPress={() => router.push('/onboarding')} />}
        </Card>

        {a.status === 'approved' && (
          <View style={{ gap: 10 }}>
            <SectionTitle>{t.op.profile.reviews}</SectionTitle>
            {(reviews.data?.items ?? []).map((r) => (
              <Card key={r.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T weight="600">{r.authorName}</T>
                  <T weight="600">★ {r.rating}</T>
                </View>
                {r.text ? <T style={{ lineHeight: 21 }}>{r.text}</T> : null}
                <T muted size={12}>{destLabel(r.destination)}</T>
              </Card>
            ))}
            {reviews.data && reviews.data.items.length === 0 && <T muted>{t.tour.noReviews}</T>}
          </View>
        )}

        <Card>
          <SectionTitle>{t.profile.language}</SectionTitle>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {LANGS.map((l) => (
              <Chip key={l.code} label={l.label} active={lang === l.code} onPress={() => setLang(l.code)} />
            ))}
          </View>
        </Card>

        <Card style={{ paddingVertical: 4, gap: 0 }}>
          <Row
            title={t.op.switchToBuyer}
            onPress={() => {
              setMode('buyer');
              router.replace('/(tabs)');
            }}
          />
          <Row title={t.profile.writeSupport} onPress={() => router.push('/chat/support')} />
          <Row title={t.profile.terms} onPress={() => router.push('/doc/terms')} />
          <Row
            title={t.profile.logout}
            onPress={async () => {
              setMode('buyer');
              await signOut();
              router.replace('/(tabs)');
            }}
          />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
