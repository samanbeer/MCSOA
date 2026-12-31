import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { createTarGz, extractArchive, replaceDir } from '../archive.js';
import { readServerProperties, writeServerProperties } from '../properties.js';
import { resolveChild, resolveInside } from '../safePath.js';
import { serverManager } from '../serverManager.js';
import { getServerDir, store } from '../store.js';

export const worldsRoutes = new Hono();

function dirSizeBytes(dir: string): number {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        total += dirSizeBytes(p);
      } else {
        total += fs.statSync(p).size;
      }
    }
  } catch {
    // ignore
  }
  return total;
}

function isWorldDir(dir: string): boolean {
  return ['level.dat', 'region', 'dimensions', 'DIM-1', 'DIM1'].some((entry) =>
    fs.existsSync(path.join(dir, entry))
  );
}

function detectWorlds(serverDir: string, levelName: string) {
  if (!fs.existsSync(serverDir)) return [];
  const entries = fs.readdirSync(serverDir, { withFileTypes: true });
  const worlds: Array<{
    name: string;
    dimension: string;
    sizeMb: number;
    modifiedAt: string;
  }> = [];

  for (const d of entries) {
    if (!d.isDirectory()) continue;
    const full = path.join(serverDir, d.name);
    const isWorld =
      isWorldDir(full) ||
      d.name === levelName ||
      d.name === `${levelName}_nether` ||
      d.name === `${levelName}_the_end`;

    if (!isWorld) continue;

    let dimension = 'Overworld';
    if (d.name.endsWith('_nether')) dimension = 'Nether';
    else if (d.name.endsWith('_the_end')) dimension = 'The End';

    const stat = fs.statSync(full);
    worlds.push({
      name: d.name,
      dimension,
      sizeMb: Math.round((dirSizeBytes(full) / (1024 * 1024)) * 100) / 100,
      modifiedAt: stat.mtime.toISOString(),
    });
  }

  return worlds.sort((a, b) => a.name.localeCompare(b.name));
}

worldsRoutes.get('/:id/worlds', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const dir = getServerDir(id);
  const props = readServerProperties(dir, cfg.port, cfg.name);
  const levelName = props['level-name'] || 'world';

  return c.json({
    levelName,
    seed: props['level-seed'] || '',
    levelType: props['level-type'] || 'minecraft:normal',
    worlds: detectWorlds(dir, levelName),
  });
});

worldsRoutes.post('/:id/worlds/regenerate', async (c) => {
  const id = c.req.param('id');
  const view = serverManager.getServerViewById(id);
  if (!view) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as {
    seed?: string;
    levelType?: string;
  };

  const dir = getServerDir(id);
  const props = readServerProperties(dir, view.port, view.name);
  const levelName = props['level-name'] || 'world';

  await serverManager.withServerStopped(id, 'world reset', async () => {
    for (const name of [levelName, `${levelName}_nether`, `${levelName}_the_end`]) {
      fs.rmSync(resolveInside(dir, name), { recursive: true, force: true });
    }
  });

  const updates: Record<string, string> = {};
  if (typeof body.seed === 'string') updates['level-seed'] = body.seed;
  if (typeof body.levelType === 'string' && body.levelType) {
    updates['level-type'] = body.levelType;
  }
  if (Object.keys(updates).length > 0) {
    writeServerProperties(dir, updates, view.port, view.name);
  }

  return c.json({ ok: true });
});

worldsRoutes.delete('/:id/worlds/:worldName', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const target = resolveChild(getServerDir(id), c.req.param('worldName'));
  if (!isWorldDir(target)) return c.json({ error: 'World not found' }, 404);
  await serverManager.withServerStopped(id, 'world deletion', async () => {
    fs.rmSync(target, { recursive: true, force: true });
  });
  return c.json({ ok: true });
});

worldsRoutes.get('/:id/worlds/:worldName/download', async (c) => {
  const id = c.req.param('id');
  const worldName = c.req.param('worldName');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const serverDir = getServerDir(id);
  if (!isWorldDir(resolveChild(serverDir, worldName))) return c.json({ error: 'World not found' }, 404);

  const tmpFile = path.join(os.tmpdir(), `mc_world_${id}_${Date.now()}.tar.gz`);
  try {
    await serverManager.withFrozenWorld(id, () =>
      createTarGz(tmpFile, serverDir, [worldName], ['session.lock'])
    );
    const buf = fs.readFileSync(tmpFile);
    return new Response(buf, {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${worldName}.tar.gz"`,
      },
    });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

worldsRoutes.post('/:id/worlds/upload', async (c) => {
  const id = c.req.param('id');
  const view = serverManager.getServerViewById(id);
  if (!view) return c.json({ error: 'Server not found' }, 404);
  serverManager.assertStopped(id, 'world upload');

  const formData = await c.req.formData();
  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return c.json({ error: 'No world archive uploaded' }, 400);
  }

  const serverDir = getServerDir(id);
  const props = readServerProperties(serverDir, view.port, view.name);
  const levelName = props['level-name'] || 'world';
  const targetDir = resolveInside(serverDir, levelName);

  const kind = /\.(?:tar\.gz|tgz)$/i.test(file.name)
    ? 'tar.gz'
    : /\.zip$/i.test(file.name)
    ? 'zip'
    : null;
  if (!kind) return c.json({ error: 'Upload a .zip or .tar.gz world archive' }, 400);

  const stamp = `${id}-${Date.now()}`;
  const tmpArchive = path.join(os.tmpdir(), `mc_upload_${stamp}.${kind}`);
  // Next to the server folder, so putting it in place is a plain rename
  const tmpExtract = path.join(path.dirname(serverDir), `.upload-${stamp}`);

  try {
    fs.writeFileSync(tmpArchive, Buffer.from(await file.arrayBuffer()));
    await extractArchive(tmpArchive, tmpExtract, kind);

    // If archive has a single top-level folder containing level.dat, unwrap it
    let sourceDir = tmpExtract;
    const topEntries = fs.readdirSync(tmpExtract, { withFileTypes: true });
    if (
      topEntries.length === 1 &&
      topEntries[0].isDirectory() &&
      !fs.existsSync(path.join(tmpExtract, 'level.dat'))
    ) {
      sourceDir = path.join(tmpExtract, topEntries[0].name);
    }

    if (!isWorldDir(sourceDir)) {
      return c.json({ error: 'The archive does not contain a Minecraft world (level.dat)' }, 400);
    }
    await serverManager.withServerStopped(id, 'world upload', async () => {
      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      replaceDir(sourceDir, targetDir);
    });

    return c.json({ ok: true, world: levelName });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  } finally {
    fs.rmSync(tmpArchive, { force: true });
    fs.rmSync(tmpExtract, { recursive: true, force: true });
  }
});
