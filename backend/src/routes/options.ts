import { Hono } from 'hono';
import {
  readServerProperties,
  writeServerProperties,
} from '../properties.js';
import { serverManager } from '../serverManager.js';
import { getServerDir, store } from '../store.js';

export const optionsRoutes = new Hono();

optionsRoutes.get('/:id/options', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const properties = readServerProperties(getServerDir(id), cfg.port, cfg.name);
  return c.json({
    properties,
    jvm: {
      memoryMb: cfg.memoryMb,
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
      jvmArgs?: string;
      port?: number;
      autoUpdate?: 'ask' | 'auto' | 'off';
    };
  };

  const propUpdates: Record<string, string> = { ...(body.properties ?? {}) };
  const cfgPatch: Partial<{
    memoryMb: number;
    jvmArgs: string;
    port: number;
    autoUpdate: 'ask' | 'auto' | 'off';
  }> = {};

  if (body.jvm) {
    if (typeof body.jvm.memoryMb === 'number' && body.jvm.memoryMb >= 512) {
      cfgPatch.memoryMb = Math.round(body.jvm.memoryMb);
    }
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
      memoryMb: updatedCfg.memoryMb,
      jvmArgs: updatedCfg.jvmArgs,
      port: updatedCfg.port,
      autoUpdate: updatedCfg.autoUpdate,
      requiredJava: updatedCfg.requiredJava,
    },
  });
});
