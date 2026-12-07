/** One TanStack Query hook per API call. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { ReportRequest } from '@/api/types';
import { localizeArea, localizeCompare, localizeMeta } from '@/lib/i18n';

export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: ({ signal }) => api.meta(signal), select: localizeMeta, staleTime: 5 * 60_000 });

export const useArea = (id: string | null | undefined) =>
  useQuery({ queryKey: ['area', id], queryFn: ({ signal }) => api.area(id!, signal), select: localizeArea, enabled: !!id, staleTime: 10 * 60_000 });

export const useCompare = (ids: string[]) =>
  useQuery({ queryKey: ['compare', ids], queryFn: ({ signal }) => api.compare(ids, signal), select: localizeCompare, enabled: ids.length > 0, staleTime: 10 * 60_000 });

export const useSearch = (q: string) =>
  useQuery({ queryKey: ['search', q], queryFn: ({ signal }) => api.search(q, signal), enabled: q.trim().length >= 3, staleTime: 60_000, retry: false });

export const useNearby = (pin: { lat: number; lng: number } | null) =>
  useQuery({ queryKey: ['nearby', pin?.lat, pin?.lng], queryFn: ({ signal }) => api.nearby(pin!.lat, pin!.lng, signal), enabled: !!pin, staleTime: 10 * 60_000 });

export const usePlace = (id: string | null) =>
  useQuery({ queryKey: ['place', id], queryFn: ({ signal }) => api.place(id!, signal), enabled: !!id, staleTime: 10 * 60_000 });

export const useReport = () => useMutation({ mutationFn: (body: ReportRequest) => api.report(body) });

export const useTable = (url: string | undefined) =>
  useQuery({ queryKey: ['table', url], queryFn: ({ signal }) => api.table(url!, signal), enabled: !!url, staleTime: 10 * 60_000 });
