import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const PUBLIC_PORT = Number(process.env.RELAY_PORT ?? '25565');
const INTERNAL_WS_PORT = Number(process.env.RELAY_WS_PORT ?? '17878');
const BEDROCK_PORT_START = Number(process.env.RELAY_BEDROCK_START ?? '19132');
const BEDROCK_PORT_END = Number(process.env.RELAY_BEDROCK_END ?? '19150');
const BASE_DOMAIN = (process.env.RELAY_DOMAIN ?? 'mcsoa.party').toLowerCase();

// Security & Anti-Abuse Limits (configurable via environment variables)
const MAX_TUNNELS_GLOBAL = Number(process.env.RELAY_MAX_TUNNELS ?? '80');
const MAX_TUNNELS_PER_IP = Number(process.env.RELAY_MAX_TUNNELS_PER_IP ?? '2');
const MAX_BEDROCK_PER_IP = Number(process.env.RELAY_MAX_BEDROCK_PER_IP ?? '1');
const MAX_CONNS_PER_TUNNEL = Number(process.env.RELAY_MAX_CONNS_PER_TUNNEL ?? '30');
const MAX_UDP_PEERS_PER_TUNNEL = Number(process.env.RELAY_MAX_UDP_PEERS ?? '50');
const MAX_PENDING_PER_IP = Number(process.env.RELAY_MAX_PENDING_PER_IP ?? '20');
const MAX_TCP_CONNS_PER_IP = Number(process.env.RELAY_MAX_TCP_PER_IP ?? '40');
const MAX_WS_PAYLOAD_BYTES = Number(process.env.RELAY_MAX_WS_PAYLOAD ?? String(256 * 1024)); // 256 KB
const MAX_WS_BUFFERED_BYTES = Number(process.env.RELAY_MAX_WS_BUFFERED ?? String(2 * 1024 * 1024)); // 2 MB
const WS_CONNECT_RATE_PER_MIN = Number(process.env.RELAY_WS_RATE_PER_MIN ?? '15');

// Bandwidth Caps (Token Bucket): default 12 Mbps per tunnel, 250 Mbps global (safe on 480 Mbps VPS)
const TUNNEL_MAX_BPS = Number(process.env.RELAY_TUNNEL_MAX_BPS ?? String(1.5 * 1024 * 1024));
const GLOBAL_MAX_BPS = Number(process.env.RELAY_GLOBAL_MAX_BPS ?? String(31.25 * 1024 * 1024));

// Persistent Subdomain Ownership Claims (prevents hijacking on restart)
const CLAIM_TTL_MS = Number(process.env.RELAY_CLAIM_TTL_DAYS ?? '14') * 24 * 60 * 60 * 1000;
const MAX_CLAIMS_PER_IP = Number(process.env.RELAY_MAX_CLAIMS_PER_IP ?? '3');
const CLAIMS_FILE =
  process.env.RELAY_CLAIMS_FILE ??
  (fs.existsSync('/opt/mcsoa-relay') ? '/opt/mcsoa-relay/claims.json' : path.resolve('./claims.json'));

const RESERVED_SUBDOMAINS = new Set([
  'relay',
  'www',
  'api',
  'admin',
  'root',
  'mail',
  'ns1',
  'ns2',
  'ftp',
  'ssh',
  'mcsoa',
  'status',
  'auth',
  'login',
  'panel',
  'dashboard',
  'support',
  'help',
  'docs',
  'cdn',
  'static',
  'assets',
]);

// Binary framing protocol between MCSOA Relay <-> MCSOA Client:
// [1 byte type][4 bytes UInt32BE connId][payload...]
const FRAME_OPEN = 0x01;
const FRAME_DATA = 0x02;
const FRAME_CLOSE = 0x03;
const FRAME_UDP = 0x05;
const FRAME_BEDROCK_TCP_OPEN = 0x06;

process.on('uncaughtException', (err) => {
  console.error('[relay] Uncaught exception (kept alive):', err?.message ?? err);
});
process.on('unhandledRejection', (err) => {
  console.error('[relay] Unhandled rejection (kept alive):', err);
});

class TokenBucket {
  constructor(bytesPerSec, burstBytes) {
    this.rate = bytesPerSec;
    this.capacity = burstBytes;
    this.tokens = burstBytes;
    this.lastRefill = Date.now();
  }

  consume(bytes) {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefill) / 1000;
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.rate);
      this.lastRefill = now;
    }
    if (this.tokens >= bytes) {
      this.tokens -= bytes;
      return true;
    }
    return false;
  }
}

const globalBandwidth = new TokenBucket(GLOBAL_MAX_BPS, GLOBAL_MAX_BPS * 2);

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function normalizeIp(raw) {
  if (!raw) return 'unknown';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

function encodeFrame(type, connId, payload) {
  const payloadBuf = payload ? Buffer.from(payload) : Buffer.alloc(0);
  const out = Buffer.allocUnsafe(5 + payloadBuf.length);
  out[0] = type;
  out.writeUInt32BE(connId, 1);
  if (payloadBuf.length > 0) payloadBuf.copy(out, 5);
  return out;
}

function safeWsSend(ws, data, isDropSafe = false) {
  if (!ws || ws.readyState !== ws.OPEN) return false;
  if (ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
    if (isDropSafe) return false;
    // Severely backpressured tunnel client — drop frame to protect relay RAM
    return false;
  }
  try {
    ws.send(data);
    return true;
  } catch {
    return false;
  }
}

// Persistent subdomain ownership store
let claims = {};
let claimsSaveTimer = null;

function loadClaims() {
  try {
    if (fs.existsSync(CLAIMS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CLAIMS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        claims = parsed;
      }
    }
  } catch (err) {
    console.warn('[relay] Failed to load claims.json, starting fresh:', err?.message);
    claims = {};
  }
  pruneExpiredClaims();
}

function scheduleSaveClaims() {
  if (claimsSaveTimer) return;
  claimsSaveTimer = setTimeout(() => {
    claimsSaveTimer = null;
    try {
      const tmp = `${CLAIMS_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(claims, null, 2), 'utf8');
      fs.renameSync(tmp, CLAIMS_FILE);
    } catch (err) {
      console.warn('[relay] Failed to save claims.json:', err?.message);
    }
  }, 5000);
}

function pruneExpiredClaims() {
  const cutoff = Date.now() - CLAIM_TTL_MS;
  let removed = 0;
  for (const [sub, rec] of Object.entries(claims)) {
    if (!rec || typeof rec.lastSeen !== 'number' || rec.lastSeen < cutoff) {
      delete claims[sub];
      removed++;
    }
  }
  if (removed > 0) scheduleSaveClaims();
}

loadClaims();
setInterval(pruneExpiredClaims, 10 * 60_000);

// Sliding-window rate limiter per IP
const wsConnectRates = new Map(); // ip -> number[] timestamps
function checkWsRateLimit(ip) {
  const now = Date.now();
  const windowStart = now - 60_000;
  let list = wsConnectRates.get(ip);
  if (!list) {
    list = [];
    wsConnectRates.set(ip, list);
  }
  while (list.length > 0 && list[0] < windowStart) list.shift();
  if (list.length >= WS_CONNECT_RATE_PER_MIN) return false;
  list.push(now);
  return true;
}

setInterval(() => {
  const windowStart = Date.now() - 60_000;
  for (const [ip, list] of wsConnectRates.entries()) {
    while (list.length > 0 && list[0] < windowStart) list.shift();
    if (list.length === 0) wsConnectRates.delete(ip);
  }
}, 60_000);

// Real client IP tracking across internal loopback WS proxy (unspoofable)
const loopbackPortToIp = new Map();
const pendingHandshakesPerIp = new Map();
const activeTcpPerIp = new Map();

function incMap(map, key) {
  const next = (map.get(key) ?? 0) + 1;
  map.set(key, next);
  return next;
}

function decMap(map, key) {
  const prev = map.get(key) ?? 0;
  if (prev <= 1) map.delete(key);
  else map.set(key, prev - 1);
}

// Minecraft VarInt helpers
function readVarInt(buf, offset) {
  let numRead = 0;
  let result = 0;
  while (offset + numRead < buf.length) {
    const read = buf[offset + numRead];
    result |= (read & 0x7f) << (7 * numRead);
    numRead++;
    if (numRead > 5) return null;
    if ((read & 0x80) === 0) {
      return { value: result, size: numRead };
    }
  }
  return null;
}

function writeVarInt(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function encodeMcPacket(packetId, dataBuf) {
  const idBuf = writeVarInt(packetId);
  const body = Buffer.concat([idBuf, dataBuf]);
  return Buffer.concat([writeVarInt(body.length), body]);
}

function encodeMcString(str) {
  const strBuf = Buffer.from(str, 'utf-8');
  return Buffer.concat([writeVarInt(strBuf.length), strBuf]);
}

function parseMinecraftHandshake(buf) {
  let off = 0;
  const pktLen = readVarInt(buf, off);
  if (!pktLen || pktLen.value <= 0 || pktLen.value > 2048) return null;
  off += pktLen.size;
  if (buf.length < off + pktLen.value) return null;

  const pktId = readVarInt(buf, off);
  if (!pktId || pktId.value !== 0x00) return null;
  off += pktId.size;

  const proto = readVarInt(buf, off);
  if (!proto) return null;
  off += proto.size;

  const hostLen = readVarInt(buf, off);
  if (!hostLen || hostLen.value <= 0 || hostLen.value > 255 || off + hostLen.size + hostLen.value + 2 > buf.length) {
    return null;
  }
  off += hostLen.size;

  const rawHost = buf.subarray(off, off + hostLen.value).toString('utf-8');
  off += hostLen.value;

  const port = buf.readUInt16BE(off);
  off += 2;

  const nextState = readVarInt(buf, off);
  const cleanHost = rawHost.split('\0')[0].replace(/\.+$/, '').toLowerCase();

  return {
    protocol: proto.value,
    host: cleanHost,
    port,
    nextState: nextState?.value ?? 1,
  };
}

function sendOfflineResponse(socket, host, nextState) {
  try {
    if (nextState === 1) {
      const statusJson = JSON.stringify({
        version: { name: 'MCSOA Offline', protocol: 0 },
        players: { max: 0, online: 0 },
        description: {
          text: `MCSOA — ${host} is currently offline`,
          color: 'red',
        },
      });
      socket.write(encodeMcPacket(0x00, encodeMcString(statusJson)));
    } else {
      const msgJson = JSON.stringify({
        text: `MCSOA: Server "${host}" is currently offline or tunnel is disconnected.`,
        color: 'red',
      });
      socket.write(encodeMcPacket(0x00, encodeMcString(msgJson)));
    }
  } catch {
    // ignore
  }
  setTimeout(() => socket.destroy(), 300);
}

function sanitizeSubdomain(raw) {
  const s = String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 32);
  if (!s || s.length < 2 || RESERVED_SUBDOMAINS.has(s)) return null;
  return s;
}

const tunnels = new Map();
const usedBedrockPorts = new Set();
let nextConnId = 1;
let nextUdpSessionId = 1;

function countTunnelsByIp(ip) {
  let total = 0;
  let bedrock = 0;
  for (const entry of tunnels.values()) {
    if (entry.clientIp === ip) {
      total++;
      if (entry.bedrockPort !== null) bedrock++;
    }
  }
  return { total, bedrock };
}

function bindBedrockUdp(entry) {
  return new Promise((resolve) => {
    const tryPort = (port) => {
      if (port > BEDROCK_PORT_END) {
        resolve(null);
        return;
      }
      if (usedBedrockPorts.has(port)) {
        tryPort(port + 1);
        return;
      }

      const sock = dgram.createSocket('udp4');
      sock.once('error', () => {
        try {
          sock.close();
        } catch {}
        tryPort(port + 1);
      });

      sock.bind(port, '0.0.0.0', () => {
        usedBedrockPorts.add(port);
        entry.bedrockPort = port;
        entry.udpSocket = sock;
        entry.udpPeerToId = new Map();
        entry.udpIdToPeer = new Map();

        // Also bind TCP on the same Bedrock port for NetherNet built-in signaling
        const bTcp = net.createServer((clientSock) => {
          clientSock.setNoDelay(true);
          if (
            entry.ws.readyState !== entry.ws.OPEN ||
            entry.conns.size >= MAX_CONNS_PER_TUNNEL
          ) {
            clientSock.destroy();
            return;
          }
          const connId = nextConnId++;
          if (nextConnId > 0x7fffffff) nextConnId = 1;
          entry.conns.set(connId, clientSock);
          safeWsSend(entry.ws, encodeFrame(FRAME_BEDROCK_TCP_OPEN, connId));

          clientSock.on('data', (data) => {
            if (entry.ws.readyState !== entry.ws.OPEN) {
              clientSock.destroy();
              return;
            }
            if (!entry.bandwidth.consume(data.length) || !globalBandwidth.consume(data.length)) {
              clientSock.pause();
              setTimeout(() => {
                if (!clientSock.destroyed) clientSock.resume();
              }, 100);
            }
            safeWsSend(entry.ws, encodeFrame(FRAME_DATA, connId, data));
          });

          const closeConn = () => {
            if (entry.conns.delete(connId)) {
              safeWsSend(entry.ws, encodeFrame(FRAME_CLOSE, connId));
            }
          };
          clientSock.on('close', closeConn);
          clientSock.on('error', closeConn);
        });
        bTcp.on('error', () => {});
        bTcp.listen(port, '0.0.0.0');
        entry.bedrockTcpServer = bTcp;

        sock.on('message', (msg, rinfo) => {
          if (entry.ws.readyState !== entry.ws.OPEN) return;
          if (msg.length > 65507) return;
          if (!entry.bandwidth.consume(msg.length) || !globalBandwidth.consume(msg.length)) {
            return; // Drop excess UDP packets gracefully
          }
          const peerKey = `${rinfo.address}:${rinfo.port}`;
          let sess = entry.udpPeerToId.get(peerKey);
          if (!sess) {
            if (entry.udpPeerToId.size >= MAX_UDP_PEERS_PER_TUNNEL) {
              return; // Protect against UDP peer table flooding
            }
            const id = nextUdpSessionId++;
            if (nextUdpSessionId > 0x7fffffff) nextUdpSessionId = 1;
            sess = { id, address: rinfo.address, port: rinfo.port, lastSeen: Date.now() };
            entry.udpPeerToId.set(peerKey, sess);
            entry.udpIdToPeer.set(id, sess);
          } else {
            sess.lastSeen = Date.now();
          }
          safeWsSend(entry.ws, encodeFrame(FRAME_UDP, sess.id, msg), true);
        });

        console.log(
          `[relay] Bedrock UDP+TCP bound on 0.0.0.0:${port} for ${entry.subdomain}.${BASE_DOMAIN}`
        );
        resolve(port);
      });
    };

    tryPort(BEDROCK_PORT_START);
  });
}

// Clean up idle Bedrock UDP sessions every 30s
setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const entry of tunnels.values()) {
    if (!entry.udpPeerToId) continue;
    for (const [key, sess] of entry.udpPeerToId.entries()) {
      if (sess.lastSeen < cutoff) {
        entry.udpPeerToId.delete(key);
        entry.udpIdToPeer.delete(sess.id);
      }
    }
  }
}, 30_000);

// 1. Internal HTTP + WebSocket server for MCSOA tunnel clients
const httpServer = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        domain: BASE_DOMAIN,
        activeTunnels: tunnels.size,
      })
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(`MCSOA Relay (${BASE_DOMAIN}) — ${tunnels.size} active tunnel(s)\n`);
});

const wss = new WebSocketServer({
  server: httpServer,
  path: '/tunnel',
  maxPayload: MAX_WS_PAYLOAD_BYTES,
});

wss.on('connection', async (ws, req) => {
  const clientIp =
    loopbackPortToIp.get(req.socket.remotePort) ?? normalizeIp(req.socket.remoteAddress);

  if (!checkWsRateLimit(clientIp)) {
    ws.close(4029, 'Too many tunnel connection attempts; please wait a minute');
    return;
  }

  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const subdomain = sanitizeSubdomain(url.searchParams.get('subdomain'));
  const headerToken = typeof req.headers['x-mcsoa-token'] === 'string' ? req.headers['x-mcsoa-token'] : '';
  const token = (headerToken || url.searchParams.get('token') || '').trim();
  const wantBedrock = url.searchParams.get('bedrock') === '1';

  if (!subdomain || token.length < 16) {
    ws.close(4001, 'Invalid subdomain or token (min 2 chars, reserved names blocked)');
    return;
  }

  const tokenHash = sha256(token);
  const ipHash = sha256(clientIp);
  const existing = tunnels.get(subdomain);

  // Check persistent subdomain ownership claim (prevents subdomain hijacking after restart)
  const claim = claims[subdomain];
  if (claim && Date.now() - claim.lastSeen < CLAIM_TTL_MS && claim.tokenHash !== tokenHash) {
    ws.close(4009, `Subdomain "${subdomain}.${BASE_DOMAIN}" is reserved by another server`);
    return;
  }

  // Enforce active tunnel conflict check
  if (existing && existing.ws.readyState === existing.ws.OPEN) {
    if (existing.tokenHash !== tokenHash) {
      ws.close(4009, `Subdomain "${subdomain}.${BASE_DOMAIN}" is already in use`);
      return;
    }
    try {
      existing.ws.close(4000, 'Replaced by new connection');
    } catch {}
    if (existing.udpSocket) {
      try {
        existing.udpSocket.close();
      } catch {}
      if (existing.bedrockTcpServer) {
        try {
          existing.bedrockTcpServer.close();
        } catch {}
      }
      if (existing.bedrockPort) usedBedrockPorts.delete(existing.bedrockPort);
    }
  } else {
    // New tunnel slot: enforce global, per-IP, and claim limits
    if (tunnels.size >= MAX_TUNNELS_GLOBAL) {
      ws.close(4029, 'Relay is at maximum capacity; please try again later');
      return;
    }
    const ipCounts = countTunnelsByIp(clientIp);
    if (ipCounts.total >= MAX_TUNNELS_PER_IP) {
      ws.close(4029, `Maximum ${MAX_TUNNELS_PER_IP} active tunnels per IP reached`);
      return;
    }
    if (!claim) {
      const ipClaimCount = Object.values(claims).filter(
        (c) => c.ipHash === ipHash && Date.now() - c.lastSeen < CLAIM_TTL_MS
      ).length;
      if (ipClaimCount >= MAX_CLAIMS_PER_IP) {
        ws.close(4029, `Maximum ${MAX_CLAIMS_PER_IP} reserved subdomains per IP reached`);
        return;
      }
    }
  }

  // Record or refresh subdomain ownership claim
  claims[subdomain] = { tokenHash, ipHash, lastSeen: Date.now() };
  scheduleSaveClaims();

  const entry = {
    subdomain,
    tokenHash,
    clientIp,
    ws,
    conns: new Map(),
    bandwidth: new TokenBucket(TUNNEL_MAX_BPS, TUNNEL_MAX_BPS * 2),
    bedrockPort: null,
    udpSocket: null,
    bedrockTcpServer: null,
    udpPeerToId: null,
    udpIdToPeer: null,
    connectedAt: Date.now(),
    alive: true,
  };
  tunnels.set(subdomain, entry);

  if (wantBedrock) {
    const ipCounts = countTunnelsByIp(clientIp);
    if (ipCounts.bedrock < MAX_BEDROCK_PER_IP) {
      await bindBedrockUdp(entry);
    }
  }

  console.log(
    `[relay] Tunnel connected: ${subdomain}.${BASE_DOMAIN} (ip=${clientIp})${
      entry.bedrockPort ? ` (Bedrock UDP+TCP ${entry.bedrockPort})` : ''
    }`
  );

  safeWsSend(
    ws,
    JSON.stringify({
      type: 'ready',
      subdomain,
      domain: `${subdomain}.${BASE_DOMAIN}`,
      bedrockPort: entry.bedrockPort,
    })
  );

  ws.on('pong', () => {
    entry.alive = true;
    if (claims[subdomain]) {
      claims[subdomain].lastSeen = Date.now();
    }
  });

  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (buf.length < 5) return;

    if (!entry.bandwidth.consume(buf.length) || !globalBandwidth.consume(buf.length)) {
      return; // Enforce outbound bandwidth cap from tunnel client -> players
    }

    const type = buf[0];
    const connId = buf.readUInt32BE(1);

    if (type === FRAME_UDP) {
      if (entry.udpSocket && entry.udpIdToPeer) {
        const peer = entry.udpIdToPeer.get(connId);
        if (peer) {
          peer.lastSeen = Date.now();
          try {
            entry.udpSocket.send(buf.subarray(5), peer.port, peer.address);
          } catch {}
        }
      }
      return;
    }

    const sock = entry.conns.get(connId);
    if (!sock) return;

    if (type === FRAME_DATA) {
      if (!sock.destroyed && sock.writableLength < MAX_WS_BUFFERED_BYTES) {
        try {
          sock.write(buf.subarray(5));
        } catch {}
      }
    } else if (type === FRAME_CLOSE) {
      entry.conns.delete(connId);
      if (!sock.destroyed) sock.end();
    }
  });

  const cleanup = () => {
    if (tunnels.get(subdomain) === entry) {
      tunnels.delete(subdomain);
    }
    for (const sock of entry.conns.values()) {
      try {
        sock.destroy();
      } catch {}
    }
    entry.conns.clear();
    if (entry.udpSocket) {
      try {
        entry.udpSocket.close();
      } catch {}
      entry.udpSocket = null;
    }
    if (entry.bedrockTcpServer) {
      try {
        entry.bedrockTcpServer.close();
      } catch {}
      entry.bedrockTcpServer = null;
    }
    if (entry.bedrockPort) {
      usedBedrockPorts.delete(entry.bedrockPort);
      entry.bedrockPort = null;
    }
    console.log(`[relay] Tunnel disconnected: ${subdomain}.${BASE_DOMAIN}`);
  };

  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

setInterval(() => {
  for (const entry of tunnels.values()) {
    if (!entry.alive) {
      try {
        entry.ws.terminate();
      } catch {}
      continue;
    }
    entry.alive = false;
    try {
      entry.ws.ping();
    } catch {}
  }
}, 20_000);

httpServer.listen(INTERNAL_WS_PORT, '127.0.0.1', () => {
  console.log(`[relay] Internal WS server listening on 127.0.0.1:${INTERNAL_WS_PORT}`);
});

// 2. Public TCP Multiplexer on Port 25565 (Minecraft Java + WS Tunnel)
const tcpServer = net.createServer((socket) => {
  const clientIp = normalizeIp(socket.remoteAddress);

  if (
    (activeTcpPerIp.get(clientIp) ?? 0) >= MAX_TCP_CONNS_PER_IP ||
    (pendingHandshakesPerIp.get(clientIp) ?? 0) >= MAX_PENDING_PER_IP
  ) {
    socket.destroy();
    return;
  }

  incMap(activeTcpPerIp, clientIp);
  incMap(pendingHandshakesPerIp, clientIp);

  socket.setNoDelay(true);
  let headerBuf = Buffer.alloc(0);
  let routed = false;
  let pendingReleased = false;

  const releasePending = () => {
    if (!pendingReleased) {
      pendingReleased = true;
      decMap(pendingHandshakesPerIp, clientIp);
    }
  };

  socket.once('close', () => {
    releasePending();
    decMap(activeTcpPerIp, clientIp);
  });

  const timeout = setTimeout(() => {
    if (!routed) socket.destroy();
  }, 6000);

  socket.on('data', (chunk) => {
    if (routed) return;
    if (headerBuf.length + chunk.length > 4096) {
      clearTimeout(timeout);
      socket.destroy();
      return;
    }
    headerBuf = Buffer.concat([headerBuf, chunk]);

    if (headerBuf.length >= 4) {
      const prefix = headerBuf.subarray(0, 4).toString('ascii');
      if (prefix === 'GET ' || prefix === 'HEAD') {
        routed = true;
        releasePending();
        clearTimeout(timeout);
        socket.pause();
        const upstream = net.connect(INTERNAL_WS_PORT, '127.0.0.1', () => {
          const localPort = upstream.localPort;
          if (localPort) loopbackPortToIp.set(localPort, clientIp);
          upstream.once('close', () => {
            if (localPort) loopbackPortToIp.delete(localPort);
          });
          upstream.write(headerBuf);
          socket.pipe(upstream);
          upstream.pipe(socket);
          socket.resume();
        });
        upstream.on('error', () => socket.destroy());
        socket.on('error', () => upstream.destroy());
        return;
      }
    }

    const handshake = parseMinecraftHandshake(headerBuf);
    if (!handshake) {
      if (headerBuf.length > 2048) {
        clearTimeout(timeout);
        socket.destroy();
      }
      return;
    }

    routed = true;
    releasePending();
    clearTimeout(timeout);

    const suffix = `.${BASE_DOMAIN}`;
    let subdomain = null;
    if (handshake.host.endsWith(suffix)) {
      subdomain = handshake.host.slice(0, -suffix.length);
    }

    const tunnel = subdomain ? tunnels.get(subdomain) : null;
    if (!tunnel || tunnel.ws.readyState !== tunnel.ws.OPEN) {
      sendOfflineResponse(socket, handshake.host, handshake.nextState);
      return;
    }

    if (tunnel.conns.size >= MAX_CONNS_PER_TUNNEL) {
      sendOfflineResponse(socket, handshake.host, handshake.nextState);
      return;
    }

    const connId = nextConnId++;
    if (nextConnId > 0x7fffffff) nextConnId = 1;
    tunnel.conns.set(connId, socket);

    safeWsSend(tunnel.ws, encodeFrame(FRAME_OPEN, connId));
    safeWsSend(tunnel.ws, encodeFrame(FRAME_DATA, connId, headerBuf));

    socket.on('data', (data) => {
      if (tunnel.ws.readyState !== tunnel.ws.OPEN) {
        socket.destroy();
        return;
      }
      if (!tunnel.bandwidth.consume(data.length) || !globalBandwidth.consume(data.length)) {
        socket.pause();
        setTimeout(() => {
          if (!socket.destroyed) socket.resume();
        }, 100);
      }
      safeWsSend(tunnel.ws, encodeFrame(FRAME_DATA, connId, data));
    });

    const closeConn = () => {
      if (tunnel.conns.delete(connId)) {
        safeWsSend(tunnel.ws, encodeFrame(FRAME_CLOSE, connId));
      }
    };

    socket.on('close', closeConn);
    socket.on('error', closeConn);
  });

  socket.on('error', () => {
    clearTimeout(timeout);
  });
});

tcpServer.listen(PUBLIC_PORT, '0.0.0.0', () => {
  console.log(
    `[relay] Hardened MCSOA Relay listening on 0.0.0.0:${PUBLIC_PORT} (TCP) & ${BEDROCK_PORT_START}-${BEDROCK_PORT_END} (Bedrock UDP+TCP) for *.${BASE_DOMAIN}`
  );
  console.log(
    `[relay] Limits: maxTunnels=${MAX_TUNNELS_GLOBAL}, perIP=${MAX_TUNNELS_PER_IP}, bedrockPerIP=${MAX_BEDROCK_PER_IP}, tunnelCap=${Math.round((TUNNEL_MAX_BPS * 8) / 1e6)}Mbps, globalCap=${Math.round((GLOBAL_MAX_BPS * 8) / 1e6)}Mbps`
  );
});
