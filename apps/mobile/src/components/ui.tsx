/** Базовые элементы интерфейса в стиле прототипа. */
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { colors, font, radius } from '@/theme';
import { Icon, type IconName } from './Icon';
import { useI18n } from '@/i18n';

export function T({ children, style, muted, size, weight, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean; size?: number; weight?: '400' | '500' | '600' | '700'; numberOfLines?: number }) {
  return (
    <Text numberOfLines={numberOfLines} style={[{ color: muted ? colors.muted : colors.text, fontSize: size ?? font.body, fontWeight: weight ?? '400' }, style]}>
      {children}
    </Text>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  loading,
  icon,
  style,
  accessibilityLabel,
  small,
}: {
  small?: boolean;
  title: string;
  onPress?: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? colors.dangerSoft : kind === 'secondary' ? colors.white : 'transparent';
  const fg = kind === 'primary' ? colors.white : kind === 'danger' ? colors.danger : kind === 'ghost' ? colors.primary : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        small && { minHeight: 44, paddingHorizontal: 12 },
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 },
        kind === 'secondary' && { borderWidth: 1, borderColor: colors.borderStrong },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.row}>
          {icon && <Icon name={icon} size={20} color={fg} />}
          <Text numberOfLines={1} style={{ color: fg, fontSize: small ? 14 : 16, fontWeight: '600' }}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Chip({ label, active, onPress, dashed }: { label: string; active?: boolean; onPress?: () => void; dashed?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[
        styles.chip,
        active ? { backgroundColor: colors.primary, borderColor: colors.primary } : { backgroundColor: colors.white, borderColor: colors.borderStrong },
        dashed && { borderStyle: 'dashed', borderColor: colors.dashed, backgroundColor: 'transparent' },
      ]}
    >
      <Text style={{ color: active ? colors.white : dashed ? colors.muted : colors.text, fontSize: 14, fontWeight: active ? '600' : '500' }}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ label, tone = 'hot' }: { label: string; tone?: 'hot' | 'danger' | 'info' | 'success' | 'muted' | 'warn' }) {
  const map = {
    hot: [colors.hot, colors.white],
    danger: [colors.dangerSoft, colors.danger],
    info: [colors.primarySoft, colors.primaryDark],
    success: [colors.successSoft, colors.success],
    muted: [colors.bgSoft, colors.muted],
    warn: [colors.warnSoft, colors.warn],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: font.tiny, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Header({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  const { t } = useI18n();
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.common.back}
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
        style={styles.iconButton}
      >
        <Icon name="back" />
      </Pressable>
      <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: colors.text }} numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

export function IconButton({ icon, onPress, label, color, filled }: { icon: IconName; onPress: () => void; label: string; color?: string; filled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={[styles.iconButton, filled && { backgroundColor: 'rgba(255,255,255,0.92)', borderColor: 'transparent' }]}
    >
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

export function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  return (
    <View style={[styles.row, { gap: 14 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} −`} disabled={value <= min} onPress={() => onChange(value - 1)} style={[styles.stepBtn, value <= min && { opacity: 0.4 }]}>
        <Icon name="minus" size={20} />
      </Pressable>
      <Text style={{ fontSize: 18, fontWeight: '700', minWidth: 22, textAlign: 'center', color: colors.text }} accessibilityLabel={`${label}: ${value}`}>
        {value}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} +`} disabled={value >= max} onPress={() => onChange(value + 1)} style={[styles.stepBtn, value >= max && { opacity: 0.4 }]}>
        <Icon name="plus" size={20} />
      </Pressable>
    </View>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6, flex: props.style && (props.style as ViewStyle).flex ? 1 : undefined }}>
      {label ? <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{label}</Text> : null}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#8A99A8"
        {...props}
        style={[styles.input, props.style]}
      />
      {hint ? <Text style={{ fontSize: 12, color: colors.muted }}>{hint}</Text> : null}
    </View>
  );
}

export function ToggleRow({ title, sub, value, onChange }: { title: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[styles.row, { justifyContent: 'space-between', paddingVertical: 10, gap: 12 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <T size={15} weight="500">{title}</T>
        {sub ? <T muted size={12}>{sub}</T> : null}
      </View>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.borderStrong }} thumbColor={colors.white} {...({ activeThumbColor: colors.white } as object)} />
    </View>
  );
}

export function Row({ title, value, onPress, danger }: { title: string; value?: string; onPress?: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.row, { justifyContent: 'space-between', minHeight: 48, gap: 12 }]}>
      <T size={15} weight="500" style={danger ? { color: colors.danger } : undefined}>
        {title}
      </T>
      <View style={[styles.row, { gap: 4 }]}>
        {value ? <T muted size={14}>{value}</T> : null}
        <Icon name="chevron" size={18} color={colors.muted} />
      </View>
    </Pressable>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} size="large" />
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  const e = error as { code?: string; message?: string } | undefined;
  const text = e?.code === 'NETWORK' ? t.common.noConnection : e?.message || t.common.error;
  return (
    <View style={[styles.center, { gap: 16, padding: 24 }]}>
      <T muted style={{ textAlign: 'center' }}>{text}</T>
      {onRetry && <Button title={t.common.retry} kind="secondary" onPress={onRetry} />}
    </View>
  );
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 48, paddingHorizontal: 24 }}>
      <T size={18} weight="700" style={{ textAlign: 'center' }}>{title}</T>
      {sub ? <T muted style={{ textAlign: 'center', lineHeight: 21 }}>{sub}</T> : null}
      {action}
    </View>
  );
}

export function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return (
    <View style={{ backgroundColor: tone === 'warn' ? colors.warnSoft : colors.primarySoft, borderRadius: 14, padding: 12, flexDirection: 'row', gap: 10 }}>
      <Icon name="shield" size={20} color={tone === 'warn' ? colors.warn : colors.primaryDark} />
      <Text style={{ flex: 1, fontSize: 13, lineHeight: 19, color: tone === 'warn' ? colors.warn : colors.primaryDark }}>{children}</Text>
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{children}</Text>;
}

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 52, borderRadius: radius.button, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 44, paddingHorizontal: 18, borderRadius: radius.chip, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, padding: 16, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 56 },
  iconButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  stepBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 52, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.input, paddingHorizontal: 14, fontSize: 16, color: colors.text, backgroundColor: colors.white },
  screen: { flex: 1, backgroundColor: colors.bg },
  footer: { padding: 16, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white, gap: 10 },
});
