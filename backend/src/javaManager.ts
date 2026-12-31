import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { extractArchive } from './archive.js';
import { bridgeFetch } from './iosBridge.js';
import { downloadFile, reportBytes, USER_AGENT } from './download.js';
import { RUNTIMES_DIR } from './store.js';
import { setSystemJavaVersionCache } from './system.js';

const execFileAsync = promisify(execFile);

export interface JavaResolution {
  javaPath: string;
  majorVersion: number;
  source: 'system' | 'managed';
}

export function inferRequiredJavaForMcVersion(mcVersion: string): number {
  // Handle 2026+ year-based versioning (e.g., 26.1, 26.4.1) -> Java 21+
  const yearMatch = mcVersion.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (yearMatch) {
    const major = Number(yearMatch[1]);
    const minor = Number(yearMatch[2]);
    const patch = Number(yearMatch[3] ?? '0');

    if (major >= 26) return 25;
    if (major === 1) {
      if (minor > 20 || (minor === 20 && patch >= 5)) return 21;
      if (minor >= 18) return 17;
      if (minor === 17) return 17;
      return 8;
    }
  }
  return 21;
}

export function parseJavaMajorVersion(output: string): number | null {
  // Matches: openjdk version "21.0.5" or java version "1.8.0_421"
  const match = output.match(/version\s+"(\d+)(?:\.(\d+))?/i);
  if (!match) return null;
  const first = Number(match[1]);
  const second = match[2] ? Number(match[2]) : 0;
  if (first === 1) return second; // 1.8 -> 8
  return first;
}

export async function probeJavaBinary(javaBin: string): Promise<number | null> {
  try {
    const { stdout, stderr } = await execFileAsync(javaBin, ['-version'], {
      timeout: 8000,
    });
    return parseJavaMajorVersion(`${stdout}\n${stderr}`);
  } catch {
    return null;
  }
}

export async function detectSystemJava(): Promise<JavaResolution | null> {
  const candidates: string[] = [];
  if (process.env.JAVA_HOME) {
    candidates.push(
      path.join(
        process.env.JAVA_HOME,
        'bin',
        process.platform === 'win32' ? 'java.exe' : 'java'
      )
    );
  }
  candidates.push('java');

  for (const bin of candidates) {
    const ver = await probeJavaBinary(bin);
    if (ver !== null) {
      setSystemJavaVersionCache(ver);
      return { javaPath: bin, majorVersion: ver, source: 'system' };
    }
  }
  setSystemJavaVersionCache(null);
  return null;
}

function findJavaBinInDir(dir: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const exeName = process.platform === 'win32' ? 'java.exe' : 'java';

  // Direct bin/java
  const direct = path.join(dir, 'bin', exeName);
  if (fs.existsSync(direct)) return direct;

  // One or two levels nested (Adoptium tarballs extract to jdk-21.0.x+y-jre/bin/java)
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const sub = path.join(dir, entry.name, 'bin', exeName);
    if (fs.existsSync(sub)) return sub;
    const macSub = path.join(dir, entry.name, 'Contents', 'Home', 'bin', exeName);
    if (fs.existsSync(macSub)) return macSub;
  }
  return null;
}

function isJavaCompatible(installed: number, required: number): boolean {
  if (required <= 8) {
    return installed >= 8 && installed <= 17;
  }
  if (required === 17) {
    // Forge/Fabric 1.18-1.20.4 mixes & ASM break on Java 22+; require 17-21
    return installed >= 17 && installed <= 21;
  }
  return installed >= required;
}

function getAdoptiumTarget(): { os: string; arch: string; ext: 'tar.gz' | 'zip' } {
  const osMap: Record<string, string> = {
    linux: 'linux',
    darwin: 'mac',
    win32: 'windows',
  };
  const archMap: Record<string, string> = {
    x64: 'x64',
    arm64: 'aarch64',
    arm: 'arm',
  };
  const adoptOs = osMap[process.platform];
  const adoptArch = archMap[process.arch];
  if (!adoptOs || !adoptArch) {
    throw new Error(
      `Unsupported platform/arch for automatic Java download: ${process.platform}/${process.arch}`
    );
  }
  return {
    os: adoptOs,
    arch: adoptArch,
    ext: process.platform === 'win32' ? 'zip' : 'tar.gz',
  };
}

export async function ensureJavaRuntime(
  requiredMajor: number,
  onProgress?: (percent: number, message: string) => void
): Promise<JavaResolution> {
  // 0. iOS In-Process JVM Bridge (NodeMobile + bundled ARM64 iOS OpenJDK)
  const iosBridge = process.env.MCSOA_IOS_JVM_BRIDGE;
  if (iosBridge) {
    onProgress?.(50, 'Connecting to bundled iOS OpenJDK runtime...');
    try {
      const res = await bridgeFetch(`${iosBridge}/status`);
      if (res.ok) {
        const data = (await res.json()) as { bundledJava?: number[] };
        const versions = data.bundledJava ?? [21];
        const picked =
          versions.find((v) => v === requiredMajor) ??
          versions.find((v) => v >= requiredMajor) ??
          versions[0] ??
          21;
        setSystemJavaVersionCache(picked);
        onProgress?.(100, `Using bundled iOS OpenJDK ${picked}`);
        return {
          javaPath: 'ios-in-process-jvm',
          majorVersion: picked,
          source: 'system',
        };
      }
    } catch {
      // Fallback to default bundled version label
    }
    return {
      javaPath: 'ios-in-process-jvm',
      majorVersion: requiredMajor <= 17 ? 17 : 21,
      source: 'system',
    };
  }

  // 1. Check system Java first
  const sysJava = await detectSystemJava();
  if (sysJava && isJavaCompatible(sysJava.majorVersion, requiredMajor)) {
    return sysJava;
  }

  // 2. Check cached managed Java runtime
  const runtimeDir = path.join(RUNTIMES_DIR, `java-${requiredMajor}`);
  const existingBin = findJavaBinInDir(runtimeDir);
  if (existingBin) {
    const ver = await probeJavaBinary(existingBin);
    if (ver !== null) {
      return { javaPath: existingBin, majorVersion: ver, source: 'managed' };
    }
  }

  // 3. Auto-download Adoptium Temurin JRE
  const { os: adoptOs, arch: adoptArch, ext } = getAdoptiumTarget();
  const query = new URLSearchParams({
    architecture: adoptArch,
    image_type: 'jre',
    os: adoptOs,
    vendor: 'eclipse',
  });

  onProgress?.(
    5,
    `Downloading Adoptium Temurin JRE ${requiredMajor} (${adoptOs}/${adoptArch})...`
  );

  fs.mkdirSync(runtimeDir, { recursive: true });
  const archivePath = path.join(runtimeDir, `jre-${requiredMajor}.${ext}`);

  const metaRes = await fetch(
    `https://api.adoptium.net/v3/assets/latest/${requiredMajor}/hotspot?${query}`,
    { headers: { 'User-Agent': USER_AGENT } }
  );
  if (!metaRes.ok) {
    throw new Error(`Failed to find Java ${requiredMajor} at Adoptium (HTTP ${metaRes.status})`);
  }
  const [asset] = (await metaRes.json()) as Array<{
    binary: { package: { link: string; checksum: string; size: number } };
  }>;
  if (!asset) {
    throw new Error(`Adoptium has no Java ${requiredMajor} for ${adoptOs}/${adoptArch}`);
  }
  const { link, checksum, size } = asset.binary.package;
  await downloadFile(link, archivePath, {
    checksum: { algorithm: 'sha256', value: checksum },
    sizeHint: size,
    onProgress: reportBytes(`Java ${requiredMajor}`, 5, 85, onProgress),
  });

  onProgress?.(90, `Extracting Java ${requiredMajor} runtime...`);

  await extractArchive(archivePath, runtimeDir, ext);

  fs.rmSync(archivePath, { force: true });

  const installedBin = findJavaBinInDir(runtimeDir);
  if (!installedBin) {
    throw new Error(`Extracted Java ${requiredMajor}, but could not locate bin/java`);
  }

  const ver = (await probeJavaBinary(installedBin)) ?? requiredMajor;
  onProgress?.(100, `Java ${ver} runtime ready.`);
  return { javaPath: installedBin, majorVersion: ver, source: 'managed' };
}
