import path from 'node:path';
import { downloadFile, reportBytes, USER_AGENT } from '../download.js';
import { inferRequiredJavaForMcVersion } from '../javaManager.js';
import type { SoftwareVersion } from '../types.js';
import type { InstalledSoftware } from './index.js';

const FABRIC_META = 'https://meta.fabricmc.net/v2/versions';

let gameCache: { data: SoftwareVersion[]; fetchedAt: number } | null = null;

export async function listFabricVersions(
  includeSnapshots = false
): Promise<SoftwareVersion[]> {
  if (!gameCache || Date.now() - gameCache.fetchedAt >= 5 * 60_000) {
    const res = await fetch(`${FABRIC_META}/game`, {
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Fabric game versions (HTTP ${res.status})`);
    }
    const raw = (await res.json()) as Array<{ version: string; stable: boolean }>;
    gameCache = {
      data: raw.map((g) => ({
        version: g.version,
        type: g.stable ? 'release' : 'snapshot',
      })),
      fetchedAt: Date.now(),
    };
  }

  return includeSnapshots
    ? gameCache.data
    : gameCache.data.filter((v) => v.type === 'release');
}

export async function fetchLatestFabric(): Promise<{ loader: string; installer: string }> {
  const [loaderRes, installerRes] = await Promise.all([
    fetch(`${FABRIC_META}/loader`, { headers: { 'User-Agent': USER_AGENT } }),
    fetch(`${FABRIC_META}/installer`, { headers: { 'User-Agent': USER_AGENT } }),
  ]);

  if (!loaderRes.ok || !installerRes.ok) {
    throw new Error('Failed to fetch Fabric loader/installer metadata');
  }

  const loaders = (await loaderRes.json()) as Array<{
    version: string;
    stable: boolean;
  }>;
  const installers = (await installerRes.json()) as Array<{
    version: string;
    stable: boolean;
  }>;

  const loader = loaders.find((l) => l.stable)?.version ?? loaders[0]?.version;
  const installer =
    installers.find((i) => i.stable)?.version ?? installers[0]?.version;

  if (!loader || !installer) {
    throw new Error('Could not resolve Fabric loader or installer version');
  }
  return { loader, installer };
}

export async function downloadFabricJar(
  version: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<InstalledSoftware> {
  onProgress?.(5, `Fetching Fabric loader & installer versions...`);

  const { loader, installer } = await fetchLatestFabric();
  const url = `${FABRIC_META}/loader/${encodeURIComponent(version)}/${encodeURIComponent(loader)}/${encodeURIComponent(installer)}/server/jar`;

  const jarFile = `fabric-${version}.jar`;
  const destPath = path.join(serverDir, jarFile);

  onProgress?.(15, `Downloading Fabric ${version} (loader ${loader})...`);

  // Fabric builds this launcher per request and publishes no checksum for it
  await downloadFile(url, destPath, {
    onProgress: reportBytes(`Fabric ${version}`, 15, 98, onProgress),
  });
  onProgress?.(100, `Installed Fabric ${version} (loader ${loader})`);

  return {
    jarFile,
    build: loader,
    requiredJava: inferRequiredJavaForMcVersion(version),
  };
}
