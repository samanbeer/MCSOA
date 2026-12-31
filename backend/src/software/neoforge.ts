import { USER_AGENT } from '../download.js';
import type { SoftwareVersion } from '../types.js';
import type { InstalledSoftware } from './index.js';
import { runLoaderInstaller } from './installer.js';

const VERSIONS_URL =
  'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge';
const MAVEN_BASE = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';

interface NeoForgeBuild {
  build: string;
  minecraft: string;
  numbers: number[];
  beta: boolean;
}

/**
 * NeoForge versions carry the Minecraft version: 20.4.237 is for 1.20.4, 21.0.167 for 1.21 and
 * 26.4.1.9 for 26.4.1. Builds for snapshots follow other patterns and are left out.
 */
export function parseNeoForgeBuild(build: string): NeoForgeBuild | null {
  const m = build.match(/^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(-beta)?$/);
  if (!m) return null;
  const numbers = m.slice(1, 5).filter(Boolean).map(Number);
  const [major, minor, patch] = numbers;
  let minecraft: string;
  if (numbers.length === 3 && major >= 20 && major < 26) {
    minecraft = minor === 0 ? `1.${major}` : `1.${major}.${minor}`;
  } else if (numbers.length === 4 && major >= 26) {
    minecraft = patch === 0 ? `${major}.${minor}` : `${major}.${minor}.${patch}`;
  } else {
    return null;
  }
  return { build, minecraft, numbers, beta: Boolean(m[5]) };
}

function compareNumbers(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Newest first; for each Minecraft version finished builds come before betas. */
export function sortNeoForgeBuilds(builds: string[]): NeoForgeBuild[] {
  return builds
    .map(parseNeoForgeBuild)
    .filter((b) => b !== null)
    .sort((a, b) => {
      if (a.minecraft === b.minecraft && a.beta !== b.beta) return a.beta ? 1 : -1;
      return compareNumbers(b.numbers, a.numbers);
    });
}

let cache: { builds: NeoForgeBuild[]; fetchedAt: number } | null = null;

async function fetchBuilds(): Promise<NeoForgeBuild[]> {
  if (cache && Date.now() - cache.fetchedAt < 5 * 60_000) return cache.builds;
  const res = await fetch(VERSIONS_URL, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Failed to fetch NeoForge versions (HTTP ${res.status})`);
  const data = (await res.json()) as { versions: string[] };
  cache = { builds: sortNeoForgeBuilds(data.versions), fetchedAt: Date.now() };
  return cache.builds;
}

export async function listNeoForgeVersions(): Promise<SoftwareVersion[]> {
  const versions = new Map<string, SoftwareVersion>();
  for (const b of await fetchBuilds()) {
    if (!versions.has(b.minecraft)) {
      versions.set(b.minecraft, { version: b.minecraft, type: b.beta ? 'beta' : 'release' });
    }
  }
  return [...versions.values()];
}

export async function findNeoForgeBuild(mcVersion: string): Promise<string | null> {
  return (await fetchBuilds()).find((b) => b.minecraft === mcVersion)?.build ?? null;
}

export async function downloadNeoForgeServer(
  mcVersion: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<InstalledSoftware> {
  onProgress?.(5, `Resolving NeoForge build for Minecraft ${mcVersion}...`);
  const build = await findNeoForgeBuild(mcVersion);
  if (!build) throw new Error(`No NeoForge release found for Minecraft ${mcVersion}`);

  const { argsFile, requiredJava } = await runLoaderInstaller({
    label: `NeoForge ${build}`,
    url: `${MAVEN_BASE}/${build}/neoforge-${build}-installer.jar`,
    checksum: 'sha256',
    mcVersion,
    serverDir,
    libraryPath: `net/neoforged/neoforge/${build}`,
    onProgress,
  });
  if (!argsFile) throw new Error('The NeoForge installer finished without its launch arguments');
  onProgress?.(100, `Installed NeoForge ${build}`);
  return { jarFile: argsFile, requiredJava, build };
}
