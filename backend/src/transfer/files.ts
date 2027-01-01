import fs from 'node:fs';
import path from 'node:path';
import { resolveInside } from '../safePath.js';
import { TAG_BYTES, seal, unseal } from './crypto.js';

/*
 * A server folder as a stream of encrypted frames: [length][type + content]. Not tar, because
 * the iOS app cannot run other programs, and a phone may not have room for a packed copy.
 * Every frame is verified before it is used, and the numbering reveals missing or moved ones.
 */
const FILE = 0;
const DATA = 1;
const END = 2;
const CHUNK = 256 * 1024;
const MAX_FRAME = CHUNK + 1 + TAG_BYTES;

export interface FileItem {
  path: string;
  size: number;
  mtime: number;
}

/** Regular files only: links could lead out of the folder, and empty folders are not needed. */
export function listFiles(root: string, sub = ''): FileItem[] {
  const items: FileItem[] = [];
  for (const entry of fs.readdirSync(path.join(root, sub), { withFileTypes: true })) {
    const rel = sub ? `${sub}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      items.push(...listFiles(root, rel));
    } else if (entry.isFile() && entry.name !== 'session.lock') {
      const stat = fs.statSync(path.join(root, rel));
      items.push({ path: rel, size: stat.size, mtime: stat.mtimeMs });
    }
  }
  return items;
}

export async function* packFiles(
  root: string,
  items: FileItem[],
  key: Buffer,
  onBytes: (count: number) => void
): AsyncGenerator<Buffer> {
  let counter = 0;
  const frame = (type: number, content: Buffer) => {
    const sealed = seal(key, counter++, Buffer.concat([Buffer.from([type]), content]));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(sealed.length);
    return Buffer.concat([length, sealed]);
  };
  for (const item of items) {
    yield frame(FILE, Buffer.from(JSON.stringify(item)));
    let left = item.size;
    if (left > 0) {
      const stream = fs.createReadStream(path.join(root, item.path), { highWaterMark: CHUNK });
      for await (const chunk of stream) {
        left -= chunk.length;
        onBytes(chunk.length);
        yield frame(DATA, chunk as Buffer);
      }
    }
    if (left !== 0) throw new Error(`${item.path} changed while it was being sent`);
  }
  yield frame(END, Buffer.alloc(0));
}

async function* readFrames(source: AsyncIterable<Uint8Array>, key: Buffer): AsyncGenerator<Buffer> {
  let counter = 0;
  let pending: Buffer[] = [];
  let size = 0;
  let need = 4;
  let inFrame = false;
  for await (const chunk of source) {
    pending.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    size += chunk.byteLength;
    if (size < need) continue;
    let data = Buffer.concat(pending);
    while (data.length >= need) {
      const part = data.subarray(0, need);
      data = data.subarray(need);
      if (inFrame) {
        yield unseal(key, counter++, part);
        need = 4;
      } else {
        need = part.readUInt32BE(0);
        if (need <= TAG_BYTES || need > MAX_FRAME) throw new Error('The transfer is damaged');
      }
      inFrame = !inFrame;
    }
    pending = [data];
    size = data.length;
  }
}

/** Writes the received files into `root`, an empty folder. Throws unless all of them arrived. */
export async function unpackFiles(
  source: AsyncIterable<Uint8Array>,
  root: string,
  key: Buffer,
  maxBytes: number,
  onBytes: (count: number) => void
): Promise<void> {
  let file: fs.promises.FileHandle | null = null;
  let current: FileItem | null = null;
  let left = 0;
  let total = 0;
  const finishFile = async () => {
    if (!file || !current) return;
    if (left !== 0) throw new Error(`${current.path} did not arrive complete`);
    if (Number.isFinite(current.mtime)) await file.utimes(new Date(), new Date(current.mtime));
    await file.close();
    file = null;
  };
  try {
    for await (const frame of readFrames(source, key)) {
      const content = frame.subarray(1);
      if (frame[0] === DATA && file) {
        left -= content.length;
        total += content.length;
        if (left < 0 || total > maxBytes) throw new Error('The transfer is larger than announced');
        for (let done = 0; done < content.length; ) {
          const { bytesWritten } = await (file as fs.promises.FileHandle).write(content, done);
          done += bytesWritten;
        }
        onBytes(content.length);
      } else if (frame[0] === FILE) {
        await finishFile();
        current = JSON.parse(content.toString('utf-8')) as FileItem;
        left = current.size;
        const target = resolveInside(root, current.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        file = await fs.promises.open(target, 'wx');
      } else if (frame[0] === END) {
        await finishFile();
        return;
      } else {
        throw new Error('The transfer is damaged');
      }
    }
    throw new Error('The connection was lost before everything arrived');
  } finally {
    await (file as fs.promises.FileHandle | null)?.close().catch(() => {});
  }
}
