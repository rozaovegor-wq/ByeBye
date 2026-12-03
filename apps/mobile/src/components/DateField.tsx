/**
 * Поле даты или времени. На телефоне открывает системный календарь (Android — диалог, iPhone — окно
 * с календарём), в браузерной версии — ввод текстом в формате ГГГГ-ММ-ДД / ЧЧ:ММ.
 */
import { useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { formatDay, useI18n } from '@/i18n';
import { colors } from '@/theme';
import { Icon } from './Icon';
import { Button, Field, styles } from './ui';

function toDate(value: string, mode: 'date' | 'time') {
  if (mode === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d, 12);
  }
  if (mode === 'time' && /^\d{2}:\d{2}$/.test(value)) {
    const [h, min] = value.split(':').map(Number);
    const d = new Date();
    d.setHours(h, min, 0, 0);
    return d;
  }
  return new Date();
}

function fromDate(d: Date, mode: 'date' | 'time') {
  const p = (n: number) => String(n).padStart(2, '0');
  return mode === 'date' ? `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` : `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function DateField({
  label,
  value,
  onChange,
  mode = 'date',
  placeholder,
  minimumDate,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  mode?: 'date' | 'time';
  placeholder?: string;
  minimumDate?: Date;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(toDate(value, mode));

  if (Platform.OS === 'web') {
    return (
      <Field
        label={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder ?? (mode === 'date' ? t.op.form.datePlaceholder : '18:00')}
        maxLength={mode === 'date' ? 10 : 5}
      />
    );
  }

  const shown = value ? (mode === 'date' ? formatDay(value, lang) : value) : '';
  const onPick = (e: DateTimePickerEvent, d?: Date) => {
    if (Platform.OS === 'android') {
      setOpen(false);
      if (e.type === 'set' && d) onChange(fromDate(d, mode));
    } else if (d) setDraft(d);
  };

  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown || placeholder || ''}`}
        onPress={() => {
          setDraft(toDate(value, mode));
          setOpen(true);
        }}
        style={[styles.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
      >
        <Text style={{ fontSize: 16, color: shown ? colors.text : '#8A99A8' }}>{shown || placeholder || '—'}</Text>
        <Icon name={mode === 'date' ? 'clock' : 'clock'} size={18} color={colors.muted} />
      </Pressable>
      {open && Platform.OS === 'android' && <DateTimePicker value={draft} mode={mode} is24Hour onChange={onPick} minimumDate={minimumDate} />}
      {Platform.OS === 'ios' && (
        <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
          <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' }}>
            <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 8 }}>
              <DateTimePicker
                value={draft}
                mode={mode}
                display={mode === 'date' ? 'inline' : 'spinner'}
                locale={lang === 'kz' ? 'kk-KZ' : lang === 'en' ? 'en-GB' : 'ru-RU'}
                is24Hour
                minimumDate={minimumDate}
                onChange={onPick}
                themeVariant="light"
              />
              <Button
                title={t.common.save}
                onPress={() => {
                  onChange(fromDate(draft, mode));
                  setOpen(false);
                }}
              />
              <Button title={t.common.cancel} kind="ghost" onPress={() => setOpen(false)} />
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
