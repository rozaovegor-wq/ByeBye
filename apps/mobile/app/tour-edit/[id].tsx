import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { api, ApiError, fileUri, uploadFile } from '@/api/client';
import type { City, DestinationOption, MealPlan, OperatorTour } from '@/api/types';
import { Icon } from '@/components/Icon';
import { destLabel } from '@/components/TourCard';
import { Button, Card, Chip, ErrorView, Field, Header, Loading, Note, SectionTitle, T, styles } from '@/components/ui';
import { fill, formatMoney, useI18n } from '@/i18n';
import { colors } from '@/theme';

const MEALS: MealPlan[] = ['none', 'breakfast', 'half_board', 'all_inclusive'];
const INCLUDED = ['flight', 'hotel', 'meals', 'transfer', 'insurance', 'visa'] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Срок предложения вводится по времени Казахстана (UTC+5) и хранится в UTC. */
function toIsoKz(date: string, time: string) {
  return new Date(`${date}T${time}:00+05:00`).toISOString();
}
function fromIsoKz(iso: string | null) {
  if (!iso) return { date: '', time: '18:00' };
  const d = new Date(Date.parse(iso) + 5 * 3_600_000).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
}

interface Form {
  photos: { fileId: string; url: string }[];
  destination: DestinationOption | null;
  departureCityId: string | null;
  hotelName: string;
  hotelStars: number | null;
  departureDate: string;
  returnDate: string;
  mealPlan: MealPlan | null;
  included: string[];
  includedCustom: string;
  description: string;
  price: string;
  seats: string;
  validDate: string;
  validTime: string;
}

const empty: Form = {
  photos: [],
  destination: null,
  departureCityId: null,
  hotelName: '',
  hotelStars: null,
  departureDate: '',
  returnDate: '',
  mealPlan: null,
  included: ['flight', 'hotel', 'meals', 'transfer'],
  includedCustom: '',
  description: '',
  price: '',
  seats: '',
  validDate: '',
  validTime: '18:00',
};

/** Новый тур и изменение тура (ТЗ, раздел 5.3). /tour-edit/new — новый. */
export default function TourEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { t } = useI18n();
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(empty);
  const [tourId, setTourId] = useState<string | null>(isNew ? null : id);
  const [destQuery, setDestQuery] = useState('');
  const [busy, setBusy] = useState<'photo' | 'draft' | 'publish' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));

  const tour = useQuery({ queryKey: ['op-tour', id], enabled: !isNew, queryFn: () => api.get<OperatorTour>(`/operator/tours/${id}`) });
  const cities = useQuery({ queryKey: ['cities'], queryFn: () => api.get<{ items: City[] }>('/cities') });
  const config = useQuery({ queryKey: ['config'], queryFn: () => api.get<{ feeRate: number }>('/config') });
  const dests = useQuery({
    queryKey: ['destinations', destQuery],
    enabled: destQuery.trim().length >= 2,
    queryFn: () => api.get<{ items: DestinationOption[] }>(`/destinations?q=${encodeURIComponent(destQuery.trim())}`),
  });

  useEffect(() => {
    const d = tour.data;
    if (!d) return;
    const v = fromIsoKz(d.offerValidUntil);
    setF({
      photos: d.photos,
      destination: d.destinationId ? { id: d.destinationId, country: d.destination?.country ?? null, resort: d.destination?.resort ?? null } : null,
      departureCityId: d.departureCityId,
      hotelName: d.hotelName ?? '',
      hotelStars: d.hotelStars,
      departureDate: d.departureDate ?? '',
      returnDate: d.returnDate ?? '',
      mealPlan: d.mealPlan,
      included: d.included,
      includedCustom: d.includedCustom ?? '',
      description: d.description ?? '',
      price: d.operatorPriceKzt ? String(d.operatorPriceKzt) : '',
      seats: d.seatsTotal ? String(d.seatsTotal) : '',
      validDate: v.date,
      validTime: v.time,
    });
  }, [tour.data]);

  useEffect(() => {
    if (isNew && !f.departureCityId && cities.data) set({ departureCityId: cities.data.items[0]?.id ?? null });
  }, [isNew, cities.data, f.departureCityId]);

  const status = tour.data?.status ?? 'draft';
  const live = status === 'on_sale' || status === 'sold_out';
  const priceNum = parseInt(f.price.replace(/\D/g, ''), 10) || 0;
  const feeRate = config.data?.feeRate ?? 0.04;
  const buyerPrice = useMemo(() => Math.round((priceNum * Math.round((1 + feeRate) * 10_000)) / 10_000), [priceNum, feeRate]);

  const labels: Record<string, string> = {
    destinationId: t.op.form.destination,
    departureCityId: t.op.form.departureCity,
    hotelName: t.op.form.hotelName,
    hotelStars: t.op.form.stars,
    departureDate: t.op.form.departureDate,
    returnDate: t.op.form.returnDate,
    mealPlan: t.op.form.meals,
    operatorPriceKzt: t.op.form.price,
    seatsTotal: t.op.form.seats,
    offerValidUntil: t.op.form.validUntilDate,
    photos: t.op.form.photos,
  };

  const body = () => ({
    destinationId: f.destination?.id ?? null,
    departureCityId: f.departureCityId,
    hotelName: f.hotelName.trim() || null,
    hotelStars: f.hotelStars,
    departureDate: DATE_RE.test(f.departureDate) ? f.departureDate : null,
    returnDate: DATE_RE.test(f.returnDate) ? f.returnDate : null,
    mealPlan: f.mealPlan,
    included: f.included,
    includedCustom: f.includedCustom.trim() || null,
    description: f.description.trim() || null,
    operatorPriceKzt: priceNum >= 1000 ? priceNum : null,
    seatsTotal: parseInt(f.seats, 10) || null,
    offerValidUntil: DATE_RE.test(f.validDate) && TIME_RE.test(f.validTime) ? toIsoKz(f.validDate, f.validTime) : null,
    photoFileIds: f.photos.map((p) => p.fileId),
  });

  /** Для тура в продаже отправляем только изменённые поля: цена, места и срок меняются без модерации. */
  const changedBody = () => {
    const b = body();
    if (!live || !tour.data) return b;
    const d = tour.data;
    const orig: Record<string, unknown> = {
      destinationId: d.destinationId, departureCityId: d.departureCityId, hotelName: d.hotelName, hotelStars: d.hotelStars,
      departureDate: d.departureDate, returnDate: d.returnDate, mealPlan: d.mealPlan, included: d.included,
      includedCustom: d.includedCustom, description: d.description, operatorPriceKzt: d.operatorPriceKzt, seatsTotal: d.seatsTotal,
      offerValidUntil: d.offerValidUntil, photoFileIds: d.photos.map((p) => p.fileId),
    };
    return Object.fromEntries(Object.entries(b).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(orig[k])));
  };

  const save = async (publish: boolean) => {
    setBusy(publish ? 'publish' : 'draft');
    setError(null);
    try {
      let currentId = tourId;
      if (!currentId) {
        const created = await api.post<OperatorTour>('/operator/tours', body());
        currentId = created.id;
        setTourId(created.id);
      } else {
        await api.patch(`/operator/tours/${currentId}`, changedBody());
      }
      if (publish && (status === 'draft' || status === 'changes_requested')) {
        await api.post(`/operator/tours/${currentId}/submit`);
        Alert.alert('', t.op.form.sentToModeration);
      }
      qc.invalidateQueries({ queryKey: ['op-tours'] });
      qc.invalidateQueries({ queryKey: ['op-tour', currentId] });
      router.back();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'TOUR_INCOMPLETE') {
        const missing: string[] = e.details?.missing ?? [];
        setError(fill(t.op.form.missing, { fields: missing.map((m) => labels[m] ?? m).join(', ') }));
      } else if (e instanceof ApiError && e.code === 'VALIDATION' && e.details?.fields) {
        setError(`${e.message}: ${(e.details.fields as string[]).map((m) => labels[m] ?? m).join(', ')}`);
      } else setError(e instanceof ApiError ? (e.code === 'NETWORK' ? t.common.noConnection : e.message) : t.common.error);
    } finally {
      setBusy(null);
    }
  };

  const addPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsMultipleSelection: true, selectionLimit: 10 - f.photos.length });
    if (r.canceled) return;
    setBusy('photo');
    setError(null);
    try {
      const added: { fileId: string; url: string }[] = [];
      for (const a of r.assets) {
        const up = await uploadFile('tour_photo', { uri: a.uri, name: a.fileName ?? 'photo.jpg', type: a.mimeType ?? 'image/jpeg' });
        added.push({ fileId: up.id, url: up.url });
      }
      setF((x) => ({ ...x, photos: [...x.photos, ...added].slice(0, 10) }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.common.error);
    } finally {
      setBusy(null);
    }
  };

  if (!isNew && tour.isLoading) return <Loading />;
  if (!isNew && !tour.data) return <ErrorView error={tour.error} onRetry={() => tour.refetch()} />;

  return (
    <SafeAreaView style={styles.screen}>
      <Header title={isNew ? t.op.form.titleNew : t.op.form.titleEdit} />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }} keyboardShouldPersistTaps="handled">
        {status === 'changes_requested' && tour.data?.moderationComment ? (
          <Note tone="warn">{`${t.op.form.changesRequested}: ${tour.data.moderationComment}`}</Note>
        ) : null}
        {live && <Note>{t.op.form.moderationWarning}</Note>}

        <View style={{ gap: 8 }}>
          <SectionTitle>{t.op.form.photos}</SectionTitle>
          <T muted size={12}>{t.op.form.photosHint}</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {f.photos.map((p, i) => (
              <View key={p.fileId}>
                <Image source={{ uri: fileUri(p.url) }} style={{ width: 120, height: 90, borderRadius: 12, backgroundColor: colors.photo }} contentFit="cover" />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t.common.close}
                  onPress={() => set({ photos: f.photos.filter((x) => x.fileId !== p.fileId) })}
                  style={{ position: 'absolute', top: 4, right: 4, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Icon name="close" size={16} color={colors.white} />
                </Pressable>
                {i > 0 && (
                  <Pressable accessibilityRole="button" onPress={() => set({ photos: [p, ...f.photos.filter((x) => x.fileId !== p.fileId)] })} style={{ position: 'absolute', bottom: 4, left: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.9)' }}>
                    <T size={11} weight="600">1</T>
                  </Pressable>
                )}
              </View>
            ))}
            {f.photos.length < 10 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.op.form.addPhoto}
                onPress={addPhoto}
                style={{ width: 120, height: 90, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.dashed, alignItems: 'center', justifyContent: 'center', gap: 4 }}
              >
                {busy === 'photo' ? <Loading /> : <><Icon name="plus" color={colors.muted} /><T muted size={12}>{t.op.form.addPhoto}</T></>}
              </Pressable>
            )}
          </ScrollView>
        </View>

        <View style={{ gap: 8 }}>
          <SectionTitle>{t.op.form.destination}</SectionTitle>
          {f.destination ? (
            <Chip label={`${destLabel(f.destination)}  ✕`} active onPress={() => set({ destination: null })} />
          ) : (
            <>
              <TextInput
                accessibilityLabel={t.op.form.destination}
                value={destQuery}
                onChangeText={setDestQuery}
                placeholder={t.op.form.destinationPlaceholder}
                placeholderTextColor="#8A99A8"
                style={styles.input}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(dests.data?.items ?? []).map((d) => (
                  <Chip key={d.id} label={destLabel(d)} onPress={() => { set({ destination: d }); setDestQuery(''); }} />
                ))}
              </View>
            </>
          )}
        </View>

        <View style={{ gap: 8 }}>
          <SectionTitle>{t.op.form.departureCity}</SectionTitle>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {(cities.data?.items ?? []).map((c) => (
              <Chip key={c.id} label={c.name} active={f.departureCityId === c.id} onPress={() => set({ departureCityId: c.id })} />
            ))}
          </ScrollView>
        </View>

        <Field label={t.op.form.hotelName} value={f.hotelName} onChangeText={(hotelName) => set({ hotelName })} maxLength={200} />

        <View style={{ gap: 8 }}>
          <SectionTitle>{t.op.form.stars}</SectionTitle>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[1, 2, 3, 4, 5].map((s) => (
              <Chip key={s} label={`${s}★`} active={f.hotelStars === s} onPress={() => set({ hotelStars: s })} />
            ))}
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Field label={t.op.form.departureDate} value={f.departureDate} onChangeText={(departureDate) => set({ departureDate })} placeholder={t.op.form.datePlaceholder} keyboardType="numbers-and-punctuation" maxLength={10} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t.op.form.returnDate} value={f.returnDate} onChangeText={(returnDate) => set({ returnDate })} placeholder={t.op.form.datePlaceholder} keyboardType="numbers-and-punctuation" maxLength={10} />
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <SectionTitle>{t.op.form.meals}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {MEALS.map((m) => (
              <Chip key={m} label={t.mealsTitle[m]} active={f.mealPlan === m} onPress={() => set({ mealPlan: m })} />
            ))}
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <SectionTitle>{t.op.form.included}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {INCLUDED.map((k) => (
              <Chip
                key={k}
                label={t.op.form.includedItems[k]}
                active={f.included.includes(k)}
                onPress={() => set({ included: f.included.includes(k) ? f.included.filter((x) => x !== k) : [...f.included, k] })}
              />
            ))}
          </View>
          <Field label={t.op.form.includedCustom} value={f.includedCustom} onChangeText={(includedCustom) => set({ includedCustom })} maxLength={200} />
        </View>

        <View style={{ gap: 6 }}>
          <T size={13} weight="600">{t.op.form.description}</T>
          <TextInput
            accessibilityLabel={t.op.form.description}
            value={f.description}
            onChangeText={(description) => set({ description })}
            multiline
            maxLength={2000}
            style={[styles.input, { minHeight: 100, paddingTop: 12, textAlignVertical: 'top' }]}
          />
        </View>

        <Card>
          <Field label={t.op.form.price} value={f.price} onChangeText={(v) => set({ price: v.replace(/\D/g, '').slice(0, 9) })} keyboardType="number-pad" placeholder="400000" />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T muted>{t.op.form.buyerSees}</T>
            <T size={20} weight="700">{formatMoney(buyerPrice)}</T>
          </View>
          <T muted size={12} style={{ lineHeight: 18 }}>{t.op.form.feeNote}</T>
        </Card>

        <Field label={t.op.form.seats} value={f.seats} onChangeText={(v) => set({ seats: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" placeholder="5" />

        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 3 }}>
              <Field label={t.op.form.validUntilDate} value={f.validDate} onChangeText={(validDate) => set({ validDate })} placeholder={t.op.form.datePlaceholder} keyboardType="numbers-and-punctuation" maxLength={10} />
            </View>
            <View style={{ flex: 2 }}>
              <Field label={t.op.form.validUntilTime} value={f.validTime} onChangeText={(validTime) => set({ validTime })} placeholder="18:00" keyboardType="numbers-and-punctuation" maxLength={5} />
            </View>
          </View>
          <T muted size={12}>{t.op.form.validHint}</T>
        </View>

        {error ? <T style={{ color: colors.danger }}>{error}</T> : null}
      </ScrollView>
      <View style={styles.footer}>
        {live ? (
          <Button title={t.op.form.save} loading={busy === 'draft'} onPress={() => save(false)} />
        ) : (
          <>
            <Button title={t.op.form.publish} loading={busy === 'publish'} disabled={!!busy} onPress={() => save(true)} />
            {status !== 'moderation' && <Button title={t.op.form.saveDraft} kind="ghost" loading={busy === 'draft'} disabled={!!busy} onPress={() => save(false)} />}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

