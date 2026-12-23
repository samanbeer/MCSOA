import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import {
  ensureJavaRuntime,
  inferRequiredJavaForMcVersion,
} from '../javaManager.js';
import type { SoftwareVersion } from '../types.js';

const execFileAsync = promisify(execFile);

const PROMOTIONS_URL =
  'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json';
const MAVEN_BASE =
  'https://maven.minecraftforge.net/net/minecraftforge/forge';
const USER_AGENT = 'mc_anything/0.3.0';

interface ForgePromotions {
  promos: Record<string, string>;
}

let promoCache: { data: ForgePromotions; fetchedAt: number } | null = null;

async function fetchPromotions(): Promise<ForgePromotions> {
  if (promoCache && Date.now() - promoCache.fetchedAt < 5 * 60_000) {
    return promoCache.data;
  }
  const res = await fetch(PROMOTIONS_URL, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Forge promotions (HTTP ${res.status})`);
  }
  const data = (await res.json()) as ForgePromotions;
  promoCache = { data, fetchedAt: Date.now() };
  return data;
}

function compareMcVersionsDesc(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a);
}

export async function listForgeVersions(): Promise<SoftwareVersion[]> {
  const data = await fetchPromotions();
  const mcVersions = new Set<string>();
  for (const key of Object.keys(data.promos)) {
    const m = key.match(/^(.+)-(recommended|latest)$/);
    if (m) mcVersions.add(m[1]);
  }
  return Array.from(mcVersions)
    .sort(compareMcVersionsDesc)
    .map((v) => ({
      version: v,
      type: 'release' as const,
    }));
}

export async function downloadForgeServer(
  mcVersion: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<{ jarFile: string; requiredJava: number }> {
  onProgress?.(5, `Resolving Forge build for Minecraft ${mcVersion}...`);
  const data = await fetchPromotions();
  const forgeVer =
    data.promos[`${mcVersion}-recommended`] ??
    data.promos[`${mcVersion}-latest`];

  if (!forgeVer) {
    throw new Error(`No Forge release found for Minecraft ${mcVersion}`);
  }

  const fullVer = `${mcVersion}-${forgeVer}`;
  const installerName = `forge-${fullVer}-installer.jar`;
  const installerUrl = `${MAVEN_BASE}/${fullVer}/${installerName}`;
  const installerPath = path.join(serverDir, installerName);

  fs.mkdirSync(serverDir, { recursive: true });
  onProgress?.(12, `Downloading Forge ${fullVer} installer...`);

  const res = await fetch(installerUrl, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download Forge installer (HTTP ${res.status})`);
  }

  const totalBytes = Number(res.headers.get('content-length') ?? '0');
  let downloaded = 0;
  const stream = Readable.fromWeb(
    res.body as unknown as import('node:stream/web').ReadableStream
  );
  stream.on('data', (chunk: Buffer) => {
    downloaded += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.min(45, 12 + Math.round((downloaded / totalBytes) * 33));
      onProgress?.(pct, `Downloading Forge ${fullVer} installer...`);
    }
  });
  await pipeline(stream, fs.createWriteStream(installerPath));

  const requiredJava = inferRequiredJavaForMcVersion(mcVersion);
  onProgress?.(50, `Preparing Java ${requiredJava} to run Forge installer...`);
  const javaRes = await ensureJavaRuntime(requiredJava);

  onProgress?.(60, `Running Forge ${fullVer} server installer (this may take 20-40s)...`);
  await execFileAsync(
    javaRes.javaPath,
    ['-jar', installerPath, '--installServer'],
    { cwd: serverDir, timeout: 180_000, maxBuffer: 10 * 1024 * 1024 }
  );

  // Clean up installer jar + installer log
  fs.rmSync(installerPath, { force: true });
  fs.rmSync(`${installerPath}.log`, { force: true });

  // Modern Forge (1.17+): uses libraries/net/minecraftforge/forge/<fullVer>/unix_args.txt (or win_args.txt)
  const argsFileName =
    process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt';
  const modernArgsRel = path.posix.join(
    'libraries',
    'net',
    'minecraftforge',
    'forge',
    fullVer,
    argsFileName
  );
  if (fs.existsSync(path.join(serverDir, modernArgsRel))) {
    onProgress?.(100, `Installed Forge ${fullVer}`);
    return { jarFile: `@${modernArgsRel}`, requiredJava };
  }

  // Legacy Forge (<= 1.16.5): generates forge-<fullVer>.jar or forge-<fullVer>-universal.jar
  const entries = fs.readdirSync(serverDir);
  const legacyJar =
    entries.find(
      (f) =>
        f.startsWith(`forge-${fullVer}`) &&
        f.endsWith('.jar') &&
        !f.includes('installer')
    ) ??
    entries.find(
      (f) => f.startsWith('forge-') && f.endsWith('.jar') && !f.includes('installer')
    );

  if (!legacyJar) {
    throw new Error(
      `Forge installer finished, but could not locate server JAR or ${argsFileName}`
    );
  }

  onProgress?.(100, `Installed Forge ${fullVer}`);
  return { jarFile: legacyJar, requiredJava };
}
