import crypto from 'node:crypto';

/**
 * The code in the QR: where the sending device is and a secret that only the two devices know.
 * Short enough to type, because a computer usually has no camera to scan with.
 */
export interface TransferCode {
  host: string;
  port: number;
  secret: Buffer;
}

// Without I, L, O and U, which are easy to confuse
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SECRET_BYTES = 5;
const CODE_BYTES = 4 + 2 + SECRET_BYTES + 1; // address, port, secret, checksum
const CODE_CHARS = Math.ceil((CODE_BYTES * 8) / 5);

const checksum = (data: Buffer) => crypto.createHash('sha256').update(data).digest()[0];

export function newSecret(): Buffer {
  return crypto.randomBytes(SECRET_BYTES);
}

export function encodeCode({ host, port, secret }: TransferCode): string {
  const body = Buffer.from([...host.split('.').map(Number), port >> 8, port & 255, ...secret]);
  let bits = BigInt(`0x${Buffer.concat([body, Buffer.from([checksum(body)])]).toString('hex')}`);
  let text = '';
  for (let i = 0; i < CODE_CHARS; i++) {
    text = ALPHABET[Number(bits & 31n)] + text;
    bits >>= 5n;
  }
  return text.match(/.{5}/g)!.join('-');
}

/** Accepts the code however it was typed, or the whole link from the QR. */
export function decodeCode(input: string): TransferCode {
  const text = input
    .slice(input.lastIndexOf('#') + 1)
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  const invalid = new Error('This code is not right. Check it and try again.');
  if (text.length !== CODE_CHARS) throw invalid;
  let bits = 0n;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw invalid;
    bits = (bits << 5n) | BigInt(value);
  }
  if (bits >> BigInt(CODE_BYTES * 8)) throw invalid;
  const data = Buffer.from(bits.toString(16).padStart(CODE_BYTES * 2, '0'), 'hex');
  const body = data.subarray(0, -1);
  if (checksum(body) !== data[CODE_BYTES - 1]) throw invalid;
  const host = [...body.subarray(0, 4)].join('.');
  if (!isLocalNetworkIp(host)) throw invalid;
  return { host, port: body.readUInt16BE(4), secret: Buffer.from(body.subarray(6)) };
}

/** Servers only ever move between devices on the same network, never over the internet. */
export function isLocalNetworkIp(ip: string): boolean {
  return /^(?:10|127|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.[\d.]+$/.test(
    ip
  );
}
