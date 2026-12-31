import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Context } from 'hono';

type WebStream = import('node:stream/web').ReadableStream;

/**
 * Sends a file piece by piece. Worlds and backups can be larger than the memory of a phone, so
 * they must never be loaded whole.
 */
export function streamFile(
  file: string,
  filename: string,
  contentType = 'application/octet-stream',
  onDone?: () => void
): Response {
  const { size } = fs.statSync(file);
  const stream = fs.createReadStream(file);
  if (onDone) stream.once('close', onDone);
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

/** Name of the uploaded file. Uploads carry the bare file as body and its name in a header. */
export function uploadName(c: Context): string {
  try {
    return path.basename(decodeURIComponent(c.req.header('x-file-name') ?? ''));
  } catch {
    return '';
  }
}

/** Writes the request body to `dest`, which appears only when the upload is complete. */
export async function saveUpload(c: Context, dest: string): Promise<number> {
  const { body } = c.req.raw;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const partial = `${dest}.part`;
  try {
    await pipeline(
      body ? Readable.fromWeb(body as unknown as WebStream) : Readable.from([]),
      fs.createWriteStream(partial)
    );
    const { size } = fs.statSync(partial);
    const expected = Number(c.req.header('content-length') ?? size);
    if (size !== expected) throw new Error('The upload was interrupted');
    fs.renameSync(partial, dest);
    return size;
  } finally {
    fs.rmSync(partial, { force: true });
  }
}
