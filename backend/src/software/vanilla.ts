import path from 'node:path';
import { downloadFile, pickChecksum, reportBytes, USER_AGENT } from '../download.js';
import { inferRequiredJavaForMcVersion } from '../javaManager.js';
import type { SoftwareVersion } from '../types.js';

const MANIFEST_URL =
  'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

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
    downloads?: { server?: { url: string; size?: number; sha1?: string } };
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

  onProgress?.(10, `Downloading ${jarFile}...`);

  await downloadFile(serverDownload.url, destPath, {
    checksum: pickChecksum({ sha1: serverDownload.sha1 }),
    sizeHint: serverDownload.size,
    onProgress: reportBytes(jarFile, 10, 98, onProgress),
  });
  onProgress?.(100, `Installed Vanilla ${version}`);
  return { jarFile, requiredJava };
}
