import fs from 'node:fs';
import path from 'node:path';
import { createTarGz, extractArchive, replaceDir } from './archive.js';
import { resolveChild } from './safePath.js';
import { serverManager } from './serverManager.js';
import { DATA_DIR, SERVERS_DIR, getServerDir } from './store.js';

export interface BackupInfo {
  filename: string;
  sizeMb: number;
  createdAt: string;
}

export function getBackupsDir(serverId: string): string {
  const safeId = serverId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(DATA_DIR, 'backups', safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Path of an existing backup, or null. Throws when the name is not a plain file name. */
export function findBackup(serverId: string, filename: string): string | null {
  const file = resolveChild(getBackupsDir(serverId), filename);
  if (!filename.endsWith('.tar.gz') || !fs.existsSync(file)) return null;
  return file;
}

function describe(file: string): BackupInfo {
  const stat = fs.statSync(file);
  return {
    filename: path.basename(file),
    sizeMb: Math.round((stat.size / (1024 * 1024)) * 100) / 100,
    createdAt: stat.mtime.toISOString(),
  };
}

export function listBackups(serverId: string): BackupInfo[] {
  const dir = getBackupsDir(serverId);
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.tar.gz'))
    .map((d) => describe(path.join(dir, d.name)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Marks scheduled backups, the only ones that are deleted automatically. */
const SCHEDULED_SUFFIX = '_scheduled.tar.gz';

export function listScheduledBackups(serverId: string): BackupInfo[] {
  return listBackups(serverId).filter((b) => b.filename.endsWith(SCHEDULED_SUFFIX));
}

export async function createBackup(serverId: string, rawLabel = 'manual'): Promise<BackupInfo> {
  const label =
    rawLabel
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'manual';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dest = path.join(getBackupsDir(serverId), `${stamp}_${label}.tar.gz`);
  const serverDir = getServerDir(serverId);
  fs.mkdirSync(serverDir, { recursive: true });

  await serverManager.withFrozenWorld(serverId, () =>
    // session.lock only marks a running server, which holds it locked on Windows
    createTarGz(dest, serverDir, ['.'], ['session.lock'])
  );
  return describe(dest);
}

/** Replaces the server folder with the backup, but only after the backup proved readable. */
export async function restoreBackup(serverId: string, archivePath: string): Promise<void> {
  await serverManager.withServerStopped(serverId, 'backup restore', async () => {
    const staged = path.join(SERVERS_DIR, `.restore-${path.basename(getServerDir(serverId))}`);
    fs.rmSync(staged, { recursive: true, force: true });
    try {
      await extractArchive(archivePath, staged, 'tar.gz');
      if (fs.readdirSync(staged).length === 0) throw new Error('The backup is empty');
      replaceDir(staged, getServerDir(serverId));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`The backup could not be restored, current files were kept. ${reason}`);
    } finally {
      fs.rmSync(staged, { recursive: true, force: true });
    }
  });
  serverManager.refreshServer(serverId);
}
