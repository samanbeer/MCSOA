import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { type Checksum, downloadFile, reportBytes, USER_AGENT } from '../download.js';
import { ensureJavaRuntime, inferRequiredJavaForMcVersion } from '../javaManager.js';

const execFileAsync = promisify(execFile);

/**
 * Downloads and runs a Forge-style installer. Returns the "@..." launch argument file it creates,
 * or null when it only left a JAR in the server folder (Forge for Minecraft 1.16 and older).
 */
export async function runLoaderInstaller(opts: {
  /** Name and version for messages, e.g. "Forge 1.20.1-47.2.0". */
  label: string;
  /** Maven URL of the installer; its checksum is published next to it. */
  url: string;
  checksum: Extract<Checksum['algorithm'], 'sha1' | 'sha256'>;
  mcVersion: string;
  serverDir: string;
  /** Folder under libraries/ with the launch arguments. */
  libraryPath: string;
  onProgress?: (percent: number, message: string) => void;
}): Promise<{ argsFile: string | null; requiredJava: number }> {
  const { label, url, checksum, mcVersion, serverDir, onProgress } = opts;
  const installer = path.join(serverDir, path.posix.basename(url));

  const sum = await fetch(`${url}.${checksum}`, { headers: { 'User-Agent': USER_AGENT } });
  if (!sum.ok) throw new Error(`No checksum is published for ${label} (HTTP ${sum.status})`);
  await downloadFile(url, installer, {
    checksum: { algorithm: checksum, value: await sum.text() },
    onProgress: reportBytes(`${label} installer`, 12, 45, onProgress),
  });

  try {
    const requiredJava = inferRequiredJavaForMcVersion(mcVersion);
    onProgress?.(50, `Preparing Java ${requiredJava} to run the ${label} installer...`);
    const java = await ensureJavaRuntime(requiredJava);
    onProgress?.(60, `Running the ${label} installer (this may take a minute)...`);
    await execFileAsync(java.javaPath, ['-jar', installer, '--installServer'], {
      cwd: serverDir,
      timeout: 600_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    const argsFile = path.posix.join(
      'libraries',
      opts.libraryPath,
      process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
    );
    const found = fs.existsSync(path.join(serverDir, argsFile));
    return { argsFile: found ? `@${argsFile}` : null, requiredJava };
  } finally {
    fs.rmSync(installer, { force: true });
    fs.rmSync(`${installer}.log`, { force: true });
  }
}
