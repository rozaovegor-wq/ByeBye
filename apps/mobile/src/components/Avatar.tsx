import { View } from 'react-native';
import { colors } from '@/theme';
import { T } from './ui';

export function Avatar({ name, support }: { name: string; support?: boolean }) {
  const letter = name.replace(/^[^A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]+/, '').charAt(0).toUpperCase() || '•';
  return (
    <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: support ? colors.successSoft : colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
      <T size={18} weight="700" style={{ color: support ? colors.success : colors.primaryDark }}>{letter}</T>
    </View>
  );
}
