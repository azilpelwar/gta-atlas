import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Metric } from '@/api/types';
import { MetricRow } from './MetricRow';

const m = (value: number | null, status: Metric['status'] = 'ok'): Metric => ({
  label: 'Low income', value, unit: '%', pct_city: null, city_median: null, class: null, year: '2021', source: 'census', status,
});

describe('MetricRow rounded zeros (E-08)', () => {
  it('shows "0 or near 0" with a note when the source rounds', () => {
    render(<MetricRow m={m(0)} city="toronto" rounded />);
    expect(screen.getByText('0 or near 0')).toBeInTheDocument();
    expect(screen.getByText(/Rounded by source/)).toBeInTheDocument();
  });

  it('shows a plain 0 when the source does not round, and other values unchanged', () => {
    const { rerender } = render(<MetricRow m={m(0)} city="toronto" />);
    expect(screen.queryByText('0 or near 0')).not.toBeInTheDocument();
    rerender(<MetricRow m={m(12.5)} city="toronto" rounded />);
    expect(screen.queryByText(/Rounded by source/)).not.toBeInTheDocument();
  });
});
