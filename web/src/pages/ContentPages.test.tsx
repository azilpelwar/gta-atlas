import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { META, renderWith } from '@/test/render';
import { Methodology } from './Methodology';
import { NotFound } from './NotFound';
import { StaticPage } from './StaticPage';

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

  it('NotFound offers a way back to the map', () => {
    renderWith(<NotFound />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /map/i }).length).toBeGreaterThan(0);
  });
});
