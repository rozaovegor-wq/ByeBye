import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { Order } from '@/api/types';
import { Icon } from '@/components/Icon';
import { destLabel } from '@/components/TourCard';
import { Button, Chip, ErrorView, Header, Loading, Note, SectionTitle, T, styles } from '@/components/ui';
import { formatRange, useI18n } from '@/i18n';
import { colors } from '@/theme';

const TAGS = ['as_described', 'fast_reply', 'polite', 'helpful'] as const;

export default function ReviewScreen() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const { t, tr, lang } = useI18n();
  const qc = useQueryClient();
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [text, setText] = useState('');
  const order = useQuery({ queryKey: ['order', orderId], queryFn: () => api.get<Order>(`/orders/${orderId}`) });
  const send = useMutation({
    mutationFn: () => api.post(`/orders/${orderId}/review`, { rating, tags, text: text.trim() || undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['order', orderId] });
    },
  });

  if (order.isLoading) return <Loading />;
  if (!order.data) return <ErrorView error={order.error} onRetry={() => order.refetch()} />;
  const o = order.data;

  if (send.isSuccess) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={{ flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={36} color={colors.success} />
          </View>
          <T size={24} weight="700" style={{ textAlign: 'center' }}>{t.review.thanks}</T>
          <T muted style={{ textAlign: 'center' }}>{t.review.thanksSub}</T>
          <Button title={t.review.toOrders} onPress={() => router.replace('/(tabs)/orders')} style={{ alignSelf: 'stretch', marginTop: 12 }} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <Header />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 22 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 6 }}>
          <T size={24} weight="700">{t.review.title}</T>
          <T weight="600">{destLabel(o.tour.destination)}</T>
          <T muted size={13}>{tr(t.review.operatorLine, { dates: formatRange(o.tour.departureDate, o.tour.returnDate, lang), operator: o.operator.name })}</T>
        </View>
        <View style={{ gap: 10, alignItems: 'center' }}>
          <SectionTitle>{t.review.rate}</SectionTitle>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {[1, 2, 3, 4, 5].map((i) => (
              <Pressable key={i} accessibilityRole="button" accessibilityLabel={tr(t.review.starLabel, { n: i })} onPress={() => setRating(i)} style={{ padding: 4 }}>
                <Icon name="star" size={40} color={i <= rating ? colors.star : colors.borderStrong} strokeWidth={i <= rating ? 2.2 : 1.6} />
              </Pressable>
            ))}
          </View>
          <T muted>{t.review.labels[rating]}</T>
        </View>
        <View style={{ gap: 10 }}>
          <SectionTitle>{t.review.liked}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {TAGS.map((tag) => (
              <Chip key={tag} label={t.review.tags[tag]} active={tags.includes(tag)} onPress={() => setTags((x) => (x.includes(tag) ? x.filter((y) => y !== tag) : [...x, tag]))} />
            ))}
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <SectionTitle>{t.review.more}</SectionTitle>
          <TextInput
            accessibilityLabel={t.review.more}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={2000}
            style={[styles.input, { minHeight: 120, paddingTop: 12, textAlignVertical: 'top' }]}
          />
        </View>
        <Note>{t.review.note}</Note>
        {send.error ? <T style={{ color: colors.danger }}>{(send.error as Error).message}</T> : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button title={rating ? t.review.send : t.review.rateFirst} disabled={!rating} loading={send.isPending} onPress={() => send.mutate()} />
      </View>
    </SafeAreaView>
  );
}
