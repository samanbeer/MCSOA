import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { serverConfig, tempDir } from './helpers.js';

const dataDir = tempDir();
process.env.MC_DATA_DIR = dataDir;
const { store, getServerDir } = await import('../src/store.js');
const { serverManager } = await import('../src/serverManager.js');
const manager = serverManager as any;
const realFetch = globalThis.fetch;

after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Answers like the Paper API, without the network. */
function fakePaper(id: number, jarStatus = 200) {
  globalThis.fetch = (async (url: string) =>
    String(url).endsWith('/builds/latest')
      ? Response.json({ id, downloads: { 'server:default': { name: 'p', url: 'http://jar' } } })
      : new Response(`jar ${id}`, { status: jarStatus })) as typeof fetch;
}

test('paper builds update without losing the working one', async () => {
  store.create(serverConfig('p', { autoUpdate: 'auto' }) as any);
  const jar = path.join(getServerDir('p'), 'paper-1.21.1.jar');
  const stale = path.join(getServerDir('p'), 'paper-1.20.1.jar');
  fs.writeFileSync(stale, 'x');

  fakePaper(7, 500);
  await assert.rejects(serverManager.installSoftware('p', 'paper', '1.21.1'));
  assert.ok(fs.existsSync(stale), 'a failed download keeps the old version');

  fakePaper(7);
  await serverManager.installSoftware('p', 'paper', '1.21.1');
  assert.equal(store.get('p')?.build, '7');
  assert.equal(fs.existsSync(stale), false);

  serverManager.setAvailableBuild('p', '7');
  assert.equal(manager.getOrInitState('p').availableBuild, null);
  serverManager.setAvailableBuild('p', '8');
  assert.equal(manager.getOrInitState('p').availableBuild, '8');

  fakePaper(8);
  await manager.updateBeforeStart(store.get('p'));
  assert.equal(fs.readFileSync(jar, 'utf-8'), 'jar 8');
  assert.equal(manager.getOrInitState('p').availableBuild, null);

  fakePaper(9, 500);
  await manager.updateBeforeStart(store.get('p'));
  assert.equal(fs.readFileSync(jar, 'utf-8'), 'jar 8');
  assert.equal(store.get('p')?.build, '8');
  assert.equal(manager.getOrInitState('p').status, 'offline');
});
