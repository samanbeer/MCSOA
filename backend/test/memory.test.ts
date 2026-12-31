import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Device, heapForStart, maxHeapMb } from '../src/memory.js';

const phone = (totalMb: number): Device => ({ kind: 'phone', totalMb, freeMb: null });

test('a server gets as much memory as possible, the system keeps the rest', () => {
  assert.equal(maxHeapMb(phone(7640)), 4352);
  assert.equal(maxHeapMb(phone(3700)), 1024);
  assert.equal(maxHeapMb(phone(11300)), 6656);
  assert.equal(maxHeapMb({ kind: 'desktop', totalMb: 32_000, freeMb: null }), 16_384);
  assert.equal(maxHeapMb({ kind: 'server', totalMb: 2000, freeMb: null }), 512);
  for (const kind of ['phone', 'desktop', 'server'] as const) {
    for (let totalMb = 3000; totalMb <= 64_000; totalMb += 500) {
      const heap = maxHeapMb({ kind, totalMb, freeMb: null });
      assert.ok(heap >= 512 && heap * 1.1 + 500 <= totalMb * 0.95, `${kind} ${totalMb}: ${heap}`);
    }
  }
});

test('too large settings are lowered, smaller ones are kept', () => {
  assert.equal(heapForStart(phone(7640), 6912, []), 4352);
  assert.equal(heapForStart(phone(7640), 2048, []), 2048);
  assert.equal(heapForStart(phone(7640), null, []), 4352);
});

test('servers share the memory, and programs on a PC keep theirs', () => {
  assert.equal(heapForStart(phone(7640), null, [2048]), 1792);
  assert.equal(heapForStart(phone(7640), null, [4352]), 1024);
  const pc: Device = { kind: 'desktop', totalMb: 16_000, freeMb: 7000 };
  assert.equal(heapForStart(pc, null, []), 4864);
  assert.equal(heapForStart({ ...pc, freeMb: 500 }, null, []), 2048);
});
