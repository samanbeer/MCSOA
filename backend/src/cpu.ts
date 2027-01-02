import fs from 'node:fs';
import os from 'node:os';

/**
 * Like os.cpus(), which must not be used on Linux: Node reads the speed of every core there, and
 * ends the whole program without a word when a core is switched off at that moment. Phones do that
 * all the time to cool down, and the world that was being played would be lost.
 */
export function cpus(): os.CpuInfo[] {
  const isNodeOnLinux = process.platform === 'linux' && !process.versions.bun;
  return isNodeOnLinux ? readCpus('/') : os.cpus();
}

const read = (file: string): string => {
  try {
    return fs.readFileSync(file, 'utf-8');
  } catch {
    return ''; // Android hides some of these files from apps
  }
};

/** Times of all cores together are in the first one, as they only make sense as a sum here. */
export function readCpus(root: string): os.CpuInfo[] {
  const info = read(`${root}proc/cpuinfo`);
  const stat = read(`${root}proc/stat`);
  // Also counts cores that are switched off right now
  const present = read(`${root}sys/devices/system/cpu/present`).match(/(\d+)\s*$/);
  const count = present
    ? Number(present[1]) + 1
    : stat.match(/^cpu\d/gm)?.length || info.match(/^processor\s*:/gm)?.length || 0;

  const ticks = (stat.match(/^cpu\s+(.+)$/m)?.[1].split(/\s+/) ?? []).map(Number);
  const [user = 0, nice = 0, sys = 0, idle = 0, , irq = 0] = ticks;
  const model = info.match(/^model name\s*:\s*(.+)$/m)?.[1].trim() ?? 'unknown';
  return Array.from({ length: count }, (_, i) => ({
    model,
    speed: 0,
    times: i === 0 ? { user, nice, sys, idle, irq } : { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 },
  }));
}
