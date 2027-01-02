import fs from 'node:fs';
import os from 'node:os';
import { cpus } from './cpu.js';
import { DATA_DIR } from './store.js';
import { type Device, isWeakPhone, maxHeapMb } from './memory.js';
import type { DeviceSpecs, SystemStats, TelemetryPoint } from './types.js';

const MAX_HISTORY = 60;

let prevCpuTimes = sampleCpuTimes();
let cachedCpuPercent = 0;
let cachedSystemJavaVersion: number | null = null;
let cachedLanIp: string | null = null;
let cachedLanIpAt = 0;
let cachedDiskInfo: { totalGb: number; freeGb: number; usedGb: number } | null = null;
let cachedDiskInfoAt = 0;
const telemetryHistory: TelemetryPoint[] = [];

function sampleCpuTimes(): { idle: number; total: number } {
  const all = cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of all) {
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

function readFirstLine(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath, 'utf-8').split(/\r?\n/)[0]?.trim() || null;
  } catch {
    return null;
  }
}

function detectOsName(): string {
  if (process.platform === 'linux') {
    try {
      const content = fs.readFileSync('/etc/os-release', 'utf-8');
      const m = content.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
      if (m) return m[1];
    } catch {
      // ignore
    }
  }
  return `${os.type()} ${os.release()}`;
}

function detectCpuModel(): string {
  const fromOs = cpus()[0]?.model?.trim();
  if (fromOs && fromOs !== 'unknown') return fromOs;

  if (process.platform === 'linux') {
    const soc = readFirstLine('/sys/devices/soc0/machine') || readFirstLine('/sys/devices/soc0/soc_id');
    try {
      const cpuinfo = fs.readFileSync('/proc/cpuinfo', 'utf-8');
      const hw =
        cpuinfo.match(/^Hardware\s*:\s*(.+)$/m)?.[1]?.trim() ||
        cpuinfo.match(/^Model\s*:\s*(.+)$/m)?.[1]?.trim() ||
        cpuinfo.match(/^model name\s*:\s*(.+)$/m)?.[1]?.trim();
      if (hw) return soc && !hw.includes(soc) ? `${hw} (${soc})` : hw;
    } catch {
      // ignore
    }
    if (soc) return `ARM64 SoC (${soc})`;
  }
  return `${process.arch} CPU (${cpus().length} cores)`;
}

function detectCpuFreqMhz(): number | null {
  if (process.platform === 'linux') {
    const khz =
      readFirstLine('/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq') ||
      readFirstLine('/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq');
    if (khz && /^\d+$/.test(khz)) {
      return Math.round(Number(khz) / 1000);
    }
  }
  const speed = cpus()[0]?.speed;
  return speed && speed > 0 ? speed : null;
}

function detectGpuModel(): string | null {
  if (process.platform === 'linux') {
    // Qualcomm Adreno on Android / ARM Linux
    const adreno = readFirstLine('/sys/class/kgsl/kgsl-3d0/gpu_model');
    if (adreno) return `Qualcomm ${adreno}`;

    // ARM Mali
    const mali = readFirstLine('/sys/class/misc/mali0/device/gpuinfo');
    if (mali) return mali;

    // Desktop Linux DRM
    const drmName = readFirstLine('/sys/class/drm/card0/device/product_name');
    if (drmName) return drmName;
  }
  return null;
}

function detectGpuBusyPercent(): number | null {
  if (process.platform !== 'linux') return null;

  // Qualcomm Adreno (Xiaomi/Snapdragon Android)
  const kgsl = readFirstLine('/sys/class/kgsl/kgsl-3d0/gpu_busy_percentage');
  if (kgsl) {
    const m = kgsl.match(/(\d+)/);
    if (m) return Math.min(100, Math.max(0, Number(m[1])));
  }

  // Adreno gpubusy ("busy total")
  const gpubusy = readFirstLine('/sys/class/kgsl/kgsl-3d0/gpubusy');
  if (gpubusy) {
    const parts = gpubusy.split(/\s+/).map(Number);
    if (parts.length === 2 && parts[1] > 0) {
      return Math.min(100, Math.round((parts[0] / parts[1]) * 100));
    }
  }

  // Desktop Linux AMD / Intel DRM
  const drmBusy = readFirstLine('/sys/class/drm/card0/device/gpu_busy_percent');
  if (drmBusy && /^\d+$/.test(drmBusy)) {
    return Math.min(100, Math.max(0, Number(drmBusy)));
  }

  return null;
}

function detectCpuTempC(): number | null {
  if (process.platform !== 'linux') return null;
  const zones = [
    '/sys/class/thermal/thermal_zone0/temp',
    '/sys/class/thermal/thermal_zone1/temp',
  ];
  for (const z of zones) {
    const raw = readFirstLine(z);
    if (raw && /^-?\d+$/.test(raw)) {
      const val = Number(raw);
      const c = val > 1000 ? val / 1000 : val;
      if (c > 0 && c < 130) return Math.round(c * 10) / 10;
    }
  }
  return null;
}

export function setSystemJavaVersionCache(ver: number | null): void {
  cachedSystemJavaVersion = ver;
}

export function detectLanIp(): string {
  if (process.env.MC_PUBLIC_HOST) {
    return process.env.MC_PUBLIC_HOST;
  }
  const now = Date.now();
  if (cachedLanIp && now - cachedLanIpAt < 15_000) {
    return cachedLanIp;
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

  let resolved = candidates[0]?.address ?? '127.0.0.1';
  for (const pref of preferred) {
    const match = candidates.find((c) =>
      c.name.toLowerCase().startsWith(pref.toLowerCase())
    );
    if (match) {
      resolved = match.address;
      break;
    }
  }
  if (resolved === (candidates[0]?.address ?? '127.0.0.1')) {
    const lan = candidates.find(
      (c) =>
        c.address.startsWith('192.168.') ||
        c.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(c.address)
    );
    if (lan) resolved = lan.address;
  }

  cachedLanIp = resolved;
  cachedLanIpAt = now;
  return resolved;
}

function getMemoryInfoMb(): { totalMb: number; freeMb: number; usedMb: number } {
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
      // Fallback
    }
  }
  const totalMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeMb = Math.round(os.freemem() / (1024 * 1024));
  return { totalMb, freeMb, usedMb: Math.max(0, totalMb - freeMb) };
}

function getDiskInfoGb(): { totalGb: number; freeGb: number; usedGb: number } {
  const now = Date.now();
  if (cachedDiskInfo && now - cachedDiskInfoAt < 10_000) {
    return cachedDiskInfo;
  }
  try {
    const stat = fs.statfsSync(DATA_DIR);
    const totalBytes = Number(stat.blocks) * Number(stat.bsize);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    const totalGb = Math.round((totalBytes / 1e9) * 10) / 10;
    const freeGb = Math.round((freeBytes / 1e9) * 10) / 10;
    const usedGb = Math.max(0, Math.round((totalGb - freeGb) * 10) / 10);
    cachedDiskInfo = { totalGb, freeGb, usedGb };
    cachedDiskInfoAt = now;
    return cachedDiskInfo;
  } catch {
    return { totalGb: 0, freeGb: 0, usedGb: 0 };
  }
}

function isPhone(): boolean {
  return (
    process.env.MCSOA_MOBILE === '1' ||
    Boolean(process.env.MCSOA_IOS_JVM_BRIDGE) ||
    Boolean(process.env.TERMUX_VERSION) ||
    fs.existsSync('/data/data/com.termux')
  );
}

export function describeDevice(): Device {
  const { totalMb, freeMb } = getMemoryInfoMb();
  const kind = isPhone() ? 'phone' : process.platform === 'linux' ? 'server' : 'desktop';
  // macOS counts memory it could free at once as used
  return { kind, totalMb, freeMb: process.platform === 'darwin' ? null : freeMb };
}

export function computeOptimalDistances(software: string = 'paper'): {
  viewDistance: number;
  simulationDistance: number;
} {
  const mem = getMemoryInfoMb();
  const cores = cpus().length;
  const freqMhz = detectCpuFreqMhz() ?? 0;
  const isMobile = isPhone();
  const isProot = Boolean(process.env.PROOT_TMP_DIR || process.env.PROOT_NO_SECCOMP);

  let viewDistance: number;
  let simulationDistance: number;

  if (isWeakPhone(describeDevice())) {
    // Measured on a phone from 2015 with eight cores: Pumpkin keeps up with a flying player
    viewDistance = software === 'pumpkin' && cores >= 8 ? 7 : 5;
    simulationDistance = 4;
  } else if (isMobile) {
    if (mem.totalMb < 4500 || cores <= 4) {
      viewDistance = 6;
      simulationDistance = 4;
    } else if (mem.totalMb < 6500 || (freqMhz > 0 && freqMhz < 2300)) {
      viewDistance = isProot ? 8 : 9;
      simulationDistance = isProot ? 5 : 6;
    } else if (mem.totalMb < 9500) {
      viewDistance = isProot ? 10 : 12;
      simulationDistance = isProot ? 6 : 7;
    } else {
      viewDistance = isProot ? 12 : 14;
      simulationDistance = isProot ? 7 : 8;
    }
    // Forge and unoptimized Vanilla are heavier on mobile CPUs than Paper/Fabric
    if (software === 'forge' || software === 'neoforge' || software === 'vanilla') {
      viewDistance = Math.max(6, viewDistance - 1);
      simulationDistance = Math.max(4, simulationDistance - 1);
    }
  } else {
    if (mem.totalMb < 4500 || cores <= 4) {
      viewDistance = 10;
      simulationDistance = 6;
    } else if (mem.totalMb < 12000 || cores < 8) {
      viewDistance = 12;
      simulationDistance = 8;
    } else {
      viewDistance = 16;
      simulationDistance = 10;
    }
  }

  return { viewDistance, simulationDistance };
}

export function getRuntimeLabel(): string {
  const bunVer = (globalThis as { Bun?: { version: string } }).Bun?.version;
  if (bunVer) return `Bun ${bunVer}`;
  return `Node ${process.version}`;
}

export function getDeviceSpecs(): DeviceSpecs {
  const mem = getMemoryInfoMb();
  const disk = getDiskInfoGb();
  return {
    hostname: os.hostname(),
    osName: detectOsName(),
    kernel: os.release(),
    platform: process.platform,
    arch: process.arch,
    runtime: getRuntimeLabel(),
    lanIp: detectLanIp(),
    cpuModel: detectCpuModel(),
    cpuCores: cpus().length,
    cpuFreqMhz: detectCpuFreqMhz(),
    gpuModel: detectGpuModel(),
    memTotalMb: mem.totalMb,
    diskTotalGb: disk.totalGb,
    systemJavaVersion: cachedSystemJavaVersion,
  };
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
    cpuCores: cpus().length,
    memTotalMb: mem.totalMb,
    memUsedMb: mem.usedMb,
    maxHeapMb: maxHeapMb(describeDevice()),
    memFreeMb: mem.freeMb,
    diskTotalGb: disk.totalGb,
    diskUsedGb: disk.usedGb,
    diskFreeGb: disk.freeGb,
    gpuPercent: detectGpuBusyPercent(),
    cpuTempC: detectCpuTempC(),
    uptimeSec: Math.floor(os.uptime()),
    systemJavaVersion: cachedSystemJavaVersion,
  };
}

export function getTelemetryHistory(): TelemetryPoint[] {
  return telemetryHistory;
}

export function startSystemSampler(
  onTick?: (stats: SystemStats, point: TelemetryPoint) => void
): NodeJS.Timeout {
  const record = () => {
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

    const stats = getSystemStats();
    const point: TelemetryPoint = {
      ts: Date.now(),
      cpuPercent: stats.cpuPercent,
      memPercent:
        stats.memTotalMb > 0
          ? Math.round((stats.memUsedMb / stats.memTotalMb) * 100)
          : 0,
      memUsedMb: stats.memUsedMb,
      diskPercent:
        stats.diskTotalGb > 0
          ? Math.round((stats.diskUsedGb / stats.diskTotalGb) * 100)
          : 0,
      diskUsedGb: stats.diskUsedGb,
      gpuPercent: stats.gpuPercent,
      cpuTempC: stats.cpuTempC,
    };

    telemetryHistory.push(point);
    if (telemetryHistory.length > MAX_HISTORY) {
      telemetryHistory.splice(0, telemetryHistory.length - MAX_HISTORY);
    }

    onTick?.(stats, point);
  };

  record();
  return setInterval(record, 3000);
}
