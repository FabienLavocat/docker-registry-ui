import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DeleteTagDialog } from './DeleteTagDialog';

const defaultProps = {
  reference: 'registry.example.com/nginx:alpine',
  digest: 'sha256:0123456789abcdef',
  deleting: false,
  onCancel: vi.fn(),
  onConfirm: vi.fn(),
};

describe('DeleteTagDialog', () => {
  it('renders the reference, digest, and shared-manifest warning', () => {
    render(<DeleteTagDialog {...defaultProps} />);

    expect(screen.getByRole('dialog', { name: 'Delete this tag?' })).toBeInTheDocument();
    expect(screen.getByText('registry.example.com/nginx:alpine')).toBeInTheDocument();
    expect(screen.getByText('sha256:0123456789abcdef')).toBeInTheDocument();
    expect(screen.getByText(/other tags point to the same manifest digest/i)).toBeInTheDocument();
  });

  it('invokes cancel and confirm callbacks', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<DeleteTagDialog {...defaultProps} onCancel={onCancel} onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Delete tag' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('cancels when Escape is pressed', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<DeleteTagDialog {...defaultProps} onCancel={onCancel} />);

    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('disables actions and ignores Escape while deletion is in progress', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<DeleteTagDialog {...defaultProps} deleting onCancel={onCancel} />);

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled();

    await user.keyboard('{Escape}');
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('renders deletion errors', () => {
    render(<DeleteTagDialog {...defaultProps} error="The registry denied this operation." />);

    expect(screen.getByText('The registry denied this operation.')).toBeInTheDocument();
  });
});
