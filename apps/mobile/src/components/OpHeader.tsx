import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSession } from '@/state/session';
import { T } from './ui';

/** Шапка экранов кабинета: название компании и заголовок раздела, как в прототипе. */
export function OpHeader({ title, right }: { title: string; right?: ReactNode }) {
  const { me } = useSession();
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T muted size={13} numberOfLines={1}>{me?.operator?.companyName ?? ''}</T>
        <T size={26} weight="700" style={{ letterSpacing: -0.5 }}>{title}</T>
      </View>
      {right}
    </View>
  );
}
