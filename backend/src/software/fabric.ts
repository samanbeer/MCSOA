import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { inferRequiredJavaForMcVersion } from '../javaManager.js';
import type { SoftwareVersion } from '../types.js';

const FABRIC_META = 'https://meta.fabricmc.net/v2/versions';
const USER_AGENT = 'mc_anything/0.1.0';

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

export async function downloadFabricJar(
  version: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<{ jarFile: string; requiredJava: number }> {
  onProgress?.(5, `Fetching Fabric loader & installer versions...`);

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

  const url = `${FABRIC_META}/loader/${encodeURIComponent(version)}/${encodeURIComponent(loader)}/${encodeURIComponent(installer)}/server/jar`;

  fs.mkdirSync(serverDir, { recursive: true });
  const jarFile = `fabric-${version}.jar`;
  const destPath = path.join(serverDir, jarFile);

  onProgress?.(15, `Downloading Fabric ${version} (loader ${loader})...`);

  const jarRes = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!jarRes.ok || !jarRes.body) {
    throw new Error(`Failed to download Fabric server JAR (HTTP ${jarRes.status})`);
  }

  const totalBytes = Number(jarRes.headers.get('content-length') ?? '0');
  let downloaded = 0;

  const stream = Readable.fromWeb(
    jarRes.body as unknown as import('node:stream/web').ReadableStream
  );
  stream.on('data', (chunk: Buffer) => {
    downloaded += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.min(98, 15 + Math.round((downloaded / totalBytes) * 83));
      onProgress?.(pct, `Downloading Fabric ${version}...`);
    }
  });

  await pipeline(stream, fs.createWriteStream(destPath));
  onProgress?.(100, `Installed Fabric ${version} (loader ${loader})`);

  return {
    jarFile,
    requiredJava: inferRequiredJavaForMcVersion(version),
  };
}
