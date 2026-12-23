import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { inferRequiredJavaForMcVersion } from '../javaManager.js';
import type { SoftwareVersion } from '../types.js';

const MANIFEST_URL =
  'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const USER_AGENT = 'mc_anything/0.1.0';

interface MojangManifest {
  latest: { release: string; snapshot: string };
  versions: Array<{
    id: string;
    type: string;
    url: string;
    releaseTime: string;
  }>;
}

let manifestCache: { data: MojangManifest; fetchedAt: number } | null = null;

async function fetchManifest(): Promise<MojangManifest> {
  if (manifestCache && Date.now() - manifestCache.fetchedAt < 5 * 60_000) {
    return manifestCache.data;
  }
  const res = await fetch(MANIFEST_URL, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Mojang manifest (HTTP ${res.status})`);
  }
  const data = (await res.json()) as MojangManifest;
  manifestCache = { data, fetchedAt: Date.now() };
  return data;
}

export async function listVanillaVersions(
  includeSnapshots = false
): Promise<SoftwareVersion[]> {
  const manifest = await fetchManifest();
  return manifest.versions
    .filter((v) =>
      includeSnapshots
        ? v.type === 'release' || v.type === 'snapshot'
        : v.type === 'release'
    )
    .map((v) => ({
      version: v.id,
      type: v.type === 'snapshot' ? 'snapshot' : 'release',
      releaseTime: v.releaseTime,
    }));
}

export async function downloadVanillaJar(
  version: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<{ jarFile: string; requiredJava: number }> {
  onProgress?.(5, `Fetching Vanilla ${version} metadata...`);
  const manifest = await fetchManifest();
  const entry = manifest.versions.find((v) => v.id === version);
  if (!entry) {
    throw new Error(`Vanilla version "${version}" not found in Mojang manifest`);
  }

  const metaRes = await fetch(entry.url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!metaRes.ok) {
    throw new Error(`Failed to fetch version metadata (HTTP ${metaRes.status})`);
  }

  const meta = (await metaRes.json()) as {
    downloads?: { server?: { url: string; size?: number } };
    javaVersion?: { majorVersion?: number };
  };

  const serverDownload = meta.downloads?.server;
  if (!serverDownload?.url) {
    throw new Error(`Vanilla version "${version}" does not provide a server JAR`);
  }

  const requiredJava =
    meta.javaVersion?.majorVersion ?? inferRequiredJavaForMcVersion(version);

  const jarFile = `vanilla-${version}.jar`;
  const destPath = path.join(serverDir, jarFile);
  fs.mkdirSync(serverDir, { recursive: true });

  onProgress?.(10, `Downloading ${jarFile}...`);

  const jarRes = await fetch(serverDownload.url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!jarRes.ok || !jarRes.body) {
    throw new Error(`Failed to download Vanilla JAR (HTTP ${jarRes.status})`);
  }

  const totalBytes =
    Number(jarRes.headers.get('content-length') ?? '0') ||
    serverDownload.size ||
    0;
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
        `Downloading ${jarFile} (${(downloaded / 1048576).toFixed(1)} / ${(totalBytes / 1048576).toFixed(1)} MB)...`
      );
    }
  });

  await pipeline(stream, fs.createWriteStream(destPath));
  onProgress?.(100, `Installed Vanilla ${version}`);
  return { jarFile, requiredJava };
}
