import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const here = import.meta.dirname;

// A stand-in for the GitHub CLI that keeps releases as folders
const FAKE_GH = `
const fs = require('fs'), path = require('path');
const [, verb, tag, ...rest] = process.argv.slice(2);
const dir = path.join(process.env.FAKE_RELEASES, tag);
const opts = (flag) => rest.flatMap((a, i) => (rest[i - 1] === flag ? [a] : []));
if (verb === 'create') fs.mkdirSync(dir, { recursive: true });
else if (!fs.existsSync(dir)) process.exit(1);
else if (verb === 'view') console.log(JSON.stringify({ assets: fs.readdirSync(dir).map((name) => ({ name })) }));
else if (verb === 'upload') {
  // GitHub refuses an upload that collides with another one
  const refuse = path.join(process.env.FAKE_RELEASES, 'refuse-manifest');
  if (rest[0].endsWith('update-manifest.json') && fs.existsSync(refuse)) {
    fs.rmSync(refuse);
    process.exit(1);
  }
  // GitHub has no replace: --clobber deletes the asset and the file is missing for a while
  const dest = path.join(dir, path.basename(rest[0]));
  fs.rmSync(dest, { force: true });
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
  fs.copyFileSync(rest[0], dest);
}
else if (verb === 'download') {
  for (const p of opts('-p')) fs.copyFileSync(path.join(dir, p), path.join(opts('-D')[0], p));
  // Another run finishes replacing the manifest right after this one listed the assets
  const pending = path.join(process.env.FAKE_RELEASES, 'pending.json');
  if (fs.existsSync(pending)) fs.renameSync(pending, path.join(dir, 'update-manifest.json'));
}
`;

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-test-'));
  const releases = path.join(root, 'releases');
  fs.mkdirSync(path.join(releases, 'core-latest'), { recursive: true });
  fs.writeFileSync(path.join(root, 'gh.cjs'), FAKE_GH);
  // Loaded before the scripts: routes "gh" to the fake and shortens the waiting
  fs.writeFileSync(
    path.join(root, 'hook.cjs'),
    `const cp = require('child_process'); const real = cp.execFileSync;
     cp.execFileSync = (cmd, args, o) => cmd === 'gh'
       ? real(process.execPath, [${JSON.stringify(path.join(root, 'gh.cjs'))}, ...args], o) : real(cmd, args, o);
     require('module').syncBuiltinESMExports();
     const st = setTimeout; globalThis.setTimeout = (f, ms) => st(f, ms / 10);`
  );
  const script = (name, args, env = {}) =>
    run(process.execPath, ['--require', path.join(root, 'hook.cjs'), path.join(here, name), ...args], {
      env: { ...process.env, FAKE_RELEASES: releases, GITHUB_REPOSITORY: 'me/repo', ...env },
    });
  const manifest = (tag) =>
    JSON.parse(fs.readFileSync(path.join(releases, tag, 'update-manifest.json'), 'utf8'));
  return { root, releases, script, manifest };
}

test('simultaneous releases all end up in the manifest', async () => {
  const { root, releases, script, manifest } = setup();
  fs.writeFileSync(path.join(releases, 'core-latest', 'update-manifest.json'), '{"apkVersionCode":1,"old":"kept"}');
  await Promise.all([
    script('publish-manifest.mjs', ['apk', 'apkVersionCode:=7', 'apkChangelog=a=b "c"\nd']),
    script('publish-manifest.mjs', ['windows', 'windowsVersionCode:=8']),
    script('publish-manifest.mjs', ['macos', 'macosVersionCode:=9']),
  ]);
  assert.deepEqual(manifest('core-latest'), {
    apkVersionCode: 7,
    old: 'kept',
    apkChangelog: 'a=b "c"\nd',
    windowsVersionCode: 8,
    macosVersionCode: 9,
  });
  fs.rmSync(root, { recursive: true, force: true });
});

test('a manifest that is just being replaced is not mistaken for a missing one', async () => {
  const { root, releases, script, manifest } = setup();
  const file = path.join(releases, 'core-latest', 'update-manifest.json');
  setTimeout(() => fs.writeFileSync(file, '{"coreVersion":"v1"}'), 1000);
  await script('publish-manifest.mjs', ['apk', 'apkVersionCode:=7']);
  assert.deepEqual(manifest('core-latest'), { coreVersion: 'v1', apkVersionCode: 7 });
  fs.rmSync(root, { recursive: true, force: true });
});

test('a manifest that is being replaced is not taken for a missing one', async () => {
  const { root, releases, script, manifest } = setup();
  // "gh release upload --clobber" deletes the old file before the new one arrives
  fs.writeFileSync(path.join(releases, 'core-latest', 'part-ios.json'), '{"ipaBuildNumber":6}');
  fs.writeFileSync(path.join(releases, 'pending.json'), '{"coreUrl":"kept"}');
  await script('publish-manifest.mjs', ['apk', 'apkVersionCode:=7']);
  assert.deepEqual(manifest('core-latest'), { coreUrl: 'kept', ipaBuildNumber: 6, apkVersionCode: 7 });
  fs.rmSync(root, { recursive: true, force: true });
});

test('an upload that collides with another run is repeated', async () => {
  const { root, releases, script, manifest } = setup();
  fs.writeFileSync(path.join(releases, 'core-latest', 'update-manifest.json'), '{"coreVersion":"v1"}');
  fs.writeFileSync(path.join(releases, 'refuse-manifest'), '');
  await script('publish-manifest.mjs', ['ios', 'ipaBuildNumber:=9']);
  assert.deepEqual(manifest('core-latest'), { coreVersion: 'v1', ipaBuildNumber: 9 });
  fs.rmSync(root, { recursive: true, force: true });
});

test('a build reaches stable users only after promotion', async () => {
  const { root, releases, script, manifest } = setup();
  const bundle = path.join(root, 'mcsoa-core.tar.gz');
  fs.writeFileSync(bundle, 'bundle');
  await script('publish-core.mjs', ['beta', bundle, 'v2'], { CORE_CHANGELOG: 'News' });
  assert.equal(manifest('core-beta').coreVersion, 'v2');
  assert.equal(fs.existsSync(path.join(releases, 'core-latest', 'update-manifest.json')), false);

  await script('publish-core.mjs', ['promote']);
  const stable = manifest('core-latest');
  assert.equal(stable.coreVersion, 'v2');
  assert.equal(stable.coreChangelog, 'News');
  assert.match(stable.coreUrl, /\/core-latest\/mcsoa-core\.tar\.gz/);
  assert.match(stable.bunUrls['windows-x64'], /\/bun-v[\d.]+\/bun-windows-x64\.zip$/);
  assert.match(stable.bunSha256['arm64-v8a'], /^[0-9a-f]{64}$/);

  fs.writeFileSync(path.join(releases, 'core-beta', 'mcsoa-core.tar.gz'), 'half replaced');
  await assert.rejects(script('publish-core.mjs', ['promote']), /do not match/);
  fs.rmSync(root, { recursive: true, force: true });
});
