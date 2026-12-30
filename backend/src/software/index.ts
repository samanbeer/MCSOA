import type { SoftwareId, SoftwareInfo, SoftwareVersion } from '../types.js';
import { downloadFabricJar, listFabricVersions } from './fabric.js';
import { downloadForgeServer, listForgeVersions } from './forge.js';
import { downloadPaperJar, listPaperVersions } from './paper.js';
import { downloadVanillaJar, listVanillaVersions } from './vanilla.js';

export const SOFTWARE_CATALOG: SoftwareInfo[] = [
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
    badge: 'Recommended',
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
    id: 'forge',
    name: 'Forge',
    description:
      'Classic Minecraft modding platform supporting thousands of Forge mods and CurseForge modpacks.',
    badge: 'Mods',
    supportsPlugins: false,
    supportsMods: true,
  },
];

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
    default:
      throw new Error(`Unsupported software: ${software}`);
  }
}

export async function downloadServerSoftware(
  software: SoftwareId,
  version: string,
  serverDir: string,
  onProgress?: (percent: number, message: string) => void
): Promise<{ jarFile: string; requiredJava: number }> {
  switch (software) {
    case 'vanilla':
      return downloadVanillaJar(version, serverDir, onProgress);
    case 'paper':
      return downloadPaperJar(version, serverDir, onProgress);
    case 'fabric':
      return downloadFabricJar(version, serverDir, onProgress);
    case 'forge':
      return downloadForgeServer(version, serverDir, onProgress);
    default:
      throw new Error(`Unsupported software: ${software}`);
  }
}
