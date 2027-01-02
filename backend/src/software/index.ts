import { isLowOnMemory } from '../memory.js';
import { describeDevice } from '../system.js';
import type { SoftwareId, SoftwareInfo, SoftwareVersion } from '../types.js';
import { downloadFabricJar, fetchLatestFabric, listFabricVersions } from './fabric.js';
import { downloadForgeServer, findForgeBuild, listForgeVersions } from './forge.js';
import { downloadNeoForgeServer, findNeoForgeBuild, listNeoForgeVersions } from './neoforge.js';
import { downloadPaperJar, fetchLatestPaperBuild, listPaperVersions } from './paper.js';
import { downloadPumpkin, latestPumpkin, listPumpkinVersions, pumpkinRunsHere } from './pumpkin.js';
import { downloadVanillaJar, listVanillaVersions } from './vanilla.js';

/** Old phones are too slow for servers that need Java. */
const needsPumpkin =
  pumpkinRunsHere && (process.arch === 'arm' || isLowOnMemory(describeDevice()));

const PUMPKIN: SoftwareInfo = {
  id: 'pumpkin',
  name: 'Pumpkin',
  description: needsPumpkin
    ? 'Starts in seconds and needs very little memory. Some things from Minecraft are still missing. Thanks, Pumpkin-MC team!'
    : 'Experimental, but extremely good performance on any device. Some things from Minecraft are still missing. Thanks, Pumpkin-MC team!',
  badge: needsPumpkin ? 'Recommended for your device' : 'Experimental',
  supportsPlugins: false,
  supportsMods: false,
  recommended: needsPumpkin,
};

const WITHOUT_MODS: SoftwareInfo[] = [
  {
    id: 'paper',
    name: 'Paper',
    description: 'Runs smoother than Vanilla and supports plugins. The best choice for most servers.',
    badge: needsPumpkin ? 'Plugins' : 'Recommended',
    supportsPlugins: true,
    supportsMods: false,
  },
  {
    id: 'vanilla',
    name: 'Vanilla',
    description: 'The original Minecraft server from Mojang, without any changes.',
    badge: 'Original',
    supportsPlugins: false,
    supportsMods: false,
  },
];

export const SOFTWARE_CATALOG: SoftwareInfo[] = [
  ...(needsPumpkin ? [PUMPKIN] : []),
  ...WITHOUT_MODS,
  ...(pumpkinRunsHere && !needsPumpkin ? [PUMPKIN] : []),
  {
    id: 'fabric',
    name: 'Fabric',
    description: 'Light and fast, and quick to support new Minecraft versions.',
    badge: 'Mods',
    supportsPlugins: false,
    supportsMods: true,
  },
  {
    id: 'neoforge',
    name: 'NeoForge',
    description: 'Most new big modpacks are made for it. Minecraft 1.20.2 and newer.',
    badge: 'Mods',
    supportsPlugins: false,
    supportsMods: true,
  },
  {
    id: 'forge',
    name: 'Forge',
    description: 'The classic choice, with thousands of older mods and modpacks.',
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
      return latestPumpkin(version);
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
