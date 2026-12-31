import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { tempDir } from './helpers.js';

const dataDir = tempDir();
process.env.MC_DATA_DIR = dataDir;
const { guessLoaderFromMods, loaderToInstall } = await import('../src/routes/content.js');
const { analyzeCrash } = await import('../src/crashAnalyzer.js');
const { sortNeoForgeBuilds } = await import('../src/software/neoforge.js');
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

test('NeoForge builds map to Minecraft versions, finished builds first', () => {
  const sorted = sortNeoForgeBuilds([
    '0.25w14craftmine.3-beta',
    '20.2.3-beta',
    '20.4.80-beta',
    '20.4.9',
    '20.4.10',
    '21.0.167',
    '21.1.77',
    '26.4.0.34-beta',
    '26.4.1.9-beta',
    '26.1.0.0-alpha.1+snapshot-1',
  ]);
  assert.deepEqual(
    sorted.map((b) => `${b.minecraft}=${b.build}`),
    [
      '26.4.1=26.4.1.9-beta',
      '26.4=26.4.0.34-beta',
      '1.21.1=21.1.77',
      '1.21=21.0.167',
      '1.20.4=20.4.10',
      '1.20.4=20.4.9',
      '1.20.4=20.4.80-beta',
      '1.20.2=20.2.3-beta',
    ]
  );
});

test('the loader of a server pack is recognised from mod names', () => {
  assert.equal(guessLoaderFromMods(['jei-neoforge.jar', 'a-neoforge.jar', 'b-forge.jar']), 'neoforge');
  assert.equal(guessLoaderFromMods(['jei-forge.jar', 'fabric-x.jar', 'c-Forge.jar']), 'forge');
  assert.equal(guessLoaderFromMods(['plain.jar']), null);
});

test('NeoForge packs for 1.20.1 run on Forge, newer ones on NeoForge', () => {
  assert.equal(loaderToInstall('neoforge', '1.20.1'), 'forge');
  assert.equal(loaderToInstall('neoforge', '1.21.1'), 'neoforge');
  assert.equal(loaderToInstall('fabric', '1.20.1'), 'fabric');
  assert.equal(loaderToInstall(null, null), null);
});

test('a NeoForge loading failure is explained', () => {
  const line = (text: string) => ({ id: 1, timestamp: '', stream: 'stderr' as const, text });
  const failed = analyzeCrash([line('net.neoforged.fml.ModLoadingException: Loading errors')], dataDir);
  assert.equal(failed?.title, 'Mod Loader Failed to Start');
  const missing = analyzeCrash([line('Mod §ejei§r requires §6neoforge§r 21.1.200 or above')], dataDir);
  assert.match(missing?.title ?? '', /"jei" Is Missing Dependency "neoforge"/);
});
