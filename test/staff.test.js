import test from 'node:test';
import assert from 'node:assert/strict';
import { Browser, PASSWORD, member, one, run, staff } from './helpers.js';

const nonce = () => crypto.randomUUID();

test('with no support worker, messages are refused honestly but danger still shows help', async () => {
  const b = await member('early');
  assert.match((await b.go('/chat')).text, /No support worker is available/);
  const r = await b.post('/chat', { text: 'I want to die', nonce: nonce() });
  assert.match(r.text, /Are you safe right now/);
  assert.match(r.text, /was not sent/);
  assert.equal(one('SELECT count(*) n FROM messages').n, 0);
});

test('a talk goes both ways, stays locked, and urgent ones come first', async () => {
  const helper = await staff('helper', 'supporter');
  const calm = await member('calmone');
  const sad = await member('sadone');
  await calm.post('/chat', { text: 'hello there', nonce: nonce() });
  const same = nonce();
  assert.equal((await sad.post('/chat', { text: 'I want to kill myself', nonce: same })).to, '/chat?now=1');
  await sad.post('/chat', { text: 'I want to kill myself', nonce: same });
  assert.equal(one('SELECT count(*) n FROM messages').n, 2, 'a repeated send is saved once');
  assert.ok(!Buffer.from(one('SELECT body FROM messages').body).toString('latin1').includes('hello'));
  await sad.post('/chat/contact', { phone: '0770 000 000', time: 'after 4' });

  const inbox = (await helper.go('/inbox')).text;
  assert.ok(inbox.indexOf('sadone') < inbox.indexOf('calmone'));
  const id = one("SELECT c.id FROM chats c JOIN users u ON u.id = c.user_id WHERE username = 'sadone'").id;
  const talk = (await helper.go(`/inbox/${id}`)).text;
  assert.match(talk, /May be in danger/);
  assert.match(talk, /0770 000 000/);
  const last = one('SELECT max(id) n FROM messages').n;
  await helper.post(`/inbox/${id}`, { text: 'I am here <3', nonce: nonce() });
  const update = (await sad.go(`/chat/updates?after=${last}`)).text;
  assert.match(update, /I am here &#60;3/);
  assert.doesNotMatch((await calm.go('/chat')).text, /I am here/);
  await helper.post(`/inbox/${id}/calm`);
  assert.equal(one('SELECT urgent FROM chats WHERE id = ?', id).urgent, 0);
  await helper.post(`/inbox/${id}/close`);
  assert.match((await sad.go('/chat')).text, /was closed/);
  await sad.post('/chat/delete');
  assert.equal((await helper.go(`/inbox/${id}`)).status, 404);
});

test('each role sees only its own pages', async () => {
  const m = await member('plain');
  const admin = await staff('boss', 'admin');
  const helper = await staff('helper2', 'supporter');
  const id = one('SELECT id FROM chats').id;
  for (const p of ['/admin', '/admin/lessons', '/admin/referrals', '/admin/staff']) {
    assert.match((await new Browser().go(p)).to, /login/);
    assert.equal((await m.go(p)).to, '/me');
    assert.equal((await helper.go(p)).to, '/inbox');
    assert.equal((await admin.go(p)).status, 200);
  }
  for (const p of ['/inbox', `/inbox/${id}`, `/inbox/${id}/updates`]) {
    assert.notEqual((await m.go(p)).status, 200);
    assert.notEqual((await admin.go(p)).status, 200, 'admins cannot read messages');
  }
  assert.equal((await m.post('/admin/staff', { username: 'sneaky', role: 'admin' })).to, '/me');
  assert.ok(!one("SELECT 1 FROM users WHERE username = 'sneaky'"));
});

test('admins manage lessons and referrals', async () => {
  const a = await staff('editor', 'admin');
  const pub = new Browser();
  const lesson = { title: 'Rest & prayer', topic: 'stress', summary: 'Short', body: '## Hi\n- one', sort: '5', published: '1' };
  await a.post('/admin/lessons/new', lesson);
  assert.match((await pub.go('/learn/rest-prayer')).text, /<h2>Hi<\/h2>/);
  assert.equal((await a.post('/admin/lessons/new', { ...lesson, topic: 'constructor' })).status, 400);
  const id = one("SELECT id FROM lessons WHERE slug = 'rest-prayer'").id;
  await a.post(`/admin/lessons/${id}`, { ...lesson, published: '' });
  assert.equal((await pub.go('/learn/rest-prayer')).status, 404);
  assert.equal((await a.post(`/admin/lessons/${id}/delete`)).to, '/admin/lessons?ok=deleted');

  const ref = { name: 'Test Clinic', kind: 'clinic', county: 'Lofa', phone: '0770 111 222', about: 'Care', sort: '1', published: '1', confirmed_on: '2026-01-05' };
  for (const bad of [{ website: 'javascript:alert(1)' }, { phone: 'call me' }, { county: 'Texas' }, { confirmed_on: '2999-01-01' }])
    assert.equal((await a.post('/admin/referrals/new', { ...ref, ...bad })).status, 400);
  await a.post('/admin/referrals/new', ref);
  assert.match((await pub.go('/places?county=Lofa')).text, /Test Clinic[\s\S]*Checked by our team on 5 Jan 2026/);
  assert.match((await a.go('/admin')).text, /saved referral/);
});

test('staff can be added, turned off, and members blocked', async () => {
  const a = await staff('chief', 'admin');
  const page = (await a.post('/admin/staff', { username: 'newhelper', role: 'supporter' })).text;
  const password = page.match(/class="code">([^<]+)</)[1];
  const h = new Browser();
  assert.equal((await h.post('/login', { username: 'newhelper', password })).to, '/inbox');
  await a.post(`/admin/staff/${one("SELECT id FROM users WHERE username = 'newhelper'").id}/off`);
  assert.match((await h.go('/inbox')).to, /login/);
  assert.equal((await a.post(`/admin/staff/${one("SELECT id FROM users WHERE username = 'chief'").id}/off`)).status, 404, 'cannot turn off yourself');
  const m = await member('rude');
  await a.post('/admin/block', { username: 'rude', active: '0' });
  assert.match((await m.go('/me')).to, /login/);
  assert.equal((await new Browser().post('/login', { username: 'rude', password: PASSWORD })).status, 400);
});
