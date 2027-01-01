import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { cancelReceive, receiveStatus, startReceive } from '../transfer/receive.js';
import {
  cancelOffer,
  createOffer,
  finishOffer,
  openOffer,
  sendFiles,
  sendStatus,
} from '../transfer/send.js';

export const transferRoutes = new Hono();

transferRoutes.get('/', (c) => c.json({ send: sendStatus(), receive: receiveStatus() }));

transferRoutes.post('/send', async (c) => {
  const { serverId } = (await c.req.json()) as { serverId?: string };
  return c.json({ send: await createOffer(serverId ?? '') });
});

transferRoutes.delete('/send', (c) => {
  cancelOffer();
  return c.json({ ok: true });
});

transferRoutes.post('/receive', async (c) => {
  const { code } = (await c.req.json()) as { code?: string };
  return c.json({ receive: startReceive(String(code ?? '')) });
});

transferRoutes.delete('/receive', (c) => {
  cancelReceive();
  return c.json({ ok: true });
});

// Called by the other device, which has no login here. Each request proves it knows the code.
transferRoutes.post('/peer/open', async (c) => {
  if (Number(c.req.header('content-length') ?? Infinity) > 4096) {
    return c.json({ error: 'Invalid request' }, 400);
  }
  return c.json(openOffer((await c.req.json()) as Record<string, unknown>));
});

transferRoutes.get('/peer/files', async (c) => {
  const stream = await sendFiles(c.req.header('x-mcsoa-proof'));
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
    headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
  });
});

transferRoutes.post('/peer/done', (c) => {
  finishOffer(c.req.header('x-mcsoa-proof'));
  return c.json({ ok: true });
});
