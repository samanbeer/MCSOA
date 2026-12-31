import fs from 'node:fs';
import { USER_AGENT } from '../download.js';
import type { SoftwareVersion } from '../types.js';
import type { InstalledSoftware } from './index.js';
import { runLoaderInstaller } from './installer.js';

const PROMOTIONS_URL =
  'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json';
const MAVEN_BASE =
  'https://maven.minecraftforge.net/net/minecraftforge/forge';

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

export async function findForgeBuild(mcVersion: string): Promise<string | null> {
  const { promos } = await fetchPromotions();
  return promos[`${mcVersion}-recommended`] ?? promos[`${mcVersion}-latest`] ?? null;
}

export async function downloadForgeServer(
  mcVersion: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<InstalledSoftware> {
  onProgress?.(5, `Resolving Forge build for Minecraft ${mcVersion}...`);
  const forgeVer = await findForgeBuild(mcVersion);

  if (!forgeVer) {
    throw new Error(`No Forge release found for Minecraft ${mcVersion}`);
  }

  const fullVer = `${mcVersion}-${forgeVer}`;
  const { argsFile, requiredJava } = await runLoaderInstaller({
    label: `Forge ${fullVer}`,
    url: `${MAVEN_BASE}/${fullVer}/forge-${fullVer}-installer.jar`,
    checksum: 'sha1',
    mcVersion,
    serverDir,
    libraryPath: `net/minecraftforge/forge/${fullVer}`,
    onProgress,
  });
  if (argsFile) {
    onProgress?.(100, `Installed Forge ${fullVer}`);
    return { jarFile: argsFile, requiredJava, build: forgeVer };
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
      `Forge installer finished, but could not locate the server JAR`
    );
  }

  onProgress?.(100, `Installed Forge ${fullVer}`);
  return { jarFile: legacyJar, requiredJava, build: forgeVer };
}
