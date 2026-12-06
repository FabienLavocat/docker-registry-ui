import { createServer } from 'node:http';
import path from 'node:path';
import { lstat, readdir } from 'node:fs/promises';

const dataPath = process.env.REGISTRY_DATA_PATH || '/data';
const port = Number(process.env.PORT || 8080);
const cacheTtlMs = Number(process.env.CACHE_TTL_MS || 60000);

interface UsageResult {
  bytes: number;
  apparentBytes: number;
  fileCount: number;
  directoryCount: number;
}

interface ScanResult extends UsageResult {
  durationMs: number;
}

interface UsageResponse extends ScanResult {
  cached: boolean;
  scannedAt: string;
}

interface UsageCache {
  timestamp: number;
  result: ScanResult;
}

let cache: UsageCache | undefined;
let inFlightScan: Promise<ScanResult> | undefined;

function isNotFoundError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

async function scanUsage(root: string): Promise<UsageResult> {
  let bytes = 0;
  let apparentBytes = 0;
  let fileCount = 0;
  let directoryCount = 0;
  const seenHardlinks = new Set<string>();

  async function walk(entryPath: string): Promise<void> {
    let stat;
    try {
      stat = await lstat(entryPath);
    } catch (error) {
      if (isNotFoundError(error)) {
        return;
      }
      throw error;
    }

    const hardlinkKey = `${stat.dev}:${stat.ino}`;
    const alreadyCounted = stat.nlink > 1 && seenHardlinks.has(hardlinkKey);
    if (stat.nlink > 1) {
      seenHardlinks.add(hardlinkKey);
    }

    if (!alreadyCounted) {
      bytes += stat.blocks ? stat.blocks * 512 : stat.size;
      apparentBytes += stat.size;
    }

    if (stat.isDirectory()) {
      directoryCount += 1;
      let children: string[] = [];
      try {
        children = await readdir(entryPath);
      } catch (error) {
        if (isNotFoundError(error)) {
          return;
        }
        throw error;
      }

      for (const child of children) {
        await walk(path.join(entryPath, child));
      }
    } else {
      fileCount += 1;
    }
  }

  await walk(root);
  return { bytes, apparentBytes, fileCount, directoryCount };
}

async function getUsage(): Promise<UsageResponse> {
  const now = Date.now();
  if (cache && now - cache.timestamp < cacheTtlMs) {
    return { ...cache.result, cached: true, scannedAt: new Date(cache.timestamp).toISOString() };
  }

  if (!inFlightScan) {
    const startedAt = process.hrtime.bigint();
    inFlightScan = scanUsage(dataPath)
      .then((result) => {
        const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
        cache = {
          timestamp: Date.now(),
          result: {
            ...result,
            durationMs: Math.round(durationMs),
          },
        };
        return cache.result;
      })
      .finally(() => {
        inFlightScan = undefined;
      });
  }

  const result = await inFlightScan;
  return { ...result, cached: false, scannedAt: new Date().toISOString() };
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;

  if ((pathname !== '/size' && pathname !== '/registry-meta/size') || request.method !== 'GET') {
    response.writeHead(404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'not found' }));
    return;
  }

  try {
    const usage = await getUsage();
    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    response.end(JSON.stringify(usage));
  } catch {
    response.writeHead(500, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'unable to calculate registry disk usage' }));
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`registry stats listening on ${port}, scanning ${dataPath}`);
});
