import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { after, test } from 'node:test';
import { tempDir } from './helpers.js';

const dir = tempDir();
process.env.MC_DATA_DIR = dir;
const { judge, summarize, timeConnect } = await import('../src/connectionCheck.js');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('an answer is timed, also when the port is closed', async () => {
  const server = net.createServer((s) => s.destroy());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as net.AddressInfo;
  assert.ok((await timeConnect('127.0.0.1', port))! < 1000);
  await new Promise((r) => server.close(r));
  assert.notEqual(await timeConnect('127.0.0.1', port, 5000), null);
  assert.equal(await timeConnect('192.0.2.1', 80, 100), null, 'nobody is there');
});

test('ping is rated by speed, swings and losses', () => {
  const rate = (times: Array<number | null>, kind: 'router' | 'internet') =>
    summarize(times, kind)?.rating ?? null;
  assert.equal(rate([3, 4, 3, 5, 4, 3, 4, 3, 4, 200], 'router'), 'good', 'one outlier is normal');
  assert.equal(rate([3, 4, 3, 5, 4, 3, 90, 3, 120, 200], 'router'), 'bad');
  assert.equal(rate([30, 31, 30, 32, 30], 'router'), 'fair');
  assert.equal(rate([30, 31, 30, 32, 30], 'internet'), 'good');
  assert.equal(rate([300, 310, 305], 'internet'), 'bad');
  assert.equal(rate([20, 20, null, null, 20], 'internet'), 'bad');
  assert.equal(rate([null, null, null], 'internet'), null);
});

test('the advice names the part that is slow', () => {
  const good = summarize([3, 3, 3], 'router')!;
  const bad = summarize([300, 300, 300], 'internet')!;
  assert.equal(judge(good, good).rating, 'good');
  assert.equal(judge(null, good).rating, 'good', 'a silent router is no problem');
  assert.match(judge(bad, bad).advice, /router/);
  assert.match(judge(good, bad).advice, /^The internet connection/);
  assert.match(judge(good, null).advice, /same Wi-Fi can still join/);
});
