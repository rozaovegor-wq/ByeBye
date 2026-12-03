import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { GuestPrompt } from '@/components/GuestPrompt';
import { Card, Chip, Row, SectionTitle, T, ToggleRow, styles } from '@/components/ui';
import { LANGS, useI18n } from '@/i18n';
import { useSession } from '@/state/session';
import { useMode } from '@/state/mode';
import { colors } from '@/theme';
import { Avatar } from '@/components/Avatar';

interface NotifySettings {
  newTours: boolean;
  favorites: boolean;
  orders: boolean;
}

function confirm(message: string, onYes: () => void, yes: string, no: string) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert('', message, [
    { text: no, style: 'cancel' },
    { text: yes, style: 'destructive', onPress: onYes },
  ]);
}

export default function Profile() {
  const { t, lang, setLang } = useI18n();
  const { signedIn, me, signOut } = useSession();
  const { setMode } = useMode();
  const qc = useQueryClient();
  const notify = useQuery({ queryKey: ['notify'], queryFn: () => api.get<NotifySettings>('/me/notifications'), enabled: signedIn });
  const setNotify = useMutation({
    mutationFn: (patch: Partial<NotifySettings>) => api.patch<NotifySettings>('/me/notifications', patch),
    onMutate: (patch) => qc.setQueryData<NotifySettings>(['notify'], (old) => (old ? { ...old, ...patch } : old)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['notify'] }),
  });
  const deleteAccount = useMutation({
    mutationFn: () => api.del('/me'),
    onSuccess: () => signOut(),
    onError: (e) => Alert.alert('', (e as Error).message),
  });

  const languageCard = (
    <Card>
      <SectionTitle>{t.profile.language}</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {LANGS.map((l) => (
          <Chip key={l.code} label={l.label} active={lang === l.code} onPress={() => setLang(l.code)} />
        ))}
      </View>
    </Card>
  );

  const helpCard = (
    <Card style={{ paddingVertical: 6, gap: 0 }}>
      <View style={{ paddingTop: 8 }}>
        <SectionTitle>{t.profile.help}</SectionTitle>
      </View>
      {signedIn && <Row title={t.profile.writeSupport} onPress={() => router.push('/chat/support')} />}
      <Row title={t.profile.refundRules} onPress={() => router.push('/doc/refunds')} />
      <Row title={t.profile.terms} onPress={() => router.push('/doc/terms')} />
      <Row title={t.profile.privacy} onPress={() => router.push('/doc/privacy')} />
    </Card>
  );

  if (!signedIn) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
          <GuestPrompt next="/(tabs)/profile" />
          {languageCard}
          {helpCard}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar name={me?.name ?? '?'} />
          <View style={{ flex: 1 }}>
            <T size={20} weight="700">{me?.name ?? ''}</T>
            <T muted>{me?.phone?.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 $1 $2 $3 $4') ?? ''}</T>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          {[
            [me?.tripsCount ?? 0, t.profile.trips],
            [me?.favoritesCount ?? 0, t.profile.favorites],
          ].map(([n, label]) => (
            <Card key={String(label)} style={{ flex: 1, gap: 2 }}>
              <T size={22} weight="700">{n}</T>
              <T muted size={12}>{label}</T>
            </Card>
          ))}
        </View>

        <Card style={{ gap: 0 }}>
          <SectionTitle>{t.profile.notifications}</SectionTitle>
          <ToggleRow title={t.profile.newTours} sub={me?.homeCity ? `${t.profile.newToursSub}: ${me.homeCity.name}` : t.profile.newToursSub} value={notify.data?.newTours ?? true} onChange={(v) => setNotify.mutate({ newTours: v })} />
          <ToggleRow title={t.profile.priceDrops} value={notify.data?.favorites ?? true} onChange={(v) => setNotify.mutate({ favorites: v })} />
          <ToggleRow title={t.profile.orderStatus} value={notify.data?.orders ?? true} onChange={(v) => setNotify.mutate({ orders: v })} />
        </Card>

        <Card style={{ paddingVertical: 6, gap: 0 }}>
          <View style={{ paddingTop: 8 }}>
            <SectionTitle>{t.profile.settings}</SectionTitle>
          </View>
          <Row title={t.profile.city} value={me?.homeCity?.name} onPress={() => router.push('/city')} />
        </Card>

        {languageCard}
        {helpCard}

        {me?.operator ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setMode('operator');
              router.replace('/op');
            }}
            style={{ backgroundColor: colors.navy, borderRadius: 20, padding: 16, gap: 4 }}
          >
            <T weight="700" style={{ color: colors.white }}>{`${t.op.switchToOperator} ›`}</T>
            <T size={13} style={{ color: '#C9DBEE' }}>{`${me.operator.companyName} · ${t.op.status[me.operator.status as keyof typeof t.op.status] ?? ''}`}</T>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => router.push('/onboarding')} style={{ backgroundColor: colors.primarySoft, borderRadius: 20, padding: 16, gap: 4 }}>
            <T weight="700" style={{ color: colors.primaryDark }}>{t.profile.operatorTitle}</T>
            <T size={13} style={{ color: colors.primaryDark }}>{`${t.profile.operatorSub} ›`}</T>
          </Pressable>
        )}

        <Card style={{ paddingVertical: 4, gap: 0 }}>
          <Row title={t.profile.logout} onPress={() => signOut()} />
          <Row title={t.profile.deleteAccount} danger onPress={() => confirm(t.profile.deleteConfirm, () => deleteAccount.mutate(), t.profile.deleteAccount, t.common.cancel)} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
