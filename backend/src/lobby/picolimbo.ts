import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { cpus } from '../cpu.js';
import { extractForeignArchive, replaceDir } from '../archive.js';
import { cleanConsoleLine } from '../consoleColors.js';
import { downloadFile } from '../download.js';
import { DATA_DIR } from '../store.js';
import type { ServerConfig } from '../types.js';
import { FALL_HEIGHT, SPAWN, lobbySchematic } from './map.js';
import { isLobbyVersion } from './packets.js';

/*
 * The lobby runs on PicoLimbo (https://github.com/Quozul/PicoLimbo, MIT licence), a tiny server
 * that speaks every Minecraft version and needs a few MB of memory.
 */
const VERSION = 'v1.16.1+mc26.4.1';
const BUILDS: Record<string, { file: string; sha256: string }> = {
  'linux-arm64': {
    file: 'pico_limbo_linux-aarch64-musl.tar.gz',
    sha256: '532846d1ac21f98ebc3775efae444573a9e9771bb19f971441553a1d87459699',
  },
  'linux-x64': {
    file: 'pico_limbo_linux-x86_64-musl.tar.gz',
    sha256: '8bbea9f1a405517a5a8caf91860a33521f4d06ab3c2ca2ab1e42c58af4cd5414',
  },
  'darwin-arm64': {
    file: 'pico_limbo_macos-aarch64.tar.gz',
    sha256: 'd05faa098f4ce6edfab63200df1f8d5d9d451ac6ad42aa1380a4f9c8893a21b5',
  },
  'win32-x64': {
    file: 'pico_limbo_windows-x86_64.zip',
    sha256: 'a02008e4e91910c1e2cd172529ec7e83e7fc10a3aa052f036b996274c025d413',
  },
};

const LOBBY_DIR = path.join(DATA_DIR, 'lobby');
const BINARY = path.join(
  LOBBY_DIR,
  VERSION.replace(/\W+/g, '-'),
  process.platform === 'win32' ? 'pico_limbo.exe' : 'pico_limbo'
);

// Enough to run the lobby while the server itself needs everything it can get
const AUTO_MEMORY_MB = 5500;
const AUTO_CORES = 6;
const START_TIMEOUT_MS = 8000;
const LINGER_MS = 30_000;

/** iOS does not let apps start other programs. */
const runsHere =
  !process.env.MCSOA_IOS_JVM_BRIDGE && `${process.platform}-${process.arch}` in BUILDS;

const strongDevice =
  os.totalmem() / 1048576 >= AUTO_MEMORY_MB && cpus().length >= AUTO_CORES;

export function canUseLobby(cfg: ServerConfig): boolean {
  return runsHere && isLobbyVersion(cfg.version);
}

export function isLobbyOn(cfg: ServerConfig): boolean {
  return canUseLobby(cfg) && (cfg.lobby === 'on' || (cfg.lobby !== 'off' && strongDevice));
}

let installing: Promise<void> | null = null;

export function isLobbyInstalled(): boolean {
  return fs.existsSync(BINARY);
}

export function installLobby(): Promise<void> {
  if (isLobbyInstalled()) return Promise.resolve();
  installing ??= (async () => {
    const { file, sha256 } = BUILDS[`${process.platform}-${process.arch}`];
    const archive = path.join(LOBBY_DIR, file);
    const staged = path.join(LOBBY_DIR, '.new');
    try {
      fs.rmSync(staged, { recursive: true, force: true });
      await downloadFile(
        `https://github.com/Quozul/PicoLimbo/releases/download/${encodeURIComponent(VERSION)}/${file}`,
        archive,
        { checksum: { algorithm: 'sha256', value: sha256 } }
      );
      await extractForeignArchive(archive, staged, file.endsWith('.zip') ? 'zip' : 'tar.gz');
      const binary = path.join(staged, path.basename(BINARY));
      if (!fs.existsSync(binary)) throw new Error('The download does not contain the program');
      fs.chmodSync(binary, 0o755);
      replaceDir(staged, path.dirname(BINARY));
    } finally {
      fs.rmSync(archive, { force: true });
      fs.rmSync(staged, { recursive: true, force: true });
      installing = null;
    }
  })();
  return installing;
}

function writeFiles(): string {
  fs.writeFileSync(path.join(LOBBY_DIR, 'lobby.schem'), lobbySchematic());
  const config = path.join(LOBBY_DIR, 'server.toml');
  // No compression: the status of the server is added to the connection on its way
  fs.writeFileSync(
    config,
    `bind = "127.0.0.1:25565"
welcome_message = ""
action_bar = ""
default_game_mode = "adventure"
accept_transfers = true

[world]
spawn_position = [${SPAWN.map((n) => n.toFixed(1)).join(', ')}]
spawn_rotation = [0.0, 0.0]
dimension = "overworld"
time = "noon"

[world.experimental]
view_distance = 4
schematic_file = "lobby.schem"
lock_time = true

[world.boundaries]
enabled = true
min_y = ${FALL_HEIGHT}
teleport_message = ""

[compression]
threshold = -1

[tab_list]
enabled = false
player_listed = true

[boss_bar]
enabled = false

[commands]
spawn = "spawn"
fly = ""
fly_speed = ""
transfer = ""
`
  );
  return config;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

const connect = (port: number) =>
  new Promise<net.Socket | null>((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => resolve(socket));
    socket.once('error', () => resolve(null));
  });

let running: { child: ChildProcess; port: number } | null = null;
let starting: Promise<number> | null = null;
let players = 0;
let linger: NodeJS.Timeout | undefined;

async function start(): Promise<number> {
  await installLobby();
  const config = writeFiles();
  const port = await freePort();
  const child = spawn(BINARY, ['--config', config, '--port', String(port)], {
    cwd: LOBBY_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const read = (chunk: Buffer) => (output = (output + chunk.toString('utf-8')).slice(-600));
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  const mine = { child, port };
  running = mine;
  const ended = () => {
    if (running === mine) running = null;
  };
  child.once('error', ended);
  child.once('exit', ended);
  for (const deadline = Date.now() + START_TIMEOUT_MS; Date.now() < deadline; ) {
    if (running !== mine) break;
    const socket = await connect(port);
    if (socket) {
      socket.destroy();
      return port;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  child.kill();
  throw new Error(`The lobby did not start. ${cleanConsoleLine(output)}`);
}

/** Opens a connection to the lobby, which runs only while somebody is in it. */
export async function enterLobby(): Promise<net.Socket> {
  clearTimeout(linger);
  players++;
  const leave = () => {
    if (--players > 0) return;
    linger = setTimeout(stopLobby, LINGER_MS);
    linger.unref();
  };
  try {
    if (!running || starting) {
      starting ??= start().finally(() => (starting = null));
      await starting;
    }
    const socket = running && (await connect(running.port));
    if (!socket) throw new Error('The lobby does not answer');
    socket.once('close', leave);
    return socket;
  } catch (err) {
    leave();
    throw err;
  }
}

export function stopLobby(): void {
  running?.child.kill();
  running = null;
}

process.once('exit', stopLobby);
