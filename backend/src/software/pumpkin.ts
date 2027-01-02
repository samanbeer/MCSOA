import fs from 'node:fs';
import path from 'node:path';
import { extractForeignArchive, replaceDir } from '../archive.js';
import { downloadFile, reportBytes, USER_AGENT } from '../download.js';
import { readServerProperties } from '../properties.js';
import { DATA_DIR, getServerDir, store } from '../store.js';
import type { ServerConfig, SoftwareVersion } from '../types.js';
import type { InstalledSoftware } from './index.js';

/*
 * Pumpkin (https://github.com/Pumpkin-MC/Pumpkin, GPL v3) is a Minecraft server that needs no Java.
 * On a phone from 2015 with 2 GB of memory it starts in a second and uses a tenth of the memory of
 * Paper. Windows and macOS get the files of its project. Its files for Linux need a newer system
 * than many devices have, and there are none for 32-bit ARM, so MCSOA builds these from the same
 * source. A workflow looks for new versions every day, builds and tries them, and adds them to the
 * list below, so they appear here without an update of MCSOA. See .github/workflows/pumpkin.yml.
 */
const LIST_URL = 'https://github.com/samanbeer/MCSOA/releases/download/pumpkin-builds/pumpkin.json';
const LIST_COPY = path.join(DATA_DIR, 'pumpkin-releases.json');
const LIST_MAX_AGE_MS = 30 * 60_000;
const TRUSTED = /^https:\/\/github\.com\/(?:samanbeer\/MCSOA|Pumpkin-MC\/Pumpkin)\/releases\/download\//;

interface Build {
  /** An archive when its name says so, otherwise the program itself. */
  url: string;
  sha256: string;
  size: number;
}
export interface PumpkinRelease {
  minecraft: string;
  /** Version of Pumpkin. */
  version: string;
  builds: Record<string, Build>;
}

/** For phones that are offline, or as long as the list cannot be read. */
const BUILT_IN: PumpkinRelease = {
  minecraft: '26.4.1',
  version: '0.3.1+26.4.1-26.70',
  builds: {
    'linux-arm': {
      url: 'https://github.com/samanbeer/MCSOA/releases/download/pumpkin-armv7-v2/pumpkin-armv7.tar.gz',
      sha256: '053b1d44fbbcb76e9ba4487eba2ba36d017be976c87867efc3cad6b112f1a363',
      size: 44_267_688,
    },
  },
};

const PLATFORM = `${process.platform}-${process.arch}`;
/** iOS does not let apps start other programs. */
export const pumpkinRunsHere =
  !process.env.MCSOA_IOS_JVM_BRIDGE &&
  ['linux-arm', 'linux-arm64', 'linux-x64', 'win32-x64', 'darwin-arm64'].includes(PLATFORM);

// Shared by all servers, and not in their folders, where it would make every backup 45 MB larger
const PROGRAMS = path.join(DATA_DIR, 'pumpkin');
const FILE = process.platform === 'win32' ? 'pumpkin.exe' : 'pumpkin';
const CONFIG = 'pumpkin.toml';

/** Named after its content, so that a better build of the same version is downloaded as well. */
const folderOf = (build: Build) => build.sha256.slice(0, 12);

/** Newest first. Leaves out everything that is not complete or not from a known place. */
export function readReleases(json: string, platform: string): PumpkinRelease[] {
  const list = JSON.parse(json) as { releases?: PumpkinRelease[] };
  return (list.releases ?? []).filter((release) => {
    const build = release.builds?.[platform];
    return (
      /^\d+(?:\.\d+)+$/.test(release.minecraft ?? '') &&
      typeof release.version === 'string' &&
      TRUSTED.test(build?.url ?? '') &&
      /^[0-9a-f]{64}$/.test(build?.sha256 ?? '') &&
      Number.isSafeInteger(build?.size)
    );
  });
}

/** The installed version as long as it is known, otherwise the newest for this Minecraft. */
export function chooseRelease(
  releases: PumpkinRelease[],
  minecraft: string,
  installed?: string
): PumpkinRelease | undefined {
  const fitting = releases.filter((r) => r.minecraft === minecraft);
  return fitting.find((r) => r.version === installed) ?? fitting[0];
}

let cached: { releases: PumpkinRelease[]; at: number } | null = null;

async function loadReleases(): Promise<PumpkinRelease[]> {
  if (cached && Date.now() - cached.at < LIST_MAX_AGE_MS) return cached.releases;
  try {
    const res = await fetch(LIST_URL, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const releases = readReleases(text, PLATFORM);
    if (releases.length === 0) throw new Error('The list is empty');
    fs.writeFileSync(LIST_COPY, text);
    cached = { releases, at: Date.now() };
    return releases;
  } catch {
    try {
      return readReleases(fs.readFileSync(LIST_COPY, 'utf-8'), PLATFORM);
    } catch {
      return BUILT_IN.builds[PLATFORM] ? [BUILT_IN] : [];
    }
  }
}

export async function listPumpkinVersions(): Promise<SoftwareVersion[]> {
  const versions = new Set((await loadReleases()).map((r) => r.minecraft));
  if (versions.size === 0) throw new Error('The versions of Pumpkin cannot be loaded right now');
  return [...versions].map((version) => ({ version, type: 'release' as const }));
}

export async function latestPumpkin(minecraft: string): Promise<string | null> {
  return chooseRelease(await loadReleases(), minecraft)?.version ?? null;
}

async function install(
  release: PumpkinRelease,
  onProgress?: (percent: number, message: string) => void
): Promise<string> {
  const build = release.builds[PLATFORM];
  const folder = path.join(PROGRAMS, folderOf(build));
  const program = path.join(folder, FILE);
  if (fs.existsSync(program)) return program;

  const isArchive = build.url.endsWith('.tar.gz');
  const archive = path.join(PROGRAMS, `${folderOf(build)}.tar.gz`);
  const staged = `${folder}.new`;
  try {
    fs.rmSync(staged, { recursive: true, force: true });
    fs.mkdirSync(staged, { recursive: true });
    await downloadFile(build.url, isArchive ? archive : path.join(staged, FILE), {
      checksum: { algorithm: 'sha256', value: build.sha256 },
      sizeHint: build.size,
      onProgress: reportBytes(`Pumpkin ${release.minecraft}`, 5, 85, onProgress),
    });
    if (isArchive) {
      onProgress?.(90, 'Unpacking Pumpkin...');
      await extractForeignArchive(archive, staged, 'tar.gz');
    }
    fs.chmodSync(path.join(staged, FILE), 0o755);
    replaceDir(staged, folder);
  } finally {
    fs.rmSync(archive, { force: true });
    fs.rmSync(staged, { recursive: true, force: true });
  }
  return program;
}

/** Deletes programs that no server uses any more. */
function removeUnused(releases: PumpkinRelease[], keep: PumpkinRelease): void {
  const used = new Set([folderOf(keep.builds[PLATFORM])]);
  for (const cfg of store.list()) {
    const release = cfg.software === 'pumpkin' && chooseRelease(releases, cfg.version, cfg.build);
    if (release) used.add(folderOf(release.builds[PLATFORM]));
  }
  for (const entry of fs.readdirSync(PROGRAMS)) {
    if (used.has(entry.split('.')[0])) continue;
    try {
      fs.rmSync(path.join(PROGRAMS, entry), { recursive: true, force: true });
    } catch {
      // Windows does not delete a program that is running; the next time does
    }
  }
}

export async function downloadPumpkin(
  minecraft: string,
  onProgress?: (percent: number, message: string) => void
): Promise<InstalledSoftware> {
  if (!pumpkinRunsHere) throw new Error('Pumpkin is not available for this device');
  const releases = await loadReleases();
  const release = chooseRelease(releases, minecraft);
  if (!release) throw new Error(`Pumpkin is not available for Minecraft ${minecraft}`);
  await install(release, onProgress);
  removeUnused(releases, release);
  onProgress?.(100, `Installed Pumpkin ${minecraft}`);
  return { jarFile: 'pumpkin', build: release.version, requiredJava: 0 };
}

/** The program of a server, downloaded again when it is missing, such as after a transfer. */
export async function pumpkinProgram(
  cfg: ServerConfig
): Promise<{ program: string; build: string }> {
  if (!pumpkinRunsHere) throw new Error('Pumpkin is not available for this device');
  const release = chooseRelease(await loadReleases(), cfg.version, cfg.build);
  if (!release) throw new Error(`Pumpkin is not available for Minecraft ${cfg.version}`);
  return { program: await install(release), build: release.version };
}

/** Sets one value of a TOML file and leaves the rest alone. An empty section means the top. */
export function setTomlValue(toml: string, section: string, key: string, value: string): string {
  const lines = toml.split(/\r?\n/);
  let start = 0;
  if (section) {
    start = lines.findIndex((l) => l.trim() === `[${section}]`) + 1;
    if (start === 0) return `${toml.trimEnd()}\n\n[${section}]\n${key} = ${value}\n`.trimStart();
  }
  const next = lines.findIndex((l, i) => i >= start && l.trimStart().startsWith('['));
  const end = next === -1 ? lines.length : next;
  const line = lines.findIndex((l, i) => i >= start && i < end && l.startsWith(`${key} =`));
  if (line === -1) lines.splice(start, 0, `${key} = ${value}`);
  else lines[line] = `${key} = ${value}`;
  return lines.join('\n');
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
const DIFFICULTIES = ['Peaceful', 'Easy', 'Normal', 'Hard'];
const GAME_MODES = ['Survival', 'Creative', 'Adventure', 'Spectator'];

/** Everything set in MCSOA is kept in server.properties; Pumpkin has a file of its own. */
export function pumpkinConfig(toml: string, props: Record<string, string>): string {
  const text = (v: string) => JSON.stringify(v);
  const flag = (name: string) => String(props[name] === 'true');
  const number = (name: string, min: number, max: number, fallback: number) => {
    const value = Math.floor(Number(props[name]));
    return String(Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
  };
  const oneOf = (name: string, allowed: string[], fallback: string) => {
    const value = capital(props[name] ?? '');
    return text(allowed.includes(value) ? value : fallback);
  };
  const java = 'networking.java';
  const values: Array<[string, string, string]> = [
    ['', 'default_level_name', text(props['level-name'] || 'world')],
    ['', 'default_difficulty', oneOf('difficulty', DIFFICULTIES, 'Easy')],
    ['', 'default_gamemode', oneOf('gamemode', GAME_MODES, 'Survival')],
    ['', 'force_gamemode', flag('force-gamemode')],
    ['', 'hardcore', flag('hardcore')],
    ['', 'allow_nether', flag('allow-nether')],
    ['', 'allow_flight', flag('allow-flight')],
    ['', 'white_list', flag('white-list')],
    ['', 'enforce_whitelist', flag('enforce-whitelist')],
    ['', 'spawn_protection', number('spawn-protection', 0, 1000, 16)],
    ['logging', 'color', 'false'],
    ['logging', 'banner', 'false'],
    [java, 'address', text(`${props['server-ip'] || '0.0.0.0'}:${props['server-port']}`)],
    [java, 'online_mode', flag('online-mode')],
    [java, 'encryption', flag('online-mode')],
    [java, 'max_players', number('max-players', 1, 1000, 5)],
    [java, 'view_distance', number('view-distance', 2, 32, 5)],
    [java, 'simulation_distance', number('simulation-distance', 2, 32, 4)],
    [java, 'motd', text(props.motd ?? '')],
    ['networking.bedrock', 'enabled', 'false'],
    ['pvp', 'enabled', flag('pvp')],
    // Other server software can open worlds in this format
    ['world.chunk', 'type', text('anvil')],
    ['world.chunk.compression', 'algorithm', text('ZLib')],
    ['world.chunk.compression', 'level', '6'],
    ['update_checker', 'enabled', 'false'],
    ['telemetry', 'enabled', 'false'],
  ];
  if (props['level-seed']) values.push(['', 'seed', text(props['level-seed'])]);
  return values.reduce((result, [section, key, value]) => setTomlValue(result, section, key, value), toml);
}

export function writePumpkinConfig(cfg: ServerConfig, dir: string): void {
  const file = path.join(dir, CONFIG);
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : '';
  fs.writeFileSync(file, pumpkinConfig(old, readServerProperties(dir, cfg.port, cfg.name)));
}

/** "10:52:31  INFO text" in the shape other servers use. Answers to commands have no prefix. */
export function pumpkinLine(line: string): string {
  return `[INFO]: ${line.replace(/^\d\d:\d\d:\d\d\s+[A-Z]+\s+/, '')}`;
}

/** Folder with the lists of operators, banned players and so on. */
export function playerFilesDir(cfg: ServerConfig): string {
  const dir = getServerDir(cfg.id);
  return cfg.software === 'pumpkin' ? path.join(dir, 'data') : dir;
}
