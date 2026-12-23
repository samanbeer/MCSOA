import fs from 'node:fs';
import os from 'node:os';
import { DATA_DIR } from './store.js';
import type { SystemStats } from './types.js';

let prevCpuTimes = sampleCpuTimes();
let cachedCpuPercent = 0;
let cachedSystemJavaVersion: number | null = null;

function sampleCpuTimes(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

export function startSystemSampler(onTick?: (stats: SystemStats) => void): NodeJS.Timeout {
  return setInterval(() => {
    const curr = sampleCpuTimes();
    const idleDelta = curr.idle - prevCpuTimes.idle;
    const totalDelta = curr.total - prevCpuTimes.total;
    prevCpuTimes = curr;
    if (totalDelta > 0) {
      cachedCpuPercent = Math.max(
        0,
        Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 100))
      );
    }
    if (onTick) {
      onTick(getSystemStats());
    }
  }, 2500);
}

export function setSystemJavaVersionCache(ver: number | null): void {
  cachedSystemJavaVersion = ver;
}

export function detectLanIp(): string {
  if (process.env.MC_PUBLIC_HOST) {
    return process.env.MC_PUBLIC_HOST;
  }
  const nets = os.networkInterfaces();
  const preferred = ['wlan0', 'eth0', 'en0', 'enp', 'Wi-Fi', 'Ethernet'];
  const candidates: Array<{ name: string; address: string }> = [];

  for (const [name, list] of Object.entries(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({ name, address: net.address });
      }
    }
  }

  for (const pref of preferred) {
    const match = candidates.find((c) =>
      c.name.toLowerCase().startsWith(pref.toLowerCase())
    );
    if (match) return match.address;
  }

  // Prefer private RFC1918 LAN addresses over virtual/docker interfaces
  const lan = candidates.find(
    (c) =>
      c.address.startsWith('192.168.') ||
      c.address.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(c.address)
  );
  if (lan) return lan.address;

  return candidates[0]?.address ?? '127.0.0.1';
}

function getMemoryInfoMb(): { totalMb: number; freeMb: number; usedMb: number } {
  // On Linux, /proc/meminfo MemAvailable gives a much more accurate reading than os.freemem()
  if (process.platform === 'linux') {
    try {
      const meminfo = fs.readFileSync('/proc/meminfo', 'utf-8');
      const totalMatch = meminfo.match(/^MemTotal:\s+(\d+)\s+kB/m);
      const availMatch = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB/m);
      if (totalMatch && availMatch) {
        const totalMb = Math.round(Number(totalMatch[1]) / 1024);
        const freeMb = Math.round(Number(availMatch[1]) / 1024);
        return { totalMb, freeMb, usedMb: Math.max(0, totalMb - freeMb) };
      }
    } catch {
      // Fallback to os module
    }
  }
  const totalMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeMb = Math.round(os.freemem() / (1024 * 1024));
  return { totalMb, freeMb, usedMb: Math.max(0, totalMb - freeMb) };
}

function getDiskInfoGb(): { totalGb: number; freeGb: number; usedGb: number } {
  try {
    const stat = fs.statfsSync(DATA_DIR);
    const totalBytes = Number(stat.blocks) * Number(stat.bsize);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    const totalGb = Math.round((totalBytes / 1e9) * 10) / 10;
    const freeGb = Math.round((freeBytes / 1e9) * 10) / 10;
    const usedGb = Math.max(0, Math.round((totalGb - freeGb) * 10) / 10);
    return { totalGb, freeGb, usedGb };
  } catch {
    return { totalGb: 0, freeGb: 0, usedGb: 0 };
  }
}

export function getRuntimeLabel(): string {
  const bunVer = (globalThis as { Bun?: { version: string } }).Bun?.version;
  if (bunVer) return `Bun ${bunVer}`;
  return `Node ${process.version}`;
}

export function getSystemStats(): SystemStats {
  const mem = getMemoryInfoMb();
  const disk = getDiskInfoGb();
  return {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    runtime: getRuntimeLabel(),
    lanIp: detectLanIp(),
    cpuPercent: cachedCpuPercent,
    cpuCores: os.cpus().length,
    memTotalMb: mem.totalMb,
    memUsedMb: mem.usedMb,
    memFreeMb: mem.freeMb,
    diskTotalGb: disk.totalGb,
    diskUsedGb: disk.usedGb,
    diskFreeGb: disk.freeGb,
    uptimeSec: Math.floor(os.uptime()),
    systemJavaVersion: cachedSystemJavaVersion,
  };
}
