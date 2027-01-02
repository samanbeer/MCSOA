import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cpus } from '../cpu.js';
import { Hono } from 'hono';
import {
  readServerProperties,
  writeServerProperties,
} from '../properties.js';
import { currentAccess } from './access.js';
import { AIKAR_FLAGS, serverManager } from '../serverManager.js';
import { getServerDir, store } from '../store.js';

function patchPaperGlobalYml(
  serverDir: string,
  workerThreads: number,
  ioThreads: number
): boolean {
  const ymlPath = path.join(serverDir, 'config', 'paper-global.yml');
  if (!fs.existsSync(ymlPath)) return false;

  let content = fs.readFileSync(ymlPath, 'utf-8');
  content = content
    .replace(/^(\s*worker-threads:\s*).*$/m, `$1${workerThreads}`)
    .replace(/^(\s*io-threads:\s*).*$/m, `$1${ioThreads}`)
    .replace(/^(\s*player-max-chunk-generate-rate:\s*).*$/m, '$1-1.0')
    .replace(/^(\s*player-max-chunk-load-rate:\s*).*$/m, '$1100.0')
    .replace(/^(\s*player-max-chunk-send-rate:\s*).*$/m, '$1100.0');

  fs.writeFileSync(ymlPath, content, 'utf-8');
  return true;
}

export const optionsRoutes = new Hono();

optionsRoutes.get('/:id/options', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const properties = readServerProperties(getServerDir(id), cfg.port, cfg.name);
  if (currentAccess(c)?.role === 'viewer') {
    for (const key of Object.keys(properties)) {
      if (/password|secret|token/i.test(key)) delete properties[key];
    }
  }
  return c.json({
    properties,
    jvm: {
      memoryMb: serverManager.getServerViewById(id)!.memoryMb,
      memoryAuto: Boolean(cfg.memoryAuto),
      jvmArgs: cfg.jvmArgs,
      port: cfg.port,
      autoUpdate: cfg.autoUpdate,
      requiredJava: cfg.requiredJava,
    },
  });
});

optionsRoutes.patch('/:id/options', async (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json()) as {
    properties?: Record<string, string>;
    jvm?: {
      memoryMb?: number;
      memoryAuto?: boolean;
      jvmArgs?: string;
      port?: number;
      autoUpdate?: 'ask' | 'auto' | 'off';
    };
  };

  const propUpdates: Record<string, string> = { ...(body.properties ?? {}) };
  const cfgPatch: Partial<{
    memoryMb: number;
    memoryAuto: boolean;
    jvmArgs: string;
    port: number;
    autoUpdate: 'ask' | 'auto' | 'off';
  }> = {};

  if (body.jvm) {
    if (typeof body.jvm.memoryMb === 'number' && body.jvm.memoryMb >= 512) {
      cfgPatch.memoryMb = Math.round(body.jvm.memoryMb);
      cfgPatch.memoryAuto = false;
    }
    if (typeof body.jvm.memoryAuto === 'boolean') cfgPatch.memoryAuto = body.jvm.memoryAuto;
    if (typeof body.jvm.jvmArgs === 'string') {
      cfgPatch.jvmArgs = body.jvm.jvmArgs;
    }
    if (
      typeof body.jvm.port === 'number' &&
      body.jvm.port >= 1024 &&
      body.jvm.port <= 65535
    ) {
      cfgPatch.port = Math.round(body.jvm.port);
      propUpdates['server-port'] = String(cfgPatch.port);
    }
    if (
      body.jvm.autoUpdate &&
      ['ask', 'auto', 'off'].includes(body.jvm.autoUpdate)
    ) {
      cfgPatch.autoUpdate = body.jvm.autoUpdate;
    }
  }

  // Keep server.port synced if server-port was edited directly in properties
  if (propUpdates['server-port']) {
    const parsedPort = Number(propUpdates['server-port']);
    if (Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535) {
      cfgPatch.port = parsedPort;
    }
  }

  const updatedCfg =
    Object.keys(cfgPatch).length > 0 ? store.update(id, cfgPatch)! : cfg;

  const updatedProps = writeServerProperties(
    getServerDir(id),
    propUpdates,
    updatedCfg.port,
    updatedCfg.name
  );

  serverManager.refreshServer(id);

  return c.json({
    properties: updatedProps,
    jvm: {
      memoryMb: serverManager.getServerViewById(id)!.memoryMb,
      memoryAuto: Boolean(updatedCfg.memoryAuto),
      jvmArgs: updatedCfg.jvmArgs,
      port: updatedCfg.port,
      autoUpdate: updatedCfg.autoUpdate,
      requiredJava: updatedCfg.requiredJava,
    },
  });
});

optionsRoutes.post('/:id/options/optimize-chunks', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const serverDir = getServerDir(id);
  const cores = Math.max(2, cpus().length);
  const workerThreads = Math.max(2, Math.min(6, cores - 2));
  const ioThreads = Math.max(1, Math.min(3, Math.floor(cores / 4)));

  const updatedProps = writeServerProperties(
    serverDir,
    {
      'sync-chunk-writes': 'false',
      'network-compression-threshold': '512',
    },
    cfg.port,
    cfg.name
  );

  const updatedCfg = store.update(id, { jvmArgs: AIKAR_FLAGS })!;
  const paperPatched =
    cfg.software === 'paper'
      ? patchPaperGlobalYml(serverDir, workerThreads, ioThreads)
      : false;

  serverManager.refreshServer(id);

  return c.json({
    ok: true,
    applied: {
      workerThreads,
      ioThreads,
      paperPatched,
      aikarFlags: true,
      syncChunkWrites: false,
      networkCompressionThreshold: 512,
    },
    properties: updatedProps,
    jvm: {
      memoryMb: serverManager.getServerViewById(id)!.memoryMb,
      memoryAuto: Boolean(updatedCfg.memoryAuto),
      jvmArgs: updatedCfg.jvmArgs,
      port: updatedCfg.port,
      autoUpdate: updatedCfg.autoUpdate,
      requiredJava: updatedCfg.requiredJava,
    },
  });
});
