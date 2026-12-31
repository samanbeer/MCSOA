import path from 'node:path';
import { downloadFile, pickChecksum, reportBytes, USER_AGENT } from '../download.js';
import { inferRequiredJavaForMcVersion } from '../javaManager.js';
import type { SoftwareVersion } from '../types.js';
import type { InstalledSoftware } from './index.js';

const PAPER_API = 'https://fill.papermc.io/v3/projects/paper';

let versionsCache: { data: SoftwareVersion[]; fetchedAt: number } | null = null;

export async function listPaperVersions(
  includeSnapshots = false
): Promise<SoftwareVersion[]> {
  if (!versionsCache || Date.now() - versionsCache.fetchedAt >= 5 * 60_000) {
    const res = await fetch(PAPER_API, {
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch PaperMC versions (HTTP ${res.status})`);
    }

    const data = (await res.json()) as { versions: Record<string, string[]> };
    const flat: SoftwareVersion[] = [];
    for (const groupVersions of Object.values(data.versions)) {
      for (const v of groupVersions) {
        flat.push({
          version: v,
          type: v.includes('-') ? 'snapshot' : 'release',
        });
      }
    }

    versionsCache = { data: flat, fetchedAt: Date.now() };
  }

  return includeSnapshots
    ? versionsCache.data
    : versionsCache.data.filter((v) => v.type === 'release');
}

interface PaperBuild {
  id: number;
  downloads?: {
    'server:default'?: {
      name: string;
      size?: number;
      url: string;
      checksums?: { sha256?: string };
    };
  };
}

export async function fetchLatestPaperBuild(version: string): Promise<PaperBuild> {
  const res = await fetch(`${PAPER_API}/versions/${encodeURIComponent(version)}/builds/latest`, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Paper build for ${version} (HTTP ${res.status})`);
  }
  return (await res.json()) as PaperBuild;
}

export async function downloadPaperJar(
  version: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<InstalledSoftware> {
  onProgress?.(5, `Fetching Paper ${version} latest build...`);

  const latest = await fetchLatestPaperBuild(version);
  const dl = latest.downloads?.['server:default'];
  if (!dl?.url) {
    throw new Error(`No Paper server JAR available for version ${version}`);
  }

  const jarFile = `paper-${version}.jar`;
  const destPath = path.join(serverDir, jarFile);

  onProgress?.(10, `Downloading Paper ${version} (build #${latest.id})...`);

  await downloadFile(dl.url, destPath, {
    checksum: pickChecksum(dl.checksums),
    sizeHint: dl.size,
    onProgress: reportBytes(`Paper ${version}`, 10, 98, onProgress),
  });
  onProgress?.(100, `Installed Paper ${version} (build #${latest.id})`);

  return {
    jarFile,
    build: String(latest.id),
    requiredJava: inferRequiredJavaForMcVersion(version),
  };
}
