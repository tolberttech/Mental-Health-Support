import test from 'node:test';
import assert from 'node:assert/strict';
import { Browser, PASSWORD, all, member, one, run } from './helpers.js';

test('joining needs a good name, password and agreement', async () => {
  const b = new Browser();
  for (const f of [{ username: 'a b', password: PASSWORD, agree: 1 }, { username: 'okname', password: 'short', agree: 1 }, { username: 'okname', password: 'password', agree: 1 }, { username: 'okname', password: PASSWORD }])
    assert.equal((await b.post('/join', f)).status, 400);
  await member('taken');
  assert.match((await b.post('/join', { username: 'TAKEN', password: PASSWORD, agree: 1 })).text, /already uses/);
});

test('passwords, codes and session tokens are not stored in plain form', async () => {
  const b = await member('hashed');
  const row = one("SELECT * FROM users WHERE username = 'hashed'");
  assert.ok(!JSON.stringify(row).includes(PASSWORD) && !JSON.stringify(row).includes(b.code));
  assert.ok(!all('SELECT token FROM sessions').some((s) => b.cookie.includes(s.token)));
});

test('posts from other websites are refused', async () => {
  const b = await member('csrf');
  for (const h of [{}, { origin: 'https://evil.example' }, { origin: 'null' }, { referer: 'https://evil.example/x' }])
    assert.equal((await b.post('/checkin', { mood: '3' }, h)).status, 403);
  assert.equal(one('SELECT count(*) n FROM entries').n, 0);
});

test('check-ins are saved locked, shown, exported and deleted', async () => {
  const b = await member('moody');
  assert.equal((await b.post('/checkin', { mood: '2', stress: '3', note: 'secret <b>words</b>' })).to, '/me?ok=saved');
  const row = one('SELECT * FROM entries ORDER BY id DESC');
  assert.ok(!Buffer.from(row.data).toString('latin1').includes('secret'));
  const page = await b.go('/me');
  assert.match(page.text, /secret &#60;b&#62;words/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(JSON.parse((await b.go('/account/export')).text).checkins[0].note, 'secret <b>words</b>');
  const other = await member('nosy');
  await other.post(`/entries/${row.id}/delete`);
  assert.ok(one('SELECT 1 FROM entries WHERE id = ?', row.id), 'another member cannot delete it');
  await b.post(`/entries/${row.id}/delete`);
  assert.ok(!one('SELECT 1 FROM entries WHERE id = ?', row.id));
});

test('several low check-ins bring a gentle suggestion, and a mood picture needs two days', async () => {
  const b = await member('lowdays');
  for (const mood of ['1', '2', '2']) await b.post('/checkin', { mood });
  assert.match((await b.go('/me')).text, /It has been heavy lately/);
  assert.doesNotMatch((await b.go('/me')).text, /<svg class="chart"/);
  run('UPDATE entries SET created_at = created_at - 172800000 WHERE id = (SELECT max(id) FROM entries)');
  assert.match((await b.go('/me')).text, /<svg class="chart"/);
});

test('recovery code lets someone back in once, and logs out other phones', async () => {
  const b = await member('forgot');
  const n = new Browser();
  assert.equal((await n.post('/recover', { username: 'forgot', code: 'AAAA-BBBB-CCCC-DDDD', password: 'new long words' })).status, 400);
  assert.match((await n.post('/recover', { username: 'forgot', code: b.code.toLowerCase().replaceAll('-', ' '), password: 'new long words' })).text, /class="code"/);
  assert.match((await b.go('/me')).to, /login/);
  assert.equal((await n.go('/me')).status, 200);
  assert.equal((await new Browser().post('/recover', { username: 'forgot', code: b.code, password: 'other long words' })).status, 400);
});

test('guessing is stopped, even many at once', async () => {
  await member('target');
  const b = new Browser();
  const tries = await Promise.all(Array.from({ length: 14 }, () => b.post('/login', { username: 'target', password: 'wrong' })));
  assert.ok(tries.filter((t) => /Too many/.test(t.text)).length >= 6);
  assert.match((await b.post('/login', { username: 'target', password: PASSWORD })).text, /Too many/);
});

test('login only goes to known pages, and leaving ends the session', async () => {
  await member('jumper');
  const b = new Browser();
  assert.equal((await b.post('/login', { username: 'jumper', password: PASSWORD, next: '//evil.example' })).to, '/me');
  const old = b.cookie;
  await b.go('/leave');
  b.cookie = old;
  assert.match((await b.go('/me')).to, /login/);
});

test('sessions run out', async () => {
  const b = await member('expired');
  run('UPDATE sessions SET expires_at = ?', Date.now() - 1);
  assert.match((await b.go('/me')).to, /login/);
});

test('deleting an account removes everything', async () => {
  const b = await member('leaver');
  const { id } = one("SELECT id FROM users WHERE username = 'leaver'");
  await b.post('/checkin', { mood: '4' });
  await b.post('/learn/breathe-slowly/done');
  assert.equal((await b.post('/account/delete', { current: 'wrong' })).status, 400);
  assert.equal((await b.post('/account/delete', { current: PASSWORD })).to, '/login?ok=gone');
  for (const t of ['entries', 'progress', 'sessions', 'chats']) assert.equal(one(`SELECT count(*) n FROM ${t} WHERE user_id = ?`, id).n, 0, t);
  assert.ok(!one('SELECT 1 FROM users WHERE id = ?', id));
});
