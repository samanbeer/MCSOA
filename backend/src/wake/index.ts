import fs from 'node:fs';
import type net from 'node:net';
import path from 'node:path';
import { type Status, packetIds } from '../lobby/packets.js';
import {
  enterLobby,
  installLobby,
  isLobbyInstalled,
  isLobbyOn,
  stopLobby,
} from '../lobby/picolimbo.js';
import { hostVisitor } from '../lobby/session.js';
import { isEulaAccepted, readServerProperties, writeServerProperties } from '../properties.js';
import { serverManager } from '../serverManager.js';
import { playerFilesDir } from '../software/pumpkin.js';
import { getServerDir, store } from '../store.js';
import type { ServerConfig } from '../types.js';
import { type JoinAnswer, type Visitor, loginRefusal, openGate } from './gate.js';

const TICK_MS = 15_000;
const RETRY_MS = 10_000;
const LOBBY_RETRY_MS = 10 * 60_000;
/** Paper refuses a second connection from the same address within 4 seconds. */
const MOVE_PAUSE_MS = 4500;
/** Players who were just disconnected by a stop should not start the server again at once. */
const QUIET_AFTER_STOP_MS = 20_000;

interface Gate {
  port: number;
  server: net.Server;
}

const gates = new Map<string, Gate>();
const stoppedAt = new Map<string, number>();
const startedAt = new Map<string, number>();
const startTook = new Map<string, number>();
/** The server process is about to open its port, which has to be free by then. */
const portNeeded = new Set<string>();
const emptySince = new Map<string, number>();
let lobbyTriedAt = 0;
const movedAt = new Map<string, number>();

function readNames(dir: string, file: string): string[] {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8')) as unknown;
    if (!Array.isArray(list)) return [];
    return list.map((entry) => String((entry as { name?: unknown })?.name ?? '').toLowerCase());
  } catch {
    return [];
  }
}

/**
 * The name is not verified at this point, so this only keeps strangers and scanners from waking
 * the server. Whoever joins is checked by the Minecraft server as usual.
 */
export function mayWake(cfg: ServerConfig, player: string): boolean {
  const dir = getServerDir(cfg.id);
  const lists = playerFilesDir(cfg);
  const name = player.toLowerCase();
  if (readNames(lists, 'banned-players.json').includes(name)) return false;
  const invited = [...readNames(lists, 'whitelist.json'), ...readNames(lists, 'ops.json')];
  if (invited.includes(name)) return true;
  if (readServerProperties(dir, cfg.port, cfg.name)['white-list'] === 'true') return false;
  return cfg.wakeFor !== 'known' || readNames(lists, 'usercache.json').includes(name);
}

function expectedWait(id: string): string {
  const took = startTook.get(id);
  return took ? `in about ${Math.max(5, Math.ceil(took / 5000) * 5)} seconds` : 'in a minute';
}

/** What players in the lobby see at the top of their screen. */
export function lobbyStatus(id: string, now = Date.now()): Status & { ready: boolean } {
  const view = serverManager.getServerViewById(id);
  const name = view?.name ?? 'The server';
  if (view?.status === 'online') {
    return { text: `${name} is ready, taking you there`, color: 'green', progress: 1, ready: true };
  }
  if (view?.status === 'installing') {
    const percent = view.installProgress?.percent ?? 0;
    return {
      text: `Preparing ${name} (${percent} %)`,
      color: 'yellow',
      progress: Math.min(1, Math.max(0, percent / 100)),
      ready: false,
    };
  }
  if (view?.status === 'starting') {
    const passed = now - (startedAt.get(id) ?? now);
    const took = startTook.get(id);
    const left = took ? Math.ceil((took - passed) / 1000) : 0;
    const time = left > 0 ? `about ${left} s left` : took ? 'almost there' : `${Math.round(passed / 1000)} s`;
    return {
      text: `${name} is starting: ${time}`,
      color: 'yellow',
      progress: Math.min(0.95, passed / (took ?? 60_000)),
      ready: false,
    };
  }
  return { text: `${name} could not start. Try again later.`, color: 'red', progress: 1, ready: false };
}

/** Players behind the same address, such as one home, are moved one after another. */
export function mayMove(address: string, now = Date.now()): boolean {
  for (const [key, time] of movedAt) if (now - time >= MOVE_PAUSE_MS) movedAt.delete(key);
  if (movedAt.has(address)) return false;
  movedAt.set(address, now);
  return true;
}

/** Lets the player wait in the lobby, or returns null when that is not possible for them. */
function lobbyFor(cfg: ServerConfig, visitor: Visitor): JoinAnswer | null {
  if (!isLobbyOn(cfg) || !isLobbyInstalled() || !packetIds(visitor.protocol)) return null;
  return (client, received) => {
    client.on('error', () => client.destroy());
    enterLobby().then(
      (lobby) => {
        if (client.destroyed) lobby.destroy();
        else {
          const address = `${cfg.id} ${client.remoteAddress}`;
          hostVisitor(client, received, lobby, visitor, () => {
            const status = lobbyStatus(cfg.id);
            return { ...status, ready: status.ready && mayMove(address) };
          });
        }
      },
      (err: Error) => {
        console.warn('[lobby]', err.message);
        client.end(loginRefusal(`The server is starting. Join again ${expectedWait(cfg.id)}.`));
      }
    );
  };
}

function handleJoin(id: string, visitor: Visitor): JoinAnswer {
  const { player } = visitor;
  const cfg = store.get(id);
  const view = serverManager.getServerViewById(id);
  if (!cfg || !view) return 'This server does not exist anymore.';
  if (view.status === 'starting' || view.status === 'installing') {
    return (
      lobbyFor(cfg, visitor) ?? `The server is starting. Join again ${expectedWait(id)}.`
    );
  }
  if (!mayWake(cfg, player)) return 'The server is offline and you cannot start it.';
  if (Date.now() - (stoppedAt.get(id) ?? 0) < QUIET_AFTER_STOP_MS) {
    return 'The server was just stopped. Join again in a moment to start it.';
  }
  serverManager.notify(id, `${player} wants to join, starting the server.`);
  serverManager.startServer(id).catch((err) => {
    const reason = err instanceof Error ? err.message : String(err);
    serverManager.notify(id, `The server could not be started for ${player}: ${reason}`, true);
  });
  return (
    lobbyFor(cfg, visitor) ??
    `The server was sleeping and is starting now. Join again ${expectedWait(id)}.`
  );
}

/** Downloads the lobby ahead of time and lets the server accept the players it sends over. */
function prepareLobby(cfg: ServerConfig): void {
  if (!isLobbyOn(cfg)) return;
  const dir = getServerDir(cfg.id);
  if (readServerProperties(dir, cfg.port, cfg.name)['accepts-transfers'] !== 'true') {
    writeServerProperties(dir, { 'accepts-transfers': 'true' }, cfg.port, cfg.name);
  }
  if (isLobbyInstalled() || Date.now() - lobbyTriedAt < LOBBY_RETRY_MS) return;
  lobbyTriedAt = Date.now();
  installLobby().catch((err: Error) => {
    console.warn('[lobby] Not available, players get a message instead:', err.message);
  });
}

/** Whether the gate should answer on the port of this server right now. */
function wantsGate(cfg: ServerConfig): boolean {
  if (!cfg.wakeOnJoin || portNeeded.has(cfg.id)) return false;
  const status = serverManager.getServerViewById(cfg.id)?.status;
  if (status !== 'offline' && status !== 'starting' && status !== 'installing') return false;
  if (!cfg.jarFile || !isEulaAccepted(getServerDir(cfg.id))) return false;
  // Another server may use the same port while this one sleeps
  return !store.list().some((other) => {
    if (other.id === cfg.id || other.port !== cfg.port) return false;
    const otherStatus = serverManager.getServerViewById(other.id)?.status;
    return gates.has(other.id) || (otherStatus !== 'offline' && otherStatus !== 'crashed');
  });
}

function closeGate(id: string): void {
  const gate = gates.get(id);
  gates.delete(id);
  gate?.server.close();
}

function update(): void {
  for (const [id, gate] of gates) {
    const cfg = store.get(id);
    if (!cfg || cfg.port !== gate.port) closeGate(id);
  }
  // Close first: the port may be needed by another server
  const wanted = store.list().filter((cfg) => {
    const wants = wantsGate(cfg);
    if (!wants) closeGate(cfg.id);
    return wants;
  });
  for (const cfg of wanted) {
    const { id, port } = cfg;
    if (serverManager.getServerViewById(id)?.status === 'offline') prepareLobby(cfg);
    if (gates.has(id)) continue;
    const server = openGate(port, {
      motd: () => {
        const view = serverManager.getServerViewById(id);
        const sleeping = view?.status === 'offline';
        return `${view?.name ?? 'Server'}\n${sleeping ? 'Sleeping. Join to start it.' : 'Starting...'}`;
      },
      maxPlayers: () => serverManager.getServerViewById(id)?.playersMax ?? 20,
      versionName: () => store.get(id)?.version ?? 'MCSOA',
      onJoin: (visitor) => handleJoin(id, visitor),
      onError: (err) => {
        // Usually the old process has not let go of the port yet
        if (gates.get(id)?.server !== server) return;
        closeGate(id);
        console.warn(`[wake] Port ${port} is not free:`, err.message);
        setTimeout(update, RETRY_MS).unref();
      },
    });
    gates.set(id, { port, server });
  }
}

/** Since 1.16 this appears seconds before the port opens. Older versions open it right away. */
const BEFORE_PORT_OPENS = /\bEnvironment: |Starting minecraft server/i;

function startsQuietly(version: string): boolean {
  const [major, minor] = version.split('.').map(Number);
  return major > 1 || minor >= 16;
}

export async function stopWhenEmpty(now = Date.now()): Promise<void> {
  for (const cfg of store.list()) {
    const { id, idleStopMinutes } = cfg;
    const view = serverManager.getServerViewById(id);
    if (!idleStopMinutes || view?.status !== 'online' || view.playersOnline > 0) {
      emptySince.delete(id);
      continue;
    }
    const since = emptySince.get(id);
    if (since === undefined) {
      emptySince.set(id, now);
    } else if (now - since >= idleStopMinutes * 60_000) {
      emptySince.delete(id);
      // Plugins can hide join messages, so the server itself has the last word
      if (!(await serverManager.confirmEmpty(id))) continue;
      serverManager.notify(id, `Nobody has played for ${idleStopMinutes} min, stopping the server.`);
      void serverManager.stopServer(id);
    }
  }
}

export function startWaking(): void {
  serverManager.onEvent((event) => {
    if (event.type === 'server:console') {
      const { serverId, line } = event;
      if (gates.has(serverId) && line.stream !== 'system' && BEFORE_PORT_OPENS.test(line.text)) {
        portNeeded.add(serverId);
        closeGate(serverId);
      }
      return;
    }
    if (event.type === 'server:status') {
      const { serverId: id, state } = event;
      if (state.status === 'starting') {
        if (!startedAt.has(id)) startedAt.set(id, Date.now());
        if (!startsQuietly(store.get(id)?.version ?? '')) portNeeded.add(id);
      } else {
        const since = startedAt.get(id);
        if (state.status === 'online' && since) startTook.set(id, Date.now() - since);
        if (state.status === 'stopping') stoppedAt.set(id, Date.now());
        if (state.status === 'offline' && portNeeded.has(id)) stoppedAt.set(id, Date.now());
        startedAt.delete(id);
        if (state.status === 'offline' || state.status === 'crashed') portNeeded.delete(id);
      }
    } else if (event.type !== 'server:updated' && event.type !== 'server:deleted') {
      return;
    }
    update();
  });
  update();
  let checking = false;
  setInterval(() => {
    if (checking) return;
    checking = true;
    void stopWhenEmpty().finally(() => (checking = false));
  }, TICK_MS).unref();
}

export function stopWaking(): void {
  for (const id of [...gates.keys()]) closeGate(id);
  stopLobby();
}
