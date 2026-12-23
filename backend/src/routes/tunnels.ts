import { Hono } from 'hono';
import {
  DEFAULT_RELAY_DOMAIN,
  DEFAULT_RELAY_HOST,
  relayClient,
} from '../relayClient.js';
import { serverManager } from '../serverManager.js';
import { store } from '../store.js';

export const tunnelsRoutes = new Hono();

tunnelsRoutes.get('/:id/tunnel', (c) => {
  const id = c.req.param('id');
  const cfg = store.get(id);
  if (!cfg) return c.json({ error: 'Server not found' }, 404);

  const rt = relayClient.getRuntime(id);
  return c.json({
    enabled: Boolean(cfg.tunnelEnabled),
    subdomain: cfg.tunnelSubdomain ?? cfg.id,
    relayHost: cfg.relayHost ?? DEFAULT_RELAY_HOST,
    baseDomain: DEFAULT_RELAY_DOMAIN,
    status: rt.status,
    publicDomain: rt.publicDomain,
    bedrockPort: rt.bedrockPort,
    error: rt.error,
  });
});

tunnelsRoutes.put('/:id/tunnel', async (c) => {
  const id = c.req.param('id');
  if (!store.has(id)) return c.json({ error: 'Server not found' }, 404);

  const body = (await c.req.json()) as {
    enabled?: boolean;
    subdomain?: string;
    relayHost?: string;
  };

  try {
    const rt = relayClient.configure(id, {
      enabled: Boolean(body.enabled),
      subdomain: body.subdomain,
      relayHost: body.relayHost,
    });
    const cfg = store.get(id)!;
    return c.json({
      enabled: Boolean(cfg.tunnelEnabled),
      subdomain: cfg.tunnelSubdomain ?? cfg.id,
      relayHost: cfg.relayHost ?? DEFAULT_RELAY_HOST,
      baseDomain: DEFAULT_RELAY_DOMAIN,
      status: rt.status,
      publicDomain: rt.publicDomain,
      error: rt.error,
      server: serverManager.getServerViewById(id),
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
