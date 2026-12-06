import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ManifestSummaryMap, RepositoryEntry } from '../types';
import { RegistryBrowser } from './RegistryBrowser';

const entries: RepositoryEntry[] = [
  { name: 'nginx', tags: ['alpine', 'latest'] },
  { name: 'team/node', tags: ['20'] },
];

const manifestSummaries: ManifestSummaryMap = {
  'nginx:alpine': {
    digest: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
    configDigest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
    size: 27.7 * 1024 ** 2,
    created: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  'nginx:latest': null,
  'team/node:20': null,
};

function renderBrowser(overrides: Partial<Parameters<typeof RegistryBrowser>[0]> = {}) {
  const props: Parameters<typeof RegistryBrowser>[0] = {
    entries,
    imageHost: 'registry.example.com',
    refreshing: false,
    manifestSummaries,
    onRefresh: vi.fn(),
    onSelectImage: vi.fn(),
    onDeleteTag: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };

  render(<RegistryBrowser {...props} />);
  return props;
}

describe('RegistryBrowser', () => {
  it('expands a repository and selects a tag', async () => {
    const user = userEvent.setup();
    const props = renderBrowser();

    expect(screen.queryByText('registry.example.com/nginx:alpine')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /nginx/ }));

    const reference = screen.getByText('registry.example.com/nginx:alpine');
    expect(reference).toBeInTheDocument();
    expect(screen.getByText('aaaaaaaaaaaa')).toBeInTheDocument();
    expect(screen.getByText('27.7 MB')).toBeInTheDocument();
    expect(screen.getByText('2 hours ago')).toBeInTheDocument();

    await user.click(reference.closest('button')!);
    expect(props.onSelectImage).toHaveBeenCalledWith({ repository: 'nginx', tag: 'alpine' });
  });

  it('filters repositories by repository or tag name', async () => {
    const user = userEvent.setup();
    renderBrowser();

    await user.type(screen.getByRole('searchbox', { name: /filter repositories or tags/i }), '20');

    expect(screen.queryByRole('button', { name: /nginx/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /team\/node/ })).toBeInTheDocument();
  });

  it('shows an empty catalog state', () => {
    renderBrowser({ entries: [] });

    expect(screen.getByRole('heading', { name: 'No repositories yet' })).toBeInTheDocument();
  });

  it('confirms and completes a tag deletion', async () => {
    const user = userEvent.setup();
    const props = renderBrowser();

    await user.click(screen.getByRole('button', { name: /nginx/ }));
    await user.click(screen.getByRole('button', { name: 'Delete registry.example.com/nginx:alpine' }));

    expect(screen.getByRole('dialog', { name: 'Delete this tag?' })).toBeInTheDocument();
    expect(screen.getByText(manifestSummaries['nginx:alpine']!.digest!)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete tag' }));

    expect(props.onDeleteTag).toHaveBeenCalledWith({ repository: 'nginx', tag: 'alpine' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete this tag?' })).not.toBeInTheDocument());
  });

  it('keeps the deletion dialog open and displays an error when deletion fails', async () => {
    const user = userEvent.setup();
    const onDeleteTag = vi.fn().mockRejectedValue(new Error('The registry denied this operation.'));
    renderBrowser({ onDeleteTag });

    await user.click(screen.getByRole('button', { name: /nginx/ }));
    await user.click(screen.getByRole('button', { name: 'Delete registry.example.com/nginx:alpine' }));
    await user.click(screen.getByRole('button', { name: 'Delete tag' }));

    expect(await screen.findByText('The registry denied this operation.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Delete this tag?' })).toBeInTheDocument();
  });

  it('copies an image reference', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderBrowser();

    await user.click(screen.getByRole('button', { name: /nginx/ }));
    await user.click(screen.getByRole('button', { name: 'Copy registry.example.com/nginx:alpine' }));

    expect(writeText).toHaveBeenCalledWith('registry.example.com/nginx:alpine');
  });
});
