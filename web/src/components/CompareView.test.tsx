import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiMock } from '@/test/api-mock';
import { COMPARE, META, pending, renderWith } from '@/test/render';
import { CompareView } from './CompareView';

vi.mock('@/api/client', async (orig) => ({ ...(await orig<typeof import('@/api/client')>()), api: (await import('@/test/api-mock')).apiMock }));

const base = { meta: META, onRemove: vi.fn(), onClose: vi.fn(), onOpen: vi.fn() };

describe('CompareView', () => {
  beforeEach(() => vi.resetAllMocks());

  it('shows an empty state with no areas', () => {
    renderWith(<CompareView {...base} ids={[]} />);
    expect(screen.getByText('Add areas with + Compare')).toBeInTheDocument();
  });

  it('shows a skeleton while loading', () => {
    apiMock.compare.mockReturnValue(pending());
    renderWith(<CompareView {...base} ids={['tor_nbhd_070', 'tor_nbhd_073']} />);
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
  });

  it('shows the API error message', async () => {
    const { ApiError } = await import('@/api/client');
    apiMock.compare.mockRejectedValue(new ApiError(400, 'VALIDATION_ERROR', 'Areas must be the same kind'));
    renderWith(<CompareView {...base} ids={['tor_nbhd_070', 'ct_5350012.00']} />);
    expect(await screen.findByText(/Areas must be the same kind/)).toBeInTheDocument();
  });

  it('shows one column per area and marks the better value', async () => {
    apiMock.compare.mockResolvedValue(COMPARE);
    renderWith(<CompareView {...base} ids={['tor_nbhd_070', 'tor_nbhd_073']} />);
    for (const a of COMPARE.areas) expect(await screen.findByText(a.name)).toBeInTheDocument();
    expect(screen.getAllByText(/^better$/i).length).toBeGreaterThan(0);
  });
});
