import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Hono } from 'hono';
import { serverManager } from '../serverManager.js';
import { DATA_DIR, getServerDir, store } from '../store.js';

const execFileAsync = promisify(execFile);

export const backupsRoutes = new Hono();

function getBackupsDir(serverId: string): string {
  const safeId = serverId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(DATA_DIR, 'backups', safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

backupsRoutes.get('/:id/backups', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const dir = getBackupsDir(id);
  const backups = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.tar.gz'))
    .map((d) => {
      const stat = fs.statSync(path.join(dir, d.name));
      return {
        filename: d.name,
        sizeMb: Math.round((stat.size / (1024 * 1024)) * 100) / 100,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return c.json({ backups });
});

backupsRoutes.post('/:id/backups', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as { label?: string };
  const label = (body.label ?? 'manual')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'manual';

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `${stamp}_${label}.tar.gz`;
  const backupsDir = getBackupsDir(id);
  const destArchive = path.join(backupsDir, filename);
  const serverDir = getServerDir(id);

  try {
    fs.mkdirSync(serverDir, { recursive: true });
    await execFileAsync('tar', ['-czf', destArchive, '-C', serverDir, '.']);
    const stat = fs.statSync(destArchive);
    return c.json({
      backup: {
        filename,
        sizeMb: Math.round((stat.size / (1024 * 1024)) * 100) / 100,
        createdAt: stat.mtime.toISOString(),
      },
    });
  } catch (err) {
    fs.rmSync(destArchive, { force: true });
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

backupsRoutes.post('/:id/backups/:filename/restore', async (c) => {
  const id = c.req.param('id');
  const view = serverManager.getServerViewById(id);
  if (!view) return c.json({ error: 'Server not found' }, 404);
  if (view.status !== 'offline' && view.status !== 'crashed') {
    return c.json({ error: 'Stop the server before restoring a backup' }, 400);
  }

  const filename = path.basename(decodeURIComponent(c.req.param('filename')));
  const archivePath = path.join(getBackupsDir(id), filename);
  if (!fs.existsSync(archivePath)) {
    return c.json({ error: 'Backup not found' }, 404);
  }

  const serverDir = getServerDir(id);
  try {
    fs.rmSync(serverDir, { recursive: true, force: true });
    fs.mkdirSync(serverDir, { recursive: true });
    await execFileAsync('tar', ['-xzf', archivePath, '-C', serverDir]);
    serverManager.refreshServer(id);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

backupsRoutes.get('/:id/backups/:filename/download', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const filename = path.basename(decodeURIComponent(c.req.param('filename')));
  const archivePath = path.join(getBackupsDir(id), filename);
  if (!fs.existsSync(archivePath)) {
    return c.json({ error: 'Backup not found' }, 404);
  }

  const buf = fs.readFileSync(archivePath);
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
});

backupsRoutes.delete('/:id/backups/:filename', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const filename = path.basename(decodeURIComponent(c.req.param('filename')));
  const archivePath = path.join(getBackupsDir(id), filename);
  if (!fs.existsSync(archivePath)) {
    return c.json({ error: 'Backup not found' }, 404);
  }
  fs.rmSync(archivePath, { force: true });
  return c.json({ ok: true });
});
