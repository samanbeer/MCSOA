import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { dropBoost } from '../boost.js';
import { type Checksum, downloadFile, pickChecksum, USER_AGENT } from '../download.js';
import { extractForeignArchive } from '../archive.js';
import { saveUpload, uploadName } from '../fileTransfer.js';
import { disableClientOnlyModsInDir } from '../modInspector.js';
import { assertNoLinkOutside, resolveChild, resolveInside } from '../safePath.js';
import { serverManager } from '../serverManager.js';
import { DATA_DIR, ensureDataDirs, getServerDir, store } from '../store.js';
import type { SoftwareId } from '../types.js';

function disableKnownClientOnlyMods(modsDir: string): number {
  return disableClientOnlyModsInDir(modsDir).disabledCount;
}

export const contentRoutes = new Hono();

const MODRINTH_API = 'https://api.modrinth.com/v2';
const CURSEFORGE_API = 'https://api.curseforge.com/v1';
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

interface AppSettings {
  curseforgeApiKey?: string;
}

function readSettings(): AppSettings {
  ensureDataDirs();
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) as AppSettings;
  } catch {
    return {};
  }
}

function writeSettings(patch: Partial<AppSettings>): AppSettings {
  ensureDataDirs();
  const next = { ...readSettings(), ...patch };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function getCurseForgeKey(): string | null {
  return (
    process.env.CURSEFORGE_API_KEY?.trim() ||
    readSettings().curseforgeApiKey?.trim() ||
    null
  );
}

function getContentFolder(
  software: string
): { folder: string; loader: string; defaultKind: 'plugin' | 'mod' } | null {
  if (software === 'paper') {
    return { folder: 'plugins', loader: 'paper', defaultKind: 'plugin' };
  }
  if (software === 'fabric') {
    return { folder: 'mods', loader: 'fabric', defaultKind: 'mod' };
  }
  if (software === 'forge') {
    return { folder: 'mods', loader: 'forge', defaultKind: 'mod' };
  }
  if (software === 'neoforge') {
    return { folder: 'mods', loader: 'neoforge', defaultKind: 'mod' };
  }
  return null;
}

/**
 * NeoForge for Minecraft 1.20.1 was still a drop-in replacement for Forge and is not published as
 * a separate loader version. Its packs run on Forge.
 */
export function loaderToInstall(
  software: SoftwareId | null,
  mcVersion: string | null
): SoftwareId | null {
  return software === 'neoforge' && mcVersion === '1.20.1' ? 'forge' : software;
}

/** Loader named by a CurseForge manifest, e.g. "neoforge-21.1.77". */
function softwareFromLoaderId(loaderId = ''): SoftwareId | null {
  const name = loaderId.toLowerCase().split('-')[0];
  return name === 'neoforge' || name === 'forge' || name === 'fabric' ? name : null;
}

/** Server packs without a manifest: the loader most mod files mention in their names. */
export function guessLoaderFromMods(files: string[]): SoftwareId | null {
  const count = (re: RegExp) => files.filter((f) => re.test(f)).length;
  const ranked = (
    [
      ['neoforge', count(/neoforge/i)],
      ['forge', count(/(?<!neo)forge/i)],
      ['fabric', count(/fabric/i)],
    ] as Array<[SoftwareId, number]>
  ).sort((a, b) => b[1] - a[1]);
  return ranked[0][1] > ranked[1][1] ? ranked[0][0] : null;
}

interface CurseForgeHash {
  value: string;
  algo: number; // 1 = SHA-1, 2 = MD5
}

function curseForgeChecksum(hashes: CurseForgeHash[] | undefined): Checksum | null {
  return pickChecksum({
    sha1: hashes?.find((h) => h.algo === 1)?.value,
    md5: hashes?.find((h) => h.algo === 2)?.value,
  });
}

/** A modpack comes with mods that were tested together, so MCSOA adds none of its own. */
function leaveModsToPack(id: string): void {
  dropBoost(id);
  store.update(id, { boost: false });
}

async function installExtractedModpack(
  extractDir: string,
  serverDir: string,
  options?: {
    cleanOldMods?: boolean;
    /** The pack is valid and is about to be installed. */
    onAccepted?: () => void;
    onProgress?: (stage: string, percent: number, message: string) => void;
  }
): Promise<{
  format: 'mrpack' | 'curseforge-server' | 'curseforge-manifest';
  installedFiles: number;
  skippedClientMods: number;
  disabledClientMods: number;
  detectedSoftware: SoftwareId | null;
  detectedVersion: string | null;
  note?: string;
}> {
  // Called only once the pack is known to be usable: this deletes the current world
  const wipeOldPack = () => {
    options?.onAccepted?.();
    if (!options?.cleanOldMods) return;
    // Cleanly wipe old modpack folders & previous world so the new modpack starts fresh
    const wipeDirs = [
      'mods',
      'config',
      'defaultconfigs',
      'kubejs',
      'scripts',
      'datapacks',
      'world',
      'world_nether',
      'world_the_end',
    ];
    for (const d of wipeDirs) {
      const target = path.join(serverDir, d);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }
  };

  // Unwrap single top-level directory if present
  let root = extractDir;
  const top = fs.readdirSync(extractDir, { withFileTypes: true });
  if (
    top.length === 1 &&
    top[0].isDirectory() &&
    !fs.existsSync(path.join(extractDir, 'modrinth.index.json')) &&
    !fs.existsSync(path.join(extractDir, 'manifest.json'))
  ) {
    root = path.join(extractDir, top[0].name);
  }

  // Case 1: Modrinth .mrpack
  const mrIndexPath = path.join(root, 'modrinth.index.json');
  if (fs.existsSync(mrIndexPath)) {
    const index = JSON.parse(fs.readFileSync(mrIndexPath, 'utf-8')) as {
      name?: string;
      dependencies?: Record<string, string>;
      files?: Array<{
        path: string;
        downloads: string[];
        hashes?: { sha1?: string; sha512?: string };
        env?: { client?: string; server?: string };
      }>;
    };

    const deps = index.dependencies ?? {};
    const detectedVersion = deps.minecraft ?? null;
    const detectedSoftware: SoftwareId | null = deps['fabric-loader']
      ? 'fabric'
      : deps.neoforge
      ? 'neoforge'
      : deps.forge
      ? 'forge'
      : null;

    const files = index.files ?? [];
    let installed = 0;
    let processed = 0;
    let skipped = 0;
    const queue = files.filter((f) => {
      if (f.env?.server === 'unsupported') {
        skipped++;
        return false;
      }
      return Boolean(f.downloads?.[0]);
    });

    if (queue.length === 0 && skipped > 0) {
      throw new Error(
        `"${index.name ?? 'This modpack'}" is a client-only modpack (0 server-compatible mods) and cannot be installed on a server.`
      );
    }

    wipeOldPack();
    options?.onProgress?.('overrides', 16, `Applying overrides for "${index.name ?? 'modpack'}"...`);
    for (const ov of ['overrides', 'server-overrides']) {
      const ovDir = path.join(root, ov);
      if (fs.existsSync(ovDir)) {
        fs.cpSync(ovDir, serverDir, { recursive: true, force: true });
      }
    }

    options?.onProgress?.('mods', 20, `Downloading ${queue.length} mod(s)...`);

    for (let i = 0; i < queue.length; i += 5) {
      const batch = queue.slice(i, i + 5);
      await Promise.all(
        batch.map(async (f) => {
          const safeRel = f.path.replace(/\\/g, '/').replace(/^\/+/, '');
          try {
            const dest = resolveInside(serverDir, safeRel);
            assertNoLinkOutside(serverDir, dest);
            await downloadFile(f.downloads[0], dest, { checksum: pickChecksum(f.hashes) });
            installed++;
          } catch {
            // Skip individual failed download
          } finally {
            processed++;
            const pct =
              queue.length > 0 ? 20 + Math.round((processed / queue.length) * 58) : 78;
            options?.onProgress?.(
              'mods',
              pct,
              `Downloading mods (${processed}/${queue.length}): ${path.basename(safeRel)}`
            );
          }
        })
      );
    }

    options?.onProgress?.('scan', 80, 'Scanning for incompatible client-only mods...');
    const disabledClientMods = disableKnownClientOnlyMods(path.join(serverDir, 'mods'));

    return {
      format: 'mrpack',
      installedFiles: installed,
      skippedClientMods: skipped,
      disabledClientMods,
      detectedSoftware: loaderToInstall(detectedSoftware, detectedVersion),
      detectedVersion,
      note: `Installed Modrinth modpack${index.name ? ` "${index.name}"` : ''}.`,
    };
  }

  // Case 2: CurseForge Server Pack (already has mods/ folder)
  const modsDir = path.join(root, 'mods');
  if (fs.existsSync(modsDir) && fs.statSync(modsDir).isDirectory()) {
    wipeOldPack();
    options?.onProgress?.('mods', 35, 'Copying server pack mods & configs...');
    const copyDirs = ['mods', 'config', 'defaultconfigs', 'kubejs', 'scripts', 'datapacks'];
    for (const d of copyDirs) {
      const src = path.join(root, d);
      if (fs.existsSync(src)) {
        fs.cpSync(src, path.join(serverDir, d), { recursive: true, force: true });
      }
    }
    options?.onProgress?.('scan', 78, 'Detecting mod loader & scanning client-only mods...');

    // Try to detect loader & MC version from manifest.json (if bundled) or mod filenames
    let detectedSoftware: SoftwareId | null = null;
    let detectedVersion: string | null = null;
    const bundledManifest = path.join(root, 'manifest.json');
    if (fs.existsSync(bundledManifest)) {
      try {
        const m = JSON.parse(fs.readFileSync(bundledManifest, 'utf-8')) as {
          minecraft?: { version?: string; modLoaders?: Array<{ id: string }> };
        };
        detectedVersion = m.minecraft?.version ?? null;
        detectedSoftware = softwareFromLoaderId(m.minecraft?.modLoaders?.[0]?.id);
      } catch {}
    }

    const modFiles = fs.readdirSync(path.join(serverDir, 'mods'));
    detectedSoftware ??= guessLoaderFromMods(modFiles);
    if (!detectedVersion) {
      const verCounts = new Map<string, number>();
      for (const f of modFiles) {
        const m = f.match(/(1\.(?:16|17|18|19|20|21)(?:\.\d+)?)/);
        if (m) verCounts.set(m[1], (verCounts.get(m[1]) ?? 0) + 1);
      }
      let best: [string, number] | null = null;
      for (const entry of verCounts.entries()) {
        if (!best || entry[1] > best[1]) best = entry;
      }
      if (best) detectedVersion = best[0];
    }

    const disabledClientMods = disableKnownClientOnlyMods(path.join(serverDir, 'mods'));
    const modCount = fs
      .readdirSync(path.join(serverDir, 'mods'))
      .filter((f) => f.endsWith('.jar')).length;

    return {
      format: 'curseforge-server',
      installedFiles: modCount,
      skippedClientMods: 0,
      disabledClientMods,
      detectedSoftware: loaderToInstall(detectedSoftware, detectedVersion),
      detectedVersion,
      note: 'Extracted CurseForge server pack (mods & configs).',
    };
  }

  // Case 3: CurseForge Client Manifest ZIP (manifest.json)
  const cfManifestPath = path.join(root, 'manifest.json');
  if (fs.existsSync(cfManifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(cfManifestPath, 'utf-8')) as {
      name?: string;
      overrides?: string;
      minecraft?: { version?: string; modLoaders?: Array<{ id: string }> };
      files?: Array<{ projectID: number; fileID: number; required?: boolean }>;
    };

    const detectedVersion = manifest.minecraft?.version ?? null;
    const detectedSoftware = softwareFromLoaderId(manifest.minecraft?.modLoaders?.[0]?.id);

    wipeOldPack();
    const ovDir = resolveInside(root, manifest.overrides || 'overrides');
    if (fs.existsSync(ovDir)) {
      fs.cpSync(ovDir, serverDir, { recursive: true, force: true });
    }

    const cfKey = getCurseForgeKey();
    const cfFiles = manifest.files ?? [];
    if (!cfKey) {
      return {
        format: 'curseforge-manifest',
        installedFiles: 0,
        skippedClientMods: 0,
        disabledClientMods: 0,
        detectedSoftware: loaderToInstall(detectedSoftware, detectedVersion),
        detectedVersion,
        note: `Copied overrides from "${manifest.name ?? 'modpack'}". This is a CurseForge manifest ZIP referencing ${cfFiles.length} mods — add a free CurseForge API key (or upload the Server Pack ZIP) to download those mods automatically.`,
      };
    }

    let installed = 0;
    let processed = 0;
    const destModsDir = path.join(serverDir, 'mods');
    fs.mkdirSync(destModsDir, { recursive: true });
    options?.onProgress?.('mods', 20, `Downloading ${cfFiles.length} CurseForge mod(s)...`);

    for (let i = 0; i < cfFiles.length; i += 5) {
      const batch = cfFiles.slice(i, i + 5);
      await Promise.all(
        batch.map(async (f) => {
          let label = `project ${f.projectID}`;
          try {
            const res = await fetch(
              `${CURSEFORGE_API}/mods/${f.projectID}/files/${f.fileID}`,
              { headers: { 'x-api-key': cfKey, 'User-Agent': USER_AGENT } }
            );
            if (!res.ok) return;
            const info = (await res.json()) as {
              data?: { downloadUrl?: string; fileName?: string; hashes?: CurseForgeHash[] };
            };
            const dlUrl = info.data?.downloadUrl;
            const fileName = info.data?.fileName;
            if (dlUrl && fileName) {
              label = path.basename(fileName);
              await downloadFile(dlUrl, path.join(destModsDir, label), {
                checksum: curseForgeChecksum(info.data?.hashes),
              });
              installed++;
            }
          } catch {
            // Skip mods that block 3rd-party distribution
          } finally {
            processed++;
            const pct =
              cfFiles.length > 0 ? 20 + Math.round((processed / cfFiles.length) * 58) : 78;
            options?.onProgress?.(
              'mods',
              pct,
              `Downloading mods (${processed}/${cfFiles.length}): ${label}`
            );
          }
        })
      );
    }

    options?.onProgress?.('scan', 80, 'Scanning for incompatible client-only mods...');
    const disabledClientMods = disableKnownClientOnlyMods(destModsDir);

    return {
      format: 'curseforge-manifest',
      installedFiles: installed,
      skippedClientMods: Math.max(0, cfFiles.length - installed),
      disabledClientMods,
      detectedSoftware: loaderToInstall(detectedSoftware, detectedVersion),
      detectedVersion,
      note: `Installed ${installed}/${cfFiles.length} mods from CurseForge manifest "${manifest.name ?? 'modpack'}".`,
    };
  }

  throw new Error(
    'Unrecognized modpack ZIP. Upload a CurseForge Server Pack ZIP, CurseForge manifest ZIP, or Modrinth .mrpack.'
  );
}

contentRoutes.get('/:id/content/settings', (c) => {
  return c.json({ hasCurseForgeKey: Boolean(getCurseForgeKey()) });
});

contentRoutes.put('/:id/content/settings', async (c) => {
  const body = (await c.req.json()) as { curseforgeApiKey?: string };
  writeSettings({ curseforgeApiKey: (body.curseforgeApiKey ?? '').trim() });
  return c.json({ ok: true, hasCurseForgeKey: Boolean(getCurseForgeKey()) });
});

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
      defaultKind: 'mod',
      hasCurseForgeKey: Boolean(getCurseForgeKey()),
      items: [],
      message:
        'Vanilla servers do not support plugins or mods. Switch to Paper, Fabric, Forge, or NeoForge in Software.',
    });
  }

  const targetDir = path.join(getServerDir(id), meta.folder);
  if (!fs.existsSync(targetDir)) {
    return c.json({
      supported: true,
      ...meta,
      hasCurseForgeKey: Boolean(getCurseForgeKey()),
      items: [],
    });
  }

  const items = fs
    .readdirSync(targetDir, { withFileTypes: true })
    .filter(
      (d) =>
        d.isFile() &&
        (d.name.endsWith('.jar') || d.name.endsWith('.jar.disabled'))
    )
    .map((d) => {
      const stat = fs.statSync(path.join(targetDir, d.name));
      const enabled = d.name.endsWith('.jar');
      const displayName = d.name
        .replace(/\.jar(\.disabled)?$/i, '')
        .replace(/[-_]+/g, ' ');
      return {
        filename: d.name,
        displayName,
        enabled,
        sizeKb: Math.max(1, Math.round(stat.size / 1024)),
        modifiedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      return a.filename.localeCompare(b.filename);
    });

  return c.json({
    supported: true,
    ...meta,
    hasCurseForgeKey: Boolean(getCurseForgeKey()),
    items,
  });
});

contentRoutes.get('/:id/content/search', async (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  const q = (c.req.query('q') ?? '').trim();
  const source = (c.req.query('source') ?? 'modrinth') as 'modrinth' | 'curseforge';
  const kind = (c.req.query('kind') ?? meta?.defaultKind ?? 'modpack') as
    | 'plugin'
    | 'mod'
    | 'modpack';

  if (kind !== 'modpack' && !meta) {
    return c.json(
      { error: 'Switch to Paper, Fabric, Forge, or NeoForge to search plugins/mods' },
      400
    );
  }

  // CurseForge Search
  if (source === 'curseforge') {
    const cfKey = getCurseForgeKey();
    if (!cfKey) {
      return c.json({
        source: 'curseforge',
        kind,
        needsApiKey: true,
        hits: [],
        message:
          'CurseForge requires a free API key from console.curseforge.com. Paste it above to enable CurseForge search, or upload a downloaded CurseForge modpack ZIP directly.',
      });
    }

    const classId = kind === 'plugin' ? 5 : kind === 'modpack' ? 4471 : 6;
    const params = new URLSearchParams({
      gameId: '432',
      classId: String(classId),
      pageSize: '24',
      sortField: '2',
      sortOrder: 'desc',
    });
    if (q) params.set('searchFilter', q);
    if (kind === 'mod' && meta) {
      if (meta.loader === 'forge') params.set('modLoaderType', '1');
      if (meta.loader === 'fabric') params.set('modLoaderType', '4');
      if (meta.loader === 'neoforge') params.set('modLoaderType', '6');
    }

    try {
      const res = await fetch(`${CURSEFORGE_API}/mods/search?${params.toString()}`, {
        headers: { 'x-api-key': cfKey, 'User-Agent': USER_AGENT },
      });
      if (!res.ok) {
        return c.json(
          { error: `CurseForge search failed (HTTP ${res.status})` },
          502
        );
      }
      const data = (await res.json()) as {
        data: Array<{
          id: number;
          slug: string;
          name: string;
          summary: string;
          downloadCount: number;
          logo?: { thumbnailUrl?: string };
          authors?: Array<{ name: string }>;
        }>;
      };

      return c.json({
        source: 'curseforge',
        kind,
        needsApiKey: false,
        hits: (data.data ?? []).map((h) => ({
          projectId: String(h.id),
          source: 'curseforge' as const,
          kind,
          slug: h.slug,
          title: h.name,
          description: h.summary,
          downloads: h.downloadCount,
          iconUrl: h.logo?.thumbnailUrl ?? null,
          author: h.authors?.[0]?.name ?? 'CurseForge',
        })),
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502
      );
    }
  }

  // Modrinth Search
  const category = (c.req.query('category') ?? '').trim().toLowerCase();
  // Always require server-compatible projects (filters out client-only packs like Fabulously Optimized & client-only mods)
  const facets: string[][] = [
    [`project_type:${kind}`],
    ['server_side:required', 'server_side:optional'],
  ];
  // Only filter by current server loader & MC version for individual plugins/mods.
  // Modpacks auto-install their own Forge/Fabric loader and Minecraft version, so search ALL server-compatible modpacks!
  if (kind !== 'modpack') {
    if (meta) {
      facets.push([`categories:${meta.loader}`]);
    }
    if (cfg.version) {
      facets.push([`versions:${cfg.version}`]);
    }
  }
  if (category && category !== 'all') {
    facets.push([`categories:${category}`]);
  }

  const doModrinthSearch = async (f: string[][]) => {
    const params = new URLSearchParams({
      query: q,
      limit: '24',
      facets: JSON.stringify(f),
    });
    const res = await fetch(`${MODRINTH_API}/search?${params.toString()}`, {
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) throw new Error(`Modrinth search failed (HTTP ${res.status})`);
    return (await res.json()) as {
      hits: Array<{
        project_id: string;
        slug: string;
        title: string;
        description: string;
        downloads: number;
        icon_url: string | null;
        author: string;
      }>;
    };
  };

  try {
    let data = await doModrinthSearch(facets);
    let versionFallback = false;
    if (data.hits.length === 0 && cfg.version) {
      // Retry without strict version facet
      const broader = facets.filter((f) => !f[0].startsWith('versions:'));
      data = await doModrinthSearch(broader);
      versionFallback = true;
    }

    return c.json({
      source: 'modrinth',
      kind,
      versionFallback,
      needsApiKey: false,
      hits: data.hits.map((h) => ({
        projectId: h.project_id,
        source: 'modrinth' as const,
        kind,
        slug: h.slug,
        title: h.title,
        description: h.description,
        downloads: h.downloads,
        iconUrl: h.icon_url,
        author: h.author,
      })),
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      502
    );
  }
});

contentRoutes.post('/:id/content/install', async (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json()) as {
    projectId?: string;
    source?: 'modrinth' | 'curseforge';
    kind?: 'plugin' | 'mod' | 'modpack';
    autoSetupLoader?: boolean;
  };
  if (!body.projectId) return c.json({ error: 'projectId is required' }, 400);

  const source = body.source ?? 'modrinth';
  const meta = getContentFolder(cfg.software);
  const kind = body.kind ?? meta?.defaultKind ?? 'modpack';
  const autoSetup = body.autoSetupLoader !== false && kind === 'modpack';
  if (kind === 'modpack') serverManager.assertStopped(id, 'modpack installation');
  const serverDir = getServerDir(id);

  try {
    // CurseForge Install
    if (source === 'curseforge') {
      const cfKey = getCurseForgeKey();
      if (!cfKey) {
        return c.json({ error: 'CurseForge API key is required' }, 400);
      }

      const filesRes = await fetch(
        `${CURSEFORGE_API}/mods/${encodeURIComponent(body.projectId)}/files?pageSize=25`,
        { headers: { 'x-api-key': cfKey, 'User-Agent': USER_AGENT } }
      );
      if (!filesRes.ok) {
        return c.json({ error: `CurseForge files fetch failed (HTTP ${filesRes.status})` }, 502);
      }
      const filesData = (await filesRes.json()) as {
        data: Array<{
          id: number;
          fileName: string;
          downloadUrl?: string;
          hashes?: CurseForgeHash[];
          gameVersions: string[];
          serverPackFileId?: number;
        }>;
      };
      const chosen =
        filesData.data.find((f) => f.gameVersions?.includes(cfg.version)) ??
        filesData.data[0];
      if (!chosen) return c.json({ error: 'No files found on CurseForge' }, 404);

      if (kind === 'modpack') {
        let dlUrl = chosen.downloadUrl;
        let dlName = chosen.fileName;
        let dlHashes = chosen.hashes;
        if (chosen.serverPackFileId) {
          const spRes = await fetch(
            `${CURSEFORGE_API}/mods/${encodeURIComponent(body.projectId)}/files/${chosen.serverPackFileId}`,
            { headers: { 'x-api-key': cfKey, 'User-Agent': USER_AGENT } }
          );
          if (spRes.ok) {
            const spData = (await spRes.json()) as {
              data?: { downloadUrl?: string; fileName?: string; hashes?: CurseForgeHash[] };
            };
            if (spData.data?.downloadUrl) {
              dlUrl = spData.data.downloadUrl;
              dlName = spData.data.fileName ?? dlName;
              dlHashes = spData.data.hashes;
            }
          }
        }
        if (!dlUrl) {
          return c.json(
            { error: 'This CurseForge modpack blocks direct API downloads — download the ZIP manually and use "Upload Modpack ZIP"!' },
            400
          );
        }
        const tmpZip = path.join(os.tmpdir(), `cf_pack_${Date.now()}.zip`);
        const tmpDir = path.join(os.tmpdir(), `cf_pack_ext_${Date.now()}`);
        try {
          serverManager.setInstallProgress(id, {
            stage: 'archive',
            percent: 5,
            message: `Downloading modpack "${dlName}"...`,
          });
          await downloadFile(dlUrl, tmpZip, { checksum: curseForgeChecksum(dlHashes) });
          serverManager.setInstallProgress(id, {
            stage: 'archive',
            percent: 12,
            message: 'Extracting modpack archive...',
          });
          await extractForeignArchive(tmpZip, tmpDir, 'zip');
          const result = await installExtractedModpack(tmpDir, serverDir, {
            cleanOldMods: autoSetup,
            onAccepted: () => leaveModsToPack(id),
            onProgress: (stage, percent, message) =>
              serverManager.setInstallProgress(id, { stage, percent, message }),
          });
          let serverView = serverManager.getServerViewById(id);
          if (autoSetup && result.detectedSoftware && result.detectedVersion) {
            serverManager.setInstallProgress(id, {
              stage: 'software',
              percent: 85,
              message: `Installing ${result.detectedSoftware.toUpperCase()} ${result.detectedVersion}...`,
            });
            serverView = await serverManager.installSoftware(
              id,
              result.detectedSoftware,
              result.detectedVersion
            );
          } else {
            serverManager.setInstallProgress(id, null);
            serverView = serverManager.getServerViewById(id);
          }
          return c.json({
            ok: true,
            filename: dlName,
            version: result.detectedVersion ?? 'modpack',
            server: serverView,
            ...result,
          });
        } catch (err) {
          serverManager.setInstallProgress(id, null);
          throw err;
        } finally {
          fs.rmSync(tmpZip, { force: true });
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }

      if (!meta) return c.json({ error: 'Switch to Paper, Fabric, Forge, or NeoForge first' }, 400);
      if (!chosen.downloadUrl) {
        return c.json({ error: 'This file blocks direct CurseForge API downloads.' }, 400);
      }
      const dest = path.join(serverDir, meta.folder, path.basename(chosen.fileName));
      await downloadFile(chosen.downloadUrl, dest, {
        checksum: curseForgeChecksum(chosen.hashes),
      });
      return c.json({
        ok: true,
        filename: path.basename(chosen.fileName),
        version: chosen.gameVersions?.[0] ?? 'latest',
        folder: meta.folder,
      });
    }

    // Modrinth Install
    if (kind === 'modpack') {
      serverManager.setInstallProgress(id, {
        stage: 'archive',
        percent: 2,
        message: 'Fetching modpack versions from Modrinth...',
      });
    }
    const loaderQuery =
      kind !== 'modpack' && meta
        ? `?loaders=${encodeURIComponent(JSON.stringify([meta.loader]))}`
        : '';
    const verRes = await fetch(
      `${MODRINTH_API}/project/${encodeURIComponent(body.projectId)}/version${loaderQuery}`,
      { headers: { 'User-Agent': USER_AGENT } }
    );
    if (!verRes.ok) {
      if (kind === 'modpack') serverManager.setInstallProgress(id, null);
      return c.json(
        { error: `Failed to fetch Modrinth versions (HTTP ${verRes.status})` },
        502
      );
    }

    const versions = (await verRes.json()) as Array<{
      id: string;
      version_number: string;
      game_versions: string[];
      files: Array<{
        url: string;
        filename: string;
        primary: boolean;
        hashes?: { sha1?: string; sha512?: string };
      }>;
    }>;

    if (!versions.length) {
      if (kind === 'modpack') serverManager.setInstallProgress(id, null);
      return c.json({ error: 'No compatible builds found on Modrinth' }, 404);
    }

    const chosen =
      kind === 'modpack'
        ? versions[0]
        : versions.find((v) => v.game_versions.includes(cfg.version)) ?? versions[0];
    const file = chosen.files.find((f) => f.primary) ?? chosen.files[0];
    if (!file?.url) {
      if (kind === 'modpack') serverManager.setInstallProgress(id, null);
      return c.json({ error: 'No downloadable file found' }, 404);
    }

    if (kind === 'modpack' || file.filename.endsWith('.mrpack')) {
      const tmpPack = path.join(os.tmpdir(), `mrpack_${Date.now()}.zip`);
      const tmpDir = path.join(os.tmpdir(), `mrpack_ext_${Date.now()}`);
      try {
        serverManager.setInstallProgress(id, {
          stage: 'archive',
          percent: 5,
          message: `Downloading "${file.filename}"...`,
        });
        await downloadFile(file.url, tmpPack, { checksum: pickChecksum(file.hashes) });
        serverManager.setInstallProgress(id, {
          stage: 'archive',
          percent: 12,
          message: 'Extracting Modrinth modpack...',
        });
        await extractForeignArchive(tmpPack, tmpDir, 'zip');
        const result = await installExtractedModpack(tmpDir, serverDir, {
          cleanOldMods: autoSetup,
          onAccepted: () => leaveModsToPack(id),
          onProgress: (stage, percent, message) =>
            serverManager.setInstallProgress(id, { stage, percent, message }),
        });
        let serverView = serverManager.getServerViewById(id);
        if (autoSetup && result.detectedSoftware && result.detectedVersion) {
          serverManager.setInstallProgress(id, {
            stage: 'software',
            percent: 85,
            message: `Installing ${result.detectedSoftware.toUpperCase()} ${result.detectedVersion}...`,
          });
          serverView = await serverManager.installSoftware(
            id,
            result.detectedSoftware,
            result.detectedVersion
          );
        } else {
          serverManager.setInstallProgress(id, null);
          serverView = serverManager.getServerViewById(id);
        }
        return c.json({
          ok: true,
          filename: file.filename,
          version: result.detectedVersion ?? chosen.version_number,
          server: serverView,
          ...result,
        });
      } catch (err) {
        serverManager.setInstallProgress(id, null);
        throw err;
      } finally {
        fs.rmSync(tmpPack, { force: true });
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    if (!meta) {
      return c.json({ error: 'Vanilla servers do not support plugins or mods' }, 400);
    }

    const safeName = path.basename(file.filename);
    const destPath = path.join(serverDir, meta.folder, safeName);
    await downloadFile(file.url, destPath, { checksum: pickChecksum(file.hashes) });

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

contentRoutes.post('/:id/content/upload-modpack', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  serverManager.assertStopped(id, 'modpack installation');

  const filename = uploadName(c);
  if (!filename) return c.json({ error: 'No modpack ZIP/.mrpack uploaded' }, 400);

  const tmpZip = path.join(os.tmpdir(), `upload_pack_${Date.now()}.zip`);
  const tmpDir = path.join(os.tmpdir(), `upload_pack_ext_${Date.now()}`);

  try {
    serverManager.setInstallProgress(id, {
      stage: 'archive',
      percent: 8,
      message: `Extracting uploaded "${filename}"...`,
    });
    await saveUpload(c, tmpZip);
    await extractForeignArchive(tmpZip, tmpDir, 'zip');
    const autoSetup = c.req.query('autoSetupLoader') !== 'false';
    const result = await installExtractedModpack(tmpDir, getServerDir(id), {
      cleanOldMods: autoSetup,
      onAccepted: () => leaveModsToPack(id),
      onProgress: (stage, percent, message) =>
        serverManager.setInstallProgress(id, { stage, percent, message }),
    });
    let serverView = serverManager.getServerViewById(id);
    if (autoSetup && result.detectedSoftware && result.detectedVersion) {
      serverManager.setInstallProgress(id, {
        stage: 'software',
        percent: 85,
        message: `Installing ${result.detectedSoftware.toUpperCase()} ${result.detectedVersion}...`,
      });
      serverView = await serverManager.installSoftware(
        id,
        result.detectedSoftware,
        result.detectedVersion
      );
    } else {
      serverManager.setInstallProgress(id, null);
      serverView = serverManager.getServerViewById(id);
    }
    return c.json({ ok: true, filename, server: serverView, ...result });
  } catch (err) {
    serverManager.setInstallProgress(id, null);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  } finally {
    fs.rmSync(tmpZip, { force: true });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

contentRoutes.post('/:id/content/upload-jar', async (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  if (!meta) {
    return c.json({ error: 'Switch to Paper, Fabric, Forge, or NeoForge to upload plugins/mods' }, 400);
  }

  const safeName = uploadName(c);
  if (!safeName.toLowerCase().endsWith('.jar')) {
    return c.json({ error: 'Only .jar files are supported here' }, 400);
  }

  await saveUpload(c, path.join(getServerDir(id), meta.folder, safeName));
  return c.json({ ok: true, filename: safeName, folder: meta.folder });
});

contentRoutes.post('/:id/content/:filename/toggle', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  if (!meta) return c.json({ error: 'Not supported' }, 400);

  const filename = c.req.param('filename');
  const dir = path.join(getServerDir(id), meta.folder);
  const src = resolveChild(dir, filename);
  if (!fs.existsSync(src)) return c.json({ error: 'File not found' }, 404);

  let nextName: string;
  if (filename.endsWith('.jar.disabled')) {
    nextName = filename.slice(0, -'.disabled'.length);
  } else if (filename.endsWith('.jar')) {
    nextName = `${filename}.disabled`;
  } else {
    return c.json({ error: 'Not a toggleable .jar file' }, 400);
  }

  fs.renameSync(src, path.join(dir, nextName));
  return c.json({ ok: true, filename: nextName, enabled: nextName.endsWith('.jar') });
});

contentRoutes.delete('/:id/content/:filename', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const meta = getContentFolder(cfg.software);
  if (!meta) return c.json({ error: 'Not supported' }, 400);

  const target = resolveChild(path.join(getServerDir(id), meta.folder), c.req.param('filename'));
  if (!fs.existsSync(target)) return c.json({ error: 'File not found' }, 404);
  fs.rmSync(target, { force: true });
  return c.json({ ok: true });
});
