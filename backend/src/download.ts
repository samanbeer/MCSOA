import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const USER_AGENT = 'MCSOA (https://github.com/samanbeer/MCSOA)';

export interface Checksum {
  algorithm: 'sha1' | 'sha256' | 'sha512' | 'md5';
  value: string;
}

export interface DownloadOptions {
  headers?: Record<string, string>;
  /** Published by the source. The file is discarded when it does not match. */
  checksum?: Checksum | null;
  sizeHint?: number;
  onProgress?: (downloadedBytes: number, totalBytes: number) => void;
}

/** Picks the strongest checksum from a source that publishes several. */
export function pickChecksum(
  hashes: Partial<Record<Checksum['algorithm'], string>> | null | undefined
): Checksum | null {
  for (const algorithm of ['sha512', 'sha256', 'sha1', 'md5'] as const) {
    const value = hashes?.[algorithm];
    if (value) return { algorithm, value };
  }
  return null;
}

/** Downloads to `dest`, which is only created or replaced once the file is whole and verified. */
export async function downloadFile(
  url: string,
  dest: string,
  { headers, checksum, sizeHint, onProgress }: DownloadOptions = {}
): Promise<void> {
  const name = path.basename(dest);
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': USER_AGENT, ...headers },
  });
  if (!res.ok || !res.body) {
    throw new Error(`Download of ${name} failed (HTTP ${res.status})`);
  }

  const total = Number(res.headers.get('content-length') ?? '0') || sizeHint || 0;
  const hash = checksum ? crypto.createHash(checksum.algorithm) : null;
  let downloaded = 0;
  const inspect = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      downloaded += chunk.length;
      hash?.update(chunk);
      onProgress?.(downloaded, total);
      done(null, chunk);
    },
  });

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const partial = `${dest}.part`;
  try {
    await pipeline(
      Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream),
      inspect,
      fs.createWriteStream(partial)
    );
    if (hash && checksum && hash.digest('hex') !== checksum.value.trim().toLowerCase()) {
      throw new Error(`${name} does not match the checksum published by its source`);
    }
    fs.renameSync(partial, dest);
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

/** Progress text such as "Downloading Paper 1.21 (3.1 / 48.0 MB)..." within a percent range. */
export function reportBytes(
  label: string,
  from: number,
  to: number,
  onProgress?: (percent: number, message: string) => void
): (downloaded: number, total: number) => void {
  let last = -1;
  return (downloaded, total) => {
    if (total <= 0) return;
    const pct = Math.min(to, from + Math.round((downloaded / total) * (to - from)));
    if (pct === last) return; // Every report is sent to all open dashboards
    last = pct;
    const mb = (n: number) => (n / 1048576).toFixed(1);
    onProgress?.(pct, `Downloading ${label} (${mb(downloaded)} / ${mb(total)} MB)...`);
  };
}
