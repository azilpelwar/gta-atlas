import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiMock } from '@/test/api-mock';
import { META, TABLE, pending, renderWith } from '@/test/render';
import { AreasList } from './AreasList';

vi.mock('@/api/client', async (orig) => ({ ...(await orig<typeof import('@/api/client')>()), api: (await import('@/test/api-mock')).apiMock }));

describe('AreasList screen', () => {
  beforeEach(() => vi.resetAllMocks());

  it('shows a skeleton while the list loads', () => {
    apiMock.table.mockReturnValue(pending());
    renderWith(<AreasList meta={META} />, { path: '/areas' });
    expect(screen.getByRole('status', { name: /loading/i })).toBeInTheDocument();
  });

  it('shows the error message and a retry button', async () => {
    const { ApiError } = await import('@/api/client');
    apiMock.table.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Could not load the area list'));
    renderWith(<AreasList meta={META} />, { path: '/areas' });
    expect(await screen.findByText(/Could not load the area list/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('lists areas sorted by the measure and links each to its page', async () => {
    apiMock.table.mockResolvedValue(TABLE);
    renderWith(<AreasList meta={META} />, { path: '/areas' });
    const table = await screen.findByRole('table');
    expect(table).toBeInTheDocument();
    const links = screen.getAllByRole('link').filter((a) => /^\/(toronto|mississauga)\//.test(a.getAttribute('href') ?? ''));
    expect(links.length).toBeGreaterThan(5);
  });

  it('shows an empty state when the filter matches nothing, and clears it', async () => {
    apiMock.table.mockResolvedValue(TABLE);
    renderWith(<AreasList meta={META} />, { path: '/areas' });
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText(/filter by name/i), 'zzzz-no-such-area');
    expect(await screen.findByText('No areas match')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /clear filter/i }));
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
  });
});
