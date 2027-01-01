import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { writeEulaFile } from '../properties.js';
import { serverManager } from '../serverManager.js';
import { diagnose } from '../slowness.js';
import { getServerDir, store } from '../store.js';
import type { BackupSchedule, ServerConfig, SoftwareId } from '../types.js';
import { currentAccess } from './access.js';

export const serversRoutes = new Hono();

serversRoutes.get('/', (c) => {
  return c.json({ servers: serverManager.listServerViews() });
});

serversRoutes.post('/', async (c) => {
  try {
    const body = (await c.req.json()) as {
      name?: string;
      software?: SoftwareId;
      version?: string;
      memoryMb?: number;
      port?: number;
      bedrockCrossplay?: boolean;
      cracked?: boolean;
      installNow?: boolean;
    };

    const name = body.name?.trim();
    if (!name) {
      return c.json({ error: 'Server name is required' }, 400);
    }

    const software: SoftwareId = body.bedrockCrossplay
      ? 'paper'
      : body.software ?? 'paper';
    const version = body.version?.trim();
    if (!version) {
      return c.json({ error: 'Minecraft version is required' }, 400);
    }

    const server = await serverManager.createServer({
      name,
      software,
      version,
      memoryMb: body.memoryMb,
      port: body.port,
      bedrockCrossplay: Boolean(body.bedrockCrossplay),
      cracked: Boolean(body.cracked),
      installNow: body.installNow,
    });

    return c.json({ server }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: msg }, 400);
  }
});

serversRoutes.get('/:id', (c) => {
  const server = serverManager.getServerViewById(c.req.param('id'));
  if (!server) return c.json({ error: 'Server not found' }, 404);
  return c.json({ server });
});

serversRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json()) as {
    name?: string;
    autoUpdate?: 'ask' | 'auto' | 'off';
    autoRestart?: boolean;
    boost?: boolean;
    wakeOnJoin?: boolean;
    wakeFor?: 'anyone' | 'known';
    lobby?: 'auto' | 'on' | 'off';
    idleStopMinutes?: number | null;
    backupSchedule?: BackupSchedule | null;
  };

  const { backupSchedule, ...settings } = body;
  const allowed = currentAccess(c)?.permissions ?? [];
  if (
    (backupSchedule !== undefined && !allowed.includes('backups')) ||
    (Object.keys(settings).length > 0 && !allowed.includes('options'))
  ) {
    return c.json({ error: 'You do not have permission to change this setting' }, 403);
  }

  const patch: Partial<ServerConfig> = {};
  if (body.name?.trim()) patch.name = body.name.trim();
  if (body.autoUpdate && ['ask', 'auto', 'off'].includes(body.autoUpdate)) {
    patch.autoUpdate = body.autoUpdate;
  }
  if (typeof body.autoRestart === 'boolean') patch.autoRestart = body.autoRestart;
  if (typeof body.boost === 'boolean') patch.boost = body.boost;
  if (typeof body.wakeOnJoin === 'boolean') patch.wakeOnJoin = body.wakeOnJoin;
  if (body.wakeFor === 'anyone' || body.wakeFor === 'known') patch.wakeFor = body.wakeFor;
  if (body.lobby && ['auto', 'on', 'off'].includes(body.lobby)) patch.lobby = body.lobby;
  if (body.idleStopMinutes === null) patch.idleStopMinutes = null;
  else if (body.idleStopMinutes !== undefined) {
    const minutes = body.idleStopMinutes;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      return c.json({ error: 'Choose 1 to 1440 minutes' }, 400);
    }
    patch.idleStopMinutes = minutes;
  }
  if (body.backupSchedule === null) patch.backupSchedule = null;
  else if (body.backupSchedule) {
    const { intervalHours, keep } = body.backupSchedule;
    if (
      !Number.isInteger(intervalHours) ||
      !Number.isInteger(keep) ||
      intervalHours < 1 ||
      intervalHours > 24 * 30 ||
      keep < 1 ||
      keep > 100
    ) {
      return c.json({ error: 'Invalid backup schedule' }, 400);
    }
    patch.backupSchedule = { intervalHours, keep };
  }

  store.update(id, patch);
  if (patch.autoUpdate === 'off') serverManager.setAvailableBuild(id, null);
  serverManager.refreshServer(id);
  return c.json({ server: serverManager.getServerViewById(id) });
});

serversRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const deleted = await serverManager.deleteServer(id);
  if (!deleted) return c.json({ error: 'Server not found' }, 404);
  return c.json({ ok: true });
});

serversRoutes.get('/:id/slowness', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  return c.json(diagnose(id));
});

serversRoutes.get('/:id/eula/raw', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  const dir = getServerDir(id);
  const eulaPath = path.join(dir, 'eula.txt');
  if (!fs.existsSync(eulaPath)) {
    writeEulaFile(dir, false);
  }
  const text = fs.readFileSync(eulaPath, 'utf-8');
  return new Response(text, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
});

serversRoutes.post('/:id/eula', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  const server = serverManager.acceptEula(id);
  return c.json({ ok: true, server });
});

serversRoutes.post('/:id/start', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  try {
    // Run start asynchronously if it needs to download Java/JAR, or immediately return starting state
    const startPromise = serverManager.startServer(id);
    // Wait briefly so synchronous validation errors surface immediately
    const race = await Promise.race([
      startPromise.then((server) => ({ done: true as const, server })),
      new Promise<{ done: false }>((r) => setTimeout(() => r({ done: false }), 300)),
    ]);
    if (race.done) {
      return c.json({ server: race.server });
    }
    startPromise.catch((err) => {
      console.error(`[routes/servers] start error for ${id}:`, err);
    });
    return c.json({ server: serverManager.getServerViewById(id) }, 202);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: msg }, 400);
  }
});

serversRoutes.post('/:id/stop', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  void serverManager.stopServer(id);
  return c.json({ server: serverManager.getServerViewById(id) });
});

serversRoutes.post('/:id/restart', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  void serverManager.restartServer(id).catch((err) => {
    console.error(`[routes/servers] restart error for ${id}:`, err);
  });
  return c.json({ server: serverManager.getServerViewById(id) });
});

serversRoutes.post('/:id/command', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as { command?: string };
  if (!body.command?.trim()) {
    return c.json({ error: 'Command is required' }, 400);
  }
  const ok = serverManager.sendCommand(id, body.command);
  if (!ok) {
    return c.json({ error: 'Server is not running' }, 400);
  }
  return c.json({ ok: true });
});

serversRoutes.post('/:id/software', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json()) as {
    software?: SoftwareId;
    version?: string;
    reinstall?: boolean;
  };
  if (!body.software || !body.version) {
    return c.json({ error: 'software and version are required' }, 400);
  }

  try {
    const installPromise = serverManager.installSoftware(
      id,
      body.software,
      body.version,
      { reinstall: Boolean(body.reinstall) }
    );
    const race = await Promise.race([
      installPromise.then((server) => ({ done: true as const, server })),
      new Promise<{ done: false }>((r) => setTimeout(() => r({ done: false }), 250)),
    ]);
    if (race.done) {
      return c.json({ server: race.server });
    }
    installPromise.catch((err) => {
      console.error(`[routes/servers] install error for ${id}:`, err);
    });
    return c.json({ server: serverManager.getServerViewById(id) }, 202);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: msg }, 400);
  }
});

serversRoutes.get('/:id/console', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  return c.json({ lines: serverManager.getConsoleHistory(id) });
});

serversRoutes.delete('/:id/console', (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);
  serverManager.clearConsole(id);
  return c.json({ ok: true });
});
