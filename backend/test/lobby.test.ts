import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { after, test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { tempDir } from './helpers.js';

const dataDir = tempDir();
process.env.MC_DATA_DIR = dataDir;
const { FALL_HEIGHT, SPAWN, SUPPORT_BLOCKS, lobbySchematic, parkourPath } = await import(
  '../src/lobby/map.js'
);
const { clickedBlock, isLobbyVersion, packetIds } = await import('../src/lobby/packets.js');
const { PacketTap, hostVisitor } = await import('../src/lobby/session.js');
const { PacketReader, packet, text, varInt } = await import('../src/wake/protocol.js');

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const position = ([x, y, z]: number[]) => {
  const data = Buffer.alloc(8);
  data.writeBigInt64BE(
    BigInt.asIntN(64, (BigInt(x) << 38n) | (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y)))
  );
  return data;
};

test('every jump of the parkour can be made', () => {
  const path = parkourPath();
  assert.ok(path.length > 15);
  const islandEdge: [number, number, number] = [19, 10, 24];
  [islandEdge, ...path].slice(0, -1).forEach((from, i) => {
    const to = path[i];
    const gap = Math.hypot(
      Math.max(0, Math.abs(to[0] - from[0]) - 1),
      Math.max(0, Math.abs(to[2] - from[2]) - 1)
    );
    const climb = to[1] - from[1];
    assert.ok(gap >= 1 && gap <= 3.2 && climb <= 1, `jump ${i}: ${gap} wide, ${climb} up`);
    assert.ok(to[1] > FALL_HEIGHT);
  });
  // Nothing hangs right above a block somebody stands on
  for (const a of path) {
    for (const b of path) {
      if (a !== b && a[0] === b[0] && a[2] === b[2]) assert.ok(Math.abs(a[1] - b[1]) > 3);
    }
  }
});

test('the map has the shape a schematic needs', () => {
  const nbt = gunzipSync(lobbySchematic());
  assert.equal(nbt.subarray(0, 12).toString('latin1'), '\x0a\x00\x09Schematic');
  const at = nbt.indexOf('BlockData') + 'BlockData'.length;
  assert.equal(nbt.readInt32BE(at), 48 * 36 * 48, 'one byte for each block');
  for (const word of ['stone_button[face=wall,facing=north', 'Press the button', 'gold_block']) {
    assert.ok(nbt.includes(word), word);
  }
  assert.ok(SUPPORT_BLOCKS.every(([x, , z]) => Math.hypot(x - SPAWN[0], z - SPAWN[2]) < 4.5));
});

test('packets are recognised however the stream is cut', () => {
  const data = Buffer.concat([
    packet(5, Buffer.alloc(3, 1)),
    packet(200, Buffer.alloc(70_000, 2)),
    packet(7),
    packet(9, Buffer.from('end')),
  ]);
  for (const size of [1, 2, 3, 100, 65_537, data.length]) {
    const seen: string[] = [];
    const tap = new PacketTap((id, content) => {
      seen.push(id === 200 ? 'big' : `${id}:${content.length}`); // Only small ones are kept whole
    });
    for (let i = 0; i < data.length; i += size) tap.push(data.subarray(i, i + size));
    assert.deepEqual(seen, ['5:3', 'big', '7:0', '9:3'], `pieces of ${size}`);
    assert.ok(tap.atBoundary);
  }
  const tap = new PacketTap(() => {});
  tap.push(data.subarray(0, 4));
  assert.equal(tap.atBoundary, false);
});

test('clicked blocks and versions are read correctly', () => {
  for (const block of [[24, 12, 27], [0, -64, 0], [-5, 319, -30_000_000]]) {
    assert.deepEqual(clickedBlock(Buffer.concat([varInt(0), position(block), varInt(2)])), block);
  }
  assert.equal(packetIds(765), null, 'cannot be moved to another server');
  assert.equal(packetIds(774)?.transfer, 127);
  assert.equal(packetIds(776)?.transfer, 129);
  assert.equal(packetIds(9999), null, 'a new version gets a message until it is known');
  assert.deepEqual(
    ['1.20.4', '1.20.5', '1.21', '26.4.1', '1.8.9'].map(isLobbyVersion),
    [false, true, true, true, false]
  );
});

test('a player waits, can open the support page and is moved when the server is ready', async () => {
  const ids = packetIds(779)!;
  const bulk = packet(45, Buffer.alloc(40_000, 7));
  // Stands in for PicoLimbo: login, configuration, then the world in awkward pieces
  const lobby = net.createServer((socket) => {
    const tap = new PacketTap((id) => {
      step++;
      if (step === 2) socket.write(packet(2));
      if (step === 3 && id === 3) socket.write(packet(3));
      if (step !== 4) return;
      const world = Buffer.concat([packet(ids.login, Buffer.alloc(30)), bulk, bulk]);
      socket.write(world.subarray(0, 50_000));
      setTimeout(() => socket.write(world.subarray(50_000)), 400);
    });
    let step = 0;
    socket.on('data', (d) => tap.push(d));
    socket.on('error', () => {});
  });
  await new Promise<void>((r) => lobby.listen(0, '127.0.0.1', r));
  let ready = false;
  const hello = [
    packet(0, varInt(779), text('play.example'), Buffer.from([99, 221]), varInt(2)),
    packet(0, text('Steve'), Buffer.alloc(16)),
  ];
  const gate = net.createServer((client) => {
    client.pause();
    const inside = net.connect((lobby.address() as net.AddressInfo).port, '127.0.0.1');
    const visitor = { protocol: 779, host: 'play.example', port: 25565 };
    hostVisitor(client, Buffer.concat(hello), inside, visitor, () => ({
      text: ready ? 'ready' : 'starting',
      color: ready ? 'green' : 'yellow',
      progress: ready ? 1 : 0.5,
      ready,
    }));
  });
  await new Promise<void>((r) => gate.listen(0, '127.0.0.1', r));

  const got: Array<[number, Buffer]> = [];
  const player = net.connect((gate.address() as net.AddressInfo).port, '127.0.0.1');
  const tap = new PacketTap((id, content) => {
    got.push([id, content]);
    if (got.length === 1) player.write(packet(3));
    if (got.length === 2) player.write(packet(3));
  });
  player.on('data', (d) => tap.push(d));
  const count = (id: number) => got.filter(([g]) => g === id).length;
  const until = async (what: string, check: () => boolean) => {
    for (let i = 0; i < 80 && !check(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(check(), what);
  };
  const click = (block: number[]) =>
    player.write(packet(ids.useItemOn, varInt(0), position(block), varInt(2), Buffer.alloc(15)));

  await until('the status is shown', () => count(ids.bossBar) === 1);
  assert.equal(count(45), 2, 'nothing was put into the middle of another packet');
  assert.equal(count(ids.chat), 1);
  click([24, 10, 24]);
  click(SUPPORT_BLOCKS[0]);
  click(SUPPORT_BLOCKS[0]);
  await until('the support window opens', () => count(ids.dialog!) > 0);
  assert.ok(got.find(([id]) => id === ids.dialog)![1].includes('https://www.mcsoa.party/support'));
  assert.equal(count(ids.transfer), 0);

  ready = true;
  await until('the player is moved', () => count(ids.transfer) === 1);
  assert.equal(count(ids.dialog!), 1, 'one window for a double click, none for other blocks');
  const target = new PacketReader(got.find(([id]) => id === ids.transfer)![1]);
  assert.deepEqual([target.string(100), target.varInt()], ['play.example', 25565]);
  player.destroy();
  lobby.close();
  gate.close();
});

test('the server can open its port while players still wait in the lobby', async () => {
  const listen = (port: number) =>
    new Promise<net.Server>((resolve, reject) => {
      const server = net.createServer();
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => resolve(server));
    });
  const gate = await listen(0);
  const { port } = gate.address() as net.AddressInfo;
  const accepted = new Promise<net.Socket>((r) => gate.once('connection', r));
  const waiting = net.connect(port, '127.0.0.1');
  const inside = await accepted;
  gate.close();
  await new Promise((r) => setTimeout(r, 50));
  const minecraft = await listen(port);
  assert.equal(inside.destroyed, false);
  waiting.destroy();
  inside.destroy();
  minecraft.close();
});
