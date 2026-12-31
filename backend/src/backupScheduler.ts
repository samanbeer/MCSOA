import fs from 'node:fs';
import path from 'node:path';
import { createBackup, getBackupsDir, listScheduledBackups } from './backups.js';
import { readServerProperties } from './properties.js';
import { serverManager } from './serverManager.js';
import { getServerDir, store } from './store.js';
import type { ServerConfig } from './types.js';

const TICK_MS = 60_000;
const RETRY_MS = 60 * 60_000;
const nextTry = new Map<string, number>();

/** When the world was last saved, or null when there is no world yet. */
function worldChangedAt(cfg: ServerConfig): number | null {
  const dir = getServerDir(cfg.id);
  const levelName = readServerProperties(dir, cfg.port, cfg.name)['level-name'] || 'world';
  try {
    return fs.statSync(path.join(dir, levelName, 'level.dat')).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * A backup is due when the interval passed and the world changed. Without the second condition a
 * stopped server would slowly push its older backups out with identical copies.
 */
export function isBackupDue(cfg: ServerConfig, now = Date.now()): boolean {
  if (!cfg.backupSchedule) return false;
  const changedAt = worldChangedAt(cfg);
  if (changedAt === null) return false;
  const [newest] = listScheduledBackups(cfg.id);
  if (!newest) return true;
  const last = Date.parse(newest.createdAt);
  return now - last >= cfg.backupSchedule.intervalHours * 3600_000 && changedAt > last;
}

function assertDiskSpace(serverId: string): void {
  const [newest] = listScheduledBackups(serverId);
  if (!newest) return;
  const { bavail, bsize } = fs.statfsSync(getBackupsDir(serverId));
  const freeMb = (bavail * bsize) / (1024 * 1024);
  if (freeMb < newest.sizeMb * 1.5) {
    throw new Error(`Only ${Math.round(freeMb)} MB of storage is free`);
  }
}

export async function runScheduledBackup(cfg: ServerConfig): Promise<void> {
  assertDiskSpace(cfg.id);
  await createBackup(cfg.id, 'scheduled');
  const keep = cfg.backupSchedule?.keep ?? Infinity;
  for (const old of listScheduledBackups(cfg.id).slice(keep)) {
    fs.rmSync(path.join(getBackupsDir(cfg.id), old.filename), { force: true });
  }
}

async function tick(): Promise<void> {
  // One after another: packing several worlds at once would starve a phone
  for (const { id } of store.list()) {
    const cfg = store.get(id);
    if (!cfg?.backupSchedule || (nextTry.get(id) ?? 0) > Date.now()) continue;
    const status = serverManager.getServerViewById(id)?.status;
    if (status !== 'online' && status !== 'offline' && status !== 'crashed') continue;
    try {
      if (!isBackupDue(cfg)) continue;
      await runScheduledBackup(cfg);
      nextTry.delete(id);
    } catch (err) {
      nextTry.set(id, Date.now() + RETRY_MS);
      const reason = err instanceof Error ? err.message : String(err);
      serverManager.notify(id, `Scheduled backup failed, trying again in an hour. ${reason}`, true);
    }
  }
}

export function startBackupScheduler(): void {
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    void tick().finally(() => (running = false));
  }, TICK_MS).unref();
}
