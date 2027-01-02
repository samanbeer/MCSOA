import fs from 'node:fs';
import path from 'node:path';
import { extractForeignArchive, replaceDir } from '../archive.js';
import { downloadFile, reportBytes } from '../download.js';
import { readServerProperties } from '../properties.js';
import { DATA_DIR, getServerDir } from '../store.js';
import type { ServerConfig, SoftwareVersion } from '../types.js';
import type { InstalledSoftware } from './index.js';

/*
 * Pumpkin (https://github.com/Pumpkin-MC/Pumpkin, GPL v3) is a Minecraft server that needs no Java.
 * On a phone from 2015 with 2 GB of memory it starts in a second and uses a tenth of the memory of
 * Paper. Its project has no build for 32-bit ARM, so MCSOA makes one from the same source, see
 * .github/workflows/build-pumpkin-armv7.yml.
 */
const VERSION = '0.3.1+26.4.1-26.70';
const MINECRAFT = '26.4.1';
const BUILDS: Record<string, { url: string; sha256: string; size: number }> = {
  'linux-arm': {
    url: 'https://github.com/samanbeer/MCSOA/releases/download/pumpkin-armv7-v2/pumpkin-armv7.tar.gz',
    sha256: '053b1d44fbbcb76e9ba4487eba2ba36d017be976c87867efc3cad6b112f1a363',
    size: 44_267_688,
  },
};
// Shared by all servers, and not in their folders, where it would make every backup 45 MB larger
const PROGRAMS = path.join(DATA_DIR, 'pumpkin');
const CONFIG = 'pumpkin.toml';

const build = BUILDS[`${process.platform}-${process.arch}`];
export const pumpkinRunsHere = Boolean(build);
// Named after its content, so that a better build of the same version is downloaded as well
const PROGRAM = path.join(PROGRAMS, build?.sha256.slice(0, 12) ?? 'none', 'pumpkin');
export const pumpkinBuild = VERSION;

export function listPumpkinVersions(): SoftwareVersion[] {
  return build ? [{ version: MINECRAFT, type: 'release' }] : [];
}

export async function downloadPumpkin(
  version: string,
  onProgress?: (percent: number, message: string) => void
): Promise<InstalledSoftware> {
  if (!build) throw new Error('Pumpkin is not available for this device');
  if (version !== MINECRAFT) throw new Error(`Pumpkin is available for Minecraft ${MINECRAFT} only`);
  const installed: InstalledSoftware = { jarFile: 'pumpkin', build: VERSION, requiredJava: 0 };
  if (fs.existsSync(PROGRAM)) return installed;
  const archive = path.join(PROGRAMS, 'pumpkin.tar.gz');
  const staged = path.join(PROGRAMS, '.new');
  try {
    fs.rmSync(staged, { recursive: true, force: true });
    await downloadFile(build.url, archive, {
      checksum: { algorithm: 'sha256', value: build.sha256 },
      sizeHint: build.size,
      onProgress: reportBytes(`Pumpkin ${version}`, 5, 85, onProgress),
    });
    onProgress?.(90, 'Unpacking Pumpkin...');
    await extractForeignArchive(archive, staged, 'tar.gz');
    fs.chmodSync(path.join(staged, 'pumpkin'), 0o755);
    replaceDir(staged, path.dirname(PROGRAM));
    // Running servers are not disturbed by this, Linux keeps the file for them
    for (const old of fs.readdirSync(PROGRAMS)) {
      if (old !== path.basename(path.dirname(PROGRAM))) {
        fs.rmSync(path.join(PROGRAMS, old), { recursive: true, force: true });
      }
    }
  } finally {
    fs.rmSync(archive, { force: true });
    fs.rmSync(staged, { recursive: true, force: true });
  }
  onProgress?.(100, `Installed Pumpkin ${version}`);
  return installed;
}

/** The program, downloaded again when it is missing, such as after a transfer from another phone. */
export async function pumpkinProgram(): Promise<string> {
  await downloadPumpkin(MINECRAFT);
  return PROGRAM;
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
