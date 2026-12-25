// Starts the real server on a free port with an empty database, one per test file.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';

const dir = mkdtempSync(join(tmpdir(), 'easymind-'));
process.env.DATA_DIR = dir;
process.env.APP_KEY = 'ab'.repeat(32);
delete process.env.NODE_ENV;
delete process.env.PUBLIC_ORIGIN;
export const { server, createUser } = await import('../src/server.js');
export const { db, one, all, run } = await import('../src/db.js');
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
export const base = `http://127.0.0.1:${server.address().port}`;
after(() => { server.closeAllConnections(); server.close(); db.close(); rmSync(dir, { recursive: true }); });

export class Browser {
  cookie = '';
  async go(path, options = {}) {
    const res = await fetch(base + path, { redirect: 'manual', ...options, headers: { cookie: this.cookie, ...options.headers } });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, to: res.headers.get('location'), headers: res.headers, text: await res.text() };
  }
  post(path, form = {}, headers = { origin: base }) { return this.go(path, { method: 'POST', body: new URLSearchParams(form), headers }); }
}
export const PASSWORD = 'green mango river';
export async function member(username) {
  const b = new Browser();
  const res = await b.post('/join', { username, password: PASSWORD, agree: '1' });
  b.code = res.text.match(/class="code">([^<]+)</)[1];
  return b;
}
export async function staff(username, role) {
  await createUser(username, PASSWORD, role);
  const b = new Browser();
  await b.post('/login', { username, password: PASSWORD });
  return b;
}
