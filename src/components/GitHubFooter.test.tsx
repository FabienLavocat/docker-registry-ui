import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GitHubFooter } from './GitHubFooter';

describe('GitHubFooter', () => {
  it('links to the project GitHub repository', () => {
    render(<GitHubFooter />);

    const link = screen.getByRole('link', { name: /docker registry ui github repository/i });
    expect(link).toHaveAttribute('href', 'https://github.com/fabien-projects/docker-registry-ui');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });
});
