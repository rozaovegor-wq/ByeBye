import type { ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { OperatorAccount } from '@/api/types';
import { useI18n } from '@/i18n';
import { Button, Loading, Note, T } from './ui';

export function useOperatorAccount() {
  return useQuery({
    queryKey: ['op-account'],
    queryFn: () => api.get<OperatorAccount>('/operator'),
    staleTime: 0,
    // Пока документы на проверке — проверяем статус раз в 30 секунд, чтобы кабинет открылся сразу после одобрения.
    refetchInterval: (q) => (q.state.data?.status === 'pending_review' ? 30_000 : false),
  });
}

/**
 * Пока документы не проверены, кабинет показывает статус заявки вместо рабочих разделов.
 * Работающему оператору — предупреждение, если полис истёк или скоро закончится.
 */
export function OperatorGate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const acc = useOperatorAccount();
  if (acc.isLoading) return <Loading />;
  const a = acc.data;
  if (!a) return <>{children}</>;
  if (a.status !== 'approved') {
    return (
      <View style={{ padding: 24, gap: 12 }}>
        <T size={20} weight="700">{t.op.status[a.status]}</T>
        {a.status === 'pending_review' && <T muted style={{ lineHeight: 21 }}>{t.op.onboarding.sentSub}</T>}
        {a.rejectionReason ? <Note tone="warn">{a.rejectionReason}</Note> : null}
        {a.status !== 'pending_review' && a.status !== 'suspended' && <Button title={t.op.onboarding.title} onPress={() => router.push('/onboarding')} />}
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      {a.warnings.includes('insurance_expired') && (
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <Note tone="warn">{t.op.profile.insuranceExpired}</Note>
        </View>
      )}
      {children}
    </View>
  );
}
