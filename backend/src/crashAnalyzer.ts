import fs from 'node:fs';
import path from 'node:path';
import type { ConsoleLine, CrashDiagnosis } from './types.js';

function findMatchingJarInDir(dir: string, modIdOrHint: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const clean = modIdOrHint.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) return null;

  const jars = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.jar'));

  // Exact prefix match first, then substring match
  return (
    jars.find((f) =>
      f.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(clean)
    ) ??
    jars.find((f) =>
      f.toLowerCase().replace(/[^a-z0-9]/g, '').includes(clean)
    ) ??
    null
  );
}

export function analyzeCrash(
  lines: ConsoleLine[],
  serverDir: string
): CrashDiagnosis | null {
  const recent = lines.slice(-150).map((l) => l.text);
  const joined = recent.join('\n');
  const modsDir = path.join(serverDir, 'mods');
  const pluginsDir = path.join(serverDir, 'plugins');

  // 1. HeadlessException (client-only GUI mod trying to open a window)
  if (/java\.awt\.HeadlessException/i.test(joined)) {
    const jarMatch = joined.match(/\[([^\[\]]+\.jar)!?\/?:/i);
    const suspectJar = jarMatch ? path.basename(jarMatch[1]) : null;
    return {
      title: 'Client-Only GUI Mod Crashed the Server',
      explanation: suspectJar
        ? `The mod "${suspectJar}" tried to open a desktop window (Swing/AWT) on a headless server.`
        : 'A client-only mod tried to open a graphical window on a headless server.',
      suspectFile: suspectJar,
      action: suspectJar ? 'disable_mod' : 'open_console',
    };
  }

  // 2. Forge / Fabric missing mod dependency ("Mod X requires Y")
  const depMatch = joined.match(
    /Mod\s+(?:[§?][a-z0-9])?([a-zA-Z0-9_-]+)(?:[§?][a-z0-9])?\s+requires\s+(?:[§?][a-z0-9])?([a-zA-Z0-9_-]+)/i
  );
  if (depMatch) {
    const modId = depMatch[1];
    const reqId = depMatch[2];
    const suspectJar =
      findMatchingJarInDir(modsDir, modId) ??
      findMatchingJarInDir(pluginsDir, modId);
    return {
      title: `Mod "${modId}" Is Missing Dependency "${reqId}"`,
      explanation: suspectJar
        ? `Mod "${modId}" (${suspectJar}) requires "${reqId}" to start. If "${modId}" is a client-only mod, disable it; otherwise install "${reqId}" in Content.`
        : `Mod "${modId}" requires "${reqId}", which is missing or incompatible.`,
      suspectFile: suspectJar,
      action: suspectJar ? 'disable_mod' : 'open_console',
    };
  }

  // 3. Out of Memory
  if (/java\.lang\.OutOfMemoryError/i.test(joined)) {
    return {
      title: 'Server Ran Out of Memory (RAM)',
      explanation:
        'Java exceeded the allocated -Xmx memory limit. Increase the server RAM in Options or reduce view-distance / number of mods.',
      suspectFile: null,
      action: 'increase_ram',
    };
  }

  // 4. Port already in use
  if (/FAILED TO BIND TO PORT|Address already in use|BindException/i.test(joined)) {
    return {
      title: 'Server Port Is Already in Use',
      explanation:
        'Another process or Minecraft server is already using this port. Change the Server Port in Options.',
      suspectFile: null,
      action: 'change_port',
    };
  }

  // 5. Unsupported Java class version
  if (/UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime/i.test(joined)) {
    return {
      title: 'Incompatible Java Version',
      explanation:
        'This Minecraft version or one of its mods requires a different Java version. Try restarting the server so MCSOA can select the matching Java runtime.',
      suspectFile: null,
      action: 'open_console',
    };
  }

  // 6. Generic mod loader error with JAR mention
  if (/LoadingFailedException|ModLoadingException|Mod loading (?:has )?failed|Failed to start the minecraft server|ModResolutionException/i.test(joined)) {
    const jarMatch = joined.match(/([a-zA-Z0-9._+-]+\.jar)/);
    const suspectJar = jarMatch ? findMatchingJarInDir(modsDir, jarMatch[1].replace(/\.jar$/, '')) : null;
    return {
      title: 'Mod Loader Failed to Start',
      explanation:
        'The mod loader encountered a mod conflict or incompatible mod version. Check the Console or Log tab for exact details.',
      suspectFile: suspectJar,
      action: suspectJar ? 'disable_mod' : 'open_console',
    };
  }

  return null;
}
