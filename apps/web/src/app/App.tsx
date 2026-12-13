import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RouterProvider } from 'react-router/dom';
import type { createBrowserRouter } from 'react-router';
import { MotionRoot, SvgFilters, Toaster } from '@/design-system';
import { OfflineBanner } from '@/features/pwa/OfflineBanner';
import { UpdatePrompt } from '@/features/pwa/UpdatePrompt';
import { createQueryClient } from './query-client';
import { createAppRouter } from './router';

/** Provedores globais: dados (TanStack Query), animação, notificações, avisos de PWA e roteador. */
export function App({
  client,
  router,
}: {
  client?: QueryClient;
  router?: ReturnType<typeof createBrowserRouter>;
}) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  const [appRouter] = useState(() => router ?? createAppRouter());
  return (
    <QueryClientProvider client={queryClient}>
      <MotionRoot>
        <SvgFilters />
        <RouterProvider router={appRouter} />
        <Toaster />
        <OfflineBanner />
        <UpdatePrompt navigation={appRouter} />
      </MotionRoot>
    </QueryClientProvider>
  );
}
