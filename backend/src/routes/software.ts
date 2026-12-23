import { Hono } from 'hono';
import {
  listVersionsForSoftware,
  SOFTWARE_CATALOG,
} from '../software/index.js';
import type { SoftwareId } from '../types.js';

export const softwareRoutes = new Hono();

softwareRoutes.get('/', (c) => {
  return c.json({ software: SOFTWARE_CATALOG });
});

softwareRoutes.get('/:id/versions', async (c) => {
  const id = c.req.param('id') as SoftwareId;
  const includeSnapshots = c.req.query('snapshots') === 'true';

  if (!SOFTWARE_CATALOG.some((s) => s.id === id)) {
    return c.json({ error: `Unknown software: ${id}` }, 404);
  }

  try {
    const versions = await listVersionsForSoftware(id, includeSnapshots);
    return c.json({ software: id, versions });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return c.json({ error: msg }, 502);
  }
});
