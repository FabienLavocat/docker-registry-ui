import { useEffect, useMemo, useRef, useState } from 'react';
import {
  checkRegistryHealth,
  deleteManifest,
  getManifestDetails,
  getRegistryDiskUsage,
  listRepositories,
  listTags,
  registryHealthError,
  RegistryError,
} from './api/registry';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GitHubFooter } from './components/GitHubFooter';
import { LoginForm } from './components/LoginForm';
import { ManifestInspector } from './components/ManifestInspector';
import { RegistryBrowser } from './components/RegistryBrowser';
import { StatsCard } from './components/StatsCard';
import type { ImageReference, ManifestDetails, RegistryCredentials, ManifestSummaryMap, RegistryDiskUsage, RegistryHealth, RepositoryEntry } from './types';
import { formatBytes } from './utils/format';

const connectionStorageKey = 'docker-registry-ui.connection';

interface StoredConnection {
  username?: string;
}

function readStoredConnection(): StoredConnection {
  try {
    return JSON.parse(localStorage.getItem(connectionStorageKey) ?? '{}') as StoredConnection;
  } catch {
    return {};
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof RegistryError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred while contacting the registry.';
}

function imageKey(repository: string, tag: string): string {
  return `${repository}:${tag}`;
}

function healthStatusLabel(health: RegistryHealth): string {
  if (!health.httpStatus) {
    return 'network error';
  }

  const reason = health.statusText || (health.httpStatus === 200 ? 'OK' : '');
  return `${health.httpStatus}${reason ? ` ${reason}` : ''}`;
}

function registryImageHost(registryUrl: string): string {
  const current = new URL(registryUrl);
  const developmentTarget = import.meta.env.VITE_DEV_REGISTRY_ORIGIN as string | undefined;

  if ((current.hostname === 'localhost' || current.hostname === '127.0.0.1') && developmentTarget) {
    try {
      return new URL(developmentTarget).host;
    } catch {
      return current.host;
    }
  }

  return current.host;
}

export default function App() {
  const [storedConnection] = useState(readStoredConnection);
  const [credentials, setCredentials] = useState<RegistryCredentials | null>(null);
  const [entries, setEntries] = useState<RepositoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [lastUpdated, setLastUpdated] = useState<Date>();
  const [selectedImage, setSelectedImage] = useState<ImageReference>();
  const [manifestDetails, setManifestDetails] = useState<ManifestDetails>();
  const [manifestLoading, setManifestLoading] = useState(false);
  const [manifestError, setManifestError] = useState<string>();
  const [diskUsage, setDiskUsage] = useState<RegistryDiskUsage>();
  const [diskUsageStatus, setDiskUsageStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [health, setHealth] = useState<RegistryHealth>();
  const [manifestSummaries, setManifestSummaries] = useState<ManifestSummaryMap>({});
  const manifestRequestId = useRef(0);
  const diskUsageRequestId = useRef(0);
  const manifestSummaryRequestId = useRef(0);

  async function loadDiskUsage(activeCredentials: RegistryCredentials) {
    const requestId = ++diskUsageRequestId.current;
    setDiskUsageStatus('loading');

    try {
      const usage = await getRegistryDiskUsage(activeCredentials);
      if (diskUsageRequestId.current === requestId) {
        setDiskUsage(usage);
        setDiskUsageStatus('ready');
      }
    } catch {
      if (diskUsageRequestId.current === requestId) {
        setDiskUsage(undefined);
        setDiskUsageStatus('error');
      }
    }
  }


  async function loadManifestSummaries(activeCredentials: RegistryCredentials, catalogEntries: RepositoryEntry[]) {
    const requestId = ++manifestSummaryRequestId.current;
    setManifestSummaries({});

    const images = catalogEntries.flatMap((entry) =>
      entry.tags.map((tag) => ({ repository: entry.name, tag })),
    );
    let nextIndex = 0;

    async function worker() {
      while (nextIndex < images.length) {
        const image = images[nextIndex];
        nextIndex += 1;
        const key = imageKey(image.repository, image.tag);

        try {
          const details = await getManifestDetails(activeCredentials, image.repository, image.tag);
          if (manifestSummaryRequestId.current === requestId) {
            setManifestSummaries((current) => ({ ...current, [key]: details }));
          }
        } catch {
          if (manifestSummaryRequestId.current === requestId) {
            setManifestSummaries((current) => ({ ...current, [key]: null }));
          }
        }
      }
    }

    const workerCount = Math.min(4, images.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  useEffect(() => {
    if (!credentials) {
      return undefined;
    }

    const activeCredentials = credentials;
    let active = true;

    async function refreshHealth() {
      const nextHealth = await checkRegistryHealth(activeCredentials);
      if (active) {
        setHealth(nextHealth);
      }
    }

    void refreshHealth();
    const intervalId = window.setInterval(() => void refreshHealth(), 30_000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [credentials]);

  async function connect(nextCredentials: RegistryCredentials) {
    setLoading(true);
    setError(undefined);

    try {
      const nextHealth = await checkRegistryHealth(nextCredentials);
      setHealth(nextHealth);
      if (!nextHealth.ok) {
        throw registryHealthError(nextHealth);
      }

      const repositories = await listRepositories(nextCredentials);
      const nextEntries = await Promise.all(
        repositories.map(async (name): Promise<RepositoryEntry> => {
          try {
            return { name, tags: await listTags(nextCredentials, name) };
          } catch (entryError) {
            return { name, tags: [], error: errorMessage(entryError) };
          }
        }),
      );

      setCredentials(nextCredentials);
      setEntries(nextEntries);
      setLastUpdated(new Date());
      localStorage.setItem(connectionStorageKey, JSON.stringify({ username: nextCredentials.username }));
      void loadDiskUsage(nextCredentials);
      void loadManifestSummaries(nextCredentials, nextEntries);
    } catch (connectionError) {
      setCredentials(null);
      setEntries([]);
      setSelectedImage(undefined);
      setManifestDetails(undefined);
      setError(errorMessage(connectionError));
    } finally {
      setLoading(false);
    }
  }

  async function inspectImage(image: ImageReference) {
    if (!credentials) {
      return;
    }

    const requestId = ++manifestRequestId.current;
    setSelectedImage(image);
    setManifestDetails(undefined);
    setManifestError(undefined);
    setManifestLoading(true);

    try {
      const details = await getManifestDetails(credentials, image.repository, image.tag);
      if (manifestRequestId.current === requestId) {
        setManifestDetails(details);
        setManifestSummaries((current) => ({ ...current, [imageKey(image.repository, image.tag)]: details }));
      }
    } catch (inspectError) {
      if (manifestRequestId.current === requestId) {
        setManifestError(errorMessage(inspectError));
      }
    } finally {
      if (manifestRequestId.current === requestId) {
        setManifestLoading(false);
      }
    }
  }

  async function deleteTag(image: ImageReference): Promise<void> {
    if (!credentials) {
      throw new Error('Connect to the registry before deleting tags.');
    }

    const key = imageKey(image.repository, image.tag);
    let digest = manifestSummaries[key]?.digest;

    if (!digest) {
      const details = await getManifestDetails(credentials, image.repository, image.tag, {
        includeCreated: false,
      });
      digest = details.digest;
      setManifestSummaries((current) => ({ ...current, [key]: details }));
    }

    if (!digest) {
      throw new Error('The manifest digest is unavailable, so this tag cannot be deleted safely.');
    }

    await deleteManifest(credentials, image.repository, digest);

    if (selectedImage?.repository === image.repository && selectedImage.tag === image.tag) {
      setSelectedImage(undefined);
      setManifestDetails(undefined);
      setManifestError(undefined);
    }

    await connect(credentials);
  }

  function disconnect() {
    manifestRequestId.current += 1;
    diskUsageRequestId.current += 1;
    manifestSummaryRequestId.current += 1;
    setCredentials(null);
    setEntries([]);
    setError(undefined);
    setLastUpdated(undefined);
    setSelectedImage(undefined);
    setManifestDetails(undefined);
    setManifestError(undefined);
    setManifestLoading(false);
    setDiskUsage(undefined);
    setDiskUsageStatus('idle');
    setHealth(undefined);
    setManifestSummaries({});
  }

  const repositoryCount = entries.length;
  const imageCount = useMemo(() => entries.reduce((total, entry) => total + entry.tags.length, 0), [entries]);
  const namespaceCount = useMemo(
    () => new Set(entries.map((entry) => entry.name.split('/')[0]).filter(Boolean)).size,
    [entries],
  );

  if (!credentials) {
    return (
      <LoginForm
        initialUsername={storedConnection.username ?? ''}
        loading={loading}
        error={error}
        onConnect={connect}
      />
    );
  }

  const imageHost = registryImageHost(credentials.registryUrl);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="material-symbols-outlined brand-icon" aria-hidden="true">deployed_code</span>
          <strong>Docker Registry UI</strong>
          <span className="connection-pill">
            <span className="status-dot" aria-hidden="true" />
            Connected
          </span>
        </div>
        <div className="topbar-actions">
          <button className="secondary-button" type="button" onClick={() => connect(credentials)} disabled={loading}>
            <span className="material-symbols-outlined">refresh</span>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button className="disconnect-button" type="button" onClick={disconnect}>
            <span className="material-symbols-outlined">power_settings_new</span>
            Disconnect
          </button>
        </div>
      </header>

      <main className="dashboard-main">
        <section className="overview-section" aria-labelledby="overview-heading">
          <div className="overview-heading-row">
            <h1 id="overview-heading">Registry Overview</h1>
            <p>{lastUpdated ? `Catalog synchronized at ${lastUpdated.toLocaleTimeString()}` : 'Catalog reflects live registry data'}</p>
          </div>
          <div className="stats-grid">
            <StatsCard label="Repositories" value={String(repositoryCount)} caption={`namespaces: ${namespaceCount}`} icon="folder_open" />
            <StatsCard label="Tagged images" value={String(imageCount)} caption="live catalog" icon="layers" />
            <StatsCard
              label="Size on disk"
              value={
                diskUsageStatus === 'ready' && diskUsage
                  ? formatBytes(diskUsage.bytes)
                  : diskUsageStatus === 'error'
                    ? '—'
                    : '…'
              }
              caption={diskUsageStatus === 'error' ? 'stats unavailable' : 'registry volume'}
              icon="database"
            />
            <StatsCard
              label="Registry health"
              value={
                health === undefined
                  ? 'Checking…'
                  : health.ok
                    ? 'Healthy'
                    : health.httpStatus
                      ? 'Unhealthy'
                      : 'Unreachable'
              }
              caption={
                health === undefined
                  ? 'GET /v2/'
                  : `${healthStatusLabel(health)} · ${health.latencyMs} ms`
              }
              icon={health?.ok ? 'verified_user' : health === undefined ? 'sync' : 'error'}
            />
          </div>
        </section>

        <div className="workspace-grid">
          <RegistryBrowser
            entries={entries}
            imageHost={imageHost}
            refreshing={loading}
            selectedImage={selectedImage}
            manifestSummaries={manifestSummaries}
            onRefresh={() => connect(credentials)}
            onSelectImage={inspectImage}
            onDeleteTag={deleteTag}
          />
          <ErrorBoundary
            resetKey={selectedImage ? `${selectedImage.repository}:${selectedImage.tag}` : undefined}
            fallback={(
              <aside className="inspector-panel">
                <div className="inline-error">
                  The manifest inspector encountered a rendering error. Select the image again or refresh the catalog.
                </div>
              </aside>
            )}
          >
            <ManifestInspector
              imageHost={imageHost}
              selection={selectedImage}
              details={manifestDetails}
              loading={manifestLoading}
              error={manifestError}
            />
          </ErrorBoundary>
        </div>
      </main>
      <GitHubFooter />
    </div>
  );
}
