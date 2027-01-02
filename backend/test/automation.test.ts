import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, mock, test } from 'node:test';
import { serverConfig, tempDir } from './helpers.js';

const dataDir = tempDir();
process.env.MC_DATA_DIR = dataDir;
const { store, getServerDir } = await import('../src/store.js');
const { serverManager } = await import('../src/serverManager.js');
const { createBackup, listBackups, listScheduledBackups } = await import('../src/backups.js');
const { isBackupDue, runScheduledBackup } = await import('../src/backupScheduler.js');
const manager = serverManager as any;
const HOUR = 3600_000;

after(() => fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 }));

test('scheduled backups follow the interval and changes, and rotate only themselves', async () => {
  store.create(serverConfig('b', { backupSchedule: { intervalHours: 6, keep: 2 } }) as any);
  const cfg = store.get('b')!;
  assert.equal(isBackupDue(cfg), false, 'nothing to back up without a world');
  const level = path.join(getServerDir('b'), 'world', 'level.dat');
  fs.mkdirSync(path.dirname(level));
  fs.writeFileSync(level, '1');
  assert.equal(isBackupDue(cfg), true);

  await createBackup('b', 'mine');
  const dir = path.join(dataDir, 'backups', 'b');
  for (const day of ['01', '02', '03']) {
    const file = path.join(dir, `2026-01-${day}T00-00-00_scheduled.tar.gz`);
    fs.writeFileSync(file, 'x');
    fs.utimesSync(file, new Date(`2026-01-${day}`), new Date(`2026-01-${day}`));
  }
  await runScheduledBackup(cfg);
  const names = listScheduledBackups('b').map((x) => x.filename);
  assert.equal(names.length, 2);
  assert.ok(names[1].startsWith('2026-01-03'));
  assert.equal(listBackups('b').length, 3, 'the manual backup stays');

  const later = Date.now() + 7 * HOUR;
  assert.equal(isBackupDue(cfg, later), false, 'the world did not change');
  fs.utimesSync(level, new Date(Date.now() + HOUR), new Date(Date.now() + HOUR));
  assert.equal(isBackupDue(cfg, Date.now() + 5 * HOUR), false, 'too early');
  assert.equal(isBackupDue(cfg, later), true);
});

test('a crashed server restarts, but not forever', async () => {
  store.create(serverConfig('c', { autoRestart: true }) as any);
  const dir = getServerDir('c');
  fs.mkdirSync(path.join(dir, 'world'));
  fs.writeFileSync(path.join(dir, '.mcsoa-pregen-done'), '');
  let started = 0;
  manager.startServer = async () => void started++;
  mock.timers.enable({ apis: ['setTimeout'] });

  const runUntil = async (command: 'crash' | 'stop') => {
    const child = spawn(process.execPath, [path.resolve('test/fake-server.cjs')], { cwd: dir });
    manager.attachProcess('c', child, dir);
    manager.updateState('c', { status: 'starting' });
    child.stdout.on('data', () => {
      if (manager.getOrInitState('c').status !== 'online') return;
      if (command === 'stop') manager.updateState('c', { status: 'stopping' });
      child.stdin.write(`${command}\n`);
    });
    await new Promise((r) => child.once('exit', r));
    mock.timers.tick(11_000);
  };

  await runUntil('stop');
  assert.equal(started, 0, 'a normal stop is not a crash');
  for (let i = 0; i < 5; i++) await runUntil('crash');
  assert.equal(started, 3);
  mock.timers.reset();
  delete manager.startServer;
});

test('a command to a server that is just ending does not end MCSOA', async () => {
  store.create(serverConfig('e') as any);
  const dir = getServerDir('e');
  fs.writeFileSync(path.join(dir, '.mcsoa-pregen-done'), '');
  const child = spawn(process.execPath, [path.resolve('test/fake-server.cjs')], { cwd: dir });
  manager.attachProcess('e', child, dir);
  const ended = new Promise((resolve) => child.on('exit', resolve));
  // What Node reports when the other side is gone; it throws when nobody listens
  child.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
  child.kill();
  await ended;
  assert.equal(manager.sendCommand('e', 'list'), false);
});
