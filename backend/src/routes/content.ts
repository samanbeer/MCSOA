import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Hono } from 'hono';
import { getServerDir, store } from '../store.js';

export const contentRoutes = new Hono();

const MODRINTH_API = 'https://api.modrinth.com/v2';
const USER_AGENT = 'mc_anything/0.2.0 (https://github.com/samanbeer/mc_anything)';

function getContentFolder(software: string): { folder: string; loader: string; projectType: string } | null {
  if (software === 'paper') {
    return { folder: 'plugins', loader: 'paper', projectType: 'plugin' };
  }
  if (software === 'fabric') {
    return { folder: 'mods', loader: 'fabric', projectType: 'mod' };
  }
  return null;
}

contentRoutes.get('/:id/content/installed', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  if (!meta) {
    return c.json({
      supported: false,
      folder: null,
      loader: null,
      items: [],
      message: 'Vanilla servers do not support plugins or mods. Switch to Paper or Fabric in Software.',
    });
  }

  const targetDir = path.join(getServerDir(id), meta.folder);
  if (!fs.existsSync(targetDir)) {
    return c.json({ supported: true, ...meta, items: [] });
  }

  const items = fs
    .readdirSync(targetDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.jar'))
    .map((d) => {
      const stat = fs.statSync(path.join(targetDir, d.name));
      return {
        filename: d.name,
        sizeKb: Math.max(1, Math.round(stat.size / 1024)),
        modifiedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => a.filename.localeCompare(b.filename));

  return c.json({ supported: true, ...meta, items });
});

contentRoutes.get('/:id/content/search', async (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  if (!meta) {
    return c.json({ error: 'Switch to Paper or Fabric to search plugins/mods' }, 400);
  }

  const q = (c.req.query('q') ?? '').trim();
  const matchVersion = c.req.query('matchVersion') !== 'false';
  const facets: string[][] = [
    [`categories:${meta.loader}`],
    [`project_type:${meta.projectType}`],
  ];
  if (matchVersion && cfg.version) {
    facets.push([`versions:${cfg.version}`]);
  }

  const params = new URLSearchParams({
    query: q,
    limit: '24',
    facets: JSON.stringify(facets),
  });

  try {
    let res = await fetch(`${MODRINTH_API}/search?${params.toString()}`, {
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) {
      return c.json({ error: `Modrinth search failed (HTTP ${res.status})` }, 502);
    }
    let data = (await res.json()) as {
      hits: Array<{
        project_id: string;
        slug: string;
        title: string;
        description: string;
        downloads: number;
        icon_url: string | null;
        author: string;
        versions: string[];
      }>;
    };

    // If strict version filter returned 0 results (e.g. brand-new MC 26.x), retry without version facet
    let versionFallback = false;
    if (data.hits.length === 0 && matchVersion) {
      const broadParams = new URLSearchParams({
        query: q,
        limit: '24',
        facets: JSON.stringify([
          [`categories:${meta.loader}`],
          [`project_type:${meta.projectType}`],
        ]),
      });
      res = await fetch(`${MODRINTH_API}/search?${broadParams.toString()}`, {
        headers: { 'User-Agent': USER_AGENT },
      });
      if (res.ok) {
        data = (await res.json()) as typeof data;
        versionFallback = true;
      }
    }

    return c.json({
      loader: meta.loader,
      versionFallback,
      hits: data.hits.map((h) => ({
        projectId: h.project_id,
        slug: h.slug,
        title: h.title,
        description: h.description,
        downloads: h.downloads,
        iconUrl: h.icon_url,
        author: h.author,
      })),
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

contentRoutes.post('/:id/content/install', async (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  if (!meta) {
    return c.json({ error: 'Vanilla servers do not support plugins or mods' }, 400);
  }

  const body = (await c.req.json()) as { projectId?: string };
  if (!body.projectId) return c.json({ error: 'projectId is required' }, 400);

  try {
    const loadersParam = encodeURIComponent(JSON.stringify([meta.loader]));
    const verRes = await fetch(
      `${MODRINTH_API}/project/${encodeURIComponent(body.projectId)}/version?loaders=${loadersParam}`,
      { headers: { 'User-Agent': USER_AGENT } }
    );
    if (!verRes.ok) {
      return c.json({ error: `Failed to fetch project versions (HTTP ${verRes.status})` }, 502);
    }

    const versions = (await verRes.json()) as Array<{
      id: string;
      version_number: string;
      game_versions: string[];
      files: Array<{ url: string; filename: string; primary: boolean }>;
    }>;

    if (!versions.length) {
      return c.json({ error: `No ${meta.loader} builds found for this project` }, 404);
    }

    const chosen =
      versions.find((v) => v.game_versions.includes(cfg.version)) ?? versions[0];
    const file = chosen.files.find((f) => f.primary) ?? chosen.files[0];
    if (!file?.url) {
      return c.json({ error: 'No downloadable JAR found' }, 404);
    }

    const targetDir = path.join(getServerDir(id), meta.folder);
    fs.mkdirSync(targetDir, { recursive: true });
    const safeName = path.basename(file.filename);
    const destPath = path.join(targetDir, safeName);

    const dlRes = await fetch(file.url, { headers: { 'User-Agent': USER_AGENT } });
    if (!dlRes.ok || !dlRes.body) {
      return c.json({ error: `Failed to download JAR (HTTP ${dlRes.status})` }, 502);
    }

    const stream = Readable.fromWeb(
      dlRes.body as unknown as import('node:stream/web').ReadableStream
    );
    await pipeline(stream, fs.createWriteStream(destPath));

    return c.json({
      ok: true,
      filename: safeName,
      version: chosen.version_number,
      folder: meta.folder,
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

contentRoutes.delete('/:id/content/:filename', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  if (!meta) return c.json({ error: 'Not supported' }, 400);

  const filename = path.basename(decodeURIComponent(c.req.param('filename')));
  const target = path.join(getServerDir(id), meta.folder, filename);
  if (!fs.existsSync(target)) return c.json({ error: 'File not found' }, 404);
  fs.rmSync(target, { force: true });
  return c.json({ ok: true });
});
