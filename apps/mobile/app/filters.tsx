import { useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { MealPlan } from '@/api/types';
import { Button, Chip, Field, Header, SectionTitle, Stepper, T, styles } from '@/components/ui';
import { formatMoney, useI18n } from '@/i18n';
import { defaultFilters, useSearch, type Filters } from '@/state/search';
import { colors } from '@/theme';

const PRICE_STEPS = [null, 150_000, 200_000, 250_000, 300_000, 350_000, 400_000, 500_000, 600_000, 800_000, 1_000_000];
const MEALS: MealPlan[] = ['none', 'breakfast', 'half_board', 'all_inclusive'];

function toggle<T>(list: T[], v: T) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

/** Поиск и фильтры (ТЗ, раздел 4.4). Цена — шагами вместо ползунка: так удобнее пальцем. */
export default function FiltersScreen() {
  const { t } = useI18n();
  const { filters, setFilters } = useSearch();
  const [f, setF] = useState<Filters>(filters);
  const set = (patch: Partial<Filters>) => setF((x) => ({ ...x, ...patch }));

  return (
    <SafeAreaView style={styles.screen}>
      <Header
        title={t.filters.title}
        right={
          <Pressable accessibilityRole="button" onPress={() => setF(defaultFilters)} style={{ padding: 10 }}>
            <T size={15} weight="600" style={{ color: colors.primary }}>{t.filters.reset}</T>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 24 }} keyboardShouldPersistTaps="handled">
        <Field label={t.filters.where} value={f.q} onChangeText={(q) => set({ q })} placeholder={t.filters.wherePlaceholder} returnKeyType="search" />

        <View style={{ gap: 10 }}>
          <SectionTitle>{t.filters.when}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(['today_tomorrow', 'week', 'two_weeks', 'any'] as const).map((w) => (
              <Chip key={w} label={t.filters.whenOptions[w]} active={f.when === w} onPress={() => set({ when: w })} />
            ))}
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <SectionTitle>{t.filters.travelers}</SectionTitle>
          <Stepper label={t.filters.travelers} value={f.travelers} min={1} max={6} onChange={(travelers) => set({ travelers })} />
        </View>

        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <SectionTitle>{t.filters.maxPrice}</SectionTitle>
            <T weight="600">{f.maxPrice ? formatMoney(f.maxPrice) : t.filters.anyPrice}</T>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {PRICE_STEPS.map((p) => (
              <Chip key={String(p)} label={p ? `${p / 1000}K` : t.filters.anyPrice} active={f.maxPrice === p} onPress={() => set({ maxPrice: p })} />
            ))}
          </ScrollView>
        </View>

        <View style={{ gap: 10 }}>
          <SectionTitle>{t.filters.meals}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {MEALS.map((m) => (
              <Chip key={m} label={t.mealsTitle[m]} active={f.meals.includes(m)} onPress={() => set({ meals: toggle(f.meals, m) })} />
            ))}
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <SectionTitle>{t.filters.stars}</SectionTitle>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[2, 3, 4, 5].map((s) => (
              <Chip key={s} label={`${s}★`} active={f.stars.includes(s)} onPress={() => set({ stars: toggle(f.stars, s) })} />
            ))}
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T size={15} weight="500">{t.filters.rating}</T>
          <Switch accessibilityLabel={t.filters.rating} value={f.minRating} onValueChange={(minRating) => set({ minRating })} trackColor={{ true: colors.primary, false: colors.borderStrong }} thumbColor={colors.white} {...({ activeThumbColor: colors.white } as object)} />
        </View>

        <View style={{ gap: 10 }}>
          <SectionTitle>{t.filters.sort}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(['departure', 'ending_soon', 'price'] as const).map((s) => (
              <Chip key={s} label={t.filters.sortOptions[s]} active={f.sort === s} onPress={() => set({ sort: s })} />
            ))}
          </View>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Button
          title={t.filters.show}
          onPress={() => {
            setFilters(f);
            router.back();
          }}
        />
      </View>
    </SafeAreaView>
  );
}
