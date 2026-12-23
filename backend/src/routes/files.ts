import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { getServerDir, store } from '../store.js';

export const filesRoutes = new Hono();

const MAX_EDIT_BYTES = 2 * 1024 * 1024; // 2 MB

function resolveSafePath(serverId: string, relPath = ''): { root: string; full: string; rel: string } {
  const root = path.resolve(getServerDir(serverId));
  const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const full = path.resolve(root, cleanRel);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error('Path traversal is not allowed');
  }
  const normalizedRel = path.relative(root, full).replace(/\\/g, '/');
  return { root, full, rel: normalizedRel };
}

filesRoutes.get('/:id/files', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  try {
    const { full, rel } = resolveSafePath(id, c.req.query('path') ?? '');
    if (!fs.existsSync(full)) {
      return c.json({ path: rel, entries: [] });
    }
    const stat = fs.statSync(full);
    if (!stat.isDirectory()) {
      return c.json({ error: 'Target path is not a directory' }, 400);
    }

    const entries = fs
      .readdirSync(full, { withFileTypes: true })
      .map((d) => {
        const entryPath = path.join(full, d.name);
        let size = 0;
        let modifiedAt = '';
        try {
          const s = fs.statSync(entryPath);
          size = s.size;
          modifiedAt = s.mtime.toISOString();
        } catch {
          // Ignore unreadable entry
        }
        return {
          name: d.name,
          path: rel ? `${rel}/${d.name}` : d.name,
          isDirectory: d.isDirectory(),
          size,
          modifiedAt,
        };
      })
      .sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    return c.json({ path: rel, entries });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

filesRoutes.get('/:id/files/content', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  try {
    const { full, rel } = resolveSafePath(id, c.req.query('path') ?? '');
    if (!fs.existsSync(full)) return c.json({ error: 'File not found' }, 404);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) return c.json({ error: 'Cannot read a directory' }, 400);
    if (stat.size > MAX_EDIT_BYTES) {
      return c.json({ error: 'File is too large to edit in browser (> 2 MB)' }, 413);
    }
    const content = fs.readFileSync(full, 'utf-8');
    return c.json({ path: rel, content, size: stat.size });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

filesRoutes.put('/:id/files/content', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  try {
    const body = (await c.req.json()) as { path?: string; content?: string };
    if (!body.path) return c.json({ error: 'path is required' }, 400);
    const { full, rel } = resolveSafePath(id, body.path);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body.content ?? '', 'utf-8');
    return c.json({ ok: true, path: rel });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

filesRoutes.post('/:id/files/mkdir', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  try {
    const body = (await c.req.json()) as { path?: string };
    if (!body.path?.trim()) return c.json({ error: 'path is required' }, 400);
    const { full, rel } = resolveSafePath(id, body.path.trim());
    fs.mkdirSync(full, { recursive: true });
    return c.json({ ok: true, path: rel });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

filesRoutes.post('/:id/files/upload', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  try {
    const formData = await c.req.formData();
    const targetDirRel = String(formData.get('dir') ?? '');
    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      return c.json({ error: 'No file uploaded' }, 400);
    }

    const safeName = path.basename(file.name);
    const destRel = targetDirRel ? `${targetDirRel}/${safeName}` : safeName;
    const { full, rel } = resolveSafePath(id, destRel);

    fs.mkdirSync(path.dirname(full), { recursive: true });
    const buf = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(full, buf);

    return c.json({ ok: true, path: rel, size: buf.length });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

filesRoutes.get('/:id/files/download', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  try {
    const { full } = resolveSafePath(id, c.req.query('path') ?? '');
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      return c.json({ error: 'File not found' }, 404);
    }
    const data = fs.readFileSync(full);
    const filename = path.basename(full);
    return new Response(data, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

filesRoutes.delete('/:id/files', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  try {
    const targetPath = c.req.query('path') ?? '';
    if (!targetPath) return c.json({ error: 'Cannot delete server root' }, 400);
    const { full, root } = resolveSafePath(id, targetPath);
    if (full === root) return c.json({ error: 'Cannot delete server root' }, 400);
    if (!fs.existsSync(full)) return c.json({ error: 'Not found' }, 404);
    fs.rmSync(full, { recursive: true, force: true });
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
