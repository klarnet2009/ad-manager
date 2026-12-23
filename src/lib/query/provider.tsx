'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { ApiError } from './api';

declare module '@tanstack/react-query' {
  interface Register {
    /** Every query and mutation goes through `api()`. */
    defaultError: ApiError;
  }
}

export interface QueryProviderProps {
  children: ReactNode;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        gcTime: 10 * 60 * 1000,
        // The server repeats a failed directory search itself. Here only a lost connection is worth a second try.
        retry: (failures, error) => failures < 1 && error.code === 'offline',
        refetchOnWindowFocus: false,
      },
      mutations: { retry: 0 },
    },
  });
}

export function QueryProvider({ children }: QueryProviderProps) {
  const [queryClient] = useState(createQueryClient);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

export { QueryClient, QueryClientProvider };
