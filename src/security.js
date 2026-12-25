import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { appKey } from './config.js';

const scryptAsync = promisify(scrypt);
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashSecret(secret) {
  const salt = randomBytes(16);
  const key = await scryptAsync(secret.normalize('NFKC'), salt, 32, COST);
  return `${salt.toString('base64')}:${key.toString('base64')}`;
}

const DUMMY = `${Buffer.alloc(16).toString('base64')}:${Buffer.alloc(32).toString('base64')}`;

/** Always does the slow work, even with no stored hash, so timing does not reveal which usernames exist. */
export async function checkSecret(secret, stored) {
  const [salt, key] = (stored ?? DUMMY).split(':').map((p) => Buffer.from(p, 'base64'));
  const got = await scryptAsync(secret.normalize('NFKC'), salt, 32, COST);
  return timingSafeEqual(got, key) && Boolean(stored);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// No 0/O, 1/I/L: people copy this by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newRecoveryCode() {
  const chars = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return chars.match(/.{4}/g).join('-');
}
export const cleanRecoveryCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** `context` ties the ciphertext to its owner, so a row cannot be moved to another person's account. */
export function encrypt(value, context) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', appKey, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function decrypt(blob, context) {
  const b = Buffer.from(blob);
  const d = createDecipheriv('aes-256-gcm', appKey, b.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(context)).setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}

/** In-memory counter. Resets on restart, which is fine for slowing down guessing on a single server. */
export class Limiter {
  constructor(max, windowMs) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); }
  blocked(key) {
    const h = this.hits.get(key);
    if (h && h.until < Date.now()) { this.hits.delete(key); return false; }
    return Boolean(h && h.n >= this.max);
  }
  hit(key) {
    const h = this.hits.get(key);
    if (h && h.until >= Date.now()) h.n++;
    else this.hits.set(key, { n: 1, until: Date.now() + this.windowMs });
  }
  clear(key) { this.hits.delete(key); }
  sweep() { for (const [k, h] of this.hits) if (h.until < Date.now()) this.hits.delete(k); }
}
