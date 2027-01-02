import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { readCpus } from '../src/cpu.js';
import { tempDir } from './helpers.js';

function fakeSystem(files: Record<string, string>): string {
  const root = tempDir();
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return `${root}/`;
}

test('cores that a hot phone switched off still count', () => {
  const cpus = readCpus(
    fakeSystem({
      'proc/stat': 'cpu  100 5 50 800 7 3 2 0 0 0\ncpu4 50 2 25 400 3 1 1 0 0 0\nintr 1\n',
      'proc/cpuinfo': 'processor\t: 4\nCPU part\t: 0xd03\n\nHardware\t: Qualcomm\n',
      'sys/devices/system/cpu/present': '0-7\n',
    })
  );
  assert.equal(cpus.length, 8);
  assert.deepEqual(cpus[0].times, { user: 100, nice: 5, sys: 50, idle: 800, irq: 3 });
  assert.equal(cpus.reduce((sum, c) => sum + c.times.idle, 0), 800);
});

test('hidden files do not matter', () => {
  assert.deepEqual(readCpus(fakeSystem({})), []);
  assert.equal(readCpus(fakeSystem({ 'proc/cpuinfo': 'processor : 0\nprocessor : 1\n' })).length, 2);
});

test('nothing uses os.cpus() directly', () => {
  const src = path.resolve(import.meta.dirname, '../src');
  const files = fs.readdirSync(src, { recursive: true, encoding: 'utf-8' });
  const bad = files.filter(
    (f) => f.endsWith('.ts') && f !== 'cpu.ts' && /os\.cpus\(/.test(fs.readFileSync(path.join(src, f), 'utf-8'))
  );
  assert.deepEqual(bad, []);
});
