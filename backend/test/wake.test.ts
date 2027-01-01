import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { after, test } from 'node:test';
import { serverConfig, tempDir } from './helpers.js';

const dataDir = tempDir();
process.env.MC_DATA_DIR = dataDir;
const { store, getServerDir } = await import('../src/store.js');
const { serverManager } = await import('../src/serverManager.js');
const { writeEulaFile } = await import('../src/properties.js');
const { lobbyStatus, mayMove, mayWake, startWaking, stopWaking, stopWhenEmpty } = await import('../src/wake/index.js');
const { PacketReader, packet, splitPackets, text, varInt } = await import('../src/wake/protocol.js');
const manager = serverManager as any;

after(async () => {
  stopWaking();
  await serverManager.stopAll();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });

const until = async (what: string, check: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`Did not happen: ${what}`);
};

/** What a Minecraft client sends first. Resolves to the JSON that comes back, or null. */
function knock(port: number, player?: string, pieces = 1): Promise<any> {
  const uint16 = Buffer.from([port >> 8, port & 255]);
  const hello = packet(0, varInt(775), text('play.example\0FML3\0'), uint16, varInt(player ? 2 : 1));
  const data = Buffer.concat([hello, player ? packet(0, text(player), Buffer.alloc(16)) : packet(0)]);
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    let got = Buffer.alloc(0);
    socket.on('error', () => resolve(null));
    socket.on('close', () => resolve(null));
    socket.on('data', (chunk) => {
      got = Buffer.concat([got, chunk]);
      const { packets } = splitPackets(got);
      if (!packets[0]) return;
      const reader = new PacketReader(packets[0]);
      assert.equal(reader.varInt(), 0);
      resolve(JSON.parse(reader.string(4096)));
      socket.destroy();
    });
    const size = Math.ceil(data.length / pieces);
    for (let i = 0; i < data.length; i += size) {
      setTimeout(() => socket.write(data.subarray(i, i + size)), i);
    }
  });
}

const canConnect = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
  });

async function addServer(id: string, extra: Record<string, unknown> = {}) {
  const port = await freePort();
  store.create(serverConfig(id, { port, jarFile: 'paper.jar', wakeOnJoin: true, lobby: 'off', ...extra }) as any);
  const dir = getServerDir(id);
  writeEulaFile(dir, true);
  fs.mkdirSync(path.join(dir, 'world'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.mcsoa-pregen-done'), '');
  return { port, dir };
}

test('joining a sleeping server starts it and frees its port in time', async () => {
  const { port, dir } = await addServer('zzz', { name: 'Můj svět' });
  let starts = 0;
  const realStart = manager.startServer;
  manager.startServer = async (id: string) => {
    starts++;
    manager.updateState(id, { status: 'starting' });
  };
  startWaking();
  await until('the gate opens', () => canConnect(port));

  const status = await knock(port, undefined, 4);
  assert.match(status.description.text, /^Můj svět\nSleeping/);
  assert.equal(status.version.protocol, 775, 'never shown as outdated');
  assert.equal(starts, 0, 'looking at the server list starts nothing');

  assert.match((await knock(port, 'Steve')).text, /is starting now/);
  assert.match((await knock(port, 'Alex')).text, /is starting\. Join again/);
  assert.equal(starts, 1);

  assert.equal(await knock(port, 'bad name!'), null);
  // Somebody else's traffic does not break anything
  const noise = net.connect(port, '127.0.0.1', () => noise.write('\0\0\0'));
  await new Promise((r) => noise.once('close', r));

  manager.appendConsole('zzz', 'stdout', '[ServerMain/INFO]: Environment: Environment[name=PROD]');
  await until('the gate closes before the server needs the port', async () => !(await canConnect(port)));

  const child = spawn(process.execPath, [path.resolve('test/fake-server.cjs')], { cwd: dir });
  manager.attachProcess('zzz', child, dir);
  await until('it is online', () => manager.getOrInitState('zzz').status === 'online');
  assert.equal(await canConnect(port), false);
  await serverManager.stopServer('zzz');
  await until('the gate opens again', () => canConnect(port));
  assert.match((await knock(port, 'Steve')).text, /just stopped/, 'nobody wakes it right after a stop');
  assert.equal(starts, 1);

  store.update('zzz', { wakeOnJoin: false });
  serverManager.refreshServer('zzz');
  await until('switching it off closes the gate', async () => !(await canConnect(port)));
  manager.startServer = realStart;
});

test('a sleeping server gives its port up to another one', async () => {
  const { port } = await addServer('first');
  serverManager.refreshServer('first');
  await until('the gate opens', () => canConnect(port));
  store.create(serverConfig('second', { port }) as any);
  manager.updateState('second', { status: 'starting' });
  await until('the gate closes', async () => !(await canConnect(port)));
  manager.updateState('second', { status: 'offline' });
  await until('the gate opens again', () => canConnect(port));
  store.update('first', { wakeOnJoin: false });
  serverManager.refreshServer('first');
});

test('strangers can be kept from starting the server', async () => {
  const { dir } = await addServer('friends', { wakeOnJoin: false });
  const write = (file: string, names: string[]) =>
    fs.writeFileSync(path.join(dir, file), JSON.stringify(names.map((name) => ({ name }))));
  const may = (player: string) => mayWake(store.get('friends')!, player);
  assert.equal(may('Stranger'), true);
  write('banned-players.json', ['Griefer']);
  assert.equal(may('griefer'), false);
  store.update('friends', { wakeFor: 'known' });
  write('usercache.json', ['Steve', 'Griefer']);
  write('ops.json', ['Boss']);
  assert.deepEqual(['steve', 'Boss', 'Stranger', 'Griefer'].map(may), [true, true, false, false]);
  fs.writeFileSync(path.join(dir, 'server.properties'), 'white-list=true\n');
  assert.deepEqual(['Steve', 'Boss'].map(may), [false, true], 'others could not join anyway');
});

test('an empty server stops, one with a hidden player does not', async () => {
  const run = async (id: string, args: string[]) => {
    const { dir } = await addServer(id, { wakeOnJoin: false, idleStopMinutes: 10 });
    const child = spawn(process.execPath, [path.resolve('test/fake-server.cjs'), ...args], { cwd: dir });
    manager.attachProcess(id, child, dir);
    manager.updateState(id, { status: 'starting' });
    await until('it is online', () => manager.getOrInitState(id).status === 'online');
  };
  await run('empty', []);
  const now = Date.now();
  const status = (id: string) => manager.getOrInitState(id).status;
  await stopWhenEmpty(now);
  await stopWhenEmpty(now + 9 * 60_000);
  assert.equal(status('empty'), 'online', 'too early');
  manager.updateState('empty', { playersOnline: 1 });
  await stopWhenEmpty(now + 11 * 60_000);
  manager.updateState('empty', { playersOnline: 0 });
  await stopWhenEmpty(now + 12 * 60_000);
  assert.equal(status('empty'), 'online', 'the time starts again after the last player');
  await stopWhenEmpty(now + 23 * 60_000);
  await until('it stops', () => status('empty') === 'offline');

  await run('hidden', ['--hidden-player']);
  await stopWhenEmpty(now);
  await stopWhenEmpty(now + 11 * 60_000);
  assert.equal(status('hidden'), 'online', 'the server said that somebody is playing');
});

test('the lobby says how the server is doing', async () => {
  await addServer('bar', { name: 'Home', wakeOnJoin: false });
  const show = (state: Record<string, unknown>, now = Date.now()) => {
    manager.updateState('bar', state);
    const { text: line, color, ready } = lobbyStatus('bar', now);
    return [line, color, ready];
  };
  const progress = { stage: 'java', percent: 40, message: '' };
  assert.deepEqual(show({ status: 'installing', installProgress: progress }), ['Preparing Home (40 %)', 'yellow', false]);
  const [line, , ready] = show({ status: 'starting' }, Date.now() + 7000);
  assert.match(String(line), /^Home is starting: 7 s$/);
  assert.equal(ready, false);
  assert.deepEqual(show({ status: 'online' }), ['Home is ready, taking you there', 'green', true]);
  assert.deepEqual(show({ status: 'crashed' }).slice(1), ['red', false]);
  show({ status: 'offline' });
});

test('players from one home move one after another', () => {
  assert.equal(mayMove('s 10.0.0.1', 1000), true);
  assert.equal(mayMove('s 10.0.0.1', 3000), false);
  assert.equal(mayMove('s 10.0.0.2', 3000), true);
  assert.equal(mayMove('s 10.0.0.1', 6000), true);
});
