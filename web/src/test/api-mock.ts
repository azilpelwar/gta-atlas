/** Mocks the API at the client.ts boundary (harness ui rule). Each test sets the methods it needs. */
import { vi } from 'vitest';

export const apiMock = {
  meta: vi.fn(),
  area: vi.fn(),
  compare: vi.fn(),
  search: vi.fn(),
  nearby: vi.fn(),
  place: vi.fn(),
  table: vi.fn(),
  report: vi.fn(),
};
