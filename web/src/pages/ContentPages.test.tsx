import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { META, renderWith } from '@/test/render';
import { Methodology } from './Methodology';
import { NotFound } from './NotFound';
import { StaticPage, dataDate } from './StaticPage';

describe('content pages', () => {
  it('Methodology renders its sections without /meta and the layer list with it', () => {
    const { unmount } = renderWith(<Methodology meta={undefined} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Methodology' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ranked within each city' })).toBeInTheDocument();
    unmount();
    renderWith(<Methodology meta={META} />);
    expect(screen.getByText(new RegExp(`Data version ${META.version}`))).toBeInTheDocument();
  });

  it.each(['about', 'privacy', 'disclaimer', 'accessibility'] as const)('%s page has one h1', (page) => {
    renderWith(<StaticPage page={page} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('About shows the live data version date and the author credit, without the York/Halton line', () => {
    renderWith(<StaticPage page="about" meta={META} />);
    const expected = new Intl.DateTimeFormat('en-CA', { dateStyle: 'long', timeZone: 'America/Toronto' }).format(new Date(META.built_at));
    expect(screen.getByText(`Data updated ${expected}.`)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Ankur Zilpelwar' }).every((a) => a.getAttribute('href') === 'https://zilpelwar.com')).toBe(true);
    expect(screen.queryByText(/York Region and Halton Region/)).not.toBeInTheDocument();
  });

  it('About shows a placeholder while /meta loads and still renders without it', () => {
    renderWith(<StaticPage page="about" meta={undefined} metaLoading />);
    expect(screen.queryByText(/Data updated/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Ankur Zilpelwar' }).length).toBeGreaterThan(0);
  });

  it('the site footer credits the author with a link to zilpelwar.com', () => {
    renderWith(<StaticPage page="privacy" />);
    const footer = screen.getByRole('contentinfo');
    const link = within(footer).getByRole('link', { name: 'Ankur Zilpelwar' });
    expect(link).toHaveAttribute('href', 'https://zilpelwar.com');
    expect(footer).toHaveTextContent('Made by Ankur Zilpelwar');
  });

  it('dataDate returns null for a bad timestamp', () => {
    expect(dataDate('not a date')).toBeNull();
  });

  it('NotFound offers a way back to the map', () => {
    renderWith(<NotFound />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /map/i }).length).toBeGreaterThan(0);
  });
});
