import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const env = process.env;
export const production = env.NODE_ENV === 'production';
export const port = Number(env.PORT ?? 3000);
export const dataDir = resolve(env.DATA_DIR ?? './data');
export const trustProxy = env.TRUST_PROXY === '1';
export const publicOrigin = env.PUBLIC_ORIGIN?.replace(/\/$/, '') || null;
export const appName = 'Easy Mind';

mkdirSync(dataDir, { recursive: true, mode: 0o700 });

function loadKey() {
  if (env.APP_KEY) {
    if (!/^[0-9a-f]{64}$/i.test(env.APP_KEY)) throw new Error('APP_KEY must be 64 hex characters (openssl rand -hex 32)');
    return Buffer.from(env.APP_KEY, 'hex');
  }
  if (production) throw new Error('APP_KEY is required in production. Make one with: openssl rand -hex 32');
  const file = join(dataDir, 'dev.key');
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  return Buffer.from(readFileSync(file, 'utf8').trim(), 'hex');
}
export const appKey = loadKey();
if (production && !publicOrigin) throw new Error('PUBLIC_ORIGIN is required in production, e.g. https://example.org');
