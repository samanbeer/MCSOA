import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { detectSystemJava } from './javaManager.js';
import { relayClient } from './relayClient.js';
import {
  type Access,
  accessRoutes,
  authMiddleware,
  ensureSetupCode,
  extractToken,
  isLanAccessAllowed,
  resolveAccess,
  resolveRole,
  setAccessChangeListener,
} from './routes/access.js';
import { startBackupScheduler } from './backupScheduler.js';
import { backupsRoutes } from './routes/backups.js';
import { contentRoutes } from './routes/content.js';
import { filesRoutes } from './routes/files.js';
import { logsRoutes } from './routes/logs.js';
import { optionsRoutes } from './routes/options.js';
import { playersRoutes } from './routes/players.js';
import { serversRoutes } from './routes/servers.js';
import { softwareRoutes } from './routes/software.js';
import { systemRoutes } from './routes/system.js';
import { transferRoutes } from './routes/transfer.js';
import { tunnelsRoutes } from './routes/tunnels.js';
import { worldsRoutes } from './routes/worlds.js';
import {
  describeRequest,
  isLoopbackIp,
  getRequestContext,
  isSameOrigin,
  setRequestContext,
} from './requestContext.js';
import { serverManager } from './serverManager.js';
import { PROJECT_ROOT } from './store.js';
import {
  detectLanIp,
  getRuntimeLabel,
  getSystemStats,
  startSystemSampler,
} from './system.js';
import { startTelemetryHeartbeat } from './telemetry.js';
import { isPeerExpected } from './transfer/send.js';
import type { WsEvent } from './types.js';
import { startUpdateChecker } from './updates.js';
import { startWaking, stopWaking } from './wake/index.js';

const PORT = Number(process.env.PORT ?? '3000');
const HOST = process.env.HOST ?? '0.0.0.0';
const FRONTEND_DIST = path.join(PROJECT_ROOT, 'frontend', 'dist');

const app = new Hono();

app.use('/api/*', authMiddleware);
app.onError((err, c) => c.json({ error: err.message }, 400));

function readCoreVersion(): string {
  try {
    const versionFile = path.join(PROJECT_ROOT, 'version.json');
    if (fs.existsSync(versionFile)) {
      const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
      if (parsed?.coreVersion) return String(parsed.coreVersion);
    }
  } catch {
    // ignore
  }
  return 'dev';
}

// Capture the Core version loaded into RAM at process boot so wrappers can detect
// stale lingering processes after a Core OTA update.
const BOOT_CORE_VERSION = readCoreVersion();

app.get('/api/health', (c) => {
  const servers = serverManager.listServerViews();
  const runningServers = servers.filter(
    (s) => s.status === 'online' || s.status === 'starting' || s.status === 'stopping'
  ).length;
  const diskVersion = readCoreVersion();
  return c.json({
    ok: true,
    version: BOOT_CORE_VERSION,
    diskVersion,
    stale: BOOT_CORE_VERSION !== diskVersion,
    runtime: getRuntimeLabel(),
    uptime: process.uptime(),
    runningServers,
  });
});
app.route('/api/auth', accessRoutes);
app.route('/api/system', systemRoutes);
app.route('/api/software', softwareRoutes);
app.route('/api/transfer', transferRoutes);
app.route('/api/servers', serversRoutes);
app.route('/api/servers', optionsRoutes);
app.route('/api/servers', logsRoutes);
app.route('/api/servers', playersRoutes);
app.route('/api/servers', filesRoutes);
app.route('/api/servers', worldsRoutes);
app.route('/api/servers', contentRoutes);
app.route('/api/servers', backupsRoutes);
app.route('/api/servers', tunnelsRoutes);

// Static frontend file serving (works identically on Bun and Node.js)
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const staticFileCache = new Map<string, { body: Uint8Array<ArrayBuffer>; contentType: string; cacheControl: string }>();

function serveStaticFile(reqPath: string): Response | null {
  if (!fs.existsSync(FRONTEND_DIST)) return null;
  const cleanPath = reqPath.split('?')[0];
  let rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  let target = path.resolve(FRONTEND_DIST, rel);

  if (!target.startsWith(FRONTEND_DIST)) {
    return new Response('Forbidden', { status: 403 });
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // SPA fallback to index.html for client-side routes
    target = path.join(FRONTEND_DIST, 'index.html');
    if (!fs.existsSync(target)) return null;
  }

  const cached = staticFileCache.get(target);
  if (cached) {
    return new Response(cached.body, {
      status: 200,
      headers: {
        'Content-Type': cached.contentType,
        'Cache-Control': cached.cacheControl,
      },
    });
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const isHashedAsset = rel.startsWith('assets/');
  const cacheControl = isHashedAsset
    ? 'public, max-age=31536000, immutable'
    : ext === '.html'
    ? 'no-cache'
    : 'public, max-age=3600';
  const raw = fs.readFileSync(target);
  const body = new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  if (body.byteLength <= 2 * 1024 * 1024 && staticFileCache.size < 64) {
    staticFileCache.set(target, { body, contentType, cacheControl });
  }
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    },
  });
}

app.get('*', (c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'Not found' }, 404);
  }
  const resp = serveStaticFile(c.req.path);
  if (resp) return resp;
  return c.text(
    'mc_anything backend is running. Build frontend with `npm run build:frontend` to serve the web UI.',
    200
  );
});

// Unified WebSocket hub supporting both Bun native WebSockets and Node `ws`
interface WsClient {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

interface WsSession {
  isLocal: boolean;
  token: string | null;
}

// Sessions are checked on every use, so signing out users or enabling login cuts open sockets off
const wsSessions = new WeakMap<WsClient, WsSession>();

function getWsAccess(client: WsClient) {
  const session = wsSessions.get(client);
  return session ? resolveAccess(session.isLocal, session.token) : null;
}

/** Viewers have no list of permissions: they may read the console, but not write to it. */
function mayReadConsole(access: Access): boolean {
  return access.role === 'viewer' || Boolean(access.permissions?.includes('console'));
}

function dropWsClient(client: WsClient): void {
  wsClients.delete(client);
  try {
    client.close(4401, 'Authentication required');
  } catch {
    // Already closed
  }
}

const wsClients = new Set<WsClient>();

function broadcastEvent(event: WsEvent): void {
  if (wsClients.size === 0) return;
  const payload = JSON.stringify(event);
  for (const client of wsClients) {
    const access = getWsAccess(client);
    if (!access) {
      dropWsClient(client);
      continue;
    }
    if (event.type === 'server:console' && !mayReadConsole(access)) continue;
    try {
      client.send(payload);
    } catch {
      wsClients.delete(client);
    }
  }
}

function handleClientMessage(client: WsClient, raw: string): void {
  const access = getWsAccess(client);
  if (!access) {
    dropWsClient(client);
    return;
  }
  try {
    const msg = JSON.parse(raw) as {
      type?: string;
      serverId?: string;
      command?: string;
    };
    if (!mayReadConsole(access)) return;
    if (msg.type === 'subscribe_console' && msg.serverId) {
      const lines = serverManager.getConsoleHistory(msg.serverId);
      const reply: WsEvent = {
        type: 'server:console_history',
        serverId: msg.serverId,
        lines,
      };
      client.send(JSON.stringify(reply));
    } else if (msg.type === 'command' && access.role !== 'viewer' && msg.serverId && msg.command) {
      serverManager.sendCommand(msg.serverId, msg.command);
    }
  } catch {
    // Ignore malformed messages
  }
}

serverManager.onEvent(broadcastEvent);
// The panel asks again what it may show when its socket is closed this way
setAccessChangeListener(() => {
  for (const client of wsClients) if (wsSessions.get(client)?.token) dropWsClient(client);
});
relayClient.setChangeListener((serverId) => serverManager.refreshServer(serverId));
relayClient.initAllFromStore();
startSystemSampler((stats, point) => {
  broadcastEvent({ type: 'system:stats', stats, point });
});
startTelemetryHeartbeat(readCoreVersion);
startUpdateChecker();
startBackupScheduler();
startWaking();

// Probe system Java on startup (non-blocking)
void detectSystemJava();

function buildInternalStatusPayload() {
  const stats = getSystemStats();
  const servers = serverManager.listServerViews().map((s) => ({
    id: s.id,
    name: s.name,
    status: s.status,
    playersOnline: s.playersOnline,
    playersMax: s.playersMax,
    memoryMb: s.memoryMb,
    memoryUsedMb: s.memoryUsedMb,
    startedAt: s.startedAt,
  }));
  return {
    ok: true,
    cpuPercent: stats.cpuPercent,
    memUsedMb: stats.memUsedMb,
    memTotalMb: stats.memTotalMb,
    servers,
  };
}

function nodeHeader(req: import('node:http').IncomingMessage) {
  return (name: string) => {
    const value = req.headers[name];
    return Array.isArray(value) ? value.join(', ') : value;
  };
}

/**
 * Android apps up to 0.1.23 and desktop apps up to 0.1.14 stop servers through the normal API
 * before they end this process. With login enabled they would be refused, see no running server
 * and kill everything before the worlds are saved. They get exactly what /api/internal already
 * offers on this device: the server status and stopping.
 */
function answerInstalledApp(req: Request, pathname: string): Response | null {
  if (!/^(?:Go-http-client|Dalvik)\//.test(req.headers.get('user-agent') ?? '')) return null;
  if (resolveRole(true, null)) return null; // No login needed, the normal routes answer
  if (req.method === 'GET' && pathname === '/api/servers') {
    return Response.json({ servers: buildInternalStatusPayload().servers });
  }
  const stop = pathname.match(/^\/api\/servers\/([\w-]+)\/stop$/);
  if (req.method === 'POST' && stop) {
    void serverManager.stopServer(stop[1]);
    return Response.json({ ok: true });
  }
  return null;
}

/** Checks shared by both runtimes. Returns a response when the request must not go further. */
function guardRequest(req: Request, peerIp: string | null | undefined): Response | null {
  const header = (name: string) => req.headers.get(name);
  const ctx = describeRequest(peerIp, header);
  setRequestContext(req, ctx);
  const { pathname } = new URL(req.url);
  const isWebSocket = pathname === '/ws';

  if ((isWebSocket || (req.method !== 'GET' && req.method !== 'HEAD')) && !isSameOrigin(header)) {
    return Response.json({ error: 'Cross-origin request blocked' }, { status: 403 });
  }
  if (pathname.startsWith('/api/internal/')) {
    if (!ctx.isLocal) return new Response('Forbidden', { status: 403 });
    if (req.method === 'GET' && pathname === '/api/internal/status') {
      return Response.json(buildInternalStatusPayload(), {
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    if (req.method === 'POST' && pathname === '/api/internal/shutdown') {
      setTimeout(() => void shutdown('LOOPBACK_API'), 80);
      return Response.json({ ok: true });
    }
  }
  const legacy = ctx.isLocal ? answerInstalledApp(req, pathname) : null;
  if (legacy) return legacy;
  // Phones keep the panel closed to the network, but must let in the device they move a server to
  const isPeer = pathname.startsWith('/api/transfer/peer/') && isPeerExpected();
  if (!isLanAccessAllowed() && !isLoopbackIp(peerIp) && !isPeer) {
    return new Response(
      'MCSOA Dashboard LAN access is disabled on this device. Enable "Allow LAN Dashboard Access" in MCSOA -> Access.',
      { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    );
  }
  if (isWebSocket && !resolveRole(ctx.isLocal, extractToken(header))) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }
  return null;
}

async function startServer(): Promise<void> {
  const bunGlobal = (
    globalThis as unknown as {
      Bun?: {
        serve: (opts: {
          hostname: string;
          port: number;
          idleTimeout: number;
          maxRequestBodySize: number;
          fetch: (
            req: Request,
            server: {
              upgrade: (req: Request, opts: { data: WsSession }) => boolean;
              requestIP?: (req: Request) => { address: string } | null;
            }
          ) => Response | Promise<Response> | undefined;
          websocket: {
            open: (ws: WsClient & { data: WsSession }) => void;
            close: (ws: WsClient) => void;
            message: (ws: WsClient, message: string | Uint8Array) => void;
          };
        }) => unknown;
      };
    }
  ).Bun;

  if (bunGlobal) {
    bunGlobal.serve({
      hostname: HOST,
      port: PORT,
      // Defaults would cut off backups that take a while and uploads over 128 MB
      idleTimeout: 255,
      maxRequestBodySize: Number.MAX_SAFE_INTEGER,
      fetch(req, server) {
        const blocked = guardRequest(req, server.requestIP?.(req)?.address);
        if (blocked) return blocked;
        if (new URL(req.url).pathname === '/ws') {
          const header = (name: string) => req.headers.get(name);
          const { isLocal } = getRequestContext(req);
          if (server.upgrade(req, { data: { isLocal, token: extractToken(header) } })) {
            return undefined;
          }
          return new Response('WebSocket upgrade failed', { status: 400 });
        }
        return app.fetch(req);
      },
      websocket: {
        open(ws) {
          wsSessions.set(ws, ws.data);
          wsClients.add(ws);
          const stats = getSystemStats();
          ws.send(
            JSON.stringify({
              type: 'system:stats',
              stats,
              point: {
                ts: Date.now(),
                cpuPercent: stats.cpuPercent,
                memPercent:
                  stats.memTotalMb > 0
                    ? Math.round((stats.memUsedMb / stats.memTotalMb) * 100)
                    : 0,
                memUsedMb: stats.memUsedMb,
                diskPercent:
                  stats.diskTotalGb > 0
                    ? Math.round((stats.diskUsedGb / stats.diskTotalGb) * 100)
                    : 0,
                diskUsedGb: stats.diskUsedGb,
                gpuPercent: stats.gpuPercent,
                cpuTempC: stats.cpuTempC,
              },
            })
          );
        },
        close(ws) {
          wsClients.delete(ws);
        },
        message(ws, message) {
          const text =
            typeof message === 'string'
              ? message
              : new TextDecoder().decode(message);
          handleClientMessage(ws, text);
        },
      },
    });
  } else {
    const { serve } = await import('@hono/node-server');
    const { WebSocketServer } = await import('ws');

    const httpServer = serve({
      fetch: (req, env) => {
        const incoming = (env as { incoming?: { socket?: { remoteAddress?: string } } })?.incoming;
        const blocked = guardRequest(req, incoming?.socket?.remoteAddress);
        if (blocked) return blocked;
        return app.fetch(req, env);
      },
      hostname: HOST,
      port: PORT,
      serverOptions: { requestTimeout: 0 }, // Large uploads may take longer than the default 5 min
    });

    const wss = new WebSocketServer({
      server: httpServer as unknown as import('node:http').Server,
      path: '/ws',
      verifyClient: ({ req }: { req: import('node:http').IncomingMessage }) => {
        const header = nodeHeader(req);
        const peerIp = req.socket.remoteAddress;
        if (!isLanAccessAllowed() && !isLoopbackIp(peerIp)) return false;
        const { isLocal } = describeRequest(peerIp, header);
        return isSameOrigin(header) && Boolean(resolveRole(isLocal, extractToken(header)));
      },
    });

    wss.on('connection', (ws, req) => {
      const client: WsClient = {
        send: (data: string) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(data);
          }
        },
        close: (code, reason) => ws.close(code, reason),
      };
      const header = nodeHeader(req);
      const { isLocal } = describeRequest(req.socket.remoteAddress, header);
      wsSessions.set(client, { isLocal, token: extractToken(header) });
      wsClients.add(client);
      client.send(JSON.stringify({ type: 'system:stats', stats: getSystemStats() }));

      ws.on('message', (data) => {
        handleClientMessage(client, data.toString('utf-8'));
      });
      ws.on('close', () => {
        wsClients.delete(client);
      });
    });
  }

  const lanIp = detectLanIp();
  console.log(`\n========================================`);
  console.log(`  MCSOA — Minecraft Server On Anything (${getRuntimeLabel()})`);
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Network: http://${lanIp}:${PORT}`);
  console.log(`========================================\n`);
  const setup = ensureSetupCode();
  if (setup) {
    console.log(`[MCSOA] No admin yet. To set up the panel from another device, use this code:`);
    console.log(`[MCSOA]   ${setup.code}   (also in ${setup.file})\n`);
  }
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[MCSOA] Received ${signal}, stopping running Minecraft servers...`);
  relayClient.disconnectAll();
  stopWaking();
  await serverManager.stopAll();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

void startServer();
