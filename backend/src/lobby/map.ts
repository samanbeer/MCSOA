import { gzipSync } from 'node:zlib';
import { varInt } from '../wake/protocol.js';
import { IntArray, type NbtCompound, Short, namedNbt } from './nbt.js';

export type Position = [x: number, y: number, z: number];

const SIZE = { x: 48, y: 36, z: 48 };
const CENTER = 24;
const GROUND = 10;
const BUTTON: Position = [CENTER, GROUND + 2, CENTER + 3];
const SUPPORT_SIGN: Position = [CENTER, GROUND + 3, CENTER + 3];

export const SPAWN: Position = [CENTER + 0.5, GROUND + 1, CENTER + 0.5];
/** Falling below this height brings players back to the start. */
export const FALL_HEIGHT = 2;
/** Clicking any of these asks whether to open the support page. */
export const SUPPORT_BLOCKS: Position[] = [
  BUTTON,
  SUPPORT_SIGN,
  [CENTER, GROUND + 2, CENTER + 4],
  [CENTER, GROUND + 3, CENTER + 4],
];

const PATH_BLOCKS = [
  'minecraft:moss_block',
  'minecraft:oak_planks',
  'minecraft:stone_bricks',
  'minecraft:copper_block',
  'minecraft:sea_lantern',
];

/** The jumps of the parkour: from the island outwards, then up in one circle around it. */
export function parkourPath(): Position[] {
  const path: Position[] = [
    [CENTER - 8, GROUND, CENTER],
    [CENTER - 11, GROUND + 1, CENTER],
  ];
  const jumps = 24;
  const radius = 14;
  for (let i = 0; i < jumps; i++) {
    const angle = Math.PI + (i / jumps) * 2 * Math.PI * 0.93;
    path.push([
      Math.round(CENTER + Math.cos(angle) * radius),
      GROUND + 1 + Math.floor((i + 1) / 2),
      Math.round(CENTER + Math.sin(angle) * radius),
    ]);
  }
  return path;
}

interface Sign {
  at: Position;
  lines: string[];
}

function build() {
  const blocks = new Map<string, string>();
  const signs: Sign[] = [];
  const set = ([x, y, z]: Position, name: string) => blocks.set(`${x},${y},${z}`, name);
  const wallSign = (at: Position, facing: string, lines: string[]) => {
    set(at, `minecraft:oak_wall_sign[facing=${facing},waterlogged=false]`);
    signs.push({ at, lines });
  };

  // A floating island, smaller with every layer down
  [
    { radius: 5.4, name: 'minecraft:grass_block[snowy=false]' },
    { radius: 4.6, name: 'minecraft:dirt' },
    { radius: 3.5, name: 'minecraft:stone' },
    { radius: 2, name: 'minecraft:stone' },
  ].forEach(({ radius, name }, depth) => {
    for (let x = -6; x <= 6; x++) {
      for (let z = -6; z <= 6; z++) {
        if (Math.hypot(x, z) <= radius) set([CENTER + x, GROUND - depth, CENTER + z], name);
      }
    }
  });

  // Support stand, right in front of arriving players
  set([CENTER, GROUND + 1, CENTER + 4], 'minecraft:polished_deepslate');
  set([CENTER, GROUND + 2, CENTER + 4], 'minecraft:emerald_block');
  set([CENTER, GROUND + 3, CENTER + 4], 'minecraft:polished_deepslate');
  set([CENTER, GROUND + 4, CENTER + 4], 'minecraft:sea_lantern');
  set(BUTTON, 'minecraft:stone_button[face=wall,facing=north,powered=false]');
  wallSign(SUPPORT_SIGN, 'north', ['Enjoying MCSOA?', 'Press the button', 'to support it.', '€1 is plenty!']);

  // Sign towards the parkour, out of the way of the first jump
  set([CENTER - 4, GROUND + 1, CENTER + 2], 'minecraft:oak_log[axis=y]');
  set([CENTER - 4, GROUND + 2, CENTER + 2], 'minecraft:oak_log[axis=y]');
  wallSign([CENTER - 3, GROUND + 2, CENTER + 2], 'east', ['Parkour', 'starts here.', 'Falling brings', 'you back.']);

  const path = parkourPath();
  path.forEach((at, i) => {
    set(at, PATH_BLOCKS[Math.floor((i / path.length) * PATH_BLOCKS.length)]);
  });
  const [endX, endY, endZ] = path[path.length - 1];
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) set([endX + x, endY, endZ + z], 'minecraft:gold_block');
  }
  set([endX - 1, endY + 1, endZ - 1], 'minecraft:gold_block');
  set([endX - 1, endY + 2, endZ - 1], 'minecraft:sea_lantern');
  return { blocks, signs };
}

/** The lobby as a Sponge schematic, version 2. */
export function lobbySchematic(): Buffer {
  const { blocks, signs } = build();
  const palette = new Map<string, number>([['minecraft:air', 0]]);
  const data: Buffer[] = [];
  for (let y = 0; y < SIZE.y; y++) {
    for (let z = 0; z < SIZE.z; z++) {
      for (let x = 0; x < SIZE.x; x++) {
        const name = blocks.get(`${x},${y},${z}`) ?? 'minecraft:air';
        if (!palette.has(name)) palette.set(name, palette.size);
        data.push(varInt(palette.get(name)!));
      }
    }
  }
  const face = (lines: string[]): NbtCompound => ({
    color: 'black',
    has_glowing_text: false,
    messages: lines.map((line) => JSON.stringify({ text: line })),
  });
  const root: NbtCompound = {
    Version: 2,
    DataVersion: 3700, // Minecraft 1.20.4, whose signs PicoLimbo converts for the others
    Width: new Short(SIZE.x),
    Height: new Short(SIZE.y),
    Length: new Short(SIZE.z),
    PaletteMax: palette.size,
    Palette: Object.fromEntries(palette),
    BlockData: Buffer.concat(data),
    BlockEntities: signs.map(({ at, lines }) => ({
      Pos: new IntArray(at),
      Id: 'minecraft:sign',
      is_waxed: true,
      front_text: face(lines),
      back_text: face(['', '', '', '']),
    })),
  };
  return gzipSync(namedNbt('Schematic', root));
}
