import crypto from 'node:crypto';
import { promisify } from 'node:util';

/*
 * The network between the devices is not trusted: anybody on the Wi-Fi could read along. Both
 * sides agree on a fresh key (ECDH) and prove with the secret from the code that nobody stands
 * between them. The slow scrypt makes guessing the short secret hopeless while the code is valid.
 */
const scrypt = promisify(crypto.scrypt) as (
  secret: Buffer,
  salt: string,
  length: number
) => Promise<Buffer>;

export const TAG_BYTES = 16;

export function stretchSecret(secret: Buffer): Promise<Buffer> {
  return scrypt(secret, 'mcsoa-transfer-v1', 32);
}

export function newKeyPair(): crypto.ECDH {
  const pair = crypto.createECDH('prime256v1');
  pair.generateKeys();
  return pair;
}

export function sessionKey(pair: crypto.ECDH, peer: string, stretched: Buffer): Buffer {
  return subKey(Buffer.concat([pair.computeSecret(Buffer.from(peer, 'hex')), stretched]), 'session');
}

export function subKey(key: Buffer, purpose: string): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', key, Buffer.alloc(0), purpose, 32));
}

export function prove(key: Buffer, ...what: string[]): string {
  return crypto.createHmac('sha256', key).update(what.join('|')).digest('hex');
}

export function isProof(given: unknown, key: Buffer, ...what: string[]): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(prove(key, ...what));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Each number may be used once per key. */
function nonce(counter: number): Buffer {
  const iv = Buffer.alloc(12);
  iv.writeUIntBE(counter, 6, 6);
  return iv;
}

export function seal(key: Buffer, counter: number, plain: Buffer): Buffer {
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce(counter));
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

export function unseal(key: Buffer, counter: number, sealed: Buffer): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce(counter), {
    authTagLength: TAG_BYTES,
  });
  decipher.setAuthTag(sealed.subarray(-TAG_BYTES));
  return Buffer.concat([decipher.update(sealed.subarray(0, -TAG_BYTES)), decipher.final()]);
}
