import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT = 32 * 1024 * 1024;

/** Windows ships bsdtar, which also reads zip. A different tar earlier in PATH may do neither. */
function tarBinary(): string {
  if (process.platform === 'win32') {
    const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
    if (fs.existsSync(system)) return system;
  }
  return 'tar';
}

/** GNU tar exits with 1 when a log or a database grew while being read; the archive is fine. */
function isOnlyChangedFiles(err: unknown): boolean {
  const { code, stderr } = err as { code?: unknown; stderr?: string };
  const lines = (stderr ?? '').split('\n').filter((l) => l.trim());
  return (
    code === 1 &&
    lines.length > 0 &&
    lines.every((l) => /file changed as we read it|file removed before we read it/i.test(l))
  );
}

/** Packs entries of `cwd` into `dest`, which appears only once the archive is complete. */
export async function createTarGz(
  dest: string,
  cwd: string,
  entries: string[],
  exclude: string[] = []
): Promise<void> {
  const partial = `${dest}.part`;
  try {
    await execFileAsync(
      tarBinary(),
      [...exclude.map((p) => `--exclude=${p}`), '-czf', partial, '-C', cwd, '--', ...entries],
      { maxBuffer: MAX_OUTPUT }
    ).catch((err) => {
      if (!isOnlyChangedFiles(err)) throw err;
    });
    fs.renameSync(partial, dest);
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

/** Links in a foreign archive could point at any file of this device, such as the login data. */
function assertNoLinks(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      assertNoLinks(full);
    } else if (!entry.isFile() || fs.lstatSync(full).nlink > 1) {
      throw new Error(`The archive contains a link (${entry.name}), which is not allowed`);
    }
  }
}

/** For archives that come from outside: uploads and modpacks. */
export async function extractForeignArchive(
  archivePath: string,
  destDir: string,
  kind: 'zip' | 'tar.gz'
): Promise<void> {
  await extractArchive(archivePath, destDir, kind);
  assertNoLinks(destDir);
}

export async function extractArchive(
  archivePath: string,
  destDir: string,
  kind: 'zip' | 'tar.gz'
): Promise<void> {
  fs.mkdirSync(destDir, { recursive: true });
  if (kind === 'zip' && process.platform !== 'win32') {
    await execFileAsync('unzip', ['-q', '-o', archivePath, '-d', destDir], {
      maxBuffer: MAX_OUTPUT,
    });
  } else {
    await execFileAsync(tarBinary(), ['-xf', archivePath, '-C', destDir], {
      maxBuffer: MAX_OUTPUT,
    });
  }
}

/**
 * Puts a fully prepared folder in place of `target`. The old folder is only renamed until the
 * new one is in place, so a failure at any step leaves the original data where it was.
 */
export function replaceDir(staged: string, target: string): void {
  const old = `${target}.old-${Date.now()}`;
  const hadOld = fs.existsSync(target);
  if (hadOld) fs.renameSync(target, old);
  try {
    fs.renameSync(staged, target);
  } catch (err) {
    if (hadOld) fs.renameSync(old, target);
    throw err;
  }
  if (hadOld) {
    try {
      fs.rmSync(old, { recursive: true, force: true, maxRetries: 3 });
    } catch (err) {
      console.warn(`[archive] Could not remove ${old}:`, err);
    }
  }
}
