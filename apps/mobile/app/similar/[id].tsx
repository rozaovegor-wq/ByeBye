import { FlatList, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { TourCard } from '@/api/types';
import { TourCardView } from '@/components/TourCard';
import { Empty, ErrorView, Header, Loading, styles } from '@/components/ui';
import { useI18n } from '@/i18n';

export default function Similar() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['similar', id], queryFn: () => api.get<{ items: TourCard[] }>(`/tours/${id}/similar`) });
  return (
    <SafeAreaView style={styles.screen}>
      <Header title={t.tour.similar} />
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorView error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <FlatList
          data={q.data?.items}
          keyExtractor={(i) => i.id}
          renderItem={({ item }) => <TourCardView tour={item} />}
          ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
          contentContainerStyle={{ padding: 20 }}
          ListEmptyComponent={<Empty title={t.home.empty} sub={t.home.emptySub} />}
        />
      )}
    </SafeAreaView>
  );
}
