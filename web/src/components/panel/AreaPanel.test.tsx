import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiMock } from '@/test/api-mock';
import { AREA, META, pending, renderWith } from '@/test/render';
import { AreaPanel } from './AreaPanel';

vi.mock('@/api/client', async (orig) => ({ ...(await orig<typeof import('@/api/client')>()), api: (await import('@/test/api-mock')).apiMock }));

const props = { meta: META, id: AREA.id, indexEntry: META.areas_index.find((a) => a.id === AREA.id), priorities: {}, pin: null, inCompare: false, onCompare: vi.fn(), onShare: vi.fn(), onClose: vi.fn(), onSelect: vi.fn() };

describe('AreaPanel', () => {
  beforeEach(() => vi.resetAllMocks());

  it('shows the name from the index and a skeleton while the record loads', () => {
    apiMock.area.mockReturnValue(pending());
    renderWith(<AreaPanel {...props} />);
    expect(screen.getByRole('heading', { name: AREA.name })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: /loading area/i })).toBeInTheDocument();
  });

  it('shows an error with a retry button when the record fails', async () => {
    const { ApiError } = await import('@/api/client');
    apiMock.area.mockRejectedValue(new ApiError(500, 'INTERNAL', 'Something went wrong'));
    renderWith(<AreaPanel {...props} />);
    expect(await screen.findByText(/Couldn't load this area/)).toBeInTheDocument();
    apiMock.area.mockResolvedValue(AREA);
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect((await screen.findAllByText(/better than \d+%/)).length).toBeGreaterThan(0);
  });

  it('shows sections, metrics and the compare action on success', async () => {
    apiMock.area.mockResolvedValue(AREA);
    const onCompare = vi.fn();
    renderWith(<AreaPanel {...props} onCompare={onCompare} />);
    expect(await screen.findByText('Safety')).toBeInTheDocument();
    expect(screen.getAllByText(/better than \d+%/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: /compare/i }));
    expect(onCompare).toHaveBeenCalled();
  });

  it('closes with the close button', async () => {
    apiMock.area.mockResolvedValue(AREA);
    const onClose = vi.fn();
    renderWith(<AreaPanel {...props} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('lists sources once per section behind an info button, not on every row (D-156)', async () => {
    apiMock.area.mockResolvedValue(AREA);
    renderWith(<AreaPanel {...props} />);
    await screen.findByText('Safety');
    expect(screen.queryByRole('link', { name: /Major Crime Indicators/ })).not.toBeInTheDocument();
    const info = screen.getByRole('button', { name: 'Sources for Safety' });
    expect(info).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'true');
    const link = screen.getByRole('link', { name: /Major Crime Indicators/ });
    expect(link).toHaveAttribute('href', '/sources#tps_mci');
    expect(link.parentElement).toHaveTextContent('2023-2025');
  });
});
