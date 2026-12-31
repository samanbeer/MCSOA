import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Hono } from 'hono';
import { assertNoLinkOutside } from '../safePath.js';
import { getServerDir, store } from '../store.js';

export const logsRoutes = new Hono();

logsRoutes.get('/:id/logs', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const logsDir = path.join(getServerDir(id), 'logs');
  if (!fs.existsSync(logsDir)) {
    return c.json({ files: [] });
  }

  const files = fs
    .readdirSync(logsDir, { withFileTypes: true })
    .filter(
      (d) =>
        d.isFile() &&
        (d.name.endsWith('.log') || d.name.endsWith('.log.gz'))
    )
    .map((d) => {
      const fullPath = path.join(logsDir, d.name);
      const stat = fs.statSync(fullPath);
      return {
        name: d.name,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => {
      if (a.name === 'latest.log') return -1;
      if (b.name === 'latest.log') return 1;
      return b.modifiedAt.localeCompare(a.modifiedAt);
    });

  return c.json({ files });
});

logsRoutes.get('/:id/logs/:filename', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const filename = path.basename(c.req.param('filename'));
  if (!filename.endsWith('.log') && !filename.endsWith('.log.gz')) {
    return c.json({ error: 'Invalid log filename' }, 400);
  }

  const filePath = path.join(getServerDir(id), 'logs', filename);
  if (!fs.existsSync(filePath)) {
    return c.json({ error: 'Log file not found' }, 404);
  }
  assertNoLinkOutside(getServerDir(id), filePath);

  try {
    let content: string;
    if (filename.endsWith('.gz')) {
      const compressed = fs.readFileSync(filePath);
      content = zlib.gunzipSync(compressed).toString('utf-8');
    } else {
      content = fs.readFileSync(filePath, 'utf-8');
    }
    return c.json({ filename, content });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: `Failed to read log: ${msg}` }, 500);
  }
});
