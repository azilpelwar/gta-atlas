import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaceDetail } from '@/api/types';
import { ApiError } from '@/api/client';
import { apiMock } from '@/test/api-mock';
import { META, pending, renderWith } from '@/test/render';
import { PlaceCard } from './PlaceCard';

vi.mock('@/api/client', async (orig) => ({ ...(await orig<typeof import('@/api/client')>()), api: (await import('@/test/api-mock')).apiMock }));

const SCHOOL: PlaceDetail = {
  id: 'ont_schools:100002', type: 'school', name: 'Annex Junior Public School', lat: 43.67, lng: -79.4, source: 'ont_schools',
  address: null, website: null, opening_hours: null,
  facts: { level: 'elementary', board: 'Toronto CDSB', board_type: 'catholic', eqao: 70.5, eqao_year: '2022-2023', g3_reading: 66, g6_math: 45, board_lookup_url: 'https://www.tcdsb.org/school-locator' },
};
const GROCERY: PlaceDetail = {
  id: 'osm:n1', type: 'grocery', name: 'Annex Market 1', lat: 43.67, lng: -79.4, source: 'osm',
  address: '100 Fixture Street', website: 'javascript:alert(1)', opening_hours: 'Mo-Su 08:00-22:00', facts: { wheelchair: 'yes' },
};

describe('PlaceCard (D-183)', () => {
  beforeEach(() => vi.resetAllMocks());

  it('shows the name and kind from the map at once, with a skeleton while details load', () => {
    apiMock.place.mockReturnValue(pending());
    renderWith(<PlaceCard sel={{ id: SCHOOL.id, type: 'school', name: SCHOOL.name }} meta={META} onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: SCHOOL.name })).toBeVisible();
    expect(screen.getByText('Publicly funded school')).toBeVisible();
    expect(screen.getByRole('status', { name: 'Loading details' })).toBeInTheDocument();
  });

  it('lists a school\'s board, EQAO with its year, grade results and the board lookup link', async () => {
    apiMock.place.mockResolvedValue(SCHOOL);
    renderWith(<PlaceCard sel={{ id: SCHOOL.id, type: 'school', name: SCHOOL.name }} meta={META} onClose={vi.fn()} />);
    expect(await screen.findByText('Toronto CDSB')).toBeVisible();
    expect(screen.getByText('Catholic')).toBeVisible();
    expect(screen.getByText('EQAO average').nextElementSibling).toHaveTextContent('71% (2022-2023)');
    expect(screen.getByText('Grade 6 math').nextElementSibling).toHaveTextContent('45%');
    expect(screen.getByRole('link', { name: 'Check the school for an address' })).toHaveAttribute('href', 'https://www.tcdsb.org/school-locator');
    const name = META.sources.find((x) => x.id === 'ont_schools')?.name ?? 'ont_schools';
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/sources#ont_schools');
  });

  it('shows address and hours, and never links a non-http website', async () => {
    apiMock.place.mockResolvedValue(GROCERY);
    renderWith(<PlaceCard sel={{ id: GROCERY.id, type: 'grocery', name: GROCERY.name }} meta={META} onClose={vi.fn()} />);
    expect(await screen.findByText('100 Fixture Street')).toBeVisible();
    expect(screen.getByText('Mo-Su 08:00-22:00')).toBeVisible();
    expect(screen.getByText('Wheelchair access').nextElementSibling).toHaveTextContent('Yes');
    expect(screen.queryByRole('link', { name: 'Website' })).toBeNull();
  });

  it('says so when details fail to load, and keeps the name', async () => {
    apiMock.place.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Place not found'));
    renderWith(<PlaceCard sel={{ id: 'osm:n9', type: 'library', name: 'Annex Library' }} meta={META} onClose={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load more details");
    expect(screen.getByRole('heading', { name: 'Annex Library' })).toBeVisible();
  });

  it('closes with the close button and with Escape', async () => {
    apiMock.place.mockResolvedValue(GROCERY);
    const onClose = vi.fn();
    renderWith(<PlaceCard sel={{ id: GROCERY.id, type: 'grocery', name: GROCERY.name }} meta={META} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close place details' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
