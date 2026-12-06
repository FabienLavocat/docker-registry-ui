import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ManifestInspector } from './ManifestInspector';

const details = {
  digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  configDigest: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  mediaType: 'application/vnd.oci.image.manifest.v1+json',
  size: 27.7 * 1024 ** 2,
  created: '2026-01-01T12:00:00Z',
  schemaVersion: 2,
};

function mockClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

describe('ManifestInspector', () => {
  beforeEach(() => {
    mockClipboard();
  });

  it('renders an empty state when no image is selected', () => {
    render(<ManifestInspector imageHost="registry.example.com" loading={false} />);

    expect(screen.getByRole('heading', { name: 'Select an image tag' })).toBeInTheDocument();
    expect(screen.getByText(/choose a tag from the catalog/i)).toBeInTheDocument();
  });

  it('renders manifest details for the selected image', () => {
    render(
      <ManifestInspector
        imageHost="registry.example.com"
        selection={{ repository: 'nginx', tag: 'alpine' }}
        details={details}
        loading={false}
      />,
    );

    expect(screen.getByRole('heading', { name: 'nginx:alpine' })).toBeInTheDocument();
    expect(screen.getByText(details.digest)).toBeInTheDocument();
    expect(screen.getByText(details.mediaType)).toBeInTheDocument();
    expect(screen.getByText('27.7 MB')).toBeInTheDocument();
    expect(screen.getByText(/ago\)/)).toBeInTheDocument();
    expect(screen.getByText('docker pull registry.example.com/nginx:alpine')).toBeInTheDocument();
  });

  it('copies the pull command and shows check feedback', async () => {
    const user = userEvent.setup();
    const writeText = mockClipboard();
    render(
      <ManifestInspector
        imageHost="registry.example.com"
        selection={{ repository: 'nginx', tag: 'alpine' }}
        details={details}
        loading={false}
      />,
    );

    const copyButton = screen.getByRole('button', { name: 'Copy pull command' });
    await user.click(copyButton);

    expect(writeText).toHaveBeenCalledWith('docker pull registry.example.com/nginx:alpine');
    await waitFor(() => expect(copyButton).toHaveTextContent('check'));
  });

  it('copies the manifest digest', async () => {
    const user = userEvent.setup();
    const writeText = mockClipboard();
    render(
      <ManifestInspector
        imageHost="registry.example.com"
        selection={{ repository: 'nginx', tag: 'alpine' }}
        details={details}
        loading={false}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(details.digest);
  });

  it('renders loading and error states', () => {
    const { rerender } = render(
      <ManifestInspector
        imageHost="registry.example.com"
        selection={{ repository: 'nginx', tag: 'alpine' }}
        loading
      />,
    );
    expect(screen.getByText(/loading manifest details/i)).toBeInTheDocument();

    rerender(
      <ManifestInspector
        imageHost="registry.example.com"
        selection={{ repository: 'nginx', tag: 'alpine' }}
        loading={false}
        error="Manifest unavailable"
      />,
    );
    expect(screen.getByText('Manifest unavailable')).toBeInTheDocument();
  });
});
