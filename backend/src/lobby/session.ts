import type net from 'node:net';
import { SUPPORT_BLOCKS } from './map.js';
import {
  BossBar,
  type Status,
  clickedBlock,
  linkDialog,
  linkMessage,
  packetIds,
  transferPacket,
} from './packets.js';

const SUPPORT_URL = 'https://www.mcsoa.party/support';
const TICK_MS = 1000;
const CLICK_PAUSE_MS = 1000;
/** Time for the client to leave by itself after it was told to move. */
const MOVE_TIMEOUT_MS = 5000;
const SMALL_PACKET = 256;

/** Watches a stream pass by, without holding it back. Content is kept only for small packets. */
export class PacketTap {
  private length: number | null = null;
  private header: number[] = [];
  private left = 0;
  private kept: Buffer[] = [];
  private keptBytes = 0;

  constructor(private onPacket: (id: number, content: Buffer) => void) {}

  /** True when the stream is between two packets, where another one can be added. */
  get atBoundary(): boolean {
    return this.length === null && this.header.length === 0;
  }

  push(chunk: Buffer): void {
    let pos = 0;
    while (pos < chunk.length) {
      if (this.length === null) {
        const byte = chunk[pos++];
        this.header.push(byte);
        if (byte & 0x80) {
          if (this.header.length > 4) throw new Error('Invalid packet');
          continue;
        }
        this.length = this.header.reduce((sum, b, i) => sum | ((b & 0x7f) << (7 * i)), 0);
        this.left = this.length;
        this.header = [];
        this.kept = [];
        this.keptBytes = 0;
      }
      const part = chunk.subarray(pos, pos + this.left);
      pos += part.length;
      this.left -= part.length;
      // The number of a packet has up to 5 bytes, which may arrive one by one
      if (this.length <= SMALL_PACKET || this.keptBytes < 5) {
        this.kept.push(part);
        this.keptBytes += part.length;
      }
      if (this.left === 0) {
        const content = Buffer.concat(this.kept);
        this.length = null;
        this.report(content);
      }
    }
  }

  private report(content: Buffer): void {
    let id = 0;
    for (let i = 0; i < Math.min(content.length, 5); i++) {
      id |= (content[i] & 0x7f) << (7 * i);
      if (!(content[i] & 0x80)) return this.onPacket(id, content.subarray(i + 1));
    }
  }
}

export interface Visitor {
  protocol: number;
  /** Address the player typed, where the real server will answer later. */
  host: string;
  port: number;
}

/** Connects a player to the lobby, shows how the server is doing and moves them over. */
export function hostVisitor(
  client: net.Socket,
  received: Buffer,
  lobby: net.Socket,
  visitor: Visitor,
  getStatus: () => Status & { ready: boolean }
): void {
  const ids = packetIds(visitor.protocol)!;
  const bar = new BossBar(ids);
  const queue: Buffer[] = [];
  let phase: 'handshake' | 'login' | 'configuration' | 'play' = 'handshake';
  let timer: NodeJS.Timeout | undefined;
  let lastClick = 0;
  let moved = false;

  const end = () => {
    clearInterval(timer);
    client.destroy();
    lobby.destroy();
  };
  const flush = () => {
    if (!fromLobby.atBoundary || client.destroyed) return;
    for (const data of queue.splice(0)) client.write(data);
  };
  const send = (...packets: Buffer[]) => {
    queue.push(...packets);
    flush();
  };
  const tick = () => {
    if (moved) return;
    const { ready, ...status } = getStatus();
    send(...bar.update(status));
    if (!ready) return;
    moved = true;
    clearInterval(timer);
    send(transferPacket(ids, visitor.host, visitor.port));
    setTimeout(end, MOVE_TIMEOUT_MS).unref();
  };
  const offerSupport = () => {
    if (Date.now() - lastClick < CLICK_PAUSE_MS) return;
    lastClick = Date.now();
    const dialog = linkDialog(
      ids,
      'Support MCSOA',
      'Thank you! Your support helps keep the free public addresses running. €1 is more than enough.',
      'Open the support page',
      SUPPORT_URL
    );
    send(dialog ?? linkMessage(visitor.protocol, ids, 'Click here to open the support page', SUPPORT_URL));
  };

  const fromLobby = new PacketTap((id) => {
    if (phase !== 'play' || timer || id !== ids.login) return;
    // The player is in the world now
    timer = setInterval(tick, TICK_MS);
    queue.push(
      linkMessage(visitor.protocol, ids, 'Enjoying MCSOA? Click here to support it.', SUPPORT_URL)
    );
    setTimeout(tick, 100).unref();
  });
  const fromClient = new PacketTap((id, content) => {
    if (phase === 'handshake') phase = 'login';
    else if (phase === 'login' && id === 3) phase = 'configuration';
    else if (phase === 'configuration' && id === 3) phase = 'play';
    else if (phase === 'play' && id === ids.useItemOn) {
      const block = clickedBlock(content);
      if (block && SUPPORT_BLOCKS.some((b) => b.every((n, i) => n === block[i]))) offerSupport();
    }
  });

  const relay = (from: net.Socket, to: net.Socket, tap: PacketTap, after?: () => void) => {
    from.on('data', (chunk: Buffer) => {
      try {
        tap.push(chunk);
      } catch {
        return end();
      }
      if (!to.write(chunk)) {
        from.pause();
        to.once('drain', () => from.resume());
      }
      after?.();
    });
    from.on('close', end);
    from.on('error', end);
  };
  client.setTimeout(60_000, end); // The lobby asks for a sign of life every 15 seconds
  fromClient.push(received);
  lobby.write(received);
  relay(client, lobby, fromClient);
  relay(lobby, client, fromLobby, flush);
  client.resume();
}

