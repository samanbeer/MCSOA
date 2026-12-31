import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createTarGz, extractArchive } from '../src/archive.js';
import { resolveChild, resolveInside } from '../src/safePath.js';
import { TestBackend, serverConfig, tempDir } from './helpers.js';

let b: TestBackend;
const extraDirs: string[] = [];
before(async () => {
  b = await TestBackend.start();
});
after(async () => {
  await b.stop();
  for (const d of extraDirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});

test('names that point elsewhere are refused', () => {
  for (const name of ['', '.', '..', 'a/b', 'a\\b', '../x', 'x/..']) {
    assert.throws(() => resolveChild('/srv', name), undefined, JSON.stringify(name));
  }
  assert.throws(() => resolveInside('/srv/a', '.'));
  assert.throws(() => resolveInside('/srv/a', '../ab'));
  assert.equal(resolveInside('/srv/a', 'b/c'), path.resolve('/srv/a/b/c'));
});

test('stopped server', async (t) => {
  const level = () => fs.readFileSync(b.serverPath('alpha', 'world', 'level.dat'), 'utf-8');

  await t.test('a crafted name cannot delete other servers', async () => {
    for (const name of ['x%2F..', '%252e%252e', 'x%2F.', '..%2Fbeta', '..%5Cbeta']) {
      const res = await b.call('DELETE', `/api/servers/alpha/worlds/${name}`);
      assert.ok(res.status >= 400, `${name} -> ${res.status}`);
    }
    assert.ok(fs.existsSync(b.serverPath('alpha', 'world', 'level.dat')));
    assert.ok(fs.existsSync(b.serverPath('beta', 'world', 'level.dat')));
  });

  await t.test('only worlds can be deleted as worlds', async () => {
    fs.mkdirSync(b.serverPath('alpha', 'plugins'));
    assert.equal((await b.call('DELETE', '/api/servers/alpha/worlds/plugins')).status, 404);
    assert.ok(fs.existsSync(b.serverPath('alpha', 'plugins')));
  });

  await t.test('a broken backup leaves the server untouched', async () => {
    const dir = path.join(b.dataDir, 'backups', 'alpha');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'bad.tar.gz'), 'not an archive');
    const res = await b.call('POST', '/api/servers/alpha/backups/bad.tar.gz/restore');
    assert.equal(res.status, 400);
    assert.match(res.body.error, /current files were kept/);
    assert.equal(level(), 'level of alpha');
    assert.deepEqual(fs.readdirSync(b.serverPath()).sort(), ['alpha', 'beta']);
  });

  await t.test('backup and restore bring the world back', async () => {
    fs.writeFileSync(b.serverPath('alpha', 'world', 'session.lock'), 'x');
    const made = await b.call('POST', '/api/servers/alpha/backups', { label: 'My label' });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    fs.writeFileSync(b.serverPath('alpha', 'world', 'level.dat'), 'damaged');
    fs.writeFileSync(b.serverPath('alpha', 'later.txt'), 'x');
    const { filename } = made.body.backup;
    const res = await b.call('POST', `/api/servers/alpha/backups/${filename}/restore`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(level(), 'level of alpha');
    assert.equal(fs.existsSync(b.serverPath('alpha', 'later.txt')), false);
    assert.equal(fs.existsSync(b.serverPath('alpha', 'world', 'session.lock')), false);
    assert.deepEqual(fs.readdirSync(b.serverPath()).sort(), ['alpha', 'beta']);
  });

  await t.test('an archive without a world does not replace the world', async () => {
    const dir = tempDir();
    extraDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'readme.txt'), 'x');
    await createTarGz(path.join(dir, 'x.tar.gz'), dir, ['readme.txt']);
    const res = await fetch(`http://127.0.0.1:${b.port}/api/servers/alpha/worlds/upload`, {
      method: 'POST',
      headers: { 'X-File-Name': 'x.tar.gz' },
      body: fs.readFileSync(path.join(dir, 'x.tar.gz')),
    });
    assert.equal(res.status, 400);
    assert.equal(level(), 'level of alpha');
  });
});

test('links do not lead out of the server folder', async (t) => {
  const outside = path.join(b.dataDir, 'secret');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'auth.json'), 'top secret');
  // A junction needs no special rights on Windows and is a plain directory link elsewhere
  fs.symlinkSync(outside, b.serverPath('alpha', 'link'), 'junction');

  await t.test('files behind a link cannot be read, written or listed', async () => {
    const files = '/api/servers/alpha/files';
    assert.equal((await b.call('GET', `${files}/content?path=link/auth.json`)).status, 400);
    assert.equal((await b.call('GET', `${files}/download?path=link/auth.json`)).status, 400);
    assert.equal((await b.call('GET', `${files}?path=link`)).status, 400);
    for (const name of ['auth.json', 'new.txt']) {
      const body = { path: `link/${name}`, content: 'x' };
      assert.equal((await b.call('PUT', `${files}/content`, body)).status, 400);
    }
    assert.equal((await b.call('DELETE', `${files}?path=link/auth.json`)).status, 400);
    assert.deepEqual(fs.readdirSync(outside), ['auth.json']);
    assert.equal(fs.readFileSync(path.join(outside, 'auth.json'), 'utf-8'), 'top secret');
  });

  await t.test('the link itself can be removed, its target stays', async () => {
    assert.equal((await b.call('DELETE', '/api/servers/alpha/files?path=link')).status, 200);
    assert.equal(fs.existsSync(b.serverPath('alpha', 'link')), false);
    assert.ok(fs.existsSync(path.join(outside, 'auth.json')));
    for (const bad of ['world/../..', '..', 'world/..', '../beta']) {
      const res = await b.call('DELETE', `/api/servers/alpha/files?path=${encodeURIComponent(bad)}`);
      assert.equal(res.status, 400, bad);
    }
    assert.ok(fs.existsSync(b.serverPath('beta', 'world', 'level.dat')));
  });

  await t.test('an uploaded world with a link is refused', async () => {
    // level.dat and the symbolic link "a" -> ../../../auth.json
    const archive = Buffer.from(
      'H4sIANXgNmsC/+3TQQ5AMBCF4TmKE1TRcp4mJCJCQonjKzbSjRUb/5dJ3mQ2bzV9sza9qp2X9+ig' +
      'NObMIM4gu+3HvbKFlUTLB5bZuylUyj9tgj9zH3Q8/3+0Z9pWhSS5Uuk1bvGt6uZx4P8BAAAAAAAA' +
      'AAAAAACAmx3/HCB+ACgAAA==',
      'base64'
    );
    const res = await fetch(`http://127.0.0.1:${b.port}/api/servers/alpha/worlds/upload`, {
      method: 'POST',
      headers: { 'X-File-Name': 'w.tar.gz' },
      body: archive,
    });
    assert.ok(res.status >= 400, String(res.status));
    assert.equal(
      fs.readFileSync(b.serverPath('alpha', 'world', 'level.dat'), 'utf-8'),
      'level of alpha'
    );
  });
});

test('running server', async (t) => {
  const dataDir = tempDir();
  extraDirs.push(dataDir);
  process.env.MC_DATA_DIR = dataDir;
  const { store, getServerDir } = await import('../src/store.js');
  const { serverManager } = await import('../src/serverManager.js');
  const { createBackup } = await import('../src/backups.js');
  const manager = serverManager as any;

  const launch = async (id: string, ...args: string[]) => {
    store.create(serverConfig(id) as any);
    const dir = getServerDir(id);
    fs.mkdirSync(path.join(dir, 'world'));
    fs.writeFileSync(path.join(dir, 'world', 'level.dat'), 'old');
    fs.writeFileSync(path.join(dir, '.mcsoa-pregen-done'), '');
    const child = spawn(process.execPath, [path.resolve('test/fake-server.cjs'), ...args], {
      cwd: dir,
    });
    manager.attachProcess(id, child, dir);
    manager.updateState(id, { status: 'starting' });
    while (manager.getOrInitState(id).status !== 'online') {
      await new Promise((r) => setTimeout(r, 20));
    }
    return { dir, child };
  };

  await t.test('the world is flushed and frozen while it is packed', async () => {
    const { dir } = await launch('live');
    const backup = createBackup('live');
    await assert.rejects(createBackup('live'), /Wait until the backup finishes/);
    const { filename } = await backup;
    const out = path.join(dataDir, 'out');
    await extractArchive(path.join(dataDir, 'backups', 'live', filename), out, 'tar.gz');
    assert.equal(fs.readFileSync(path.join(out, 'world', 'level.dat'), 'utf-8'), 'flushed');
    await new Promise((r) => setTimeout(r, 100));
    const commands = fs.readFileSync(path.join(dir, 'commands.txt'), 'utf-8').split('\n');
    assert.deepEqual(
      commands.filter((l) => l.startsWith('save')),
      ['save-off', 'save-all flush', 'save-on']
    );
  });

  await t.test('stop waits for the process, and no second one can start meanwhile', async () => {
    const child = manager.processes.get('live');
    const stopping = serverManager.stopServer('live');
    await assert.rejects(serverManager.startServer('live'), /still shutting down/);
    await assert.rejects(
      serverManager.withServerStopped('live', 'world reset', async () => {}),
      /Stop the server before/
    );
    await stopping;
    assert.equal(child.exitCode, 0);
    assert.equal(manager.processes.has('live'), false);
    assert.equal(manager.getOrInitState('live').status, 'offline');
  });

  await t.test('a stop during a backup makes the backup fail instead of hang', async () => {
    await launch('slow', '--never-saves');
    const backup = assert.rejects(createBackup('slow'), /did not finish saving/);
    await serverManager.stopServer('slow');
    await backup;
    assert.deepEqual(fs.readdirSync(path.join(dataDir, 'backups', 'slow')), []);
  });
});
