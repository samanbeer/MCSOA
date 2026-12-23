import http from 'node:http';
import net from 'node:net';
import { WebSocketServer } from 'ws';

const PUBLIC_PORT = Number(process.env.RELAY_PORT ?? '25565');
const INTERNAL_WS_PORT = Number(process.env.RELAY_WS_PORT ?? '17878');
const BASE_DOMAIN = (process.env.RELAY_DOMAIN ?? 'mcsoa.party').toLowerCase();

// Binary framing protocol between MCSOA Relay <-> MCSOA Client:
// [1 byte type][4 bytes UInt32BE connId][payload...]
// 0x01 = OPEN  (Relay -> Client)
// 0x02 = DATA  (Bidirectional)
// 0x03 = CLOSE (Bidirectional)
// 0x04 = PING/PONG keepalive
const FRAME_OPEN = 0x01;
const FRAME_DATA = 0x02;
const FRAME_CLOSE = 0x03;

function encodeFrame(type, connId, payload) {
  const payloadBuf = payload ? Buffer.from(payload) : Buffer.alloc(0);
  const out = Buffer.allocUnsafe(5 + payloadBuf.length);
  out[0] = type;
  out.writeUInt32BE(connId, 1);
  if (payloadBuf.length > 0) payloadBuf.copy(out, 5);
  return out;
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
  if (!pktLen) return null;
  off += pktLen.size;
  if (buf.length < off + pktLen.value) return null;

  const pktId = readVarInt(buf, off);
  if (!pktId || pktId.value !== 0x00) return null;
  off += pktId.size;

  const proto = readVarInt(buf, off);
  if (!proto) return null;
  off += proto.size;

  const hostLen = readVarInt(buf, off);
  if (!hostLen || off + hostLen.size + hostLen.value + 2 > buf.length) return null;
  off += hostLen.size;

  const rawHost = buf.subarray(off, off + hostLen.value).toString('utf-8');
  off += hostLen.value;

  const port = buf.readUInt16BE(off);
  off += 2;

  const nextState = readVarInt(buf, off);
  // Strip Forge/BungeeCord null-separated suffixes (e.g. "myserver.mcsoa.party\0FML3\0")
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
      // Status ping response so Multiplayer list shows a clean MCSOA message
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
      // Login disconnect packet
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
  if (!s || s === 'relay' || s === 'www' || s === 'api') return null;
  return s;
}

// Active tunnels: subdomain -> { ws, token, conns: Map<connId, net.Socket>, connectedAt }
const tunnels = new Map();
let nextConnId = 1;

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

const wss = new WebSocketServer({ server: httpServer, path: '/tunnel' });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const subdomain = sanitizeSubdomain(url.searchParams.get('subdomain'));
  const token = (url.searchParams.get('token') ?? '').trim();

  if (!subdomain || token.length < 8) {
    ws.close(4001, 'Invalid subdomain or token');
    return;
  }

  const existing = tunnels.get(subdomain);
  if (existing && existing.ws.readyState === existing.ws.OPEN) {
    if (existing.token !== token) {
      ws.close(4009, `Subdomain "${subdomain}.${BASE_DOMAIN}" is already in use`);
      return;
    }
    // Same owner reconnecting -> close stale socket cleanly
    try {
      existing.ws.close(4000, 'Replaced by new connection');
    } catch {}
  }

  const entry = {
    subdomain,
    token,
    ws,
    conns: new Map(),
    connectedAt: Date.now(),
    alive: true,
  };
  tunnels.set(subdomain, entry);
  console.log(`[relay] Tunnel connected: ${subdomain}.${BASE_DOMAIN}`);

  ws.send(
    JSON.stringify({
      type: 'ready',
      subdomain,
      domain: `${subdomain}.${BASE_DOMAIN}`,
    })
  );

  ws.on('pong', () => {
    entry.alive = true;
  });

  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (buf.length < 5) return;
    const type = buf[0];
    const connId = buf.readUInt32BE(1);
    const sock = entry.conns.get(connId);
    if (!sock) return;

    if (type === FRAME_DATA) {
      if (!sock.destroyed) {
        sock.write(buf.subarray(5));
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
    console.log(`[relay] Tunnel disconnected: ${subdomain}.${BASE_DOMAIN}`);
  };

  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

// Keepalive ping every 20s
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

// 2. Public TCP Multiplexer on Port 25565:
//    - HTTP ("GET " / "HEAD") -> forwarded to internal WS/HTTP server (so MCSOA clients connect on port 25565!)
//    - Minecraft Handshake -> routed by subdomain to the matching MCSOA tunnel!
const tcpServer = net.createServer((socket) => {
  socket.setNoDelay(true);
  let headerBuf = Buffer.alloc(0);
  let routed = false;

  const timeout = setTimeout(() => {
    if (!routed) socket.destroy();
  }, 8000);

  socket.on('data', (chunk) => {
    if (routed) return;
    headerBuf = Buffer.concat([headerBuf, chunk]);

    // Check if this is an HTTP / WebSocket upgrade request from an MCSOA client
    if (headerBuf.length >= 4) {
      const prefix = headerBuf.subarray(0, 4).toString('ascii');
      if (prefix === 'GET ' || prefix === 'HEAD') {
        routed = true;
        clearTimeout(timeout);
        socket.pause();
        const upstream = net.connect(INTERNAL_WS_PORT, '127.0.0.1', () => {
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

    // Otherwise parse Minecraft Handshake packet
    const handshake = parseMinecraftHandshake(headerBuf);
    if (!handshake) {
      if (headerBuf.length > 2048) {
        clearTimeout(timeout);
        socket.destroy();
      }
      return;
    }

    routed = true;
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

    const connId = nextConnId++;
    if (nextConnId > 0x7fffffff) nextConnId = 1;
    tunnel.conns.set(connId, socket);

    tunnel.ws.send(encodeFrame(FRAME_OPEN, connId));
    tunnel.ws.send(encodeFrame(FRAME_DATA, connId, headerBuf));

    socket.on('data', (data) => {
      if (tunnel.ws.readyState === tunnel.ws.OPEN) {
        tunnel.ws.send(encodeFrame(FRAME_DATA, connId, data));
      } else {
        socket.destroy();
      }
    });

    const closeConn = () => {
      if (tunnel.conns.delete(connId)) {
        if (tunnel.ws.readyState === tunnel.ws.OPEN) {
          tunnel.ws.send(encodeFrame(FRAME_CLOSE, connId));
        }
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
  console.log(`[relay] MCSOA Relay listening on 0.0.0.0:${PUBLIC_PORT} for *.${BASE_DOMAIN}`);
});
