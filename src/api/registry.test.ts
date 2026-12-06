import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkRegistryHealth, registryHealthError } from './registry';

const credentials = {
  registryUrl: 'http://registry.test',
  username: 'registry-admin',
  password: 'secret',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checkRegistryHealth', () => {
  it('reports a healthy registry for HTTP 200 and includes latency', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200, statusText: 'OK' }));
    vi.stubGlobal('fetch', fetchMock);

    const health = await checkRegistryHealth(credentials);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe('http://registry.test/v2/');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa('registry-admin:secret')}`);
    expect(health.ok).toBe(true);
    expect(health.httpStatus).toBe(200);
    expect(health.statusText).toBe('OK');
    expect(health.latencyMs).toBeGreaterThanOrEqual(1);
  });

  it('reports HTTP authentication failures as unhealthy', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('unauthorized', { status: 401, statusText: 'Unauthorized' }));
    vi.stubGlobal('fetch', fetchMock);

    const health = await checkRegistryHealth(credentials);

    expect(health.ok).toBe(false);
    expect(health.httpStatus).toBe(401);
  });

  it('reports network failures without throwing', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('network unavailable'));
    vi.stubGlobal('fetch', fetchMock);

    const health = await checkRegistryHealth(credentials);

    expect(health.ok).toBe(false);
    expect(health.httpStatus).toBeUndefined();
    expect(health.error).toBe('Unable to reach the registry.');
  });
});

describe('registryHealthError', () => {
  it('maps HTTP statuses to useful connection errors', () => {
    expect(registryHealthError({ ok: false, httpStatus: 401, latencyMs: 1, checkedAt: '' }).message).toMatch(/authentication failed/i);
    expect(registryHealthError({ ok: false, httpStatus: 403, latencyMs: 1, checkedAt: '' }).message).toMatch(/denied/i);
    expect(registryHealthError({ ok: false, httpStatus: 500, latencyMs: 1, checkedAt: '' }).message).toMatch(/HTTP 500/);
    expect(registryHealthError({ ok: false, latencyMs: 1, checkedAt: '' }).message).toMatch(/unable to reach/i);
  });
});
