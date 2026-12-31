import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { TestBackend } from './helpers.js';

let b: TestBackend;
before(async () => {
  b = await TestBackend.start();
});
after(() => b.stop());

const url = (p: string) => `http://127.0.0.1:${b.port}/api/servers/alpha${p}`;

test('large files pass through complete', async () => {
  const data = crypto.randomBytes(20 * 1024 * 1024);
  const name = 'svět (1).bin';
  const up = await fetch(url('/files/upload?dir=plugins/sub'), {
    method: 'POST',
    headers: { 'X-File-Name': encodeURIComponent(name) },
    body: data,
  });
  assert.equal(up.status, 200, await up.clone().text());
  assert.equal((await up.json()).size, data.length);

  const down = await fetch(url(`/files/download?path=${encodeURIComponent(`plugins/sub/${name}`)}`));
  assert.equal(Number(down.headers.get('content-length')), data.length);
  assert.ok(Buffer.from(await down.arrayBuffer()).equals(data));
});

test('an interrupted upload leaves nothing behind', async () => {
  fs.writeFileSync(b.serverPath('alpha', 'keep.txt'), 'original');
  await new Promise<void>((resolve) => {
    const req = http.request(url('/files/upload'), {
      method: 'POST',
      headers: { 'X-File-Name': 'keep.txt', 'Content-Length': '1000000' },
    });
    req.on('error', () => resolve());
    req.write('partial');
    setTimeout(() => req.destroy(), 150);
  });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(fs.readFileSync(b.serverPath('alpha', 'keep.txt'), 'utf-8'), 'original');
  assert.equal(fs.existsSync(b.serverPath('alpha', 'keep.txt.part')), false);
});

test('a downloaded world can be uploaded again', async () => {
  const res = await fetch(url('/worlds/world/download'));
  assert.equal(res.status, 200);
  const archive = Buffer.from(await res.arrayBuffer());
  const level = b.serverPath('alpha', 'world', 'level.dat');
  fs.writeFileSync(level, 'changed');
  const up = await fetch(url('/worlds/upload'), {
    method: 'POST',
    headers: { 'X-File-Name': 'world.tar.gz' },
    body: archive,
  });
  assert.equal(up.status, 200, await up.clone().text());
  assert.equal(fs.readFileSync(level, 'utf-8'), 'level of alpha');
  assert.deepEqual(
    fs.readdirSync(path.join(b.dataDir, 'servers')).sort(),
    ['alpha', 'beta'],
    'no temporary folders remain'
  );
});
