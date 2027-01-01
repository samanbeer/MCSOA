import fs from 'node:fs';
import type net from 'node:net';
import path from 'node:path';
import { isEulaAccepted, readServerProperties } from '../properties.js';
import { serverManager } from '../serverManager.js';
import { getServerDir, store } from '../store.js';
import type { ServerConfig } from '../types.js';
import { openGate } from './gate.js';

const TICK_MS = 15_000;
const RETRY_MS = 10_000;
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
  const name = player.toLowerCase();
  if (readNames(dir, 'banned-players.json').includes(name)) return false;
  const invited = [...readNames(dir, 'whitelist.json'), ...readNames(dir, 'ops.json')];
  if (invited.includes(name)) return true;
  if (readServerProperties(dir, cfg.port, cfg.name)['white-list'] === 'true') return false;
  return cfg.wakeFor !== 'known' || readNames(dir, 'usercache.json').includes(name);
}

function expectedWait(id: string): string {
  const took = startTook.get(id);
  return took ? `in about ${Math.max(5, Math.ceil(took / 5000) * 5)} seconds` : 'in a minute';
}

function handleJoin(id: string, player: string): string {
  const cfg = store.get(id);
  const view = serverManager.getServerViewById(id);
  if (!cfg || !view) return 'This server does not exist anymore.';
  if (view.status === 'starting' || view.status === 'installing') {
    return `The server is starting. Join again ${expectedWait(id)}.`;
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
  return `The server was sleeping and is starting now. Join again ${expectedWait(id)}.`;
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
  for (const { id, port } of wanted) {
    if (gates.has(id)) continue;
    const server = openGate(port, {
      motd: () => {
        const view = serverManager.getServerViewById(id);
        const sleeping = view?.status === 'offline';
        return `${view?.name ?? 'Server'}\n${sleeping ? 'Sleeping. Join to start it.' : 'Starting...'}`;
      },
      maxPlayers: () => serverManager.getServerViewById(id)?.playersMax ?? 20,
      versionName: () => store.get(id)?.version ?? 'MCSOA',
      onJoin: (player) => handleJoin(id, player),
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
}
