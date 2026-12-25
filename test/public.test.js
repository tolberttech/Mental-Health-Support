import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { Browser, base, member, run } from './helpers.js';
import { format } from '../src/html.js';
import { soundsUrgent } from '../src/content/crisis.js';

const guest = new Browser();
const pages = JSON.parse((await guest.go('/offline.json')).text);

test('every public page opens, stays small, and is the same for everyone', async () => {
  const m = await member('reader');
  for (const p of pages) {
    const a = await guest.go(p);
    assert.equal(a.status, 200, p);
    assert.match(a.headers.get('cache-control'), /public/);
    assert.ok(gzipSync(a.text).length < 7000, `${p} is too big for slow internet`);
    assert.equal(a.text, (await m.go(p)).text, `${p} must not hold personal data, because phones save it`);
    assert.match(a.text, /href="\/help"/);
  }
});

test('links on public pages work', async () => {
  const links = new Set();
  for (const p of pages) for (const [, h] of (await guest.go(p)).text.matchAll(/(?:href|src)="(\/[^"#]*)/g)) links.add(h);
  for (const h of links) assert.ok((await guest.go(h)).status < 400, h);
});

test('unchanged pages cost almost no data', async () => {
  const first = await guest.go('/learn');
  const again = await guest.go('/learn', { headers: { 'if-none-match': first.headers.get('etag') } });
  assert.equal(again.status, 304);
});

test('unchecked numbers are labelled, drafts are hidden', async () => {
  const { text } = await guest.go('/places');
  assert.match(text, /tel:911/);
  assert.match(text, /Not yet checked/);
  assert.doesNotMatch(text, /6534308|880 444 158/);
  assert.match((await guest.go('/places?county=Lofa')).text, /no listing inside Lofa/);
  assert.equal((await guest.go('/places?county=%3Cscript%3E')).status, 200);
});

test('a guest can check in without anything being saved', async () => {
  const r = await guest.post('/checkin', { mood: '1', note: 'I want to die' });
  assert.match(r.text, /Are you safe right now/);
  assert.match(r.text, /did not save/);
  assert.match((await guest.post('/wellbeing', { q0: 1, q1: 1, q2: 1, q3: 1, q4: 1 })).text, /20 out of 100/);
  assert.match((await guest.post('/wellbeing', { q0: 5, q1: 5, q2: 5, q3: 5, q4: 5 })).text, /100 out of 100/);
});

test('lesson text cannot carry code into the page', () => {
  const out = format('## <img src=x onerror=1>\n- **a** <script>\n1. one\n! "box"').s;
  assert.doesNotMatch(out, /<img|<script/);
  assert.match(out, /<ul><li><strong>a<\/strong>/);
  assert.match(out, /<ol><li>one<\/li><\/ol>/);
});

test('danger words are found, everyday words are not', () => {
  for (const t of ['I want to die', 'i wanna kill myself', 'thinking of suicide', 'I tired with life', "I don’t want to live", 'I will end it all', 'better off without me', 'he raped me', 'I drank the rat poison', 'I want to end my life', 'I am going to hurt myself', 'I wish I was dead'])
    assert.ok(soundsUrgent(t), t);
  for (const t of ['I am tired today', 'my father died last year', 'school is stress', 'I live in Paynesville', 'I want to sleep', 'this work is hard', 'I dyed my hair'])
    assert.ok(!soundsUrgent(t), t);
});

test('security headers and errors', async () => {
  const r = await guest.go('/');
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await guest.go('/nothing')).status, 404);
  assert.equal((await guest.go('/learn/nothing')).status, 404);
  assert.equal((await guest.go('/../.env')).status, 404);
  assert.equal((await guest.post('/checkin', { mood: '1', note: 'x'.repeat(120000) })).status, 413);
  assert.equal((await fetch(`${base}/leave`, { redirect: 'manual' })).headers.get('location'), 'https://www.google.com/');
});

test('hidden lessons disappear', async () => {
  run("UPDATE lessons SET published = 0 WHERE slug = 'cut-down'");
  assert.equal((await guest.go('/learn/cut-down')).status, 404);
});
