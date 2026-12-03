import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api, ApiError, fileUri, uploadFile } from '@/api/client';
import type { ChatMessage, ChatSummary } from '@/api/types';
import { Icon } from '@/components/Icon';
import { destLabel } from '@/components/TourCard';
import { ErrorView, Header, Loading, T, styles } from '@/components/ui';
import { formatMoney, formatRange, formatTime, count, useI18n } from '@/i18n';
import { colors } from '@/theme';

/** Переписка с оператором или поддержкой. /chat/support — открыть (или создать) чат поддержки. */
export default function ChatScreen() {
  const { id: param } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const list = useRef<FlatList<ChatMessage>>(null);

  const chat = useQuery({
    queryKey: ['chat', param],
    queryFn: () => api.get<ChatSummary>(param === 'support' ? '/chats/support' : `/chats/${param}`),
  });
  const chatId = chat.data?.id;
  const messages = useQuery({
    queryKey: ['messages', chatId],
    enabled: !!chatId,
    queryFn: async () => (await api.get<{ items: ChatMessage[] }>(`/chats/${chatId}/messages?limit=100`)).items,
  });

  // Отмечаем прочитанным при открытии и при новых сообщениях.
  const count_ = messages.data?.length ?? 0;
  useEffect(() => {
    if (!chatId) return;
    api.post(`/chats/${chatId}/read`).then(() => qc.invalidateQueries({ queryKey: ['chats'] })).catch(() => {});
  }, [chatId, count_, qc]);

  const send = useMutation({
    mutationFn: (body: { text?: string; fileIds?: string[] }) => api.post<ChatMessage>(`/chats/${chatId}/messages`, body),
    onSuccess: (m) => {
      setSendError(null);
      qc.setQueryData<ChatMessage[]>(['messages', chatId], (old) => (old && !old.some((x) => x.id === m.id) ? [...old, m] : old));
      qc.invalidateQueries({ queryKey: ['chats'] });
    },
    onError: (e) => setSendError(e instanceof ApiError && e.code !== 'NETWORK' ? e.message : t.common.noConnection),
  });

  const sendText = () => {
    const text = draft.trim();
    if (!text || !chatId) return;
    setDraft('');
    send.mutate({ text });
  };

  const attach = async (kind: 'photo' | 'document') => {
    try {
      let file: { uri: string; name: string; type: string } | null = null;
      if (kind === 'photo') {
        const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
        if (r.canceled) return;
        const a = r.assets[0];
        file = { uri: a.uri, name: a.fileName ?? 'photo.jpg', type: a.mimeType ?? 'image/jpeg' };
      } else {
        const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
        if (r.canceled) return;
        const a = r.assets[0];
        file = { uri: a.uri, name: a.name, type: a.mimeType ?? 'application/pdf' };
      }
      const up = await uploadFile('chat_attachment', file);
      send.mutate({ fileIds: [up.id], text: draft.trim() || undefined });
      setDraft('');
    } catch (e) {
      setSendError(e instanceof ApiError && e.message ? e.message : t.common.error);
    }
  };

  const chooseAttachment = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: [t.chats.photo, t.chats.document, t.common.cancel], cancelButtonIndex: 2 }, (i) => {
        if (i === 0) attach('photo');
        if (i === 1) attach('document');
      });
    } else {
      attach('document');
    }
  };

  if (chat.isLoading) return <Loading />;
  if (!chat.data) return <ErrorView error={chat.error} onRetry={() => chat.refetch()} />;
  const c = chat.data;
  const support = c.kind === 'support';
  // Тот же экран у оператора: собеседник — покупатель, свои сообщения — от оператора.
  const role: 'buyer' | 'operator' = c.peer.kind === 'buyer' ? 'operator' : 'buyer';
  const title = support ? t.common.support : c.peer.name ?? '';
  const placeholder = support ? t.chats.placeholderSupport : role === 'operator' ? t.op.requests.writeBuyer : t.chats.placeholder;

  return (
    <SafeAreaView style={styles.screen}>
      <Header
        title={title}
        right={
          !support && c.peer.verified ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 8 }}>
              <Icon name="shield" size={16} color={colors.success} />
              {c.peer.ratingAvg ? <T size={12} muted>★ {c.peer.ratingAvg.toFixed(1)}</T> : null}
            </View>
          ) : null
        }
      />
      {c.context && (
        <Pressable
          accessibilityRole="button"
          onPress={() => (role === 'operator' ? undefined : c.context!.type === 'order' ? router.push(`/order/${c.context!.orderId}`) : router.push(`/tour/${c.context!.tourId}`))}
          style={{ marginHorizontal: 16, marginBottom: 8, padding: 12, borderRadius: 14, backgroundColor: colors.bgSoft, gap: 2 }}
        >
          <T weight="600">{destLabel(c.context.destination)}</T>
          <T muted size={12}>
            {[
              formatRange(c.context.departureDate, c.context.returnDate, lang),
              c.context.type === 'order' ? count(c.context.travelersCount, 'travelers', lang) : null,
              c.context.type === 'order' ? formatMoney(c.context.totalKzt) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </T>
        </Pressable>
      )}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        <FlatList
          ref={list}
          data={messages.data ?? []}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 16, gap: 8 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          renderItem={({ item: m }) => <Bubble m={m} role={role} />}
          ListEmptyComponent={messages.isLoading ? <Loading /> : undefined}
        />
        {!support && (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginHorizontal: 16, marginBottom: 8, padding: 10, borderRadius: 12, backgroundColor: colors.warnSoft }}>
            <Icon name="shield" size={18} color={colors.warn} />
            <T size={12} style={{ color: colors.warn, flex: 1, lineHeight: 17 }}>{t.chats.safety}</T>
          </View>
        )}
        {sendError ? <T size={13} style={{ color: colors.danger, paddingHorizontal: 16, paddingBottom: 4 }}>{sendError}</T> : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
          {Platform.OS !== 'web' && (
            <Pressable accessibilityRole="button" accessibilityLabel={t.chats.attach} onPress={chooseAttachment} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="paperclip" color={colors.muted} />
            </Pressable>
          )}
          <TextInput
            accessibilityLabel={placeholder}
            placeholder={placeholder}
            placeholderTextColor="#8A99A8"
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={4000}
            onSubmitEditing={Platform.OS === 'web' ? sendText : undefined}
            style={[styles.input, { flex: 1, minHeight: 44, maxHeight: 120, paddingTop: 11, borderRadius: 22 }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.chats.send}
            disabled={!draft.trim() || send.isPending}
            onPress={sendText}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: draft.trim() ? colors.primary : colors.borderStrong, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="send" size={20} color={colors.white} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Bubble({ m, role }: { m: ChatMessage; role: 'buyer' | 'operator' }) {
  const { t } = useI18n();
  if (m.sender === 'system') {
    return (
      <View style={{ alignSelf: 'center', maxWidth: '90%', backgroundColor: colors.primarySoft, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginVertical: 4 }}>
        <T size={13} style={{ color: colors.primaryDark, textAlign: 'center', lineHeight: 18 }}>{m.text}</T>
      </View>
    );
  }
  const mine = m.sender === role;
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', gap: 6 }}>
      {m.attachments.map((a) =>
        a.mime.startsWith('image/') ? (
          <Pressable key={a.fileId} accessibilityRole="imagebutton" onPress={() => Linking.openURL(fileUri(a.url, true)!)}>
            <Image source={{ uri: fileUri(a.url, true) }} style={{ width: 220, height: 160, borderRadius: 14, backgroundColor: colors.photo }} contentFit="cover" />
          </Pressable>
        ) : (
          <Pressable
            key={a.fileId}
            accessibilityRole="button"
            onPress={() => Linking.openURL(fileUri(a.url, true)!)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, backgroundColor: mine ? colors.primarySoft : colors.bgSoft }}
          >
            <Icon name="file" size={20} color={colors.primaryDark} />
            <T size={14} weight="500">{`${t.chats.document} · ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB`}</T>
          </Pressable>
        ),
      )}
      {m.text ? (
        <View style={{ backgroundColor: mine ? colors.primary : colors.bgSoft, borderRadius: 18, borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6, paddingHorizontal: 14, paddingVertical: 10 }}>
          <T style={{ color: mine ? colors.white : colors.text, lineHeight: 21 }}>{m.text}</T>
        </View>
      ) : null}
      <T muted size={11} style={{ alignSelf: mine ? 'flex-end' : 'flex-start' }}>{formatTime(m.sentAt)}</T>
    </View>
  );
}
