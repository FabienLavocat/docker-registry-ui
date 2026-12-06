export interface RegistryCredentials {
  registryUrl: string;
  username: string;
  password: string;
}

export interface RepositoryEntry {
  name: string;
  tags: string[];
  error?: string;
}

export interface ImageReference {
  repository: string;
  tag: string;
}

export interface ManifestDetails {
  digest?: string;
  configDigest?: string;
  mediaType?: string;
  size?: number;
  created?: string;
  schemaVersion?: number;
}

export type ManifestSummaryMap = Record<string, ManifestDetails | null>;

export interface RegistryHealth {
  ok: boolean;
  httpStatus?: number;
  statusText?: string;
  latencyMs: number;
  error?: string;
  checkedAt: string;
}

export interface RegistryDiskUsage {
  bytes: number;
  apparentBytes: number;
  fileCount: number;
  directoryCount: number;
  durationMs: number;
  cached: boolean;
  scannedAt: string;
}
