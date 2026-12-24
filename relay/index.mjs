import dgram from 'node:dgram';
import http from 'node:http';
import net from 'node:net';
import { WebSocketServer } from 'ws';

const PUBLIC_PORT = Number(process.env.RELAY_PORT ?? '25565');
const INTERNAL_WS_PORT = Number(process.env.RELAY_WS_PORT ?? '17878');
const BEDROCK_PORT_START = Number(process.env.RELAY_BEDROCK_START ?? '19132');
const BEDROCK_PORT_END = Number(process.env.RELAY_BEDROCK_END ?? '19150');
const BASE_DOMAIN = (process.env.RELAY_DOMAIN ?? 'mcsoa.party').toLowerCase();

// Binary framing protocol between MCSOA Relay <-> MCSOA Client:
// [1 byte type][4 bytes UInt32BE connId][payload...]
// 0x01 = TCP OPEN  (Relay -> Client, Java port)
// 0x02 = TCP DATA  (Bidirectional)
// 0x03 = TCP CLOSE (Bidirectional)
// 0x05 = UDP DGRAM (Bidirectional, connId = udpSessionId, Bedrock 19132)
// 0x06 = BEDROCK TCP OPEN (Relay -> Client, Bedrock NetherNet signaling 19132)
const FRAME_OPEN = 0x01;
const FRAME_DATA = 0x02;
const FRAME_CLOSE = 0x03;
const FRAME_UDP = 0x05;
const FRAME_BEDROCK_TCP_OPEN = 0x06;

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
  if (!s || s === 'relay' || s === 'www' || s === 'api') return null;
  return s;
}

const tunnels = new Map();
const usedBedrockPorts = new Set();
let nextConnId = 1;
let nextUdpSessionId = 1;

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

        // Also bind TCP on the same Bedrock port for NetherNet built-in signaling!
        const bTcp = net.createServer((clientSock) => {
          clientSock.setNoDelay(true);
          if (entry.ws.readyState !== entry.ws.OPEN) {
            clientSock.destroy();
            return;
          }
          const connId = nextConnId++;
          if (nextConnId > 0x7fffffff) nextConnId = 1;
          entry.conns.set(connId, clientSock);
          entry.ws.send(encodeFrame(FRAME_BEDROCK_TCP_OPEN, connId));

          clientSock.on('data', (data) => {
            if (entry.ws.readyState === entry.ws.OPEN) {
              entry.ws.send(encodeFrame(FRAME_DATA, connId, data));
            } else {
              clientSock.destroy();
            }
          });
          const closeConn = () => {
            if (entry.conns.delete(connId)) {
              if (entry.ws.readyState === entry.ws.OPEN) {
                entry.ws.send(encodeFrame(FRAME_CLOSE, connId));
              }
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
          const peerKey = `${rinfo.address}:${rinfo.port}`;
          let sess = entry.udpPeerToId.get(peerKey);
          if (!sess) {
            const id = nextUdpSessionId++;
            if (nextUdpSessionId > 0x7fffffff) nextUdpSessionId = 1;
            sess = { id, address: rinfo.address, port: rinfo.port, lastSeen: Date.now() };
            entry.udpPeerToId.set(peerKey, sess);
            entry.udpIdToPeer.set(id, sess);
          } else {
            sess.lastSeen = Date.now();
          }
          entry.ws.send(encodeFrame(FRAME_UDP, sess.id, msg));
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
        bedrockPorts: Array.from(usedBedrockPorts),
      })
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(`MCSOA Relay (${BASE_DOMAIN}) — ${tunnels.size} active tunnel(s)\n`);
});

const wss = new WebSocketServer({ server: httpServer, path: '/tunnel' });

wss.on('connection', async (ws, req) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const subdomain = sanitizeSubdomain(url.searchParams.get('subdomain'));
  const token = (url.searchParams.get('token') ?? '').trim();
  const wantBedrock = url.searchParams.get('bedrock') === '1';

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
  }

  const entry = {
    subdomain,
    token,
    ws,
    conns: new Map(),
    bedrockPort: null,
    udpSocket: null,
    udpPeerToId: null,
    udpIdToPeer: null,
    connectedAt: Date.now(),
    alive: true,
  };
  tunnels.set(subdomain, entry);

  if (wantBedrock) {
    await bindBedrockUdp(entry);
  }

  console.log(
    `[relay] Tunnel connected: ${subdomain}.${BASE_DOMAIN}${
      entry.bedrockPort ? ` (Bedrock UDP ${entry.bedrockPort})` : ''
    }`
  );

  if (ws.readyState === ws.OPEN) {
    ws.send(
      JSON.stringify({
        type: 'ready',
        subdomain,
        domain: `${subdomain}.${BASE_DOMAIN}`,
        bedrockPort: entry.bedrockPort,
      })
    );
  }

  ws.on('pong', () => {
    entry.alive = true;
  });

  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (buf.length < 5) return;
    const type = buf[0];
    const connId = buf.readUInt32BE(1);

    if (type === FRAME_UDP) {
      if (entry.udpSocket && entry.udpIdToPeer) {
        const peer = entry.udpIdToPeer.get(connId);
        if (peer) {
          peer.lastSeen = Date.now();
          entry.udpSocket.send(buf.subarray(5), peer.port, peer.address);
        }
      }
      return;
    }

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
  socket.setNoDelay(true);
  let headerBuf = Buffer.alloc(0);
  let routed = false;

  const timeout = setTimeout(() => {
    if (!routed) socket.destroy();
  }, 8000);

  socket.on('data', (chunk) => {
    if (routed) return;
    headerBuf = Buffer.concat([headerBuf, chunk]);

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
  console.log(
    `[relay] MCSOA Relay listening on 0.0.0.0:${PUBLIC_PORT} (TCP) & ${BEDROCK_PORT_START}-${BEDROCK_PORT_END} (Bedrock UDP) for *.${BASE_DOMAIN}`
  );
});
