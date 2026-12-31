import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { LoginThrottle } from '../src/loginThrottle.js';
import { PASSWORD, REMOTE, TestBackend, serverConfig } from './helpers.js';

let b: TestBackend;
before(async () => {
  b = await TestBackend.start([serverConfig('alpha', { tunnelToken: 'SECRET_TOKEN' })]);
});
after(() => b.stop());

test('panel access', async (t) => {
  await t.test('without users only this device gets in', async () => {
    assert.equal((await b.call('GET', '/api/servers')).status, 200);
    const remote = await b.call('GET', '/api/servers', undefined, REMOTE);
    assert.equal(remote.status, 401);
    assert.equal(remote.body.setupRequired, true);
    assert.equal(await b.socket(REMOTE), null);
    assert.equal((await b.call('GET', '/api/internal/status', undefined, REMOTE)).status, 403);
  });

  await t.test('other websites cannot use the panel', async () => {
    const evil = { Origin: 'https://evil.example' };
    const read = await b.call('GET', '/api/servers', undefined, evil);
    assert.equal(read.headers.get('access-control-allow-origin'), null);
    assert.equal((await b.call('POST', '/api/servers/alpha/stop', {}, evil)).status, 403);
    assert.equal((await b.call('POST', '/api/internal/shutdown', {}, evil)).status, 403);
    assert.equal(await b.socket(evil), null);
    const own = { Origin: `http://127.0.0.1:${b.port}` };
    assert.equal((await b.call('POST', '/api/servers/alpha/stop', {}, own)).status, 200);
    const ws = await b.socket(own);
    assert.ok(ws);
    ws.close();
  });

  await t.test('remote setup needs the code from the host', async () => {
    const admin = { username: 'admin', password: PASSWORD };
    assert.equal(
      (await b.call('POST', '/api/auth/setup', { ...admin, code: 'nope' }, REMOTE)).status,
      403
    );
    const code = fs.readFileSync(path.join(b.dataDir, 'setup-code.txt'), 'utf-8').trim();
    assert.equal((await b.call('POST', '/api/auth/setup', { ...admin, code }, REMOTE)).status, 200);
    assert.equal(fs.existsSync(path.join(b.dataDir, 'setup-code.txt')), false);
    assert.equal((await b.call('POST', '/api/auth/setup', { ...admin, code }, REMOTE)).status, 409);
    assert.equal((await b.call('GET', '/api/servers')).status, 401);
  });

  await t.test('roles are enforced and secrets stay private', async () => {
    const admin = await b.login('admin');
    for (const role of ['operator', 'viewer']) {
      const user = { username: role, password: PASSWORD, role };
      assert.equal((await b.call('POST', '/api/auth/users', user, admin)).status, 200);
    }
    const operator = await b.login('operator');
    const viewer = await b.login('viewer');
    const evil = { username: 'evil', password: PASSWORD, role: 'admin' };
    assert.equal((await b.call('POST', '/api/auth/users', evil, operator)).status, 403);
    assert.equal((await b.call('PATCH', '/api/auth/toggle', {}, operator)).status, 403);
    assert.equal((await b.call('POST', '/api/servers/alpha/stop', {}, operator)).status, 200);
    assert.equal((await b.call('POST', '/api/servers/alpha/stop', {}, viewer)).status, 403);
    const list = await b.call('GET', '/api/servers', undefined, viewer);
    assert.equal(list.status, 200);
    assert.ok(!JSON.stringify(list.body).includes('SECRET_TOKEN'));
  });

  await t.test('a viewer cannot reach passwords and keys of a server', async () => {
    fs.writeFileSync(
      b.serverPath('alpha', 'server.properties'),
      'rcon.password=hunter2\nmanagement-server-secret=abc\nmotd=Hello\n'
    );
    const viewer = await b.login('viewer');
    const operator = await b.login('operator');
    const base = '/api/servers/alpha';
    for (const p of [
      '/files',
      '/files/content?path=server.properties',
      '/files/download?path=server.properties',
      '/backups/x.tar.gz/download',
      '/worlds/world/download',
      '/%66iles/content?path=server.properties',
    ]) {
      assert.equal((await b.call('GET', base + p, undefined, viewer)).status, 403, p);
      assert.notEqual((await b.call('GET', base + p, undefined, operator)).status, 403, p);
    }
    for (const p of ['', '/options', '/console', '/logs', '/players', '/worlds', '/backups', '/tunnel']) {
      assert.equal((await b.call('GET', base + p, undefined, viewer)).status, 200, p);
    }
    assert.equal((await b.call('GET', '/api/system/storage', undefined, viewer)).status, 200);
    const seen = (await b.call('GET', `${base}/options`, undefined, viewer)).body.properties;
    assert.equal(seen.motd, 'Hello');
    assert.equal(seen['rcon.password'], undefined);
    assert.equal(seen['management-server-secret'], undefined);
    const full = (await b.call('GET', `${base}/options`, undefined, operator)).body.properties;
    assert.equal(full['rcon.password'], 'hunter2');
  });

  await t.test('removing a user ends their sessions and open sockets', async () => {
    const admin = await b.login('admin');
    const viewer = await b.login('viewer');
    const ws = await b.socket(viewer);
    assert.ok(ws);
    const closed = new Promise<number>((r) => ws.once('close', r));
    const { users } = (await b.call('GET', '/api/auth/users', undefined, admin)).body;
    const id = users.find((u: { username: string }) => u.username === 'viewer').id;
    assert.equal((await b.call('DELETE', `/api/auth/users/${id}`, undefined, admin)).status, 200);
    assert.equal((await b.call('GET', '/api/servers', undefined, viewer)).status, 401);
    ws.send('{}');
    assert.equal(await closed, 4401);
    const adminId = users.find((u: { username: string }) => u.username === 'admin').id;
    assert.equal(
      (await b.call('DELETE', `/api/auth/users/${adminId}`, undefined, admin)).status,
      400,
      'the last admin has to stay while other users exist'
    );
  });

  await t.test('the socket needs a login once login is on', async () => {
    assert.equal(await b.socket(), null);
    const ws = await b.socket(await b.login('operator'));
    assert.ok(ws);
    ws.close();
  });

  await t.test('installed apps on this device can still stop servers', async () => {
    for (const agent of ['Go-http-client/1.1', 'Dalvik/2.1.0 (Linux; U; Android 14)']) {
      const app = { 'User-Agent': agent };
      const list = await b.call('GET', '/api/servers', undefined, app);
      assert.equal(list.status, 200);
      assert.equal(list.body.servers[0].id, 'alpha');
      assert.equal('port' in list.body.servers[0], false, 'only the status is shared');
      assert.equal((await b.call('POST', '/api/servers/alpha/stop', undefined, app)).status, 200);
      assert.equal((await b.call('POST', '/api/servers/alpha/start', {}, app)).status, 401);
      assert.equal((await b.call('GET', '/api/servers', undefined, { ...app, ...REMOTE })).status, 401);
    }
  });

  await t.test('password guessing gets blocked', async () => {
    const guess = { username: 'admin', password: 'wrong' };
    const from = { 'X-Forwarded-For': '198.51.100.9' };
    for (let i = 0; i < 5; i++) {
      assert.equal((await b.call('POST', '/api/auth/login', guess, from)).status, 401);
    }
    const right = { username: 'admin', password: PASSWORD };
    assert.equal((await b.call('POST', '/api/auth/login', right, from)).status, 429);
    assert.equal((await b.call('POST', '/api/auth/login', right)).status, 200);
  });
});

test('throttle doubles the wait and forgets after an hour', () => {
  let now = 0;
  const throttle = new LoginThrottle(() => now);
  for (let i = 0; i < 5; i++) throttle.fail('ip');
  assert.equal(throttle.retryAfter('ip'), 30);
  now += 30_000;
  throttle.fail('ip');
  assert.equal(throttle.retryAfter('ip'), 60);
  now += 2 * 3600_000;
  throttle.fail('ip');
  assert.equal(throttle.retryAfter('ip'), 0);
});

test('in the phone apps only the app itself counts as local', async () => {
  const phone = await TestBackend.start([serverConfig('alpha')], { MCSOA_LOCAL_SECRET: 's3cret' });
  try {
    const dalvik = { 'User-Agent': 'Dalvik/2.1.0' };
    assert.equal((await phone.call('GET', '/api/health')).status, 200);
    assert.equal((await phone.call('GET', '/api/servers')).status, 401);
    assert.equal((await phone.call('GET', '/api/servers', undefined, dalvik)).status, 401);
    assert.equal((await phone.call('POST', '/api/internal/shutdown')).status, 403);
    assert.equal(await phone.socket(), null);
    for (const wrong of ['', 'nope']) {
      const cookie = { Cookie: `mc_local=${wrong}` };
      assert.equal((await phone.call('GET', '/api/servers', undefined, cookie)).status, 401);
    }
    const webView = { Cookie: 'other=1; mc_local=s3cret' };
    const native = { 'X-MCSOA-Local': 's3cret' };
    assert.equal((await phone.call('GET', '/api/servers', undefined, webView)).status, 200);
    assert.equal((await phone.call('GET', '/api/internal/status', undefined, native)).status, 200);
    const ws = await phone.socket(webView);
    assert.ok(ws);
    ws.close();
    // The secret does not turn another device into this one
    assert.equal(
      (await phone.call('GET', '/api/servers', undefined, { ...native, ...REMOTE })).status,
      401
    );
  } finally {
    await phone.stop();
  }
});
