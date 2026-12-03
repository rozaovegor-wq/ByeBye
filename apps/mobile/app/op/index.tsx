import { useState } from 'react';
import { Alert, FlatList, Modal, Platform, Pressable, RefreshControl, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/api/client';
import type { OperatorOrder } from '@/api/types';
import { OpHeader } from '@/components/OpHeader';
import { OperatorGate } from '@/components/OperatorGate';
import { destLabel } from '@/components/TourCard';
import { Badge, Button, Card, Chip, Empty, ErrorView, Loading, T, styles } from '@/components/ui';
import { useCountdown } from '@/components/useCountdown';
import { count, formatDay, formatMoney, formatRange, useI18n } from '@/i18n';
import { colors } from '@/theme';

type Tab = 'pending' | 'confirmed' | 'completed';

function confirmDialog(message: string, yes: string, no: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message));
  return new Promise((resolve) =>
    Alert.alert('', message, [
      { text: no, style: 'cancel', onPress: () => resolve(false) },
      { text: yes, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

function useOrderActions() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['op-orders'] });
    qc.invalidateQueries({ queryKey: ['op-payouts'] });
    qc.invalidateQueries({ queryKey: ['op-chats'] });
  };
  const onError = (e: unknown) => Alert.alert('', e instanceof ApiError && e.message ? e.message : 'Error');
  const confirm = useMutation({ mutationFn: (id: string) => api.post(`/operator/orders/${id}/confirm`), onSuccess: refresh, onError });
  const reject = useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.post(`/operator/orders/${id}/reject`, { reason }), onSuccess: refresh, onError });
  const cancel = useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.post(`/operator/orders/${id}/cancel`, { reason }), onSuccess: refresh, onError });
  const chat = useMutation({
    mutationFn: (orderId: string) => api.post<{ id: string }>(`/operator/orders/${orderId}/chat`),
    onSuccess: (c) => router.push(`/chat/${c.id}`),
    onError,
  });
  return { confirm, reject, cancel, chat };
}

function ReasonModal({ visible, title, sendLabel, reasons, onClose, onSend }: { visible: boolean; title: string; sendLabel: string; reasons: string[]; onClose: () => void; onSend: (r: string) => void }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const reason = picked === '__other' ? other.trim() : picked;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 14 }}>
          <T size={18} weight="700">{title}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {reasons.map((r) => (
              <Chip key={r} label={r} active={picked === r} onPress={() => setPicked(r)} />
            ))}
            <Chip label={t.op.requests.rejectOther} active={picked === '__other'} onPress={() => setPicked('__other')} />
          </View>
          {picked === '__other' && (
            <TextInput accessibilityLabel={t.op.requests.rejectOther} value={other} onChangeText={setOther} multiline style={[styles.input, { minHeight: 80, paddingTop: 12 }]} />
          )}
          <Button
            title={sendLabel}
            kind="danger"
            disabled={!reason || reason.length < 2}
            onPress={() => {
              onSend(reason!);
              setPicked(null);
              setOther('');
            }}
          />
          <Button title={t.common.cancel} kind="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function RequestCard({ o, actions }: { o: OperatorOrder; actions: ReturnType<typeof useOrderActions> }) {
  const { t, tr, lang } = useI18n();
  const left = useCountdown(o.status === 'awaiting_operator' ? o.operatorDeadlineAt : null);
  const [rejecting, setRejecting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const pending = o.status === 'awaiting_operator';
  const meta = [formatRange(o.tour.departureDate, o.tour.returnDate, lang), o.tour.nights ? count(o.tour.nights, 'nights', lang) : null, o.tour.mealPlan ? t.meals[o.tour.mealPlan] : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card style={pending ? { borderColor: colors.primary, borderWidth: 1.5 } : undefined}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        {pending ? (
          <Badge label={t.op.requests.newRequest} tone="info" />
        ) : (
          <Badge
            label={t.op.requests.status[o.status as keyof typeof t.op.requests.status] ?? o.status}
            tone={o.status === 'confirmed' || o.status === 'completed' ? 'success' : 'danger'}
          />
        )}
        {pending && left ? <T size={13} weight="600" style={{ color: colors.danger }}>{tr(t.op.requests.answerIn, { time: left })}</T> : null}
        {!pending && o.tour.departureDate ? <T muted size={12}>{formatDay(o.tour.departureDate, lang)}</T> : null}
      </View>
      <T size={17} weight="600">{destLabel(o.tour.destination)}</T>
      <T muted size={13}>{meta}</T>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[
          [t.op.requests.travelers, String(o.travelersCount)],
          [t.op.requests.buyer, o.buyer.name],
          [o.status === 'confirmed' || o.status === 'completed' ? t.op.requests.paid : t.op.requests.toPayout, formatMoney(o.operatorAmountKzt)],
        ].map(([k, v]) => (
          <View key={k} style={{ flex: 1, gap: 2 }}>
            <T muted size={12}>{k}</T>
            <T weight="600" numberOfLines={1}>{v}</T>
          </View>
        ))}
      </View>
      {o.firstTravelerName && (
        <T muted size={13}>{`${t.op.requests.firstTraveler}: ${o.firstTravelerName}`}</T>
      )}
      {o.rejectionReason && !pending ? <T muted size={13}>{o.rejectionReason}</T> : null}

      {pending && (
        <View style={{ gap: 8, paddingTop: 4 }}>
          <Button title={t.op.requests.confirm} loading={actions.confirm.isPending && actions.confirm.variables === o.id} onPress={() => actions.confirm.mutate(o.id)} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button small title={t.op.requests.reject} kind="secondary" onPress={() => setRejecting(true)} style={{ flex: 1 }} />
            <Button small title={t.op.requests.writeBuyer} kind="secondary" onPress={() => actions.chat.mutate(o.id)} style={{ flex: 1 }} />
          </View>
        </View>
      )}
      {o.status === 'confirmed' && (
        <View style={{ gap: 8, paddingTop: 4 }}>
          <T muted size={13} style={{ lineHeight: 19 }}>{t.op.requests.confirmedNote}</T>
          <Button small title={t.op.requests.openChat} kind="secondary" icon="chat" onPress={() => actions.chat.mutate(o.id)} />
          <Button small title={t.op.requests.cancel} kind="ghost" onPress={async () => (await confirmDialog(t.op.requests.cancelConfirm, t.op.requests.cancel, t.common.cancel)) && setCancelling(true)} />
        </View>
      )}

      <ReasonModal
        visible={rejecting}
        title={t.op.requests.rejectTitle}
        sendLabel={t.op.requests.rejectSend}
        reasons={t.op.requests.rejectReasons}
        onClose={() => setRejecting(false)}
        onSend={(reason) => {
          setRejecting(false);
          actions.reject.mutate({ id: o.id, reason });
        }}
      />
      <ReasonModal
        visible={cancelling}
        title={t.op.requests.cancel}
        sendLabel={t.op.requests.cancel}
        reasons={t.op.requests.rejectReasons}
        onClose={() => setCancelling(false)}
        onSend={(reason) => {
          setCancelling(false);
          actions.cancel.mutate({ id: o.id, reason });
        }}
      />
    </Card>
  );
}

/** Заявки (ТЗ, раздел 5.4). Новые заявки приходят в реальном времени, таймер 30 минут на ответ. */
export default function Requests() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('pending');
  const actions = useOrderActions();
  const orders = useQuery({
    queryKey: ['op-orders', tab],
    queryFn: () => api.get<{ items: OperatorOrder[] }>(`/operator/orders?tab=${tab}`),
    refetchInterval: tab === 'pending' ? 30_000 : false,
  });

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <OpHeader title={t.op.requests.title} />
      <OperatorGate>
        <View style={{ flexDirection: 'row', backgroundColor: colors.bgSoft, borderRadius: 14, padding: 4, marginHorizontal: 20, marginVertical: 8 }}>
          {(['pending', 'confirmed', 'completed'] as const).map((k) => (
            <Pressable
              key={k}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === k }}
              onPress={() => setTab(k)}
              style={{ flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === k ? colors.white : 'transparent' }}
            >
              <T size={13} weight={tab === k ? '600' : '500'} style={{ color: tab === k ? colors.text : colors.muted }}>{t.op.requests.tabs[k]}</T>
            </Pressable>
          ))}
        </View>
        {orders.isLoading ? (
          <Loading />
        ) : orders.isError ? (
          <ErrorView error={orders.error} onRetry={() => orders.refetch()} />
        ) : (
          <FlatList
            data={orders.data?.items}
            keyExtractor={(o) => o.id}
            renderItem={({ item }) => <RequestCard o={item} actions={actions} />}
            ItemSeparatorComponent={() => <View style={{ height: 14 }} />}
            contentContainerStyle={{ padding: 20, paddingTop: 8 }}
            refreshControl={<RefreshControl refreshing={orders.isRefetching} onRefresh={() => { orders.refetch(); }} tintColor={colors.primary} />}
            ListEmptyComponent={<Empty title={t.op.requests.empty[tab]} />}
          />
        )}
      </OperatorGate>
    </SafeAreaView>
  );
}
