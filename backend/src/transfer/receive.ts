import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { replaceDir } from '../archive.js';
import { inferRequiredJavaForMcVersion } from '../javaManager.js';
import { writeServerProperties } from '../properties.js';
import { relayClient } from '../relayClient.js';
import { resolveInside } from '../safePath.js';
import { serverManager } from '../serverManager.js';
import { SERVERS_DIR, getServerDir, store } from '../store.js';
import type { ServerConfig, SoftwareId } from '../types.js';
import { decodeCode } from './code.js';
import { isProof, newKeyPair, prove, sessionKey, stretchSecret, subKey, unseal } from './crypto.js';
import { unpackFiles } from './files.js';
import type { Manifest } from './send.js';

const STAGED_PREFIX = '.receive-';
const SPARE_BYTES = 300 * 1024 * 1024;
const SOFTWARE: SoftwareId[] = ['vanilla', 'paper', 'fabric', 'forge', 'neoforge', 'pumpkin'];

export interface ReceiveStatus {
  state: 'connecting' | 'receiving' | 'done' | 'failed';
  name: string | null;
  from: string | null;
  totalBytes: number;
  receivedBytes: number;
  serverId: string | null;
  error: string | null;
  warning: string | null;
}

let job: { status: ReceiveStatus; abort: AbortController } | null = null;

export function receiveStatus(): ReceiveStatus | null {
  return job?.status ?? null;
}

export function cancelReceive(): void {
  job?.abort.abort();
  job = null;
}

export function startReceive(input: string): ReceiveStatus {
  if (job && ['connecting', 'receiving'].includes(job.status.state)) {
    throw new Error('A server is already being received');
  }
  const code = decodeCode(input);
  const status: ReceiveStatus = {
    state: 'connecting',
    name: null,
    from: null,
    totalBytes: 0,
    receivedBytes: 0,
    serverId: null,
    error: null,
    warning: null,
  };
  const abort = new AbortController();
  job = { status, abort };
  receive(code, status, abort.signal).catch((err) => {
    status.state = 'failed';
    status.error = err instanceof Error ? err.message : String(err);
  });
  return status;
}

async function receive(
  { host, port, secret }: ReturnType<typeof decodeCode>,
  status: ReceiveStatus,
  signal: AbortSignal
): Promise<void> {
  const call = async (route: string, init: RequestInit, timeoutMs?: number): Promise<Response> => {
    const signals = timeoutMs ? [signal, AbortSignal.timeout(timeoutMs)] : [signal];
    const stop = new AbortController();
    for (const s of signals) s.addEventListener('abort', () => stop.abort(), { once: true });
    const res = await fetch(`http://${host}:${port}/api/transfer/peer/${route}`, {
      redirect: 'error',
      ...init,
      signal: stop.signal,
    }).catch(() => {
      if (signal.aborted) throw new Error('The transfer was cancelled');
      throw new Error(
        `The other device (${host}) does not answer. Both devices must be on the same Wi-Fi.`
      );
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: unknown };
      throw new Error(typeof body.error === 'string' ? body.error : `HTTP ${res.status}`);
    }
    return res;
  };

  const stretched = await stretchSecret(secret);
  const pair = newKeyPair();
  const key = pair.getPublicKey('hex');
  const opened = (await (
    await call(
      'open',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key,
          proof: prove(stretched, 'receiver', key),
          name: os.hostname(),
        }),
      },
      20_000
    )
  ).json()) as { key: string; proof: string; manifest: string };
  if (!isProof(opened.proof, stretched, 'sender', key, opened.key)) {
    throw new Error('The other device could not prove that it created this code');
  }
  const session = sessionKey(pair, opened.key, stretched);
  const manifest = JSON.parse(
    unseal(subKey(session, 'manifest'), 0, Buffer.from(opened.manifest, 'base64')).toString('utf-8')
  ) as Manifest;
  status.name = String(manifest.server.name);
  status.from = String(manifest.from);
  status.totalBytes = Number(manifest.totalBytes) || 0;

  const { bavail, bsize } = fs.statfsSync(SERVERS_DIR);
  const free = bavail * bsize;
  if (free < status.totalBytes + SPARE_BYTES) {
    const mb = (n: number) => Math.ceil(n / 1048576);
    throw new Error(
      `Not enough storage: the server needs ${mb(status.totalBytes + SPARE_BYTES)} MB, ${mb(free)} MB is free`
    );
  }

  for (const name of fs.readdirSync(SERVERS_DIR)) {
    // Left behind when the app was closed during an earlier transfer
    if (name.startsWith(STAGED_PREFIX)) {
      fs.rmSync(path.join(SERVERS_DIR, name), { recursive: true, force: true });
    }
  }
  const staged = path.join(SERVERS_DIR, `${STAGED_PREFIX}${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(staged);
  try {
    // The other device first stops the server, so the answer may take a while
    const files = await call('files', { headers: { 'x-mcsoa-proof': prove(session, 'files') } });
    if (!files.body) throw new Error('The other device sent nothing');
    status.state = 'receiving';
    await unpackFiles(
      files.body as unknown as AsyncIterable<Uint8Array>,
      staged,
      subKey(session, 'files'),
      free - SPARE_BYTES / 2,
      (n) => (status.receivedBytes += n)
    ).catch((err) => {
      throw signal.aborted ? new Error('The transfer was cancelled') : err;
    });
    const wantsTunnel = manifest.server.tunnelEnabled === true;
    const id = addServer(manifest.server, staged);

    // Only now may the other device give up the public address
    try {
      await call('done', { method: 'POST', headers: { 'x-mcsoa-proof': prove(session, 'done') } }, 20_000);
      if (wantsTunnel) relayClient.configure(id, { enabled: true });
    } catch {
      if (wantsTunnel) {
        status.warning =
          'The server is here, but the other device did not confirm it. Turn the public address off there and on here.';
      }
    }
    status.serverId = id;
    status.state = 'done';
  } finally {
    fs.rmSync(staged, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Takes over only known settings, each checked: the other device may run a different version. */
function addServer(from: ServerConfig, staged: string): string {
  const text = (value: unknown, max = 200) =>
    typeof value === 'string' && value ? value.slice(0, max) : undefined;
  const software = SOFTWARE.find((s) => s === from.software);
  const version = text(from.version, 40);
  if (!software || !version || !/^[\w.+-]+$/.test(version)) {
    throw new Error('This device does not know the software of the server. Update MCSOA on it first.');
  }
  const name = text(from.name, 80)?.trim() || 'Server';
  const id = store.generateId(name);
  const usedPorts = new Set(store.list().map((s) => s.port));
  const wanted = Number(from.port);
  const samePort =
    Number.isInteger(wanted) && wanted >= 1024 && wanted <= 65535 && !usedPorts.has(wanted);
  const port = samePort ? wanted : store.nextFreePort();
  const schedule = from.backupSchedule;

  const cfg: ServerConfig = {
    id,
    name,
    port,
    software,
    version,
    jarFile: localJar(staged, text(from.jarFile, 400)),
    build: text(from.build, 80),
    memoryMb: Math.max(512, Math.floor(Number(from.memoryMb)) || 1024),
    memoryAuto: from.memoryAuto === true,
    jvmArgs: text(from.jvmArgs, 4000) ?? '',
    requiredJava: inferRequiredJavaForMcVersion(version),
    autoUpdate: ['ask', 'auto', 'off'].includes(from.autoUpdate) ? from.autoUpdate : 'ask',
    boost: from.boost === true,
    autoRestart: from.autoRestart === true,
    wakeOnJoin: from.wakeOnJoin === true,
    wakeFor: from.wakeFor === 'known' ? 'known' : 'anyone',
    lobby: from.lobby === 'on' || from.lobby === 'off' ? from.lobby : 'auto',
    idleStopMinutes: Number(from.idleStopMinutes) >= 1 ? Number(from.idleStopMinutes) : null,
    backupSchedule:
      schedule && schedule.intervalHours >= 1 && schedule.keep >= 1
        ? { intervalHours: Number(schedule.intervalHours), keep: Number(schedule.keep) }
        : null,
    eulaAccepted: from.eulaAccepted === true,
    bedrockCrossplay: from.bedrockCrossplay === true,
    tunnelEnabled: false,
    tunnelSubdomain: text(from.tunnelSubdomain, 63),
    tunnelToken: text(from.tunnelToken),
    tunnelKey: text(from.tunnelKey, 1000),
    tunnelKeyAccepted: from.tunnelKeyAccepted === true,
    relayHost: text(from.relayHost),
    createdAt: new Date().toISOString(),
  };
  replaceDir(staged, getServerDir(id));
  store.create(cfg);
  if (port !== wanted) {
    writeServerProperties(getServerDir(id), { 'server-port': String(port) }, port, name);
  }
  serverManager.refreshServer(id);
  return id;
}

/** Forge starts from a list of arguments that differs by system. Null makes the start install it. */
function localJar(dir: string, jarFile: string | undefined): string | null {
  if (!jarFile) return null;
  const local = jarFile.replace(
    /(?:win|unix)_args\.txt$/,
    process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
  );
  try {
    return fs.existsSync(resolveInside(dir, local.replace(/^@/, ''))) ? local : null;
  } catch {
    return null;
  }
}
