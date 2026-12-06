import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiMock } from '@/test/api-mock';
import { AREA, META, pending, renderWith } from '@/test/render';
import { MapPage } from './MapPage';

vi.mock('@/api/client', async (orig) => ({ ...(await orig<typeof import('@/api/client')>()), api: (await import('@/test/api-mock')).apiMock }));
// WebGL is not available in jsdom: stand in a tiny MapView that exposes a "select area" button.
vi.mock('@/components/map/MapView', () => ({
  GTA_BOUNDS: [-79.82, 43.47, -79.11, 43.86],
  MapView: (p: { onSelect: (id: string | null) => void; active: unknown }) => (
    <div data-testid="map" data-active={typeof p.active === 'string' ? p.active : (p.active as { id: string }).id}>
      <button type="button" onClick={() => p.onSelect('tor_nbhd_070')}>select area</button>
    </div>
  ),
}));

describe('Map screen', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
  });

  it('shows the welcome card on first visit; Show me is enabled once a priority is picked', async () => {
    renderWith(<MapPage meta={META} />, { withState: true });
    expect(screen.getByRole('heading', { name: 'What matters to you?' })).toBeInTheDocument();
    const show = screen.getByRole('button', { name: 'Show me' });
    expect(show).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /^Schools$/ }));
    expect(show).toBeEnabled();
    await userEvent.click(show);
    expect(screen.queryByRole('heading', { name: 'What matters to you?' })).not.toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-active', 'match');
    expect(screen.getByRole('radio', { name: /My match/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('does not show the welcome card again after Skip', async () => {
    const { unmount } = renderWith(<MapPage meta={META} />, { withState: true });
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    unmount();
    renderWith(<MapPage meta={META} />, { withState: true });
    expect(screen.queryByRole('heading', { name: 'What matters to you?' })).not.toBeInTheDocument();
  });

  it('switches layers from the dock', async () => {
    localStorage.setItem('gta-atlas:prefs', JSON.stringify({ welcomed: true }));
    renderWith(<MapPage meta={META} />, { withState: true });
    // Topics first (D-177): the Safety tab switches to its first layer and shows only that topic's layers.
    await userEvent.click(screen.getByRole('tab', { name: /Safety/ }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-active', 'l01');
    const dock = screen.getByRole('radiogroup', { name: /layers/i });
    expect(within(dock).queryByRole('radio', { name: /Schools/ })).not.toBeInTheDocument();
    await userEvent.click(within(dock).getByRole('radio', { name: /Road safety/ }));
    expect(screen.getByTestId('map')).toHaveAttribute('data-active', 'l02');
  });

  it('keeps overlays behind one menu button', async () => {
    localStorage.setItem('gta-atlas:prefs', JSON.stringify({ welcomed: true }));
    renderWith(<MapPage meta={META} />, { withState: true });
    expect(screen.queryByRole('group', { name: /overlays/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Overlays/ }));
    expect(screen.getByRole('group', { name: /overlays/i })).toBeInTheDocument();
  });

  it('opens the area panel when an area is selected (loading, then data)', async () => {
    localStorage.setItem('gta-atlas:prefs', JSON.stringify({ welcomed: true }));
    let resolve: (v: unknown) => void = () => {};
    apiMock.area.mockReturnValue(new Promise((r) => (resolve = r)));
    renderWith(<MapPage meta={META} />, { withState: true });
    await userEvent.click(screen.getByRole('button', { name: 'select area' }));
    expect(screen.getByRole('status', { name: /loading area/i })).toBeInTheDocument();
    resolve(AREA);
    expect(await screen.findByRole('heading', { name: AREA.name })).toBeInTheDocument();
  });

  it('ignores a pending meta-less state gracefully (search box present)', () => {
    apiMock.search.mockReturnValue(pending());
    localStorage.setItem('gta-atlas:prefs', JSON.stringify({ welcomed: true }));
    renderWith(<MapPage meta={META} />, { withState: true });
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });
});
