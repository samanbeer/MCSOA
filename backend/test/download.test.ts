import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { downloadFile, pickChecksum } from '../src/download.js';
import { tempDir } from './helpers.js';

test('only a complete file with the right checksum replaces the old one', async () => {
  const dir = tempDir();
  const dest = path.join(dir, 'server.jar');
  const server = http.createServer((req, res) => {
    if (req.url === '/cut') {
      res.writeHead(200, { 'Content-Length': '100' });
      res.write('part');
      setTimeout(() => res.destroy(), 20);
    } else {
      res.end('new file');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const content = () => fs.readFileSync(dest, 'utf-8');
  fs.writeFileSync(dest, 'old file');

  const wrong = { algorithm: 'sha256' as const, value: '0'.repeat(64) };
  await assert.rejects(downloadFile(`${base}/ok`, dest, { checksum: wrong }), /checksum/);
  await assert.rejects(downloadFile(`${base}/cut`, dest));
  assert.equal(content(), 'old file');
  assert.deepEqual(fs.readdirSync(dir), ['server.jar']);

  const sha1 = crypto.createHash('sha1').update('new file').digest('hex').toUpperCase();
  await downloadFile(`${base}/ok`, dest, { checksum: { algorithm: 'sha1', value: `${sha1}\n` } });
  assert.equal(content(), 'new file');

  assert.equal(pickChecksum({ md5: 'a', sha512: 'b' })?.algorithm, 'sha512');
  assert.equal(pickChecksum(undefined), null);
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
