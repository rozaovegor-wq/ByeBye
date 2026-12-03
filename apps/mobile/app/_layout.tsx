import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider } from '@/i18n';
import { SessionProvider, useSession } from '@/state/session';
import { SearchProvider } from '@/state/search';
import { ModeProvider } from '@/state/mode';
import { useRealtime } from '@/state/realtime';
import { ApiError } from '@/api/client';
import { colors } from '@/theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (n, err) => n < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
  },
});

function Realtime() {
  const { signedIn } = useSession();
  useRealtime(signedIn);
  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <SessionProvider>
            <ModeProvider>
            <SearchProvider>
              <Realtime />
              <StatusBar style="dark" />
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
                <Stack.Screen name="filters" options={{ presentation: 'modal' }} />
                <Stack.Screen name="city" options={{ presentation: 'modal' }} />
                <Stack.Screen name="login" options={{ presentation: 'modal' }} />
                <Stack.Screen name="op" options={{ animation: 'fade' }} />
              </Stack>
            </SearchProvider>
            </ModeProvider>
          </SessionProvider>
        </I18nProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
