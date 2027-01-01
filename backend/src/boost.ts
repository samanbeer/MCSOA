import fs from 'node:fs';
import path from 'node:path';
import { downloadFile, pickChecksum, USER_AGENT } from './download.js';
import { readServerProperties } from './properties.js';
import { getServerDir } from './store.js';
import type { ServerConfig, SoftwareId } from './types.js';

/**
 * Makes Fabric and NeoForge servers faster with well-known optimisation mods. Measured with 4 players and 400
 * mobs, both took 47 ms per tick without them and 27 ms with them. Most of it comes from ServerCore calculating
 * mobs far from players less often, as Paper does; it ships with that switched off.
 */
const MODS: Partial<Record<SoftwareId, string[]>> = {
  fabric: ['lithium', 'ferrite-core', 'fabric-api', 'servercore'],
  neoforge: ['lithium', 'ferrite-core', 'servercore'],
};
/** On Fabric, ServerCore does not load without these. */
const NEEDED_BY_SERVERCORE = ['fabric-api'];
const MARKER = '.mcsoa-boost.json';
const SERVERCORE_CONFIG = path.join('config', 'servercore', 'config.yml');

interface Marker {
  software: SoftwareId;
  version: string;
  files: string[];
  /** ServerCore was set up once; what somebody changes afterwards is theirs. */
  configured?: boolean;
}

interface ModrinthVersion {
  version_type: string;
  files: Array<{ url: string; filename: string; primary: boolean; hashes?: { sha512?: string } }>;
}

export function supportsBoost(software: SoftwareId): boolean {
  return Boolean(MODS[software]);
}

function readMarker(dir: string): Marker | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, MARKER), 'utf-8')) as Marker;
  } catch {
    return null;
  }
}

function writeMarker(dir: string, marker: Marker): void {
  fs.writeFileSync(path.join(dir, MARKER), JSON.stringify(marker));
}

export function hasBoostWork(cfg: ServerConfig): boolean {
  return Boolean((cfg.boost && MODS[cfg.software]) || readMarker(getServerDir(cfg.id)));
}

/** For modpacks, which bring mods that were tested together. Runs before their files arrive. */
export function dropBoost(serverId: string): void {
  const dir = getServerDir(serverId);
  const marker = readMarker(dir);
  if (marker) removeBoost(dir, marker);
}

/** Removes only the files MCSOA added itself. */
function removeBoost(dir: string, marker: Marker): void {
  for (const file of marker.files) {
    for (const name of [file, `${file}.disabled`]) {
      fs.rmSync(path.join(dir, 'mods', path.basename(name)), { force: true });
    }
  }
  fs.rmSync(path.join(dir, MARKER), { force: true });
}

/** "ferrite-core" matches "ferritecore-7.0.3-fabric.jar" as well as "FerriteCore.jar". */
function isSameMod(file: string, slug: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return plain(file).startsWith(plain(slug));
}

function isInstalled(modsDir: string, slug: string): boolean {
  return fs.existsSync(modsDir) && fs.readdirSync(modsDir).some((f) => isSameMod(f, slug));
}

async function findBuild(slug: string, cfg: ServerConfig) {
  const query = new URLSearchParams({
    loaders: JSON.stringify([cfg.software]),
    game_versions: JSON.stringify([cfg.version]),
  });
  const res = await fetch(`https://api.modrinth.com/v2/project/${slug}/version?${query}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Modrinth answered HTTP ${res.status}`);
  const versions = (await res.json()) as ModrinthVersion[];
  const stable =
    versions.find((v) => v.version_type === 'release') ??
    versions.find((v) => v.version_type === 'beta');
  return stable?.files.find((f) => f.primary) ?? stable?.files[0] ?? null;
}

/** Replaces one top-level block of a YAML file, or adds it, and leaves the rest alone. */
export function setYamlBlock(yaml: string, key: string, block: string): string {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (start === -1) return `${yaml.trimEnd()}\n${block}\n`.trimStart();
  let end = start + 1;
  while (end < lines.length && !/^\S/.test(lines[end])) end++;
  return [...lines.slice(0, start), block, ...lines.slice(end)].join('\n');
}

/**
 * Above 35 ms per tick, ServerCore lowers these step by step and raises them again later. The
 * upper ends are the values chosen for this server, so it never goes beyond them.
 */
export function dynamicBlock(simulation: number, view: number): string {
  const middle = Math.max(3, Math.ceil(simulation * 0.6));
  const steps: Array<[string, number, number, number, number]> = [
    ['CHUNK_TICK_DISTANCE', 10, 6, 1, 15],
    ['MOBCAP_PERCENTAGE', 100, 50, 10, 15],
    ['SIMULATION_DISTANCE', simulation, middle, 1, 15],
    ['CHUNK_TICK_DISTANCE', 6, 3, 1, 15],
    ['MOBCAP_PERCENTAGE', 50, 30, 10, 15],
    ['SIMULATION_DISTANCE', middle, 3, 1, 15],
    ['VIEW_DISTANCE', view, 5, 1, 150],
  ];
  return [
    'dynamic:',
    '  enabled: true',
    '  target-mspt: 35',
    '  dynamic-settings:',
    ...steps
      .filter(([, max, min]) => max > min)
      .flatMap(([setting, max, min, increment, interval]) => [
        `    - setting: '${setting}'`,
        `      max: ${max}`,
        `      min: ${min}`,
        `      increment: ${increment}`,
        `      interval: ${interval}`,
      ]),
  ].join('\n');
}

function configureServerCore(cfg: ServerConfig, dir: string, firstTime: boolean): void {
  const file = path.join(dir, SERVERCORE_CONFIG);
  let yaml = fs.existsSync(file) ? fs.readFileSync(file, 'utf-8').replace(/\r\n/g, '\n') : '';
  // Later runs only follow changed distances, and only while the load control is still on
  if (!firstTime && !/^dynamic:\n(?:[ \t#].*\n|\n)*?[ \t]+enabled: true/m.test(yaml)) return;

  const props = readServerProperties(dir, cfg.port, cfg.name);
  const distance = (key: string, fallback: number) =>
    Math.min(32, Math.max(3, Math.floor(Number(props[key])) || fallback));
  yaml = setYamlBlock(
    yaml,
    'dynamic',
    dynamicBlock(distance('simulation-distance', 10), distance('view-distance', 10))
  );
  if (firstTime) {
    yaml = /^activation-range:/m.test(yaml)
      ? yaml.replace(/^(activation-range:\n(?:[ \t#].*\n|\n)*?[ \t]+enabled: )false/m, '$1true')
      : setYamlBlock(yaml, 'activation-range', 'activation-range:\n  enabled: true');
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, yaml, 'utf-8');
}

/**
 * Brings the mods of a server in line with its setting. Runs before every start; the network is
 * used only when the mods are missing or belong to another version.
 * @returns a message for the console, or null when nothing changed
 */
export async function applyBoost(cfg: ServerConfig): Promise<string | null> {
  const dir = getServerDir(cfg.id);
  const modsDir = path.join(dir, 'mods');
  const marker = readMarker(dir);
  const slugs = MODS[cfg.software];

  if (!cfg.boost || !slugs) {
    if (!marker) return null;
    removeBoost(dir, marker);
    return 'Removed the mods of the speed boost.';
  }

  let message: string | null = null;
  if (marker?.software !== cfg.software || marker.version !== cfg.version) {
    // Everything is looked up first, so that being offline does not leave half of it behind
    const builds = new Map<string, NonNullable<Awaited<ReturnType<typeof findBuild>>>>();
    const own = new Set(marker?.files ?? []);
    for (const slug of slugs) {
      const foreign = isInstalled(modsDir, slug) && ![...own].some((f) => isSameMod(f, slug));
      if (foreign) continue; // Somebody chose a version of this mod; leave it alone
      const build = await findBuild(slug, cfg);
      if (build) builds.set(slug, build);
    }
    const available = (slug: string) => builds.has(slug) || isInstalled(modsDir, slug);
    if (NEEDED_BY_SERVERCORE.some((s) => slugs.includes(s) && !available(s))) {
      builds.delete('servercore');
    }
    if (!builds.has('servercore')) {
      for (const s of NEEDED_BY_SERVERCORE) builds.delete(s);
    }

    if (marker) removeBoost(dir, marker);
    const files: string[] = [];
    const save = () =>
      writeMarker(dir, {
        software: cfg.software,
        version: cfg.version,
        files,
        configured: marker?.configured,
      });
    for (const build of builds.values()) {
      const name = path.basename(build.filename);
      await downloadFile(build.url, path.join(modsDir, name), {
        checksum: pickChecksum(build.hashes),
      });
      files.push(name);
      save();
    }
    save();
    message =
      files.length > 0
        ? `Added mods that make the server faster: ${files.join(', ')}. You can turn this off in Options.`
        : `No speed-up mods are available for ${cfg.software} ${cfg.version} yet.`;
  }
  const current = readMarker(dir);
  if (current && isInstalled(modsDir, 'servercore')) {
    configureServerCore(cfg, dir, !current.configured);
    if (!current.configured) writeMarker(dir, { ...current, configured: true });
  }
  return message;
}
