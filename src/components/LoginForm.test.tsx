import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LoginForm } from './LoginForm';

describe('LoginForm', () => {
  it('submits the current origin, trimmed username, and password', async () => {
    const user = userEvent.setup();
    const onConnect = vi.fn();
    render(<LoginForm initialUsername="" loading={false} onConnect={onConnect} />);

    await user.type(screen.getByLabelText(/username/i), '  registry-admin  ');
    await user.type(screen.getByLabelText(/password/i), 'secret');
    await user.click(screen.getByRole('button', { name: /connect to registry/i }));

    expect(onConnect).toHaveBeenCalledOnce();
    expect(onConnect).toHaveBeenCalledWith({
      registryUrl: window.location.origin,
      username: 'registry-admin',
      password: 'secret',
    });
  });

  it('renders an authentication error', () => {
    render(<LoginForm initialUsername="admin" loading={false} error="Authentication failed." onConnect={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Authentication failed.');
  });

  it('disables submission while connecting', () => {
    render(<LoginForm initialUsername="admin" loading onConnect={vi.fn()} />);

    expect(screen.getByRole('button', { name: /connecting/i })).toBeDisabled();
  });
});
