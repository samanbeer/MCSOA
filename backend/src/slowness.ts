import fs from 'node:fs';
import path from 'node:path';
import { readServerProperties } from './properties.js';
import { serverManager } from './serverManager.js';
import { getServerDir, store } from './store.js';
import { describeDevice, getSystemStats } from './system.js';

/** Below this players notice that the server does not keep up. */
const SLOW_TPS = 17;
const SAMPLES = 5;
const RECENT_MS = 5 * 60_000;
const PHONE_VIEW = 6;
const PHONE_SIMULATION = 4;

export type CauseId = 'generating' | 'throttled' | 'memory' | 'cpu' | 'distance' | 'overloaded' | 'network';

export interface Cause {
  id: CauseId;
  title: string;
  advice: string;
}

export interface Measurements {
  tps: number | null;
  phone: boolean;
  freeMb: number | null;
  totalMb: number;
  cpuPercent: number;
  /** Highest speed the system allows right now, as a share of what the processor can do. */
  speedLimit: number | null;
  newTerrain: boolean;
  viewDistance: number;
  simulationDistance: number;
}

/** Possible reasons, the most likely first. Empty while there is nothing to judge yet. */
export function findCauses(m: Measurements): Cause[] {
  if (m.tps === null) return [];
  if (m.tps >= SLOW_TPS) {
    return [
      {
        id: 'network',
        title: 'The server keeps up',
        advice:
          'If players still lag, it is most likely the connection. Put the device close to the router, use 5 GHz Wi-Fi and check the ping of the player.',
      },
    ];
  }
  const causes: Cause[] = [];
  if (m.speedLimit !== null && m.speedLimit < 0.8) {
    causes.push({
      id: 'throttled',
      title: 'The processor is slowed down',
      advice: `It may only use ${Math.round(m.speedLimit * 100)} % of its speed, usually because of heat or battery saving. Take the case off, cool the device, plug it in and turn battery saver off.`,
    });
  }
  if (m.newTerrain) {
    causes.push({
      id: 'generating',
      title: 'New terrain is being created',
      advice:
        'This is the hardest work for a server and normal in a new world. It gets better once the area around players exists. Flying into unknown places makes it worse.',
    });
  }
  if (m.freeMb !== null && m.freeMb < Math.max(500, m.totalMb * 0.08)) {
    causes.push({
      id: 'memory',
      title: 'The device is running out of memory',
      advice: `Only ${m.freeMb} MB is free. Close other apps, or give the server less memory in Options.`,
    });
  }
  const far = m.viewDistance > PHONE_VIEW || m.simulationDistance > PHONE_SIMULATION;
  if (m.phone && far) {
    causes.push({
      id: 'distance',
      title: 'Players see far',
      advice: `View distance ${m.viewDistance} and simulation distance ${m.simulationDistance} are a lot for a phone. Try ${PHONE_VIEW} and ${PHONE_SIMULATION}.`,
    });
  }
  if (m.cpuPercent >= 85) {
    causes.push({
      id: 'cpu',
      title: 'The processor is fully busy',
      advice: 'Something uses nearly all of it. Close other apps and games on this device.',
    });
  }
  if (causes.length === 0) {
    causes.push({
      id: 'overloaded',
      title: 'The server has too much to calculate',
      advice: 'Usual reasons are many mobs, big farms, or a heavy plugin or mod. Remove the newest one first.',
    });
  }
  return causes;
}

/** Phones lower the allowed speed of the processor when they are hot. */
export function readSpeedLimit(root = '/sys/devices/system/cpu/cpufreq'): number | null {
  try {
    const read = (dir: string, name: string) =>
      Number(fs.readFileSync(path.join(root, dir, name), 'utf-8'));
    const limits = fs
      .readdirSync(root)
      .filter((dir) => dir.startsWith('policy'))
      .map((dir) => ({ max: read(dir, 'cpuinfo_max_freq'), now: read(dir, 'scaling_max_freq') }))
      .filter(({ max, now }) => max > 0 && now > 0)
      .sort((a, b) => b.max - a.max);
    // The fastest cores matter: Minecraft does most of its work on a single one
    return limits.length > 0 ? limits[0].now / limits[0].max : null;
  } catch {
    return null;
  }
}

/** Whether new files of the map appeared lately. Each holds an area of 512 x 512 blocks. */
export function hasNewTerrain(worldDir: string, now = Date.now()): boolean {
  const dirs = ['region', 'DIM-1/region', 'DIM1/region'].map((d) => path.join(worldDir, d));
  const dimensions = path.join(worldDir, 'dimensions', 'minecraft');
  if (fs.existsSync(dimensions)) {
    for (const name of fs.readdirSync(dimensions)) dirs.push(path.join(dimensions, name, 'region'));
  }
  return dirs.some((dir) => {
    if (!fs.existsSync(dir)) return false;
    return fs.readdirSync(dir).some((file) => {
      if (!file.endsWith('.mca')) return false;
      const stat = fs.statSync(path.join(dir, file), { throwIfNoEntry: false });
      return Boolean(stat) && now - stat!.birthtimeMs < RECENT_MS;
    });
  });
}

export function diagnose(id: string) {
  const cfg = store.get(id)!;
  const view = serverManager.getServerViewById(id)!;
  const device = describeDevice();
  const dir = getServerDir(id);
  const props = readServerProperties(dir, cfg.port, cfg.name);
  const samples = view.status === 'online' ? serverManager.getTpsHistory(id).slice(-SAMPLES) : [];
  const tps = samples.length
    ? Math.round((samples.reduce((sum, s) => sum + s.tps, 0) / samples.length) * 10) / 10
    : null;
  const causes = findCauses({
    tps,
    phone: device.kind === 'phone',
    freeMb: device.freeMb,
    totalMb: device.totalMb,
    cpuPercent: getSystemStats().cpuPercent,
    speedLimit: readSpeedLimit(),
    newTerrain: hasNewTerrain(path.join(dir, props['level-name'] || 'world')),
    viewDistance: Number(props['view-distance']) || 10,
    simulationDistance: Number(props['simulation-distance']) || 10,
  });
  return {
    tps,
    causes,
    suggested: { viewDistance: PHONE_VIEW, simulationDistance: PHONE_SIMULATION },
  };
}
