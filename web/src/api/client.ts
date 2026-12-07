/** The only place that calls fetch (harness ui rule). Base path /api, proxied to the API in dev and Docker. */
import type { ApiErrorBody, AreaRecord, CompareResponse, Meta, NearbyResponse, PlaceDetail, ReportRequest, ReportResponse, SearchResponse, TableRow } from './types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: unknown[] = [],
  ) {
    super(message);
  }
}

const BASE = '/api';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers } });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach GTA Atlas. Check your connection and try again.');
  }
  if (!res.ok) {
    let body: Partial<ApiErrorBody> = {};
    try {
      body = (await res.json()) as ApiErrorBody;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, body.error?.code ?? 'INTERNAL', body.error?.message ?? 'Something went wrong', body.error?.details ?? []);
  }
  return (await res.json()) as T;
}

export const api = {
  meta: (signal?: AbortSignal) => request<Meta>('/meta', { signal }),
  area: (id: string, signal?: AbortSignal) => request<AreaRecord>(`/areas/${encodeURIComponent(id)}`, { signal }),
  compare: (ids: string[], signal?: AbortSignal) => request<CompareResponse>(`/areas?ids=${ids.map(encodeURIComponent).join(',')}`, { signal }),
  search: (q: string, signal?: AbortSignal) => request<SearchResponse>(`/search?q=${encodeURIComponent(q)}`, { signal }),
  nearby: (lat: number, lng: number, signal?: AbortSignal) => request<NearbyResponse>(`/nearby?lat=${lat}&lng=${lng}`, { signal }),
  /** Static file next to the tiles (served by nginx, not the API). */
  place: (id: string, signal?: AbortSignal) => request<PlaceDetail>(`/places/${encodeURIComponent(id)}`, { signal }),
  table: async (url: string, signal?: AbortSignal): Promise<TableRow[]> => {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new ApiError(res.status, 'NOT_FOUND', 'Could not load the area list');
    return (await res.json()) as TableRow[];
  },
  report: (body: ReportRequest) => request<ReportResponse>('/reports', { method: 'POST', body: JSON.stringify(body) }),
};
