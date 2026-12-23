import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Hono } from 'hono';
import { readServerProperties, writeServerProperties } from '../properties.js';
import { serverManager } from '../serverManager.js';
import { getServerDir, store } from '../store.js';

const execFileAsync = promisify(execFile);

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
      fs.existsSync(path.join(full, 'level.dat')) ||
      fs.existsSync(path.join(full, 'region')) ||
      fs.existsSync(path.join(full, 'DIM-1')) ||
      fs.existsSync(path.join(full, 'DIM1')) ||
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
  if (view.status !== 'offline' && view.status !== 'crashed') {
    return c.json({ error: 'Stop the server before regenerating the world' }, 400);
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    seed?: string;
    levelType?: string;
  };

  const dir = getServerDir(id);
  const props = readServerProperties(dir, view.port, view.name);
  const levelName = props['level-name'] || 'world';

  for (const name of [levelName, `${levelName}_nether`, `${levelName}_the_end`]) {
    const target = path.join(dir, name);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  }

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

worldsRoutes.delete('/:id/worlds/:worldName', (c) => {
  const id = c.req.param('id');
  const worldName = path.basename(c.req.param('worldName'));
  const view = serverManager.getServerViewById(id);
  if (!view) return c.json({ error: 'Server not found' }, 404);
  if (view.status !== 'offline' && view.status !== 'crashed') {
    return c.json({ error: 'Stop the server before deleting a world' }, 400);
  }

  const target = path.join(getServerDir(id), worldName);
  if (!fs.existsSync(target)) return c.json({ error: 'World not found' }, 404);
  fs.rmSync(target, { recursive: true, force: true });
  return c.json({ ok: true });
});

worldsRoutes.get('/:id/worlds/:worldName/download', async (c) => {
  const id = c.req.param('id');
  const worldName = path.basename(c.req.param('worldName'));
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const serverDir = getServerDir(id);
  const worldDir = path.join(serverDir, worldName);
  if (!fs.existsSync(worldDir)) return c.json({ error: 'World not found' }, 404);

  const tmpFile = path.join(os.tmpdir(), `mc_world_${id}_${Date.now()}.tar.gz`);
  try {
    await execFileAsync('tar', ['-czf', tmpFile, '-C', serverDir, worldName]);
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
  if (view.status !== 'offline' && view.status !== 'crashed') {
    return c.json({ error: 'Stop the server before uploading a world' }, 400);
  }

  const formData = await c.req.formData();
  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return c.json({ error: 'No world archive uploaded' }, 400);
  }

  const serverDir = getServerDir(id);
  const props = readServerProperties(serverDir, view.port, view.name);
  const levelName = props['level-name'] || 'world';
  const targetDir = path.join(serverDir, levelName);

  const tmpArchive = path.join(
    os.tmpdir(),
    `mc_upload_${Date.now()}_${path.basename(file.name)}`
  );
  const tmpExtract = path.join(os.tmpdir(), `mc_extract_${Date.now()}`);

  try {
    fs.writeFileSync(tmpArchive, Buffer.from(await file.arrayBuffer()));
    fs.mkdirSync(tmpExtract, { recursive: true });

    if (file.name.endsWith('.tar.gz') || file.name.endsWith('.tgz')) {
      await execFileAsync('tar', ['-xzf', tmpArchive, '-C', tmpExtract]);
    } else if (file.name.endsWith('.zip')) {
      if (process.platform === 'win32') {
        await execFileAsync('powershell', [
          '-NoProfile',
          '-Command',
          `Expand-Archive -Force -Path '${tmpArchive}' -DestinationPath '${tmpExtract}'`,
        ]);
      } else {
        await execFileAsync('unzip', ['-q', '-o', tmpArchive, '-d', tmpExtract]);
      }
    } else {
      return c.json({ error: 'Upload a .zip or .tar.gz world archive' }, 400);
    }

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

    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.cpSync(sourceDir, targetDir, { recursive: true });

    return c.json({ ok: true, world: levelName });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  } finally {
    fs.rmSync(tmpArchive, { force: true });
    fs.rmSync(tmpExtract, { recursive: true, force: true });
  }
});
