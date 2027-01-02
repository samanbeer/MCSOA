import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLowOnMemory, isWeakPhone, type DeviceKind } from '../src/memory.js';
import {
  chooseRelease,
  pumpkinConfig,
  pumpkinLine,
  readReleases,
  setTomlValue,
} from '../src/software/pumpkin.js';

const props = {
  'server-port': '25570',
  'online-mode': 'true',
  'max-players': '5',
  'view-distance': '5',
  'simulation-distance': '4',
  'level-name': 'my "world"',
  difficulty: 'hard',
  gamemode: 'creative',
  motd: 'Ahoj\nvšem',
  pvp: 'true',
};

test('the options of a server reach the file of Pumpkin', () => {
  const first = pumpkinConfig('', props);
  assert.match(first, /^default_difficulty = "Hard"/m);
  assert.match(first, /default_level_name = "my \\"world\\""/);
  assert.match(first, /\[networking\.java\][^[]*address = "0\.0\.0\.0:25570"/);
  assert.match(first, /\[networking\.java\][^[]*online_mode = true/);
  assert.match(first, /motd = "Ahoj\\nvšem"/);
  assert.match(first, /\[telemetry\]\nenabled = false/);
  assert.ok(!/^seed/m.test(first), 'Pumpkin chooses the seed');

  // Later changes replace the values and keep what somebody added
  const own = setTomlValue(first, 'chat', 'format', '"x"');
  const second = pumpkinConfig(own, { ...props, 'max-players': 'nonsense', 'server-port': '25571' });
  assert.equal(second.match(/^address = /gm)?.length, 1);
  assert.match(second, /address = "0\.0\.0\.0:25571"/);
  assert.match(second, /max_players = 5/);
  assert.match(second, /\[chat\]\nformat = "x"/);
  assert.equal(pumpkinConfig(second, props), pumpkinConfig(pumpkinConfig(second, props), props));
});

test('a key is set in its own section only', () => {
  const toml = 'a = 1\n\n[one]\nenabled = true\n\n[one.two]\nenabled = true\n';
  assert.equal(
    setTomlValue(toml, 'one.two', 'enabled', 'false'),
    'a = 1\n\n[one]\nenabled = true\n\n[one.two]\nenabled = false\n'
  );
  assert.equal(setTomlValue(toml, '', 'enabled', 'true').split('\n')[0], 'enabled = true');
});

test('the output of Pumpkin looks like that of other servers', () => {
  assert.equal(pumpkinLine('10:52:31  INFO Started server; took 201ms'), '[INFO]: Started server; took 201ms');
  assert.match(pumpkinLine('Steve joined the game'), /:\s+([A-Za-z0-9_]{1,32}) joined the game/);
  assert.doesNotMatch(pumpkinLine('<Eve> Steve joined the game'), /:\s+([A-Za-z0-9_]{1,32}) joined the game/);
});

test('old phones are told apart', () => {
  assert.ok(isWeakPhone({ kind: 'phone', totalMb: 1909, freeMb: null }));
  assert.ok(!isWeakPhone({ kind: 'phone', totalMb: 3700, freeMb: null }));
  assert.ok(!isWeakPhone({ kind: 'server', totalMb: 1000, freeMb: null }));
});

test('Pumpkin is recommended where little memory is left for Paper', () => {
  const low = (kind: DeviceKind, totalMb: number) => isLowOnMemory({ kind, totalMb, freeMb: null });
  assert.ok(low('phone', 1909));
  assert.ok(low('phone', 3700), 'a phone with 4 GB');
  assert.ok(!low('phone', 5500), 'a phone with 6 GB');
  assert.ok(low('server', 1950));
  assert.ok(!low('server', 3900));
  assert.ok(low('desktop', 4000));
  assert.ok(!low('desktop', 8000));
});

test('new versions come from the list, but only complete ones from known places', () => {
  const build = (url: string) => ({ url, sha256: 'a'.repeat(64), size: 5 });
  const ours = 'https://github.com/samanbeer/MCSOA/releases/download/x/p.tar.gz';
  const release = (minecraft: string, version: string, builds: object) => ({ minecraft, version, builds });
  const json = JSON.stringify({
    releases: [
      release('27.1', '0.5', { 'linux-arm64': build(ours) }),
      release('27.1', '0.4', { 'linux-arm64': build(ours) }),
      release('26.4.1', '0.3', { 'linux-arm64': build(ours), 'linux-arm': build(ours) }),
      release('26.9', 'evil', { 'linux-arm64': build('https://github.com.example.org/x/p.tar.gz') }),
      release('26.8', 'broken', { 'linux-arm64': { ...build(ours), sha256: '' } }),
    ],
  });
  const all = readReleases(json, 'linux-arm64');
  assert.deepEqual(all.map((r) => r.version), ['0.5', '0.4', '0.3']);
  assert.deepEqual(readReleases(json, 'linux-arm').map((r) => r.minecraft), ['26.4.1']);

  assert.equal(chooseRelease(all, '27.1')?.version, '0.5', 'the newest for a new server');
  assert.equal(chooseRelease(all, '27.1', '0.4')?.version, '0.4', 'a server keeps its version');
  assert.equal(chooseRelease(all, '27.1', 'gone')?.version, '0.5');
  assert.equal(chooseRelease(all, '25.1'), undefined);
});
