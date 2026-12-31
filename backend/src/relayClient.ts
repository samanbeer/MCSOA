import crypto from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import WebSocket from 'ws';
import { store } from './store.js';
import type { ServerConfig } from './types.js';

export const DEFAULT_RELAY_HOST =
  process.env.MCSOA_RELAY_HOST ?? 'relay.mcsoa.party:25565';
export const DEFAULT_RELAY_DOMAIN =
  process.env.MCSOA_RELAY_DOMAIN ?? 'mcsoa.party';

const FRAME_OPEN = 0x01;
const FRAME_DATA = 0x02;
const FRAME_CLOSE = 0x03;
const FRAME_UDP = 0x05;
const FRAME_BEDROCK_TCP_OPEN = 0x06;
const FRAME_PAUSE = 0x07;
const FRAME_RESUME = 0x08;

const MAX_WS_BUFFERED_BYTES = 1024 * 1024;
// Close code of relays that do not know key authentication yet
const CLOSE_INVALID_TOKEN = 4001;

/**
 * Every player reaches the server through this process. Connecting from a loopback address
 * derived from the player's IP keeps players apart, so an IP ban hits one of them, not all.
 */
export function loopbackAddressFor(playerIp: string): string {
  const h = crypto.createHash('sha256').update(playerIp).digest();
  // 127.0.x.x stays free for real local connections, .0 and .255 are avoided
  return `127.${1 + (h[0] % 254)}.${h[1]}.${1 + (h[2] % 254)}`;
}

/** The whole 127.0.0.0/8 works on Linux, Android and Windows; Apple systems only have 127.0.0.1. */
let hasManyLoopbackAddresses = false;
const loopbackProbe = new Promise<void>((resolve) => {
  const server = net.createServer((s) => s.destroy());
  const finish = (works: boolean) => {
    hasManyLoopbackAddresses = works;
    server.close();
    resolve();
  };
  server.once('error', () => finish(false));
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as net.AddressInfo;
    const sock = net.connect({ port, host: '127.0.0.1', localAddress: '127.77.77.77' });
    sock.once('connect', () => {
      sock.destroy();
      finish(true);
    });
    sock.once('error', () => finish(false));
  });
});

function connectAsPlayer(port: number, playerIp: string): net.Socket {
  // Older relays do not send the address
  const localAddress =
    hasManyLoopbackAddresses && net.isIP(playerIp) ? loopbackAddressFor(playerIp) : undefined;
  return net.connect({ port, host: '127.0.0.1', localAddress });
}

function createTunnelKey(): string {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  return privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
}

function loadTunnelKey(encoded: string): { publicKey: string; sign: (text: string) => string } {
  const privateKey = crypto.createPrivateKey({
    key: Buffer.from(encoded, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKey = crypto
    .createPublicKey(privateKey)
    .export({ format: 'der', type: 'spki' })
    .toString('base64');
  return {
    publicKey,
    sign: (text) => crypto.sign(null, Buffer.from(text), privateKey).toString('base64'),
  };
}

function encodeFrame(type: number, connId: number, payload?: Buffer): Buffer {
  const len = payload ? payload.length : 0;
  const out = Buffer.allocUnsafe(5 + len);
  out[0] = type;
  out.writeUInt32BE(connId, 1);
  if (payload && len > 0) payload.copy(out, 5);
  return out;
}

export interface TunnelRuntime {
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  publicDomain: string | null;
  bedrockPort: number | null;
  error: string | null;
}

interface ActiveTunnel {
  serverId: string;
  ws: WebSocket | null;
  conns: Map<number, net.Socket>;
  /** Connections whose player cannot keep up, paused on the relay's request. */
  pausedConns: Set<number>;
  udpConns: Map<number, { sock: dgram.Socket; lastSeen: number }>;
  reconnectTimer: NodeJS.Timeout | null;
  stopped: boolean;
  /** The relay turned out to be too old for key authentication. */
  useToken: boolean;
  runtime: TunnelRuntime;
}

class RelayClientManager {
  private active = new Map<string, ActiveTunnel>();
  private onChange: ((serverId: string) => void) | null = null;

  setChangeListener(cb: (serverId: string) => void): void {
    this.onChange = cb;
  }

  getRuntime(serverId: string): TunnelRuntime {
    return (
      this.active.get(serverId)?.runtime ?? {
        status: 'disconnected',
        publicDomain: null,
        bedrockPort: null,
        error: null,
      }
    );
  }

  sanitizeSubdomain(raw: string): string {
    return raw
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .replace(/^[-_]+|[-_]+$/g, '')
      .slice(0, 32);
  }

  initAllFromStore(): void {
    for (const cfg of store.list()) {
      if (cfg.tunnelEnabled && cfg.tunnelSubdomain) {
        this.connect(cfg.id);
      }
    }
  }

  configure(
    serverId: string,
    opts: { enabled: boolean; subdomain?: string; relayHost?: string }
  ): TunnelRuntime {
    const cfg = store.get(serverId);
    if (!cfg) throw new Error('Server not found');

    const rawSub = opts.subdomain ?? cfg.tunnelSubdomain ?? cfg.id;
    const subdomain = this.sanitizeSubdomain(rawSub);
    if (opts.enabled && (!subdomain || subdomain === 'relay' || subdomain === 'www')) {
      throw new Error('Invalid subdomain (use letters, numbers, - or _)');
    }

    const token = cfg.tunnelToken || crypto.randomBytes(16).toString('hex');
    const relayHost = (opts.relayHost ?? cfg.relayHost ?? DEFAULT_RELAY_HOST).trim();
    const prevSubdomain = cfg.tunnelSubdomain;
    const prevRelayHost = cfg.relayHost || DEFAULT_RELAY_HOST;

    // If the user renamed their subdomain, release the old claim on the relay
    if (
      prevSubdomain &&
      cfg.tunnelToken &&
      subdomain &&
      prevSubdomain !== subdomain
    ) {
      void this.unclaimOnRelay(prevRelayHost, prevSubdomain, cfg);
    }

    store.update(serverId, {
      tunnelEnabled: opts.enabled,
      tunnelSubdomain: subdomain || cfg.tunnelSubdomain,
      tunnelToken: token,
      relayHost,
      tunnelKeyAccepted: relayHost === prevRelayHost && cfg.tunnelKeyAccepted,
    });

    this.disconnect(serverId);
    if (opts.enabled) {
      this.connect(serverId);
    }
    this.onChange?.(serverId);
    return this.getRuntime(serverId);
  }

  releaseSubdomain(serverId: string): void {
    const cfg = store.get(serverId);
    if (!cfg || !cfg.tunnelSubdomain || !cfg.tunnelToken) return;
    const relayHost = cfg.relayHost || DEFAULT_RELAY_HOST;
    void this.unclaimOnRelay(relayHost, cfg.tunnelSubdomain, cfg);
  }

  private async unclaimOnRelay(
    relayHost: string,
    subdomain: string,
    cfg: ServerConfig
  ): Promise<void> {
    const cleanHost = relayHost
      .replace(/^wss?:\/\//, '')
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    const proto = relayHost.startsWith('wss://') || relayHost.startsWith('https://') ? 'https' : 'http';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const body: Record<string, unknown> = { subdomain };
    if (cfg.tunnelKey && cfg.tunnelKeyAccepted) {
      const key = loadTunnelKey(cfg.tunnelKey);
      const signedAt = Date.now();
      body.publicKey = key.publicKey;
      body.signedAt = signedAt;
      body.signature = key.sign(`mcsoa-unclaim:${subdomain}:${signedAt}`);
    } else if (cfg.tunnelToken) {
      headers['X-MCSOA-Token'] = cfg.tunnelToken;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      await fetch(`${proto}://${cleanHost}/unclaim`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      // Best-effort release; relay also auto-recycles oldest inactive IP claims
    } finally {
      clearTimeout(timeout);
    }
  }

  connect(serverId: string): void {
    const cfg = store.get(serverId);
    if (!cfg || !cfg.tunnelEnabled || !cfg.tunnelSubdomain) return;

    this.disconnect(serverId);

    const token = cfg.tunnelToken || crypto.randomBytes(16).toString('hex');
    if (!cfg.tunnelToken || !cfg.tunnelKey) {
      store.update(serverId, {
        tunnelToken: token,
        tunnelKey: cfg.tunnelKey || createTunnelKey(),
      });
    }

    const entry: ActiveTunnel = {
      serverId,
      ws: null,
      conns: new Map(),
      pausedConns: new Set(),
      udpConns: new Map(),
      reconnectTimer: null,
      stopped: false,
      useToken: false,
      runtime: {
        status: 'connecting',
        publicDomain: null,
        bedrockPort: null,
        error: null,
      },
    };
    this.active.set(serverId, entry);
    void loopbackProbe.then(() => this.openSocket(entry));
  }

  private openSocket(entry: ActiveTunnel): void {
    if (entry.stopped) return;
    const cfg = store.get(entry.serverId);
    if (!cfg || !cfg.tunnelEnabled || !cfg.tunnelSubdomain || !cfg.tunnelToken || !cfg.tunnelKey) {
      this.disconnect(entry.serverId);
      return;
    }

    const relayHost = cfg.relayHost || DEFAULT_RELAY_HOST;
    const proto = relayHost.startsWith('wss://') || relayHost.startsWith('ws://') ? '' : 'ws://';
    const bedrockParam = cfg.bedrockCrossplay ? '&bedrock=1' : '';
    const url = `${proto}${relayHost}/tunnel?subdomain=${encodeURIComponent(
      cfg.tunnelSubdomain
    )}${bedrockParam}`;

    entry.runtime = {
      status: 'connecting',
      publicDomain: null,
      bedrockPort: null,
      error: null,
    };
    this.onChange?.(entry.serverId);

    const { tunnelSubdomain: subdomain, tunnelToken: token } = cfg;
    const key = entry.useToken ? null : loadTunnelKey(cfg.tunnelKey);
    let challenged = false;
    const ws = new WebSocket(url, {
      handshakeTimeout: 8000,
      perMessageDeflate: false,
      headers: key ? { 'X-MCSOA-Key': key.publicKey } : { 'X-MCSOA-Token': token },
    });
    entry.ws = ws;

    ws.on('open', () => {
      try {
        const rawSock = (ws as unknown as { _socket?: net.Socket })._socket;
        rawSock?.setNoDelay?.(true);
        rawSock?.setKeepAlive?.(true, 15_000);
      } catch {
        // ignore
      }
    });

    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        try {
          const msg = JSON.parse(data.toString('utf-8')) as {
            type?: string;
            domain?: string;
            bedrockPort?: number | null;
            nonce?: string;
          };
          if (msg.type === 'challenge' && msg.nonce && key) {
            challenged = true;
            const message = `mcsoa-tunnel:${subdomain}:${msg.nonce}`;
            const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
            ws.send(
              JSON.stringify({
                type: 'auth',
                signature: key.sign(message),
                // Moves a subdomain claimed with the old token over to the key
                tokenProof: crypto.createHmac('sha256', tokenHash).update(message).digest('base64'),
              })
            );
          }
          if (msg.type === 'ready' && msg.domain) {
            if (key && !store.get(entry.serverId)?.tunnelKeyAccepted) {
              store.update(entry.serverId, { tunnelKeyAccepted: true });
            }
            entry.runtime = {
              status: 'connected',
              publicDomain: msg.domain,
              bedrockPort: msg.bedrockPort ?? null,
              error: null,
            };
            this.onChange?.(entry.serverId);
          }
        } catch {
          // ignore
        }
        return;
      }

      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      if (buf.length < 5) return;
      const type = buf[0];
      const connId = buf.readUInt32BE(1);

      if (type === FRAME_UDP) {
        let udpEntry = entry.udpConns.get(connId);
        if (!udpEntry) {
          const sock = dgram.createSocket('udp4');
          udpEntry = { sock, lastSeen: Date.now() };
          entry.udpConns.set(connId, udpEntry);
          sock.on('message', (reply) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(encodeFrame(FRAME_UDP, connId, reply), {
                binary: true,
                compress: false,
              });
            }
          });
          sock.on('error', () => {
            entry.udpConns.delete(connId);
            try {
              sock.close();
            } catch {}
          });
        } else {
          udpEntry.lastSeen = Date.now();
        }
        udpEntry.sock.send(buf.subarray(5), 19132, '127.0.0.1');
        return;
      }

      if (type === FRAME_OPEN || type === FRAME_BEDROCK_TCP_OPEN) {
        const fresh = store.get(entry.serverId);
        const targetPort =
          type === FRAME_BEDROCK_TCP_OPEN ? 19132 : fresh?.port ?? 25565;
        const sock = connectAsPlayer(targetPort, buf.subarray(5).toString('utf-8'));
        sock.setNoDelay(true);
        entry.conns.set(connId, sock);

        // While the uplink is saturated, let the Minecraft server wait instead of filling memory
        const throttle = () => {
          if (ws.bufferedAmount < MAX_WS_BUFFERED_BYTES) return;
          sock.pause();
          const tryResume = () => {
            if (sock.destroyed) return;
            if (ws.bufferedAmount >= MAX_WS_BUFFERED_BYTES) setTimeout(tryResume, 50);
            else if (!entry.pausedConns.has(connId)) sock.resume();
          };
          setTimeout(tryResume, 20);
        };

        sock.on('data', (chunk) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(encodeFrame(FRAME_DATA, connId, chunk), {
              binary: true,
              compress: false,
            });
            throttle();
          } else {
            sock.destroy();
          }
        });

        const cleanupSock = () => {
          entry.pausedConns.delete(connId);
          if (entry.conns.delete(connId)) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(encodeFrame(FRAME_CLOSE, connId), {
                binary: true,
                compress: false,
              });
            }
          }
        };
        sock.on('close', cleanupSock);
        sock.on('error', cleanupSock);
      } else if (type === FRAME_DATA) {
        const sock = entry.conns.get(connId);
        if (sock && !sock.destroyed) {
          sock.write(buf.subarray(5));
        }
      } else if (type === FRAME_PAUSE) {
        entry.pausedConns.add(connId);
        entry.conns.get(connId)?.pause();
      } else if (type === FRAME_RESUME) {
        entry.pausedConns.delete(connId);
        entry.conns.get(connId)?.resume();
      } else if (type === FRAME_CLOSE) {
        const sock = entry.conns.get(connId);
        if (sock) {
          entry.conns.delete(connId);
          entry.pausedConns.delete(connId);
          sock.resume(); // A paused socket would never see the end of its stream
          if (!sock.destroyed) sock.end();
        }
      }
    });

    ws.on('close', (code, reasonBuf) => {
      for (const sock of entry.conns.values()) {
        try {
          sock.destroy();
        } catch {}
      }
      entry.conns.clear();
      entry.pausedConns.clear();
      for (const u of entry.udpConns.values()) {
        try {
          u.sock.close();
        } catch {}
      }
      entry.udpConns.clear();
      entry.ws = null;

      if (entry.stopped) return;

      const reason = reasonBuf?.toString('utf-8') || '';
      // Relays without key support ask for the token. Never fall back once a relay took the key:
      // that answer could then only come from someone after the token.
      if (code === CLOSE_INVALID_TOKEN && key && !challenged && !cfg.tunnelKeyAccepted) {
        entry.useToken = true;
        this.openSocket(entry);
        return;
      }
      if (code === 4009 || code === 4001 || code === 4029) {
        entry.runtime = {
          status: 'error',
          publicDomain: null,
          bedrockPort: null,
          error:
            reason ||
            (code === 4029
              ? 'Relay rate limit or tunnel limit reached'
              : 'Subdomain is already taken or invalid'),
        };
        this.onChange?.(entry.serverId);
        return;
      }

      entry.runtime = {
        status: 'connecting',
        publicDomain: null,
        bedrockPort: null,
        error: reason || null,
      };
      this.onChange?.(entry.serverId);
      entry.reconnectTimer = setTimeout(() => this.openSocket(entry), 4000);
    });

    ws.on('error', (err) => {
      if (entry.stopped) return;
      entry.runtime = {
        status: 'error',
        publicDomain: null,
        bedrockPort: null,
        error: err.message,
      };
      this.onChange?.(entry.serverId);
    });
  }

  disconnect(serverId: string): void {
    const entry = this.active.get(serverId);
    if (!entry) return;
    entry.stopped = true;
    if (entry.reconnectTimer) clearTimeout(entry.reconnectTimer);
    if (entry.ws) {
      try {
        entry.ws.close();
      } catch {}
    }
    for (const sock of entry.conns.values()) {
      try {
        sock.destroy();
      } catch {}
    }
    entry.conns.clear();
    for (const u of entry.udpConns.values()) {
      try {
        u.sock.close();
      } catch {}
    }
    entry.udpConns.clear();
    this.active.delete(serverId);
  }

  disconnectAll(): void {
    for (const id of Array.from(this.active.keys())) {
      this.disconnect(id);
    }
  }
}

export const relayClient = new RelayClientManager();
