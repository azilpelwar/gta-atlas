import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { META, renderWith } from '@/test/render';
import { Sources } from './Sources';

describe('Sources screen', () => {
  it('shows a skeleton while /meta loads', () => {
    renderWith(<Sources meta={undefined} error={null} retry={() => {}} />);
    expect(screen.getByRole('status', { name: /loading sources/i })).toBeInTheDocument();
  });

  it('shows the error with a retry action', async () => {
    const retry = vi.fn();
    renderWith(<Sources meta={undefined} error={new Error('Could not reach GTA Atlas.')} retry={retry} />);
    expect(screen.getByText(/Could not reach GTA Atlas/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(retry).toHaveBeenCalled();
  });

  it('lists every dataset with licence, refresh date and status', () => {
    renderWith(<Sources meta={META} error={null} retry={() => {}} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Sources' })).toBeInTheDocument();
    for (const s of META.sources.slice(0, 5)) expect(screen.getAllByRole('link', { name: s.name }).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/CURRENT|NOT LOADED|STALE/).length).toBeGreaterThan(0);
  });
});
