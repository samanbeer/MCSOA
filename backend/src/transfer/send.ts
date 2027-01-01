import dgram from 'node:dgram';
import os from 'node:os';
import { Readable } from 'node:stream';
import { relayClient } from '../relayClient.js';
import { serverManager } from '../serverManager.js';
import { getServerDir, store } from '../store.js';
import { detectLanIp } from '../system.js';
import type { ServerConfig } from '../types.js';
import { encodeCode, isLocalNetworkIp, newSecret } from './code.js';
import { isProof, newKeyPair, prove, seal, sessionKey, stretchSecret, subKey } from './crypto.js';
import { type FileItem, listFiles, packFiles } from './files.js';

const VALID_MS = 10 * 60_000;
const CONFIRM_MS = 2 * 60_000;
const MAX_WRONG_TRIES = 5;

export type SendState = 'waiting' | 'connected' | 'sending' | 'sent' | 'done' | 'failed';

interface Offer {
  serverId: string;
  code: string;
  stretched: Buffer;
  expiresAt: number;
  wrongTries: number;
  state: SendState;
  session: Buffer | null;
  files: FileItem[];
  totalBytes: number;
  sentBytes: number;
  peerName: string | null;
  error: string | null;
  stream: Readable | null;
}

/** What the other device learns first, encrypted. */
export interface Manifest {
  server: ServerConfig;
  totalBytes: number;
  from: string;
}

let offer: Offer | null = null;

/** Address this device has on the network, taken from the route the system would use. */
async function localAddress(): Promise<string> {
  const routed = await new Promise<string>((resolve) => {
    const socket = dgram.createSocket('udp4');
    const finish = (ip: string) => {
      resolve(ip);
      socket.close();
    };
    socket.once('error', () => finish(''));
    // Connecting a UDP socket only picks the route, nothing is sent
    socket.connect(53, '192.0.2.1', () => finish(socket.address().address));
  });
  const fixed = process.env.MC_PUBLIC_HOST ?? '';
  const ip = [fixed, routed, detectLanIp()].find(
    (a) => isLocalNetworkIp(a) && (a === fixed || !a.startsWith('127.'))
  );
  if (!ip) throw new Error('Connect this device to Wi-Fi first');
  return ip;
}

function current(): Offer | null {
  if (offer && offer.expiresAt < Date.now() && ['waiting', 'connected'].includes(offer.state)) {
    offer.state = 'failed';
    offer.error = 'The code has expired';
  }
  return offer;
}

/** The peer routes answer only while somebody is moving a server, even with LAN access turned off. */
export function isPeerExpected(): boolean {
  const o = current();
  if (!o || o.state === 'done' || o.state === 'failed') return false;
  return o.state === 'sending' || o.expiresAt > Date.now();
}

export function sendStatus() {
  const o = current();
  if (!o) return null;
  const { serverId, code, expiresAt, state, totalBytes, sentBytes, peerName, error } = o;
  return { serverId, code, expiresAt, state, totalBytes, sentBytes, peerName, error };
}

export async function createOffer(serverId: string) {
  const server = serverManager.getServerViewById(serverId);
  if (!server) throw new Error('Server not found');
  if (server.status === 'installing') throw new Error('Wait until the installation finishes');
  if (current()?.state === 'sending') throw new Error('Another server is being moved right now');
  const secret = newSecret();
  const host = await localAddress();
  const stretched = await stretchSecret(secret);
  offer = {
    serverId,
    code: encodeCode({ host, port: Number(process.env.PORT ?? '3000'), secret }),
    stretched,
    expiresAt: Date.now() + VALID_MS,
    wrongTries: 0,
    state: 'waiting',
    session: null,
    files: [],
    totalBytes: 0,
    sentBytes: 0,
    peerName: null,
    error: null,
    stream: null,
  };
  return sendStatus();
}

export function cancelOffer(): void {
  const stream = offer?.stream;
  offer = null;
  stream?.destroy();
}

/** First contact: the other device proves it knows the code and gets the server's settings. */
export function openOffer(body: { key?: unknown; proof?: unknown; name?: unknown }) {
  const o = current();
  if (!o || o.state !== 'waiting') throw new Error('This code is no longer valid');
  const { key } = body;
  if (typeof key !== 'string' || !isProof(body.proof, o.stretched, 'receiver', key)) {
    if (++o.wrongTries >= MAX_WRONG_TRIES) {
      o.state = 'failed';
      o.error = 'Somebody entered a wrong code too many times';
    }
    throw new Error('This code is no longer valid');
  }
  const pair = newKeyPair();
  const publicKey = pair.getPublicKey('hex');
  const session = sessionKey(pair, key, o.stretched);
  const server = store.get(o.serverId);
  if (!server) throw new Error('The server was deleted');
  o.totalBytes = listFiles(getServerDir(o.serverId)).reduce((sum, f) => sum + f.size, 0);
  const manifest: Manifest = { server, totalBytes: o.totalBytes, from: os.hostname() };
  o.session = session;
  o.state = 'connected';
  o.peerName = typeof body.name === 'string' ? body.name.slice(0, 60) : null;
  return {
    key: publicKey,
    proof: prove(o.stretched, 'sender', key, publicKey),
    manifest: seal(subKey(session, 'manifest'), 0, Buffer.from(JSON.stringify(manifest))).toString(
      'base64'
    ),
  };
}

/** Stops the server and streams its folder. It cannot be started until the stream ends. */
export async function sendFiles(proof: string | undefined): Promise<Readable> {
  const o = current();
  if (!o?.session || o.state !== 'connected' || !isProof(proof, o.session, 'files')) {
    throw new Error('This code is no longer valid');
  }
  o.state = 'sending';
  const { serverId, session } = o;
  try {
    await serverManager.stopServer(serverId);
    if (offer !== o) throw new Error('The transfer was cancelled');
    let release = () => {};
    const sent = new Promise<void>((resolve) => (release = resolve));
    await new Promise<void>((ready, reject) => {
      serverManager
        .withServerStopped(serverId, 'transfer', () => {
          ready();
          return sent;
        })
        .catch(reject);
    });
    const dir = getServerDir(serverId);
    o.files = listFiles(dir);
    o.totalBytes = o.files.reduce((sum, f) => sum + f.size, 0);
    const pack = packFiles(dir, o.files, subKey(session, 'files'), (n) => (o.sentBytes += n));
    o.stream = Readable.from(pack, { objectMode: false, highWaterMark: 1024 * 1024 });
    o.stream.once('error', () => {}); // Reported by 'close'
    o.stream.once('end', () => {
      if (o.state !== 'sending') return;
      o.state = 'sent';
      o.expiresAt = Date.now() + CONFIRM_MS;
    });
    o.stream.once('close', () => {
      release();
      if (o.state !== 'sending') return;
      o.state = 'failed';
      o.error = 'The connection was lost. The server is still here and nothing happened to it.';
    });
    return o.stream;
  } catch (err) {
    o.state = 'failed';
    o.error = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

/**
 * The other device has everything. It also took over the public address, so the key must go from
 * here: two devices would fight for it, and deleting this copy would give the address up.
 */
export function finishOffer(proof: string | undefined): void {
  const o = current();
  const complete = o && (o.state === 'sent' || (o.state === 'sending' && o.sentBytes === o.totalBytes));
  if (!complete || !o.session || !isProof(proof, o.session, 'done')) {
    throw new Error('This code is no longer valid');
  }
  relayClient.disconnect(o.serverId);
  store.update(o.serverId, {
    tunnelEnabled: false,
    tunnelSubdomain: undefined,
    tunnelToken: undefined,
    tunnelKey: undefined,
    tunnelKeyAccepted: undefined,
  });
  o.state = 'done';
  serverManager.refreshServer(o.serverId);
}
