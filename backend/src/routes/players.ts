import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { serverManager } from '../serverManager.js';
import { playerFilesDir } from '../software/pumpkin.js';
import { store } from '../store.js';

export const playersRoutes = new Hono();

interface PlayerEntry {
  uuid: string;
  name: string;
  level?: number;
  bypassesPlayerLimit?: boolean;
  reason?: string;
  created?: string;
  source?: string;
  expires?: string;
}

interface BanIpEntry {
  ip: string;
  created?: string;
  source?: string;
  expires?: string;
  reason?: string;
}

function readJsonList<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonList(filePath: string, data: unknown[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

function offlineUuid(username: string): string {
  const md5 = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest();
  md5[6] = (md5[6] & 0x0f) | 0x30;
  md5[8] = (md5[8] & 0x3f) | 0x80;
  const hex = md5.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function resolvePlayerUuid(name: string): Promise<{ uuid: string; name: string }> {
  try {
    const res = await fetch(
      `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (res.ok) {
      const data = (await res.json()) as { id: string; name: string };
      const raw = data.id;
      const formatted = `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`;
      return { uuid: formatted, name: data.name };
    }
  } catch {
    // Fallback to offline UUID
  }
  return { uuid: offlineUuid(name), name };
}

playersRoutes.get('/:id/players', (c) => {
  const id = c.req.param('id');
  const view = serverManager.getServerViewById(id);
  if (!view) return c.json({ error: 'Server not found' }, 404);

  const dir = playerFilesDir(store.get(id)!);
  return c.json({
    online: view.playerNames,
    whitelist: readJsonList<PlayerEntry>(path.join(dir, 'whitelist.json')),
    ops: readJsonList<PlayerEntry>(path.join(dir, 'ops.json')),
    bannedPlayers: readJsonList<PlayerEntry>(path.join(dir, 'banned-players.json')),
    bannedIps: readJsonList<BanIpEntry>(path.join(dir, 'banned-ips.json')),
  });
});

playersRoutes.post('/:id/players/kick', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  const body = (await c.req.json()) as { name?: string; reason?: string };
  const name = body.name?.trim();
  if (!name) return c.json({ error: 'Player name required' }, 400);
  const cmd = body.reason?.trim() ? `kick ${name} ${body.reason.trim()}` : `kick ${name}`;
  const ok = serverManager.sendCommand(id, cmd);
  if (!ok) return c.json({ error: 'Server must be online to kick players' }, 400);
  return c.json({ ok: true });
});

playersRoutes.post('/:id/players/:list', async (c) => {
  const id = c.req.param('id');
  const list = c.req.param('list');
  const view = serverManager.getServerViewById(id);
  if (!view) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json()) as { target?: string; reason?: string };
  const target = body.target?.trim();
  if (!target) return c.json({ error: 'Target player/IP is required' }, 400);

  const dir = playerFilesDir(store.get(id)!);
  const isOnline = view.status === 'online';

  if (list === 'whitelist') {
    if (isOnline) {
      serverManager.sendCommand(id, `whitelist add ${target}`);
    } else {
      const file = path.join(dir, 'whitelist.json');
      const entries = readJsonList<PlayerEntry>(file);
      if (!entries.some((e) => e.name.toLowerCase() === target.toLowerCase())) {
        const resolved = await resolvePlayerUuid(target);
        entries.push(resolved);
        writeJsonList(file, entries);
      }
    }
    return c.json({ ok: true });
  }

  if (list === 'ops') {
    if (isOnline) {
      serverManager.sendCommand(id, `op ${target}`);
    } else {
      const file = path.join(dir, 'ops.json');
      const entries = readJsonList<PlayerEntry>(file);
      if (!entries.some((e) => e.name.toLowerCase() === target.toLowerCase())) {
        const resolved = await resolvePlayerUuid(target);
        entries.push({ ...resolved, level: 4, bypassesPlayerLimit: false });
        writeJsonList(file, entries);
      }
    }
    return c.json({ ok: true });
  }

  if (list === 'banned-players') {
    const reason = body.reason?.trim() || 'Banned by operator';
    if (isOnline) {
      serverManager.sendCommand(id, `ban ${target} ${reason}`);
    } else {
      const file = path.join(dir, 'banned-players.json');
      const entries = readJsonList<PlayerEntry>(file);
      if (!entries.some((e) => e.name.toLowerCase() === target.toLowerCase())) {
        const resolved = await resolvePlayerUuid(target);
        entries.push({
          ...resolved,
          created: new Date().toISOString(),
          source: 'mc_anything',
          expires: 'forever',
          reason,
        });
        writeJsonList(file, entries);
      }
    }
    return c.json({ ok: true });
  }

  if (list === 'banned-ips') {
    const reason = body.reason?.trim() || 'Banned by operator';
    if (isOnline) {
      serverManager.sendCommand(id, `ban-ip ${target} ${reason}`);
    } else {
      const file = path.join(dir, 'banned-ips.json');
      const entries = readJsonList<BanIpEntry>(file);
      if (!entries.some((e) => e.ip === target)) {
        entries.push({
          ip: target,
          created: new Date().toISOString(),
          source: 'mc_anything',
          expires: 'forever',
          reason,
        });
        writeJsonList(file, entries);
      }
    }
    return c.json({ ok: true });
  }

  return c.json({ error: `Unknown list: ${list}` }, 400);
});

playersRoutes.delete('/:id/players/:list/:target', (c) => {
  const id = c.req.param('id');
  const list = c.req.param('list');
  const target = decodeURIComponent(c.req.param('target'));
  const view = serverManager.getServerViewById(id);
  if (!view) return c.json({ error: 'Server not found' }, 404);

  const dir = playerFilesDir(store.get(id)!);
  const isOnline = view.status === 'online';

  if (list === 'whitelist') {
    if (isOnline) serverManager.sendCommand(id, `whitelist remove ${target}`);
    const file = path.join(dir, 'whitelist.json');
    const entries = readJsonList<PlayerEntry>(file).filter(
      (e) => e.name.toLowerCase() !== target.toLowerCase()
    );
    writeJsonList(file, entries);
    return c.json({ ok: true });
  }

  if (list === 'ops') {
    if (isOnline) serverManager.sendCommand(id, `deop ${target}`);
    const file = path.join(dir, 'ops.json');
    const entries = readJsonList<PlayerEntry>(file).filter(
      (e) => e.name.toLowerCase() !== target.toLowerCase()
    );
    writeJsonList(file, entries);
    return c.json({ ok: true });
  }

  if (list === 'banned-players') {
    if (isOnline) serverManager.sendCommand(id, `pardon ${target}`);
    const file = path.join(dir, 'banned-players.json');
    const entries = readJsonList<PlayerEntry>(file).filter(
      (e) => e.name.toLowerCase() !== target.toLowerCase()
    );
    writeJsonList(file, entries);
    return c.json({ ok: true });
  }

  if (list === 'banned-ips') {
    if (isOnline) serverManager.sendCommand(id, `pardon-ip ${target}`);
    const file = path.join(dir, 'banned-ips.json');
    const entries = readJsonList<BanIpEntry>(file).filter((e) => e.ip !== target);
    writeJsonList(file, entries);
    return c.json({ ok: true });
  }

  return c.json({ error: `Unknown list: ${list}` }, 400);
});
