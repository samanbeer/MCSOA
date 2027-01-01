import fs from 'node:fs';
import path from 'node:path';

/*
 * Other apps on a rooted phone. Without root Android hides them, and there is no list at all.
 */
const SAMPLE_MS = 1000;
const TICKS_PER_SECOND = 100;
const MAX_APPS = 25;
const MIN_MB = 20;
const OWN_PACKAGE = 'com.mcsoa.app';
// Android's own ranking (oom_score_adj). Up to 200 the user sees or hears the app, 600 is the
// home screen, and negative numbers are parts of the system.
const IN_USE = 200;
const HOME = 600;

export interface PhoneApp {
  package: string;
  memoryMb: number;
  /** Share of the whole processor. */
  cpuPercent: number;
  canStop: boolean;
}

interface Found {
  pids: number[];
  memoryKb: number;
  ticks: number;
  rank: number;
}

/** PRoot only pretends to be root, but /proc tells the truth. */
export function canManageApps(proc = '/proc'): boolean {
  if (process.platform !== 'linux' || process.env.MCSOA_MOBILE !== '1') return false;
  try {
    return /^Uid:\s+0\s/m.test(fs.readFileSync(path.join(proc, 'self', 'status'), 'utf-8'));
  } catch {
    return false;
  }
}

function scan(proc: string): Map<string, Found> {
  const apps = new Map<string, Found>();
  for (const pid of fs.readdirSync(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const read = (name: string) => fs.readFileSync(path.join(proc, pid, name), 'utf-8');
      const status = read('status');
      const appId = Number(status.match(/^Uid:\s+(\d+)/m)?.[1]) % 100_000;
      if (!(appId >= 10_000 && appId < 20_000)) continue;
      // An app names its processes "package" or "package:part"
      const name = read('cmdline').split('\0')[0].split(':')[0].trim();
      if (!/^[a-z]\w*(?:\.\w+)+$/i.test(name) || name === OWN_PACKAGE) continue;
      const rank = Number(read('oom_score_adj'));
      const stat = read('stat');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const app = apps.get(name) ?? { pids: [], memoryKb: 0, ticks: 0, rank };
      app.pids.push(Number(pid));
      app.memoryKb += Number(status.match(/^RssAnon:\s+(\d+)/m)?.[1] ?? 0);
      app.ticks += Number(fields[11]) + Number(fields[12]);
      app.rank = Math.min(app.rank, rank);
      apps.set(name, app);
    } catch {
      // The process has just ended
    }
  }
  return apps;
}

const isStoppable = (app: Found) => app.rank > IN_USE && app.rank !== HOME;

export async function listApps(
  cores: number,
  proc = '/proc',
  sampleMs = SAMPLE_MS
): Promise<PhoneApp[]> {
  const before = scan(proc);
  const startedAt = Date.now();
  await new Promise((r) => setTimeout(r, sampleMs));
  const seconds = (Date.now() - startedAt) / 1000;
  return [...scan(proc)]
    .filter(([, app]) => app.rank >= 0)
    .map(([name, app]) => {
      const used = Math.max(0, app.ticks - (before.get(name)?.ticks ?? app.ticks));
      return {
        package: name,
        memoryMb: Math.round(app.memoryKb / 1024),
        cpuPercent: Math.round((used / TICKS_PER_SECOND / seconds / cores) * 1000) / 10,
        canStop: isStoppable(app),
      };
    })
    .filter((app) => app.memoryMb >= MIN_MB || app.cpuPercent >= 1)
    .sort((a, b) => b.cpuPercent - a.cpuPercent || b.memoryMb - a.memoryMb)
    .slice(0, MAX_APPS);
}

/** Checks the app again: it may have come to the foreground since the list was shown. */
export function stopApp(
  name: string,
  proc = '/proc',
  kill: (pid: number) => void = (pid) => process.kill(pid, 'SIGKILL')
): void {
  const app = scan(proc).get(name);
  if (!app) throw new Error('This app is not running anymore');
  if (!isStoppable(app)) throw new Error('This app is in use or belongs to the system');
  for (const pid of app.pids) {
    try {
      kill(pid);
    } catch {
      // Already gone
    }
  }
}
