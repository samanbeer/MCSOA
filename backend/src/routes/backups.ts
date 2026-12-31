import fs from 'node:fs';
import { Hono } from 'hono';
import { createBackup, findBackup, listBackups, restoreBackup } from '../backups.js';
import { store } from '../store.js';

export const backupsRoutes = new Hono();

backupsRoutes.use('/:id/backups/*', async (c, next) => {
  if (!store.has(c.req.param('id'))) return c.json({ error: 'Server not found' }, 404);
  return next();
});

backupsRoutes.get('/:id/backups', (c) => {
  return c.json({ backups: listBackups(c.req.param('id')) });
});

backupsRoutes.post('/:id/backups', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { label?: string };
  // The plain label is reserved: backups carrying it are deleted by the schedule
  const label = body.label?.trim().toLowerCase() === 'scheduled' ? 'scheduled-manual' : body.label;
  return c.json({ backup: await createBackup(c.req.param('id'), label || undefined) });
});

backupsRoutes.post('/:id/backups/:filename/restore', async (c) => {
  const id = c.req.param('id');
  const archivePath = findBackup(id, c.req.param('filename'));
  if (!archivePath) return c.json({ error: 'Backup not found' }, 404);
  await restoreBackup(id, archivePath);
  return c.json({ ok: true });
});

backupsRoutes.get('/:id/backups/:filename/download', (c) => {
  const filename = c.req.param('filename');
  const archivePath = findBackup(c.req.param('id'), filename);
  if (!archivePath) return c.json({ error: 'Backup not found' }, 404);

  const buf = fs.readFileSync(archivePath);
  return new Response(buf, {
    headers: {
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
});

backupsRoutes.delete('/:id/backups/:filename', (c) => {
  const archivePath = findBackup(c.req.param('id'), c.req.param('filename'));
  if (!archivePath) return c.json({ error: 'Backup not found' }, 404);
  fs.rmSync(archivePath, { force: true });
  return c.json({ ok: true });
});
