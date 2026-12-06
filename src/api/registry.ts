import type { ManifestDetails, RegistryCredentials, RegistryDiskUsage, RegistryHealth } from '../types';

export class RegistryError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'RegistryError';
    this.status = status;
  }
}

const manifestAccept = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

function base64Encode(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function authorizationHeader(credentials: RegistryCredentials): string {
  return `Basic ${base64Encode(`${credentials.username}:${credentials.password}`)}`;
}

function normalizeRegistryUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function endpoint(registryUrl: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }

  return `${normalizeRegistryUrl(registryUrl)}${pathOrUrl}`;
}

function encodeRepositoryName(name: string): string {
  return name.split('/').map(encodeURIComponent).join('/');
}

async function registryRequest(
  credentials: RegistryCredentials,
  pathOrUrl: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', authorizationHeader(credentials));

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(endpoint(credentials.registryUrl, pathOrUrl), {
      ...init,
      headers,
      credentials: 'omit',
    });
  } catch {
    throw new RegistryError('Unable to reach the registry. Check the URL, TLS certificate, and network connection.');
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new RegistryError('Authentication failed. Check your registry username and password.', response.status);
    }

    if (response.status === 403) {
      throw new RegistryError('The registry accepted your credentials but denied this operation.', response.status);
    }

    const body = await response.text().catch(() => '');
    throw new RegistryError(
      `Registry request failed with HTTP ${response.status}${body ? `: ${body.slice(0, 180)}` : ''}`,
      response.status,
    );
  }

  return response;
}

function nextCatalogUrl(linkHeader: string | null): string | null {
  if (!linkHeader) {
    return null;
  }

  const match = linkHeader.match(/<([^>]+)>\s*;\s*rel="next"/);
  return match?.[1] ?? null;
}

export async function checkRegistryHealth(credentials: RegistryCredentials): Promise<RegistryHealth> {
  const startedAt = performance.now();
  const checkedAt = new Date().toISOString();

  try {
    const response = await fetch(endpoint(credentials.registryUrl, '/v2/'), {
      headers: {
        Authorization: authorizationHeader(credentials),
        Accept: 'application/json',
      },
      credentials: 'omit',
    });

    return {
      ok: response.status === 200,
      httpStatus: response.status,
      statusText: response.statusText,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      checkedAt,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      error: 'Unable to reach the registry.',
      checkedAt,
    };
  }
}

export function registryHealthError(health: RegistryHealth): RegistryError {
  if (health.httpStatus === 401) {
    return new RegistryError('Authentication failed. Check your registry username and password.', 401);
  }

  if (health.httpStatus === 403) {
    return new RegistryError('The registry accepted your credentials but denied this operation.', 403);
  }

  if (health.httpStatus) {
    return new RegistryError(`Registry health check failed with HTTP ${health.httpStatus}.`, health.httpStatus);
  }

  return new RegistryError('Unable to reach the registry. Check the URL, TLS certificate, and network connection.');
}

export async function listRepositories(credentials: RegistryCredentials, pageSize = 200): Promise<string[]> {
  const repositories: string[] = [];
  let next: string | null = `/v2/_catalog?n=${pageSize}`;
  const visited = new Set<string>();

  while (next) {
    if (visited.has(next)) {
      break;
    }
    visited.add(next);

    const response = await registryRequest(credentials, next);
    const payload = (await response.json()) as { repositories?: string[] };
    repositories.push(...(payload.repositories ?? []));
    next = nextCatalogUrl(response.headers.get('Link'));
  }

  return repositories.sort((a, b) => a.localeCompare(b));
}

export async function listTags(credentials: RegistryCredentials, repository: string): Promise<string[]> {
  const response = await registryRequest(
    credentials,
    `/v2/${encodeRepositoryName(repository)}/tags/list`,
  );
  const payload = (await response.json()) as { tags?: string[] | null };
  return (payload.tags ?? []).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

interface ManifestPayload {
  schemaVersion?: number;
  mediaType?: string;
  config?: {
    digest?: string;
    size?: number;
  };
  layers?: Array<{
    size?: number;
  }>;
  manifests?: Array<{
    digest?: string;
    size?: number;
    platform?: {
      os?: string;
      architecture?: string;
    };
  }>;
}

export async function getManifestDetails(
  credentials: RegistryCredentials,
  repository: string,
  tag: string,
  options: { includeCreated?: boolean } = {},
): Promise<ManifestDetails> {
  const includeCreated = options.includeCreated ?? true;
  const encodedRepository = encodeRepositoryName(repository);
  const response = await registryRequest(
    credentials,
    `/v2/${encodedRepository}/manifests/${encodeURIComponent(tag)}`,
    {
      headers: {
        Accept: manifestAccept,
      },
    },
  );

  const payload = (await response.json()) as ManifestPayload;
  const digest = response.headers.get('Docker-Content-Digest') ?? undefined;
  const mediaType = payload.mediaType ?? response.headers.get('Content-Type')?.split(';')[0];

  let payloadForImage = payload;
  if (payload.manifests?.length) {
    const preferredManifest =
      payload.manifests.find(
        (manifest) => manifest.platform?.os === 'linux' && manifest.platform.architecture === 'amd64',
      ) ?? payload.manifests[0];

    if (preferredManifest.digest) {
      try {
        const childResponse = await registryRequest(
          credentials,
          `/v2/${encodedRepository}/manifests/${preferredManifest.digest}`,
          {
            headers: {
              Accept: manifestAccept,
            },
          },
        );
        payloadForImage = (await childResponse.json()) as ManifestPayload;
      } catch {
        payloadForImage = payload;
      }
    }
  }

  const layerSize = payloadForImage.layers?.reduce((total, layer) => total + (layer.size ?? 0), 0);
  const size = layerSize === undefined ? undefined : layerSize + (payloadForImage.config?.size ?? 0);

  let created: string | undefined;
  if (includeCreated && payloadForImage.config?.digest) {
    try {
      const configResponse = await registryRequest(
        credentials,
        `/v2/${encodedRepository}/blobs/${payloadForImage.config.digest}`,
      );
      const configPayload = (await configResponse.json()) as { created?: string };
      created = configPayload.created;
    } catch {
      created = undefined;
    }
  }

  return {
    digest,
    configDigest: payloadForImage.config?.digest,
    mediaType,
    size,
    created,
    schemaVersion: payload.schemaVersion,
  };
}

export async function getRegistryDiskUsage(credentials: RegistryCredentials): Promise<RegistryDiskUsage> {
  const response = await registryRequest(credentials, '/registry-meta/size');
  return (await response.json()) as RegistryDiskUsage;
}

export async function deleteManifest(
  credentials: RegistryCredentials,
  repository: string,
  digest: string,
): Promise<void> {
  await registryRequest(
    credentials,
    `/v2/${encodeRepositoryName(repository)}/manifests/${digest}`,
    { method: 'DELETE' },
  );
}
