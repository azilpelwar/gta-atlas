import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiMock } from '@/test/api-mock';
import { AREA, META, pending, renderWith } from '@/test/render';
import { AreaPanel, openSections } from './AreaPanel';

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

  it("opens the active layer's section and folds the others to one line, in the same order (D-177)", async () => {
    apiMock.area.mockResolvedValue(AREA);
    const income = META.layers.find((l) => l.id === 'l08')!;
    const first = renderWith(<AreaPanel {...props} active={income} />);
    const people = await screen.findByRole('button', { name: /^People/ });
    expect(people).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /^Safety/ })).toHaveAttribute('aria-expanded', 'false');
    const order = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent ?? '');
    expect(order.findIndex((x) => x.startsWith('Safety'))).toBeLessThan(order.findIndex((x) => x.startsWith('People')));
    const safety = META.layers.find((l) => l.id === 'l01')!;
    first.unmount();
    renderWith(<AreaPanel {...props} active={safety} />);
    expect(await screen.findByRole('button', { name: /^Safety/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /^People/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('also opens the section of each overlay that is on, and the calculator with a Homes layer (D-177)', () => {
    const safety = META.layers.find((l) => l.id === 'l01')!;
    expect([...(openSections(META, safety, {}, ['dev_apps']) ?? [])]).toEqual(['safety', 'homes']);
    expect(openSections(META, undefined, {}, ['dev_apps'])).toBeNull();
    expect([...(openSections(META, safety, {}, ['unknown']) ?? [])]).toEqual(['safety']);
  });

  it('names the schools and child care centres in the Schools section, private schools marked as rings (D-182)', async () => {
    apiMock.area.mockResolvedValue(AREA);
    const schools = META.layers.find((l) => l.metric === 'eqao_avg')!;
    renderWith(<AreaPanel {...props} active={schools} />);
    const list = await screen.findByRole('heading', { name: 'Schools in and near this area' });
    const items = within(list.parentElement!).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Riverdale Junior Public School');
    expect(items[0]).toHaveTextContent('Toronto DSB');
    expect(items[0]).toHaveTextContent('EQAO 67%');
    expect(items[0]!.querySelector('[data-kind]')).toHaveAttribute('data-kind', 'public');
    expect(items[1]).toHaveTextContent('Riverdale Montessori');
    expect(items[1]).toHaveTextContent('Private');
    expect(items[1]!.querySelector('[data-kind]')).toHaveAttribute('data-kind', 'private');
    expect(within(items[1]!).getByRole('link', { name: 'Website for fees' })).toHaveAttribute('href', 'https://example.ca/');
    const care = screen.getByRole('heading', { name: 'Child care centres within 1 km' });
    expect(care.parentElement).toHaveTextContent('Riverdale Child Care Centre');
    expect(care.parentElement).toHaveTextContent('49 licensed spaces');
    expect(care.parentElement).toHaveTextContent('The 2 closest of 14.');
    // Schools layer: the school list comes first.
    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headings.indexOf('Schools in and near this area')).toBeLessThan(headings.indexOf('Child care centres within 1 km'));
  });

  it('puts the child care list first when the Child care layer is on (D-182)', async () => {
    apiMock.area.mockResolvedValue(AREA);
    const care = META.layers.find((l) => l.metric === 'childcare_count_1km')!;
    renderWith(<AreaPanel {...props} active={care} />);
    await screen.findByRole('heading', { name: 'Child care centres within 1 km' });
    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headings.indexOf('Child care centres within 1 km')).toBeLessThan(headings.indexOf('Schools in and near this area'));
  });

  it('shows five rows, then all of them behind "Show all" (D-182)', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ name: `Centre ${i + 1}`, address: null, spaces: null, distance_m: 100 * (i + 1) }));
    apiMock.area.mockResolvedValue({ ...AREA, nearby_child_care: many });
    const care = META.layers.find((l) => l.metric === 'childcare_count_1km')!;
    renderWith(<AreaPanel {...props} active={care} />);
    const h = await screen.findByRole('heading', { name: 'Child care centres within 1 km' });
    expect(within(h.parentElement!).getAllByRole('listitem')).toHaveLength(5);
    await userEvent.click(within(h.parentElement!).getByRole('button', { name: 'Show all 8 centres' }));
    expect(within(h.parentElement!).getAllByRole('listitem')).toHaveLength(8);
  });

  it('leaves out a missing board or level without a stray separator (D-182)', async () => {
    apiMock.area.mockResolvedValue({ ...AREA, nearby_schools: [{ name: 'No Board School', kind: 'public', level: '', board: null, eqao: null, website: null, distance_m: 100 }] });
    renderWith(<AreaPanel {...props} active={META.layers.find((l) => l.metric === 'eqao_avg')!} />);
    const h = await screen.findByRole('heading', { name: 'Schools in and near this area' });
    const row = within(h.parentElement!).getByRole('listitem');
    expect(row.querySelector('p')).toHaveTextContent(/^EQAO not available$/);
  });
});
