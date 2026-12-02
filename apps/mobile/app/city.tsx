import { FlatList, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { City } from '@/api/types';
import { Icon } from '@/components/Icon';
import { ErrorView, Header, Loading, T, styles } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useSearch } from '@/state/search';
import { colors } from '@/theme';

/** Выбор города вылета. Если пользователь вошёл, город сохраняется и в профиль (для уведомлений о новых турах). */
export default function CityPicker() {
  const { t } = useI18n();
  const { cityId, setCityId } = useSearch();
  const cities = useQuery({ queryKey: ['cities'], queryFn: () => api.get<{ items: City[] }>('/cities') });

  return (
    <SafeAreaView style={styles.screen}>
      <Header title={t.city.title} />
      {cities.isLoading ? (
        <Loading />
      ) : cities.isError ? (
        <ErrorView error={cities.error} onRetry={() => cities.refetch()} />
      ) : (
        <FlatList
          data={cities.data?.items}
          keyExtractor={(c) => c.id}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border, marginLeft: 20 }} />}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: item.id === cityId }}
              onPress={() => {
                setCityId(item.id);
                api.patch('/me', { homeCityId: item.id }).catch(() => {});
                router.back();
              }}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, minHeight: 52 }}
            >
              <T size={16} weight={item.id === cityId ? '600' : '400'}>{item.name}</T>
              {item.id === cityId && <Icon name="check" color={colors.primary} />}
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}
