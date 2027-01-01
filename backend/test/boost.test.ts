import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { serverConfig, tempDir } from './helpers.js';

const dataDir = tempDir();
process.env.MC_DATA_DIR = dataDir;
const { store, getServerDir } = await import('../src/store.js');
const { applyBoost, dropBoost, dynamicBlock, setYamlBlock } = await import('../src/boost.js');
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

let missing: string[] = [];
let requests = 0;
beforeEach(() => {
  missing = [];
  requests = 0;
  // Answers like Modrinth, without the network
  globalThis.fetch = (async (input: string) => {
    requests++;
    const url = new URL(String(input));
    const slug = url.pathname.split('/')[3];
    if (url.host === 'jar') return new Response(`content of ${url.pathname.slice(1)}`);
    if (missing.includes(slug)) return Response.json([]);
    const version = JSON.parse(url.searchParams.get('game_versions')!)[0];
    const filename = `${slug.replace('ferrite-core', 'ferritecore')}-${version}.jar`;
    const sha512 = crypto.createHash('sha512').update(`content of ${filename}`).digest('hex');
    return Response.json([
      { version_type: 'alpha', files: [{ url: 'http://jar/alpha', filename: 'alpha.jar', primary: true }] },
      {
        version_type: 'release',
        files: [{ url: `http://jar/${filename}`, filename, primary: true, hashes: { sha512 } }],
      },
    ]);
  }) as typeof fetch;
});

let n = 0;
function fabric(extra = {}) {
  const id = `f${n++}`;
  const cfg = store.create(serverConfig(id, { software: 'fabric', boost: true, ...extra }) as any);
  const dir = getServerDir(id);
  fs.mkdirSync(path.join(dir, 'mods'));
  const config = path.join(dir, 'config', 'servercore', 'config.yml');
  return { cfg, dir, config, mods: () => fs.readdirSync(path.join(dir, 'mods')).sort() };
}
const ALL = ['fabric-api', 'ferritecore', 'lithium', 'servercore'].map((s) => `${s}-1.21.1.jar`);

test('mods are added once, follow the version and can be turned off', async () => {
  const { cfg, dir, config, mods } = fabric();
  fs.writeFileSync(path.join(dir, 'mods', 'my-own.jar'), 'x');
  fs.writeFileSync(path.join(dir, 'server.properties'), 'simulation-distance=6\nview-distance=8\n');
  assert.match((await applyBoost(cfg))!, /lithium-1\.21\.1\.jar/);
  assert.deepEqual(mods(), [...ALL, 'my-own.jar'].sort());
  const yaml = fs.readFileSync(config, 'utf-8');
  assert.match(yaml, /^activation-range:\n {2}enabled: true/m);
  assert.match(yaml, /SIMULATION_DISTANCE'\n {6}max: 6\n/);

  requests = 0;
  fs.rmSync(path.join(dir, 'mods', 'lithium-1.21.1.jar'));
  assert.equal(await applyBoost(cfg), null);
  assert.equal(requests, 0, 'later starts need no network');
  assert.ok(!mods().includes('lithium-1.21.1.jar'), 'a removed mod does not come back');

  await applyBoost({ ...cfg, version: '26.4.1' });
  assert.deepEqual(mods(), [...ALL.map((f) => f.replace('1.21.1', '26.4.1')), 'my-own.jar'].sort());
  assert.match((await applyBoost({ ...cfg, boost: false }))!, /Removed/);
  assert.deepEqual(mods(), ['my-own.jar']);
  assert.equal(await applyBoost({ ...cfg, boost: false }), null);
});

test('settings and mods of the user win', async () => {
  const { cfg, dir, config, mods } = fabric();
  fs.writeFileSync(path.join(dir, 'mods', 'Lithium-custom.jar'), 'mine');
  await applyBoost(cfg);
  assert.ok(mods().includes('Lithium-custom.jar') && !mods().includes('lithium-1.21.1.jar'));
  const edited = fs.readFileSync(config, 'utf-8').replaceAll('enabled: true', 'enabled: false');
  fs.writeFileSync(config, edited);
  await applyBoost(cfg);
  assert.equal(fs.readFileSync(config, 'utf-8'), edited);
  await applyBoost({ ...cfg, boost: false });
  assert.deepEqual(mods(), ['Lithium-custom.jar']);
});

test('without Fabric API there is no ServerCore, which would not start', async () => {
  const { cfg, mods } = fabric();
  missing = ['fabric-api'];
  await applyBoost(cfg);
  assert.deepEqual(mods(), ['ferritecore-1.21.1.jar', 'lithium-1.21.1.jar']);
  missing = ['servercore'];
  const other = fabric();
  await applyBoost(other.cfg);
  assert.ok(!other.mods().includes('fabric-api-1.21.1.jar'), 'nothing else needs Fabric API');
});

test('being offline changes nothing, modpacks and other software stay clean', async () => {
  const { cfg, mods } = fabric();
  await applyBoost(cfg);
  globalThis.fetch = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  await assert.rejects(applyBoost({ ...cfg, version: '26.4.1' }), /offline/);
  assert.deepEqual(mods(), ALL);
  dropBoost(cfg.id);
  assert.deepEqual(mods(), []);
  const paper = store.create(serverConfig('p', { boost: true }) as any);
  assert.equal(await applyBoost(paper), null);
});

test('only the wanted part of the ServerCore settings is replaced', () => {
  const before = '# top\nfeatures:\n  a: 1\n# about dynamic\ndynamic:\n  # x\n  enabled: false\n\n  list:\n    - 1\n# next\ncommands:\n  b: 2\n';
  const after = setYamlBlock(before, 'dynamic', 'dynamic:\n  enabled: true');
  assert.equal(after, '# top\nfeatures:\n  a: 1\n# about dynamic\ndynamic:\n  enabled: true\n# next\ncommands:\n  b: 2\n');
  // Ranges that would be empty at low distances are left out
  for (let sim = 3; sim <= 12; sim++) {
    const pairs = [...dynamicBlock(sim, 5).matchAll(/max: (\d+)\n +min: (\d+)/g)];
    assert.ok(pairs.length >= 4 && pairs.every(([, max, min]) => Number(max) > Number(min)));
  }
});
