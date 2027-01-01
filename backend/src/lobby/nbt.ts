/** Just enough of Minecraft's NBT format to write a map and chat messages. */
export class Short {
  constructor(readonly value: number) {}
}
export class IntArray {
  constructor(readonly values: number[]) {}
}
export type Nbt = string | number | boolean | Buffer | Short | IntArray | Nbt[] | NbtCompound;
export interface NbtCompound {
  [key: string]: Nbt;
}

const int = (value: number) => {
  const data = Buffer.alloc(4);
  data.writeInt32BE(value);
  return data;
};

const short = (value: number) => {
  const data = Buffer.alloc(2);
  data.writeInt16BE(value);
  return data;
};

const text = (value: string) => {
  const data = Buffer.from(value, 'utf-8');
  return Buffer.concat([short(data.length), data]);
};

/** Type number and content. Numbers are written as integers. */
function encode(value: Nbt): [number, Buffer] {
  if (typeof value === 'boolean') return [1, Buffer.from([value ? 1 : 0])];
  if (value instanceof Short) return [2, short(value.value)];
  if (typeof value === 'number') return [3, int(value)];
  if (Buffer.isBuffer(value)) return [7, Buffer.concat([int(value.length), value])];
  if (typeof value === 'string') return [8, text(value)];
  if (Array.isArray(value)) {
    const items = value.map(encode);
    const type = items[0]?.[0] ?? 0;
    return [9, Buffer.concat([Buffer.from([type]), int(items.length), ...items.map((i) => i[1])])];
  }
  if (value instanceof IntArray) {
    return [11, Buffer.concat([int(value.values.length), ...value.values.map(int)])];
  }
  const fields = Object.entries(value).map(([key, item]) => {
    const [type, data] = encode(item);
    return Buffer.concat([Buffer.from([type]), text(key), data]);
  });
  return [10, Buffer.concat([...fields, Buffer.from([0])])];
}

/** The form used in packets: the root has no name. */
export function networkNbt(value: Nbt): Buffer {
  const [type, data] = encode(value);
  return Buffer.concat([Buffer.from([type]), data]);
}

export function namedNbt(name: string, value: NbtCompound): Buffer {
  return Buffer.concat([Buffer.from([10]), text(name), encode(value)[1]]);
}
