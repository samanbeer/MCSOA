import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { tempDir } from './helpers.js';

const dir = tempDir();
process.env.MC_DATA_DIR = path.join(dir, 'data');
const { findCauses, hasNewTerrain, readSpeedLimit } = await import('../src/slowness.js');
const { canManageApps, listApps, stopApp } = await import('../src/phoneApps.js');
const { requirementFor } = await import('../src/permissions.js');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const calm = {
  tps: 10,
  phone: true,
  freeMb: 3000,
  totalMb: 7600,
  cpuPercent: 40,
  speedLimit: 1,
  newTerrain: false,
  viewDistance: 6,
  simulationDistance: 4,
};
const ids = (extra: object) => findCauses({ ...calm, ...extra }).map((c) => c.id);

test('the reason for lag is named', () => {
  assert.deepEqual(ids({ tps: null }), []);
  assert.deepEqual(ids({ tps: 19.8, newTerrain: true, freeMb: 10 }), ['network']);
  assert.deepEqual(ids({}), ['overloaded']);
  assert.deepEqual(ids({ newTerrain: true, viewDistance: 10 }), ['generating', 'distance']);
  assert.deepEqual(ids({ viewDistance: 10, phone: false }), ['overloaded']);
  assert.deepEqual(ids({ speedLimit: 0.6, freeMb: 300, cpuPercent: 95 }), ['throttled', 'memory', 'cpu']);
  assert.deepEqual(ids({ speedLimit: null, freeMb: null }), ['overloaded']);
});

test('speed limit and new terrain are read from files', () => {
  const cpu = path.join(dir, 'cpufreq');
  assert.equal(readSpeedLimit(cpu), null);
  for (const [policy, max, now] of [['policy0', 2000, 2000], ['policy6', 2200, 1100]] as const) {
    write(path.join(cpu, policy, 'cpuinfo_max_freq'), `${max}\n`);
    write(path.join(cpu, policy, 'scaling_max_freq'), `${now}\n`);
  }
  assert.equal(readSpeedLimit(cpu), 0.5);
  const world = path.join(dir, 'world');
  assert.equal(hasNewTerrain(world), false);
  write(path.join(world, 'region', 'r.0.0.mca'), 'x');
  assert.equal(hasNewTerrain(world), true);
  assert.equal(hasNewTerrain(world, Date.now() + 10 * 60_000), false);
});

test('only apps in the background can be stopped', async () => {
  const proc = path.join(dir, 'proc');
  const add = (pid: number, name: string, uid: number, mb: number, rank: number) => {
    const p = path.join(proc, String(pid));
    write(path.join(p, 'status'), `Name:\tx\nUid:\t${uid}\t${uid}\t${uid}\t${uid}\nRssAnon:\t${mb * 1024} kB\n`);
    write(path.join(p, 'cmdline'), `${name}\0\0`);
    write(path.join(p, 'oom_score_adj'), `${rank}\n`);
    write(path.join(p, 'stat'), `${pid} (a b) c) S 1 1 0 0 -1 0 0 0 0 0 100 50 0 0 20 0`);
  };
  add(10, 'com.game', 10100, 300, 900);
  add(11, 'com.game:push', 10100, 100, 500);
  add(12, 'com.music', 10101, 150, 200);
  add(13, 'com.launcher', 10102, 200, 600);
  add(14, 'com.android.systemui', 10103, 400, -800);
  add(15, 'com.mcsoa.app', 10104, 400, 0);
  add(16, 'java', 0, 4000, 0);
  add(17, 'system_server', 1000, 500, -900);
  const apps = await listApps(8, proc, 10);
  assert.deepEqual(
    apps.map((a) => [a.package, a.memoryMb, a.canStop]),
    [['com.game', 400, true], ['com.launcher', 200, false], ['com.music', 150, false]]
  );
  const killed: number[] = [];
  const stop = (name: string) => stopApp(name, proc, (pid) => killed.push(pid));
  stop('com.game');
  assert.deepEqual(killed.sort(), [10, 11]);
  for (const name of ['com.music', 'com.launcher', 'com.android.systemui', 'com.mcsoa.app', 'java', '']) {
    assert.throws(() => stop(name), name);
  }
  assert.equal(killed.length, 2);
  assert.equal(canManageApps(proc), false, 'not on a computer');
  assert.equal(requirementFor('GET', '/api/system/apps'), 'admin');
  assert.equal(requirementFor('POST', '/api/system/apps/stop'), 'admin');
});
