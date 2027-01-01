import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { TestBackend, serverConfig } from './helpers.js';

const { decodeCode, encodeCode, newSecret } = await import('../src/transfer/code.js');
const { newKeyPair, prove, sessionKey, stretchSecret } = await import('../src/transfer/crypto.js');

const big = crypto.randomBytes(3 * 1024 * 1024 + 17);
let phone: TestBackend;
let pc: TestBackend;

before(async () => {
  // A phone answers the network only for the transfer, its panel is closed (LAN access is off)
  [phone, pc] = await Promise.all([
    TestBackend.start(
      [
        serverConfig('alpha', {
          name: 'Můj svět',
          jarFile: 'paper.jar',
          tunnelSubdomain: 'my-world',
          tunnelToken: 'token',
          tunnelKey: 'secret-key',
          tunnelKeyAccepted: true,
          backupSchedule: { intervalHours: 6, keep: 3 },
        }),
      ],
      { HOST: '0.0.0.0', MCSOA_MOBILE: '1' }
    ),
    TestBackend.start([serverConfig('other')]), // Uses the same port as alpha
  ]);
  const dir = phone.serverPath('alpha');
  fs.writeFileSync(path.join(dir, 'paper.jar'), 'jar');
  fs.writeFileSync(path.join(dir, 'server.properties'), 'server-port=35565\nmotd=hi\n');
  fs.mkdirSync(path.join(dir, 'world', 'region'));
  fs.writeFileSync(path.join(dir, 'world', 'region', 'r.0.0.mca'), big);
  fs.writeFileSync(path.join(dir, 'world', 'session.lock'), 'x');
  fs.writeFileSync(path.join(dir, 'prázdný.txt'), '');
});
after(() => Promise.all([phone?.stop(), pc?.stop()]));

const offer = async (): Promise<string> => {
  const res = await phone.call('POST', '/api/transfer/send', { serverId: 'alpha' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.send.code;
};

async function receive(code: string) {
  const res = await pc.call('POST', '/api/transfer/receive', { code });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  for (let i = 0; i < 200; i++) {
    const { receive } = (await pc.call('GET', '/api/transfer')).body;
    if (receive.state === 'done' || receive.state === 'failed') return receive;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('The transfer did not finish');
}

test('codes survive typing and refuse mistakes', () => {
  const code = { host: '192.168.0.89', port: 3000, secret: newSecret() };
  const text = encodeCode(code);
  assert.match(text, /^(?:[0-9A-Z]{5}-){3}[0-9A-Z]{5}$/);
  assert.deepEqual(decodeCode(text), code);
  assert.deepEqual(decodeCode(` ${text.toLowerCase().replaceAll('-', ' ')} `), code);
  assert.deepEqual(decodeCode(`https://www.mcsoa.party/move#${text}`), code);
  assert.throws(() => decodeCode(text.slice(1)));
  assert.throws(() => decodeCode('hello'));
  // Only devices on the local network
  assert.throws(() => decodeCode(encodeCode({ ...code, host: '8.8.8.8' })));
});

test('a wrong code opens nothing and ends the offer', async () => {
  const { host, port } = decodeCode(await offer());
  const open = `http://${host}:${port}/api/transfer/peer/open`;
  const wrong = await stretchSecret(newSecret());
  for (let i = 0; i < 5; i++) {
    const key = newKeyPair().getPublicKey('hex');
    const res = await fetch(open, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, proof: prove(wrong, 'receiver', key) }),
    });
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(await res.json()), ['error']);
  }
  const { send } = (await phone.call('GET', '/api/transfer')).body;
  assert.equal(send.state, 'failed');
  // The door to the network is closed again, like the rest of the panel
  assert.equal((await fetch(open, { method: 'POST' })).status, 403);
  assert.equal((await fetch(`http://${host}:${port}/api/servers`)).status, 403);
});

test('a broken connection keeps the server and its address', async () => {
  const code = decodeCode(await offer());
  const base = `http://${code.host}:${code.port}/api/transfer/peer`;
  const stretched = await stretchSecret(code.secret);
  const pair = newKeyPair();
  const key = pair.getPublicKey('hex');
  const opened = await fetch(`${base}/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, proof: prove(stretched, 'receiver', key) }),
  });
  const text = await opened.text();
  assert.ok(!text.includes('secret-key') && !text.includes('alpha'), 'settings are encrypted');
  const session = sessionKey(pair, JSON.parse(text).key, stretched);

  const denied = await fetch(`${base}/files`, { headers: { 'x-mcsoa-proof': 'guess' } });
  assert.equal(denied.status, 400);
  const early = await fetch(`${base}/done`, {
    method: 'POST',
    headers: { 'x-mcsoa-proof': prove(session, 'done') },
  });
  assert.equal(early.status, 400, 'the address is not given up before the files are sent');

  await phone.call('DELETE', '/api/transfer/send');
  const kept = JSON.parse(fs.readFileSync(path.join(phone.dataDir, 'servers.json'), 'utf-8'))[0];
  assert.equal(kept.tunnelKey, 'secret-key');
});

test('a server moves with its world, settings and address', async () => {
  const code = await offer();
  const done = await receive(`https://www.mcsoa.party/move#${code}`);
  assert.equal(done.state, 'done', done.error);
  assert.equal(done.name, 'Můj svět');
  assert.equal(done.warning, null);
  assert.equal(done.receivedBytes, done.totalBytes);

  const dir = pc.serverPath(done.serverId);
  assert.ok(fs.readFileSync(path.join(dir, 'world', 'region', 'r.0.0.mca')).equals(big));
  assert.equal(fs.readFileSync(path.join(dir, 'world', 'level.dat'), 'utf-8'), 'level of alpha');
  assert.equal(fs.readFileSync(path.join(dir, 'prázdný.txt'), 'utf-8'), '');
  assert.equal(fs.existsSync(path.join(dir, 'world', 'session.lock')), false);

  const stored = JSON.parse(fs.readFileSync(path.join(pc.dataDir, 'servers.json'), 'utf-8'));
  const cfg = stored.find((s: any) => s.id === done.serverId);
  assert.equal(cfg.tunnelKey, 'secret-key');
  assert.equal(cfg.tunnelSubdomain, 'my-world');
  assert.equal(cfg.jarFile, 'paper.jar');
  assert.deepEqual(cfg.backupSchedule, { intervalHours: 6, keep: 3 });
  assert.notEqual(cfg.port, 35565, 'the port is taken by another server here');
  const props = fs.readFileSync(path.join(dir, 'server.properties'), 'utf-8');
  assert.ok(props.includes(`server-port=${cfg.port}`) && props.includes('motd=hi'));

  // The phone keeps its files, but not the address: deleting them must not release it
  const { send } = (await phone.call('GET', '/api/transfer')).body;
  assert.equal(send.state, 'done');
  const [left] = JSON.parse(fs.readFileSync(path.join(phone.dataDir, 'servers.json'), 'utf-8'));
  assert.equal(left.tunnelKey, undefined);
  assert.equal(left.tunnelSubdomain, undefined);
  assert.ok(fs.existsSync(phone.serverPath('alpha', 'world', 'level.dat')));

  const again = await receive(code);
  assert.equal(again.state, 'failed', 'a code works only once');
  assert.deepEqual(
    fs.readdirSync(path.join(pc.dataDir, 'servers')).filter((n) => n.startsWith('.')),
    []
  );
});
