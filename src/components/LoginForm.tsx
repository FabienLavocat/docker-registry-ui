import { FormEvent, useState } from 'react';
import type { RegistryCredentials } from '../types';
import { GitHubFooter } from './GitHubFooter';

interface LoginFormProps {
  initialUsername: string;
  loading: boolean;
  error?: string;
  onConnect: (credentials: RegistryCredentials) => void;
}

export function LoginForm({ initialUsername, loading, error, onConnect }: LoginFormProps) {
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onConnect({ registryUrl: window.location.origin, username: username.trim(), password });
  }

  return (
    <div className="login-shell">
      <main className="login-page">
        <section className="login-card" aria-labelledby="login-title">
          <div className="login-brand">
            <span className="material-symbols-outlined">deployed_code</span>
            <span>Docker Registry UI</span>
          </div>
          <div className="login-copy">
            <h1 id="login-title">Sign in to browse the registry catalog</h1>
            <p>Use the htpasswd credentials configured for your private Docker registry.</p>
          </div>

          <form className="login-form" onSubmit={handleSubmit}>
            <label>
              Username
              <input
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="registry user"
                autoComplete="username"
                autoFocus
                required
              />
            </label>

            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••••••"
                autoComplete="current-password"
                required
              />
            </label>

            {error && (
              <div className="error-banner" role="alert">
                {error}
              </div>
            )}

            <button className="primary-button" type="submit" disabled={loading}>
              {loading ? 'Connecting…' : 'Connect to registry'}
            </button>
          </form>
        </section>
      </main>
      <GitHubFooter />
    </div>
  );
}
