import crypto from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import WebSocket from 'ws';
import { store } from './store.js';

export const DEFAULT_RELAY_HOST =
  process.env.MCSOA_RELAY_HOST ?? 'relay.mcsoa.party:25565';
export const DEFAULT_RELAY_DOMAIN =
  process.env.MCSOA_RELAY_DOMAIN ?? 'mcsoa.party';

const FRAME_OPEN = 0x01;
const FRAME_DATA = 0x02;
const FRAME_CLOSE = 0x03;
const FRAME_UDP = 0x05;
const FRAME_BEDROCK_TCP_OPEN = 0x06;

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
  udpConns: Map<number, { sock: dgram.Socket; lastSeen: number }>;
  reconnectTimer: NodeJS.Timeout | null;
  stopped: boolean;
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
      void this.unclaimOnRelay(prevRelayHost, prevSubdomain, cfg.tunnelToken);
    }

    store.update(serverId, {
      tunnelEnabled: opts.enabled,
      tunnelSubdomain: subdomain || cfg.tunnelSubdomain,
      tunnelToken: token,
      relayHost,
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
    void this.unclaimOnRelay(relayHost, cfg.tunnelSubdomain, cfg.tunnelToken);
  }

  private async unclaimOnRelay(
    relayHost: string,
    subdomain: string,
    token: string
  ): Promise<void> {
    const cleanHost = relayHost
      .replace(/^wss?:\/\//, '')
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    const proto = relayHost.startsWith('wss://') || relayHost.startsWith('https://') ? 'https' : 'http';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      await fetch(`${proto}://${cleanHost}/unclaim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-MCSOA-Token': token,
        },
        body: JSON.stringify({ subdomain }),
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
    if (!cfg.tunnelToken) store.update(serverId, { tunnelToken: token });

    const entry: ActiveTunnel = {
      serverId,
      ws: null,
      conns: new Map(),
      udpConns: new Map(),
      reconnectTimer: null,
      stopped: false,
      runtime: {
        status: 'connecting',
        publicDomain: null,
        bedrockPort: null,
        error: null,
      },
    };
    this.active.set(serverId, entry);
    this.openSocket(entry);
  }

  private openSocket(entry: ActiveTunnel): void {
    if (entry.stopped) return;
    const cfg = store.get(entry.serverId);
    if (!cfg || !cfg.tunnelEnabled || !cfg.tunnelSubdomain || !cfg.tunnelToken) {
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

    const ws = new WebSocket(url, {
      handshakeTimeout: 8000,
      perMessageDeflate: false,
      headers: {
        'X-MCSOA-Token': cfg.tunnelToken,
      },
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
          };
          if (msg.type === 'ready' && msg.domain) {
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
        const sock = net.connect(targetPort, '127.0.0.1');
        sock.setNoDelay(true);
        entry.conns.set(connId, sock);

        sock.on('data', (chunk) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(encodeFrame(FRAME_DATA, connId, chunk), {
              binary: true,
              compress: false,
            });
          } else {
            sock.destroy();
          }
        });

        const cleanupSock = () => {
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
      } else if (type === FRAME_CLOSE) {
        const sock = entry.conns.get(connId);
        if (sock) {
          entry.conns.delete(connId);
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
      for (const u of entry.udpConns.values()) {
        try {
          u.sock.close();
        } catch {}
      }
      entry.udpConns.clear();
      entry.ws = null;

      if (entry.stopped) return;

      const reason = reasonBuf?.toString('utf-8') || '';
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
