import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { LayerMeta, Meta } from '@/api/types';
import metaFixture from '@/test/fixtures/meta.json';
import { Legend } from './Legend';
import { OverlayChips } from './OverlayChips';

const base = metaFixture as unknown as Meta;

describe('Legend availability (D-173)', () => {
  const layer = (availability: LayerMeta['availability']): LayerMeta => {
    const l = base.layers.find((x) => x.id === 'l24')!;
    return { ...l, classes: { ...l.classes, mississauga: { mis_area: null, ct: null } }, availability };
  };
  const show = (l: LayerMeta) =>
    render(<MemoryRouter><Legend meta={{ ...base, layers: [l] }} active={l} theme="light" zoom={10} overlays={[]} tableHref="/areas" defaultOpen /></MemoryRouter>);

  it('says when no public source covers a city instead of a bare "No data"', () => {
    show(layer({ toronto: 'ok', mississauga: 'no_source' }));
    expect(screen.getByText('No public data source covers Mississauga')).toBeInTheDocument();
  });

  it('says when the source could not be loaded in this build', () => {
    show(layer({ toronto: 'ok', mississauga: 'not_loaded' }));
    expect(screen.getByText(/Not available in this build/)).toBeInTheDocument();
  });

  it('keeps the old wording for versions built before availability existed', () => {
    show(layer(undefined));
    expect(screen.queryByText(/No public data source/)).not.toBeInTheDocument();
  });
});

describe('OverlayChips availability (D-173)', () => {
  it('marks an overlay with no data in this build and does not toggle it', async () => {
    const onToggle = vi.fn();
    const overlays = base.overlays.map((o, i) => ({ ...o, enabled: true, rows: i === 0 ? 0 : 12 }));
    render(<OverlayChips meta={{ ...base, overlays }} on={[]} onToggle={onToggle} />);
    const empty = screen.getByRole('button', { name: new RegExp(overlays[0]!.name) });
    expect(empty).toHaveAttribute('aria-disabled', 'true');
    expect(empty).toHaveTextContent('No data in this build');
    await userEvent.click(empty);
    expect(onToggle).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(overlays[1]!.name) }));
    expect(onToggle).toHaveBeenCalledWith(overlays[1]!.id);
  });
});
