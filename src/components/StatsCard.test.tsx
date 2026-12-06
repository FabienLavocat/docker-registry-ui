import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatsCard } from './StatsCard';

describe('StatsCard', () => {
  it('renders the label, value, caption, and icon', () => {
    render(<StatsCard label="Registry health" value="Healthy" caption="200 OK · 18 ms" icon="verified_user" />);

    expect(screen.getByText('Registry health')).toBeInTheDocument();
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.getByText('200 OK · 18 ms')).toBeInTheDocument();
    expect(screen.getByText('verified_user')).toHaveClass('material-symbols-outlined');
  });

  it('omits the caption when none is provided', () => {
    render(<StatsCard label="Repositories" value="2" icon="folder_open" />);

    expect(screen.getByText('Repositories')).toBeInTheDocument();
    expect(screen.queryByText('registry volume')).not.toBeInTheDocument();
  });
});
