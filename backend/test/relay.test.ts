import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { serverConfig, tempDir } from './helpers.js';

// The real relay and the real tunnel client, with a plain TCP server in place of Minecraft.
const relayScript = process.env.TEST_RELAY_SCRIPT ?? path.resolve('../relay/index.mjs');
const RELAY = 38565;
const TOKEN = 'an-old-token-of-this-server';
const HOUR = 3600_000;
const LIMIT = 4 * 1024 * 1024; // bytes per second
const dataDir = tempDir();
const claimsFile = path.join(dataDir, 'claims.json');
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

let relay: ChildProcess;
let game: net.Server;
const gameSockets = new Set<net.Socket>();
let onPlayer: (sock: net.Socket) => void = () => {};
let client: typeof import('../src/relayClient.js');
let store: typeof import('../src/store.js').store;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(check: () => boolean, what: string) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await wait(25);
  }
  assert.fail(`Timed out: ${what}`);
}

function joinGame(host: string): net.Socket {
  const name = Buffer.from(host);
  const body = Buffer.concat([Buffer.from([0, 0x80, 6, name.length]), name, Buffer.from([0, 0, 2])]);
  const sock = net.connect(RELAY, '127.0.0.1', () =>
    sock.write(Buffer.concat([Buffer.from([body.length]), body]))
  );
  sock.on('error', () => {});
  return sock;
}

function closeCode(headers: Record<string, string>, subdomain: string): Promise<number> {
  const ws = new WebSocket(`ws://127.0.0.1:${RELAY}/tunnel?subdomain=${subdomain}`, { headers });
  return new Promise((resolve) => {
    ws.on('close', resolve);
    ws.on('error', () => {});
  });
}

before(async () => {
  fs.writeFileSync(
    claimsFile,
    JSON.stringify({
      mine: { tokenHash: sha256(TOKEN), ipHash: 'x', lastSeen: Date.now() },
      // Other people behind the same public address, offline since yesterday
      ...Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [
          `neighbour${i}`,
          { tokenHash: 'someone', ipHash: sha256('127.0.0.1'), lastSeen: Date.now() - 24 * HOUR },
        ])
      ),
      abandoned: {
        tokenHash: 'someone',
        ipHash: sha256('127.0.0.1'),
        lastSeen: Date.now() - 8 * 24 * HOUR,
      },
    })
  );
  relay = spawn(process.execPath, [relayScript], {
    env: {
      ...process.env,
      RELAY_HOST: '127.0.0.1',
      RELAY_PORT: String(RELAY),
      RELAY_WS_PORT: '38878',
      RELAY_STATS_PORT: '38879',
      RELAY_CLAIMS_FILE: claimsFile,
      RELAY_TELEMETRY_FILE: path.join(dataDir, 'telemetry.json'),
      RELAY_TUNNEL_MAX_BPS: String(LIMIT),
    },
    stdio: 'ignore',
  });
  game = net.createServer((sock) => {
    gameSockets.add(sock);
    sock.on('close', () => gameSockets.delete(sock));
    sock.on('error', () => {});
    onPlayer(sock);
  });
  await new Promise<void>((r) => game.listen(0, '127.0.0.1', r));

  process.env.MC_DATA_DIR = dataDir;
  process.env.MCSOA_RELAY_HOST = `127.0.0.1:${RELAY}`;
  client = await import('../src/relayClient.js');
  ({ store } = await import('../src/store.js'));
  const { port } = game.address() as net.AddressInfo;
  store.create(
    serverConfig('mine', {
      port,
      tunnelEnabled: true,
      tunnelSubdomain: 'mine',
      tunnelToken: TOKEN,
    }) as any
  );
  await wait(700);
  client.relayClient.connect('mine');
  await until(
    () => client.relayClient.getRuntime('mine').status === 'connected',
    `tunnel: ${JSON.stringify(client.relayClient.getRuntime('mine'))}`
  );
});

after(async () => {
  client?.relayClient.disconnectAll();
  for (const sock of gameSockets) sock.destroy();
  game?.close();
  const exited = new Promise((r) => relay.once('exit', r));
  relay.kill();
  await exited;
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

test('data above the bandwidth limit arrives late but complete', async () => {
  const size = 16 * 1024 * 1024;
  const sent = crypto.randomBytes(size);
  onPlayer = (sock) => sock.end(sent);
  const started = Date.now();
  const hash = crypto.createHash('sha256');
  let received = 0;
  await new Promise((resolve) => {
    const player = joinGame('mine.mcsoa.party');
    player.on('data', (d) => {
      received += d.length;
      hash.update(d);
    });
    player.on('close', resolve);
  });
  assert.equal(received, size);
  assert.equal(hash.digest('hex'), crypto.createHash('sha256').update(sent).digest('hex'));
  const seconds = (Date.now() - started) / 1000;
  // Two seconds' worth of data may pass at once; the rest has to respect the limit
  assert.ok(seconds > (size / LIMIT - 2) * 0.8, `limit was not applied: ${seconds} s`);
});

test('data from the player arrives complete too', async () => {
  const sent = crypto.randomBytes(12 * 1024 * 1024);
  const chunks: Buffer[] = [];
  const done = new Promise((resolve) => {
    onPlayer = (sock) => {
      // The length alone is not enough: the greeting of the player comes before the data
      let end = Buffer.alloc(0);
      sock.on('data', (d) => {
        chunks.push(d);
        end = Buffer.concat([end, d]).subarray(-16);
        if (end.equals(sent.subarray(-16))) resolve(null);
      });
    };
  });
  const player = joinGame('mine.mcsoa.party');
  await wait(200);
  player.write(sent);
  await done;
  const got = Buffer.concat(chunks);
  assert.ok(got.subarray(got.length - sent.length).equals(sent));
  player.destroy();
});

test('a player who reads slowly is not cut off and does not block others', async () => {
  const size = 30 * 1024 * 1024;
  onPlayer = (sock) => sock.end(Buffer.alloc(size, 1));
  const slow = joinGame('mine.mcsoa.party');
  slow.pause();
  await wait(1500);
  onPlayer = (sock) => sock.end('hello');
  const fast = joinGame('mine.mcsoa.party');
  const hello = await new Promise((r) => fast.once('data', (d) => r(d.toString())));
  assert.equal(hello, 'hello');
  let received = 0;
  slow.on('data', (d) => (received += d.length));
  slow.resume();
  await new Promise((r) => slow.once('close', r));
  assert.equal(received, size);
});

test('players keep separate, stable addresses', async () => {
  const a = client.loopbackAddressFor('203.0.113.7');
  assert.equal(a, client.loopbackAddressFor('203.0.113.7'));
  assert.notEqual(a, client.loopbackAddressFor('203.0.113.8'));
  assert.match(a, /^127\.(?!0\.)\d+\.\d+\.\d+$/);
  if (process.platform === 'darwin') return;
  const seen = new Promise((r) => (onPlayer = (sock) => r(sock.remoteAddress)));
  const player = joinGame('mine.mcsoa.party');
  assert.equal(await seen, client.loopbackAddressFor('127.0.0.1'));
  player.destroy();
});

test('the subdomain moved from the token to the key', async () => {
  assert.equal(store.get('mine')?.tunnelKeyAccepted, true);
  // Neither the old token, which was once readable on the wire, nor a foreign key gets it now
  assert.equal(await closeCode({ 'X-MCSOA-Token': TOKEN }, 'mine'), 4009);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const ws = new WebSocket(`ws://127.0.0.1:${RELAY}/tunnel?subdomain=mine`, {
    headers: { 'X-MCSOA-Key': key },
  });
  ws.on('message', (d) => {
    const { nonce } = JSON.parse(d.toString());
    const message = Buffer.from(`mcsoa-tunnel:mine:${nonce}`);
    const signature = crypto.sign(null, message, privateKey).toString('base64');
    ws.send(JSON.stringify({ type: 'auth', signature }));
  });
  assert.equal(await new Promise((r) => ws.on('close', r)), 4009);
  // Claiming to be the owner without being able to sign fails as well
  const forged = new WebSocket(`ws://127.0.0.1:${RELAY}/tunnel?subdomain=mine`, {
    headers: { 'X-MCSOA-Key': key },
  });
  forged.on('message', () => forged.send(JSON.stringify({ type: 'auth', signature: 'AAAA' })));
  assert.equal(await new Promise((r) => forged.on('close', r)), 4003);
  assert.equal(client.relayClient.getRuntime('mine').status, 'connected');
});

test('older clients with a token still get a subdomain', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${RELAY}/tunnel?subdomain=legacy`, {
    headers: { 'X-MCSOA-Token': 'some-legacy-token-123' },
  });
  const first = await new Promise<string>((r) => ws.once('message', (d) => r(d.toString())));
  assert.equal(JSON.parse(first).type, 'ready');
  ws.close();
});

test('only the owner can release the subdomain', async () => {
  const forged = await fetch(`http://127.0.0.1:${RELAY}/unclaim`, {
    method: 'POST',
    headers: { 'X-MCSOA-Token': TOKEN },
    body: JSON.stringify({ subdomain: 'mine' }),
  });
  assert.equal(forged.status, 403);
  client.relayClient.releaseSubdomain('mine');
  await until(
    () => client.relayClient.getRuntime('mine').status !== 'connected',
    'release by the owner'
  );
});

test('a shared public address does not give away the subdomains of others', async () => {
  const connect = async (subdomain: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${RELAY}/tunnel?subdomain=${subdomain}`, {
      headers: { 'X-MCSOA-Token': 'token-of-a-stranger' },
    });
    const outcome = await new Promise((r) => {
      ws.once('message', () => r('ready'));
      ws.once('close', r);
    });
    ws.close();
    return outcome;
  };
  // Ten claims exist from this address. "legacy" above took the place of the abandoned one
  assert.equal(await connect('abandoned'), 4029);
  assert.equal(await connect('another'), 4029);
  assert.equal(await connect('neighbour0'), 4009);
});
