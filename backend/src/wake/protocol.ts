/*
 * The first few packets of a Minecraft connection. They look the same in every version since 1.7,
 * so a stopped server can answer without knowing the rest of the protocol.
 */
const MAX_PACKET = 2048;

export class PacketReader {
  constructor(
    private data: Buffer,
    private offset = 0
  ) {}

  varInt(): number {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = this.data.readUInt8(this.offset++);
      value |= (byte & 0x7f) << shift;
      if (!(byte & 0x80)) return value;
    }
    throw new Error('Invalid number');
  }

  string(maxBytes: number): string {
    const length = this.varInt();
    if (length < 0 || length > maxBytes || this.offset + length > this.data.length) {
      throw new Error('Invalid text');
    }
    this.offset += length;
    return this.data.toString('utf-8', this.offset - length, this.offset);
  }

  uint16(): number {
    this.offset += 2;
    return this.data.readUInt16BE(this.offset - 2);
  }

  rest(): Buffer {
    return this.data.subarray(this.offset);
  }

  get position(): number {
    return this.offset;
  }
}

export function varInt(value: number): Buffer {
  const bytes: number[] = [];
  let left = value >>> 0;
  do {
    bytes.push((left & 0x7f) | (left > 0x7f ? 0x80 : 0));
    left >>>= 7;
  } while (left);
  return Buffer.from(bytes);
}

export function text(value: string): Buffer {
  const data = Buffer.from(value, 'utf-8');
  return Buffer.concat([varInt(data.length), data]);
}

export function packet(id: number, ...content: Buffer[]): Buffer {
  const body = Buffer.concat([varInt(id), ...content]);
  return Buffer.concat([varInt(body.length), body]);
}

/** Takes complete packets from the start of a stream. Throws when it is not Minecraft. */
export function splitPackets(data: Buffer): { packets: Buffer[]; rest: Buffer } {
  const packets: Buffer[] = [];
  let rest = data;
  while (rest.length > 0) {
    // The length has at most 3 bytes; wait for more data when it is cut off
    if (rest.length < 3 && rest.every((byte) => byte & 0x80)) break;
    const reader = new PacketReader(rest);
    const length = reader.varInt();
    if (length < 1 || length > MAX_PACKET) throw new Error('Invalid packet');
    if (rest.length < reader.position + length) break;
    packets.push(rest.subarray(reader.position, reader.position + length));
    rest = rest.subarray(reader.position + length);
  }
  return { packets, rest };
}
