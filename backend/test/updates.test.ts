import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { serverConfig, tempDir } from './helpers.js';

const dataDir = tempDir();
process.env.MC_DATA_DIR = dataDir;
const { store, getServerDir } = await import('../src/store.js');
const { serverManager } = await import('../src/serverManager.js');
const { tickCommand } = await import('../src/serverManager.js');
const { cleanConsoleLine, consoleParts } = await import('../src/consoleColors.js');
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

test('tick times are read in every number format', () => {
  store.create(serverConfig('t') as any);
  const read = (line: string) => {
    manager.parseServerLine('t', line);
    const { tps, mspt } = manager.getOrInitState('t');
    return [tps, mspt];
  };
  assert.deepEqual(read('[Server thread/INFO]: Average time per tick: 8.4ms (Target: 50.0ms)'), [20, 8.4]);
  assert.deepEqual(read('[Server thread/INFO]: Average time per tick: 100,0ms (Target: 50,0ms)'), [10, 100]);
  assert.equal(read('TPS from last 1m, 5m, 15m: *19.5, *20.0, *20.0')[0], 19.5);
  assert.equal(read('TPS from last 1m, 5m, 15m: 18,2, 20,0, 20,0')[0], 18.2);
});

test('colour codes of the terminal do not reach the console', () => {
  const esc = '\u001b';
  const raw = `[02:21:07 INFO]: ${esc}[38;5;3mTPS from last 1m, 5m, 15m: ${esc}[0m${esc}[38;5;9m14.0${esc}[0m, ${esc}[38;5;9m14.0${esc}[0m, ${esc}[38;5;9m14.0${esc}[0m`;
  const line = cleanConsoleLine(raw);
  assert.equal(line, '[02:21:07 INFO]: TPS from last 1m, 5m, 15m: 14.0, 14.0, 14.0');
  store.create(serverConfig('ansi') as any);
  manager.parseServerLine('ansi', line);
  assert.equal(manager.getOrInitState('ansi').tps, 14);
  assert.equal(cleanConsoleLine(`${esc}]0;title\u0007Žluťoučký ◴ [1m] \t§a`), 'Žluťoučký ◴ [1m] \t§a');
});

test('tick times are only asked for where the server understands it', () => {
  assert.equal(tickCommand('paper', '26.4.1'), 'tick query');
  assert.equal(tickCommand('fabric', '1.21.1'), 'tick query');
  assert.equal(tickCommand('forge', '1.20.3'), 'tick query');
  assert.equal(tickCommand('paper', '1.20.1'), 'tps');
  assert.equal(tickCommand('forge', '1.20.1'), null);
  assert.equal(tickCommand('vanilla', '1.12.2'), null);
});

test('own questions stay hidden, answers to the user are shown', () => {
  store.create(serverConfig('q') as any);
  const answer = '[Server thread/INFO]: Average time per tick: 8.4ms (Target: 50.0ms)';
  manager.suppressTpsUntil.set('q', Date.now() + 7500);
  assert.equal(manager.parseServerLine('q', answer), true);
  manager.processes.set('q', { stdin: { writable: true, write() {} } });
  serverManager.sendCommand('q', '/tick query');
  assert.equal(manager.parseServerLine('q', answer), false);
  manager.processes.delete('q');
});

test('the console shows the colours the server sent', () => {
  const esc = '\u001b';
  const raw = `[INFO]: ${esc}[38;5;3mTPS: ${esc}[0m${esc}[38;5;10m19.9${esc}[0m, ${esc}[1;38;2;255;0;128mx${esc}[22;39m end`;
  const parts = consoleParts(raw)!;
  assert.deepEqual(parts, [
    { text: '[INFO]: ' },
    { text: 'TPS: ', color: '#ffaa00' },
    { text: '19.9', color: '#55ff55' },
    { text: ', ' },
    { text: 'x', bold: true, color: parts[4].color },
    { text: ' end' },
  ]);
  assert.equal(parts.map((p) => p.text).join(''), cleanConsoleLine(raw));
  assert.equal(consoleParts('no colours'), undefined);
  // Black would be invisible on the dark console; broken codes must not break the line
  assert.notEqual(consoleParts(`${esc}[30mdark`)![0].color, '#000000');
  assert.equal(consoleParts(`${esc}[38;5mx${esc}[38;5;999my`), undefined);

  store.create(serverConfig('colour') as any);
  manager.appendConsole('colour', 'stdout', raw);
  const line = serverManager.getConsoleHistory('colour').at(-1)!;
  assert.equal(line.text, cleanConsoleLine(raw));
  assert.equal(line.parts?.length, 6);
});
