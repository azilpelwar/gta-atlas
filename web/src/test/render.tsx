/** Test helpers: render with QueryClient + router, and mock the API at the client.ts boundary. */
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { ToastProvider } from '@/components/Toast';
import { AtlasStateProvider } from '@/state/atlas';
import type { AreaRecord, CompareResponse, Meta, TableRow } from '@/api/types';
import metaJson from './fixtures/meta.json';
import areaJson from './fixtures/area.json';
import compareJson from './fixtures/compare.json';
import tableJson from './fixtures/table.json';

export const META = metaJson as unknown as Meta;
export const AREA = areaJson as unknown as AreaRecord;
export const COMPARE = compareJson as unknown as CompareResponse;
export const TABLE = tableJson as unknown as TableRow[];

export function renderWith(ui: ReactNode, { path = '/', withState = false }: { path?: string; withState?: boolean } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const element = withState ? <AtlasStateProvider meta={META}>{ui}</AtlasStateProvider> : ui;
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: [path] });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/** A promise that never settles: keeps a query in its loading state. */
export const pending = <T,>() => new Promise<T>(() => {});

export function mockFetchOnce() {
  return vi.spyOn(globalThis, 'fetch');
}
