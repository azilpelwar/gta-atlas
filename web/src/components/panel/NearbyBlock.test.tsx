import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NearbyResponse } from '@/api/types';
import { apiMock } from '@/test/api-mock';
import { pending, renderWith } from '@/test/render';
import { NearbyBlock } from './NearbyBlock';

vi.mock('@/api/client', async (orig) => ({ ...(await orig<typeof import('@/api/client')>()), api: (await import('@/test/api-mock')).apiMock }));

const BASE: NearbyResponse = {
  point: { lat: 43.7, lng: -79.33 }, covered: true, city: 'toronto', area: null, ct: null, near_border: null,
  schools: { elementary: [], secondary: [] }, private_schools: [],
  hospital: null, grocery: null, park: null, library: null, community_centre: null, child_care: null, rapid_transit: null, highway_onramp: null,
  flood: { status: 'outside', label: 'This address is outside the regulatory flood plain.' },
  noise: { airport_zone: null, highway_m: null, rail_m: null, label: null }, internet: null, dev_apps_1km: null,
  board_lookup_note: 'Confirm your designated school with the board',
};
const pin = { lat: 43.7, lng: -79.33 };

describe('NearbyBlock private schools (D-180)', () => {
  beforeEach(() => vi.resetAllMocks());

  it('shows a skeleton while nearby places load', () => {
    apiMock.nearby.mockReturnValue(pending());
    renderWith(<NearbyBlock pin={pin} />);
    expect(screen.getByRole('status', { name: /loading nearby/i })).toBeInTheDocument();
  });

  it('lists private schools with level and a website link for fees, apart from public schools', async () => {
    apiMock.nearby.mockResolvedValue({ ...BASE, private_schools: [
      { id: 'p1', name: 'Fixture Montessori', level: 'elementary', program: 'Site based only', offers_ossd: false, website: 'https://fixture.example.ca/', distance_m: 420, lat: 43.7, lng: -79.33 },
      { id: 'p2', name: 'Fixture Academy', level: 'elementary and secondary', program: 'Site based only', offers_ossd: true, website: null, distance_m: 1800, lat: 43.7, lng: -79.33 },
    ] });
    renderWith(<NearbyBlock pin={pin} />);
    expect(await screen.findByRole('heading', { name: /private schools within 3 km/i })).toBeInTheDocument();
    expect(screen.getByText('Fixture Montessori')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /website for fees/i });
    expect(link).toHaveAttribute('href', 'https://fixture.example.ca/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/No website listed/)).toBeInTheDocument();
    expect(screen.getByText(/Elementary and secondary/)).toBeInTheDocument();
    expect(screen.getByText(/Ontario does not publish fees/)).toBeInTheDocument();
  });

  it('never turns a non-web address into a link', async () => {
    apiMock.nearby.mockResolvedValue({ ...BASE, private_schools: [
      { id: 'p1', name: 'Odd School', level: 'secondary', program: '', offers_ossd: true, website: 'javascript:alert(1)', distance_m: 100, lat: 43.7, lng: -79.33 },
    ] });
    renderWith(<NearbyBlock pin={pin} />);
    expect(await screen.findByText('Odd School')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /website for fees/i })).toBeNull();
  });

  it('says none nearby when the list is empty', async () => {
    apiMock.nearby.mockResolvedValue(BASE);
    renderWith(<NearbyBlock pin={pin} />);
    expect(await screen.findByRole('heading', { name: /private schools within 3 km/i })).toBeInTheDocument();
    expect(screen.getAllByText(/None nearby|Aucune à proximité/).length).toBeGreaterThan(0);
  });
});
