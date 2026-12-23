import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { inferRequiredJavaForMcVersion } from '../javaManager.js';
import type { SoftwareVersion } from '../types.js';

const PAPER_API = 'https://fill.papermc.io/v3/projects/paper';
const USER_AGENT = 'mc_anything/0.1.0 (https://github.com/mc_anything)';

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

export async function downloadPaperJar(
  version: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<{ jarFile: string; requiredJava: number }> {
  onProgress?.(5, `Fetching Paper ${version} latest build...`);

  const buildRes = await fetch(
    `${PAPER_API}/versions/${encodeURIComponent(version)}/builds/latest`,
    { headers: { 'User-Agent': USER_AGENT } }
  );
  if (!buildRes.ok) {
    throw new Error(
      `Failed to fetch Paper build for ${version} (HTTP ${buildRes.status})`
    );
  }

  const latest = (await buildRes.json()) as {
    id: number;
    downloads?: {
      'server:default'?: { name: string; size?: number; url: string };
    };
  };

  const dl = latest.downloads?.['server:default'];
  if (!dl?.url) {
    throw new Error(`No Paper server JAR available for version ${version}`);
  }

  fs.mkdirSync(serverDir, { recursive: true });
  const jarFile = `paper-${version}.jar`;
  const destPath = path.join(serverDir, jarFile);

  onProgress?.(10, `Downloading Paper ${version} (build #${latest.id})...`);

  const jarRes = await fetch(dl.url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!jarRes.ok || !jarRes.body) {
    throw new Error(`Failed to download Paper JAR (HTTP ${jarRes.status})`);
  }

  const totalBytes =
    Number(jarRes.headers.get('content-length') ?? '0') || dl.size || 0;
  let downloaded = 0;

  const stream = Readable.fromWeb(
    jarRes.body as unknown as import('node:stream/web').ReadableStream
  );
  stream.on('data', (chunk: Buffer) => {
    downloaded += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.min(98, 10 + Math.round((downloaded / totalBytes) * 88));
      onProgress?.(
        pct,
        `Downloading Paper ${version} (${(downloaded / 1048576).toFixed(1)} / ${(totalBytes / 1048576).toFixed(1)} MB)...`
      );
    }
  });

  await pipeline(stream, fs.createWriteStream(destPath));
  onProgress?.(100, `Installed Paper ${version} (build #${latest.id})`);

  return {
    jarFile,
    requiredJava: inferRequiredJavaForMcVersion(version),
  };
}
