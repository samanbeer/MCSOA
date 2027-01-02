import type { SoftwareId, SoftwareInfo, SoftwareVersion } from '../types.js';
import { downloadFabricJar, fetchLatestFabric, listFabricVersions } from './fabric.js';
import { downloadForgeServer, findForgeBuild, listForgeVersions } from './forge.js';
import { downloadNeoForgeServer, findNeoForgeBuild, listNeoForgeVersions } from './neoforge.js';
import { downloadPaperJar, fetchLatestPaperBuild, listPaperVersions } from './paper.js';
import { downloadPumpkin, listPumpkinVersions, pumpkinBuild, pumpkinRunsHere } from './pumpkin.js';
import { downloadVanillaJar, listVanillaVersions } from './vanilla.js';

const PUMPKIN: SoftwareInfo = {
  id: 'pumpkin',
  name: 'Pumpkin',
  description:
    'Made for older phones: starts in seconds and needs very little memory. It is still being developed, so some things from Minecraft may be missing. Thanks to the Pumpkin-MC team for making it!',
  badge: 'Best for your phone',
  supportsPlugins: false,
  supportsMods: false,
  recommended: true,
};

export const SOFTWARE_CATALOG: SoftwareInfo[] = [
  ...(pumpkinRunsHere ? [PUMPKIN] : []),
  {
    id: 'vanilla',
    name: 'Vanilla',
    description: 'The official unmodified Minecraft server directly from Mojang.',
    badge: 'Official',
    supportsPlugins: false,
    supportsMods: false,
  },
  {
    id: 'paper',
    name: 'Paper',
    description:
      'Faster, smoother version of normal Minecraft that also supports plugins. Best choice for almost every server!',
    badge: pumpkinRunsHere ? 'Plugins' : 'Recommended',
    supportsPlugins: true,
    supportsMods: false,
  },
  {
    id: 'fabric',
    name: 'Fabric',
    description:
      'Lightweight, fast-updating mod loader ideal for performance mods (Lithium, FerriteCore) and modern modpacks.',
    badge: 'Mods',
    supportsPlugins: false,
    supportsMods: true,
  },
  {
    id: 'neoforge',
    name: 'NeoForge',
    description:
      'Modern successor of Forge for Minecraft 1.20.2 and newer. Most new modpacks are built for it.',
    badge: 'Mods',
    supportsPlugins: false,
    supportsMods: true,
  },
  {
    id: 'forge',
    name: 'Forge',
    description:
      'Classic Minecraft modding platform supporting thousands of Forge mods and CurseForge modpacks.',
    badge: 'Mods',
    supportsPlugins: false,
    supportsMods: true,
  },
];

export interface InstalledSoftware {
  jarFile: string;
  /** 0 when it does not need Java. */
  requiredJava: number;
  /** Identifies the build within one Minecraft version; vanilla has only one. */
  build?: string;
}

/** Newest build for a Minecraft version, or null when the software has no separate builds. */
export async function getLatestBuild(
  software: SoftwareId,
  version: string
): Promise<string | null> {
  switch (software) {
    case 'paper':
      return String((await fetchLatestPaperBuild(version)).id);
    case 'fabric':
      return (await fetchLatestFabric()).loader;
    case 'forge':
      return findForgeBuild(version);
    case 'neoforge':
      return findNeoForgeBuild(version);
    case 'pumpkin':
      return pumpkinBuild;
    default:
      return null;
  }
}

export async function listVersionsForSoftware(
  software: SoftwareId,
  includeSnapshots = false
): Promise<SoftwareVersion[]> {
  switch (software) {
    case 'vanilla':
      return listVanillaVersions(includeSnapshots);
    case 'paper':
      return listPaperVersions(includeSnapshots);
    case 'fabric':
      return listFabricVersions(includeSnapshots);
    case 'forge':
      return listForgeVersions();
    case 'neoforge':
      return listNeoForgeVersions();
    case 'pumpkin':
      return listPumpkinVersions();
    default:
      throw new Error(`Unsupported software: ${software}`);
  }
}

export async function downloadServerSoftware(
  software: SoftwareId,
  version: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<InstalledSoftware> {
  switch (software) {
    case 'vanilla':
      return downloadVanillaJar(version, serverDir, onProgress);
    case 'paper':
      return downloadPaperJar(version, serverDir, onProgress);
    case 'fabric':
      return downloadFabricJar(version, serverDir, onProgress);
    case 'forge':
      return downloadForgeServer(version, serverDir, onProgress);
    case 'neoforge':
      return downloadNeoForgeServer(version, serverDir, onProgress);
    case 'pumpkin':
      return downloadPumpkin(version, onProgress);
    default:
      throw new Error(`Unsupported software: ${software}`);
  }
}
