import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { port, production, publicOrigin, trustProxy } from './config.js';
import { all, one, run, setSetting, setting, transaction } from './db.js';
import { Limiter, checkSecret, cleanRecoveryCode, decrypt, encrypt, hashSecret, newRecoveryCode, newToken, sha256 } from './security.js';
import { html, layout } from './html.js';
import { soundsUrgent } from './content/crisis.js';
import { TOPICS } from './content/lessons.js';
import { COUNTIES, KINDS } from './content/referrals.js';
import * as pub from './pages-public.js';
import * as priv from './pages-private.js';

const HOUR = 3600000;
const EXIT_URL = 'https://www.google.com/';
const go = (to, extra = {}) => ({ redirect: to, ...extra });

// ---- Sessions ----
const COOKIE = production ? '__Host-em' : 'em';
const cookie = (value, age) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax${production ? '; Secure' : ''}${age === undefined ? '' : `; Max-Age=${age}`}`;
const lifetime = (role, keep) => (role !== 'member' ? HOUR / 2 : keep ? 30 * 24 * HOUR : HOUR);

function startSession(user, keep) {
  const token = newToken();
  const kept = Boolean(keep) && user.role === 'member';
  run('INSERT INTO sessions VALUES (?, ?, ?, ?)', sha256(token), user.id, kept ? 1 : 0, Date.now() + lifetime(user.role, kept));
  return cookie(token, kept ? 30 * 24 * 3600 : undefined);
}
const endSession = (ctx) => { if (ctx.token) run('DELETE FROM sessions WHERE token = ?', ctx.token); return cookie('', 0); };

function readSession(req, renew) {
  const m = (req.headers.cookie ?? '').split(/; */).find((c) => c.startsWith(`${COOKIE}=`));
  if (!m) return {};
  const token = sha256(m.slice(COOKIE.length + 1));
  const row = one(`SELECT u.id, u.username, u.role, s.keep, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`, token, Date.now());
  if (!row) return {};
  const until = Date.now() + lifetime(row.role, row.keep);
  if (renew && until - row.expires_at > 60000) run('UPDATE sessions SET expires_at = ? WHERE token = ?', until, token);
  return { user: { id: row.id, username: row.username, role: row.role }, token };
}

// ---- Limits ----
// Many phones in Liberia share one network address, so the per-address limits are loose and the per-name limit is tight.
const loginByName = new Limiter(8, HOUR / 4);
const loginByIp = new Limiter(100, HOUR / 4);
const joinByIp = new Limiter(40, HOUR);
const messageByUser = new Limiter(30, HOUR / 6);
const entryByUser = new Limiter(60, HOUR);
setInterval(() => {
  [loginByName, loginByIp, joinByIp, messageByUser, entryByUser].forEach((l) => l.sweep());
  run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
}, HOUR / 2).unref();

const audit = (user, action) => run('INSERT INTO audit (actor, action, at) VALUES (?, ?, ?)', user.username, action, Date.now());
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const pick = (v, max) => (/^\d$/.test(v ?? '') && Number(v) <= max ? Number(v) : null);

const COMMON = new Set(['password', 'password1', '12345678', '123456789', '1234567890', 'qwertyui', 'iloveyou', 'liberia1', 'liberia123', 'monrovia', '11111111', '00000000', 'jesus123', 'football']);
function passwordProblem(password, username, role = 'member') {
  const min = role === 'member' ? 8 : 12;
  if (password.length < min) return `The password needs at least ${min} characters.`;
  if (password.length > 200) return 'The password is too long.';
  if (COMMON.has(password.toLowerCase()) || password.toLowerCase() === username.toLowerCase()) return 'That password is too easy to guess. Try three words together.';
  return null;
}
const nameProblem = (name) => (/^[a-z0-9_]{3,20}$/i.test(name) ? null : 'Use 3 to 20 letters or numbers for the name, with no spaces.');

// ---- Account actions ----
async function join(ctx) {
  const username = text(ctx.form.username, 50);
  const password = ctx.form.password ?? '';
  const fail = (error) => pub.join({ error, form: { username } });
  if (joinByIp.blocked(ctx.ip)) return fail('Too many new accounts from this network. Please try again in one hour.');
  const bad = nameProblem(username) ?? passwordProblem(password, username) ?? (ctx.form.agree ? null : 'Please tick the box to say you read how privacy works.');
  if (bad) return fail(bad);
  joinByIp.hit(ctx.ip);
  const made = await createUser(username, password, 'member');
  if (!made) return fail('Someone already uses that name. Try another one.');
  return { ...pub.showCode(made.code), cookie: startSession(made.user, ctx.form.keep) };
}

export async function createUser(username, password, role) {
  const code = newRecoveryCode();
  const [p, r] = await Promise.all([hashSecret(password), hashSecret(cleanRecoveryCode(code))]);
  const { changes, lastInsertRowid } = run('INSERT INTO users (username, password, recovery, role, created_at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING', username, p, r, role, Date.now());
  return changes ? { user: { id: Number(lastInsertRowid), username, role }, code } : null;
}

const homeFor = (role) => ({ member: '/me', supporter: '/inbox', admin: '/admin' })[role];

async function guardedCheck(ctx, username, secret, column) {
  const key = username.toLowerCase();
  if (loginByName.blocked(key) || loginByIp.blocked(ctx.ip)) return { error: 'Too many tries. Please wait 15 minutes and try again.' };
  // Counted before the slow check, so many requests sent at once cannot slip past the limit.
  loginByName.hit(key); loginByIp.hit(ctx.ip);
  const row = one('SELECT * FROM users WHERE username = ?', username);
  const ok = await checkSecret(secret, row?.[column]);
  if (!ok || !row.active) return {};
  loginByName.clear(key);
  return { row };
}

async function login(ctx) {
  const username = text(ctx.form.username, 50);
  const next = ctx.form.next ?? '';
  const { row, error } = await guardedCheck(ctx, username, (ctx.form.password ?? '').slice(0, 200), 'password');
  if (!row) return pub.login({ error: error ?? 'That name and password do not match.', form: { username, next } });
  const to = row.role === 'member' && ['/me', '/chat', '/account'].includes(next) ? next : homeFor(row.role);
  return go(to, { cookie: startSession(row, ctx.form.keep) });
}

async function recover(ctx) {
  const username = text(ctx.form.username, 50);
  const password = ctx.form.password ?? '';
  const fail = (error) => pub.recover({ error, form: { username } });
  const { row, error } = await guardedCheck(ctx, username, cleanRecoveryCode((ctx.form.code ?? '').slice(0, 60)), 'recovery');
  if (!row) return fail(error ?? 'That name and code do not match.');
  const bad = passwordProblem(password, username, row.role);
  if (bad) return fail(bad);
  const code = newRecoveryCode();
  const [p, r] = await Promise.all([hashSecret(password), hashSecret(cleanRecoveryCode(code))]);
  run('UPDATE users SET password = ?, recovery = ? WHERE id = ?', p, r, row.id);
  run('DELETE FROM sessions WHERE user_id = ?', row.id);
  return { ...pub.showCode(code, homeFor(row.role)), cookie: startSession(row, false) };
}

async function changePassword(ctx) {
  const { row, error } = await guardedCheck(ctx, ctx.user.username, (ctx.form.current ?? '').slice(0, 200), 'password');
  if (!row) return priv.account({ ...ctx, error: error ?? 'Your current password is not right.' });
  const bad = passwordProblem(ctx.form.password ?? '', row.username, row.role);
  if (bad) return priv.account({ ...ctx, error: bad });
  run('UPDATE users SET password = ? WHERE id = ?', await hashSecret(ctx.form.password), row.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token != ?', row.id, ctx.token);
  return go('/account?ok=password');
}

async function deleteAccount(ctx) {
  const { row, error } = await guardedCheck(ctx, ctx.user.username, (ctx.form.current ?? '').slice(0, 200), 'password');
  if (!row) return priv.account({ ...ctx, error: error ?? 'That password is not right. Nothing was deleted.' });
  run("DELETE FROM users WHERE id = ? AND role = 'member'", row.id);
  return go('/login?ok=gone', { cookie: cookie('', 0) });
}

function exportData({ user }) {
  const strip = (kind) => priv.entriesOf(user.id, kind, 100000).map(({ id, at, ...rest }) => ({ date: new Date(at).toISOString(), ...rest }));
  const chat = one('SELECT * FROM chats WHERE user_id = ?', user.id);
  const data = {
    name: user.username, checkins: strip('mood'), wellbeing: strip('who5'),
    lessons: all('SELECT l.title, p.done_at FROM progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.user_id = ?', user.id).map((l) => ({ title: l.title, date: new Date(l.done_at).toISOString() })),
    callback: chat?.contact ? decrypt(chat.contact, priv.chatContext(chat.id)) : null,
    messages: chat ? priv.messagesOf(chat.id).map((m) => ({ date: new Date(m.created_at).toISOString(), from: m.from_staff ? 'support worker' : 'you', text: m.text })) : [],
  };
  return { raw: JSON.stringify(data, null, 2), type: 'application/json', headers: { 'Content-Disposition': 'attachment; filename="my-data.json"' } };
}

// ---- Check-ins ----
const isMember = (ctx) => ctx.user?.role === 'member';
function saveEntry(user, kind, data) {
  if (entryByUser.blocked(user.id)) return;
  entryByUser.hit(user.id);
  run('INSERT INTO entries (user_id, kind, data, created_at) VALUES (?,?,?,?)', user.id, kind, encrypt(data, priv.entryContext(user.id, kind)), Date.now());
}
function checkin(ctx) {
  const mood = pick(ctx.form.mood, 5);
  if (!mood) return go('/checkin');
  const m = { mood, stress: pick(ctx.form.stress, 3), sleep: pick(ctx.form.sleep, 2), feelings: pub.FEELINGS.filter((f) => ctx.lists.getAll('feelings').includes(f)), note: text(ctx.form.note, 2000) };
  const urgent = soundsUrgent(m.note);
  if (!isMember(ctx)) return priv.guestCheckin(m, urgent);
  saveEntry(ctx.user, 'mood', m);
  return go(`/me?ok=saved${urgent ? '&now=1' : ''}`);
}
function wellbeing(ctx) {
  const answers = pub.WHO5.map((_, i) => pick(ctx.form[`q${i}`], 5));
  if (answers.includes(null)) return go('/wellbeing');
  const score = answers.reduce((a, b) => a + b, 0) * 4;
  if (isMember(ctx)) saveEntry(ctx.user, 'who5', { score, answers });
  return priv.who5Result(score, isMember(ctx));
}
function lessonDone(ctx) {
  const l = one('SELECT id FROM lessons WHERE slug = ? AND published = 1', ctx.params[0]);
  if (!l) return null;
  if (!isMember(ctx)) return priv.guestDone();
  run('INSERT INTO progress VALUES (?,?,?) ON CONFLICT DO NOTHING', ctx.user.id, l.id, Date.now());
  return go('/me?ok=done');
}

// ---- Chat ----
const wantsFragment = (ctx) => ctx.req.headers['x-fragment'] === '1';
const fragment = (messages, staffView) => ({ raw: html`${priv.bubbles(messages, staffView)}`.s, type: 'text/html; charset=utf-8' });
const cleanNonce = (v) => (/^[\w-]{8,64}$/.test(v ?? '') ? v : newToken());

function addMessage(chatId, body, nonce, staff) {
  return run('INSERT INTO messages (chat_id, staff_id, from_staff, nonce, body, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING',
    chatId, staff?.id ?? null, staff ? 1 : 0, nonce, encrypt(body, priv.chatContext(chatId)), Date.now()).changes;
}
function sendChat(ctx) {
  const body = text(ctx.form.text, 2000);
  if (!body) return go('/chat');
  // Even if we cannot take the message, someone in danger still sees the emergency steps.
  const urgent = soundsUrgent(body);
  const refuse = (error) => priv.chat({ ...ctx, query: urgent ? { now: 1 } : {}, error });
  if (!priv.supportersReady()) return refuse('Your message was not sent, because no support worker is available.');
  if (messageByUser.blocked(ctx.user.id)) return refuse('You sent many messages in a short time. Please wait 10 minutes. Your last message was not sent.');
  messageByUser.hit(ctx.user.id);
  transaction(() => {
    run('INSERT INTO chats (user_id, updated_at) VALUES (?, ?) ON CONFLICT DO NOTHING', ctx.user.id, Date.now());
    const c = one('SELECT id, status FROM chats WHERE user_id = ?', ctx.user.id);
    // While someone is still waiting, keep their first waiting time so long waits show up.
    if (addMessage(c.id, body, cleanNonce(ctx.form.nonce))) run("UPDATE chats SET updated_at = CASE WHEN status = 'waiting' AND ? > 1 THEN updated_at ELSE ? END, status = 'waiting', urgent = max(urgent, ?) WHERE id = ?",
      one('SELECT count(*) n FROM messages WHERE chat_id = ?', c.id).n, Date.now(), urgent ? 1 : 0, c.id);
  });
  return go(`/chat?${urgent ? 'now=1' : 'ok=sent'}`);
}
function saveContact(ctx) {
  const c = one('SELECT id FROM chats WHERE user_id = ?', ctx.user.id);
  if (!c) return go('/chat');
  const phone = text(ctx.form.phone, 20).replace(/[^\d+ ]/g, '');
  run('UPDATE chats SET contact = ? WHERE id = ?', phone ? encrypt({ phone, time: text(ctx.form.time, 80) }, priv.chatContext(c.id)) : null, c.id);
  return go('/chat?ok=changed');
}
const findChat = (id) => one('SELECT c.id, u.username FROM chats c JOIN users u ON u.id = c.user_id WHERE c.id = ?', id);
function reply(ctx) {
  const c = findChat(ctx.params[0]);
  if (!c) return null;
  const body = text(ctx.form.text, 2000);
  if (body && addMessage(c.id, body, cleanNonce(ctx.form.nonce), ctx.user)) {
    run("UPDATE chats SET status = 'answered', updated_at = ? WHERE id = ?", Date.now(), c.id);
    audit(ctx.user, `replied in talk ${c.id}`);
  }
  return go(`/inbox/${c.id}?ok=sent`);
}
const chatUpdate = (sql, action) => (ctx) => {
  const c = findChat(ctx.params[0]);
  if (!c) return null;
  run(sql, c.id); audit(ctx.user, `${action} talk ${c.id}`);
  return go('/inbox');
};

// ---- Admin ----
function saveLesson(ctx) {
  const f = ctx.form;
  const l = { title: text(f.title, 100), topic: f.topic, summary: text(f.summary, 200), body: text(f.body, 20000), reviewed_by: text(f.reviewed_by, 100), sort: Math.min(9999, Math.max(0, parseInt(f.sort, 10) || 0)), published: f.published ? 1 : 0 };
  if (!l.title || !l.summary || !l.body || !Object.hasOwn(TOPICS, l.topic ?? '')) return priv.adminLesson({ ...ctx, form: l, error: 'Please fill in the title, topic, summary and lesson.' });
  const values = [l.title, l.topic, l.summary, l.body, l.reviewed_by, l.sort, l.published, Date.now()];
  if (ctx.params[0] === 'new') {
    const base = l.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lesson';
    const slug = one('SELECT 1 FROM lessons WHERE slug = ?', base) ? `${base}-${randomBytes(3).toString('hex')}` : base;
    run('INSERT INTO lessons (title, topic, summary, body, reviewed_by, sort, published, updated_at, slug) VALUES (?,?,?,?,?,?,?,?,?)', ...values, slug);
  } else if (!run('UPDATE lessons SET title=?, topic=?, summary=?, body=?, reviewed_by=?, sort=?, published=?, updated_at=? WHERE id=?', ...values, ctx.params[0]).changes) return null;
  audit(ctx.user, `saved lesson "${l.title}"${l.published ? '' : ' (draft)'}`);
  return go('/admin/lessons?ok=changed');
}
function saveReferral(ctx) {
  const f = ctx.form;
  const r = { name: text(f.name, 120), kind: f.kind, county: f.county, phone: text(f.phone, 30), whatsapp: text(f.whatsapp, 30), website: text(f.website, 300), address: text(f.address, 200), hours: text(f.hours, 200), about: text(f.about, 600), source: text(f.source, 600), confirmed_on: text(f.confirmed_on, 10), sort: Math.min(9999, Math.max(0, parseInt(f.sort, 10) || 0)), published: f.published ? 1 : 0 };
  const number = /^[+\d][\d ()-]{1,29}$/;
  const error = !r.name || !r.about || !Object.hasOwn(KINDS, r.kind ?? '') || !COUNTIES.includes(r.county) ? 'Please fill in the name, kind, county and what they do.'
    : (r.phone && !number.test(r.phone)) || (r.whatsapp && !number.test(r.whatsapp)) ? 'Phone numbers can only have digits, spaces and +. Put one number in each box.'
      : r.website && !(/^https?:\/\//i.test(r.website) && URL.canParse(r.website)) ? 'The website must start with https://'
        : r.confirmed_on && !(/^\d{4}-\d\d-\d\d$/.test(r.confirmed_on) && Date.parse(r.confirmed_on) <= Date.now()) ? 'The check date must be today or earlier.' : null;
  if (error) return priv.adminReferral({ ...ctx, form: r, error });
  const cols = Object.keys(r);
  if (ctx.params[0] === 'new') run(`INSERT INTO referrals (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...Object.values(r));
  else if (!run(`UPDATE referrals SET ${cols.map((c) => `${c}=?`).join(',')} WHERE id=?`, ...Object.values(r), ctx.params[0]).changes) return null;
  audit(ctx.user, `saved referral "${r.name}"${r.published ? '' : ' (draft)'}`);
  return go('/admin/referrals?ok=changed');
}
const remove = (table, label, back) => (ctx) => {
  const row = one(`SELECT * FROM ${table} WHERE id = ?`, ctx.params[0]);
  if (!row) return null;
  run(`DELETE FROM ${table} WHERE id = ?`, row.id);
  audit(ctx.user, `deleted ${label} "${row.title ?? row.name}"`);
  return go(`${back}?ok=deleted`);
};
async function addStaff(ctx) {
  const username = text(ctx.form.username, 50);
  const role = ctx.form.role === 'admin' ? 'admin' : 'supporter';
  const bad = nameProblem(username);
  if (bad) return priv.adminStaff({ ...ctx, error: bad });
  const password = newRecoveryCode();
  const made = await createUser(username, password, role);
  if (!made) return priv.adminStaff({ ...ctx, error: 'That name is already used. Try another one.' });
  audit(ctx.user, `added ${role} ${username}`);
  return priv.staffCreated(username, password, made.code);
}
function setActive(row, active, ctx) {
  run('UPDATE users SET active = ? WHERE id = ?', active, row.id);
  if (!active) run('DELETE FROM sessions WHERE user_id = ?', row.id);
  audit(ctx.user, `${active ? 'turned on' : 'turned off'} account ${row.username}`);
  return go('/admin/staff?ok=changed');
}

// ---- Routes: method, pattern, who, handler ----
const ANY = null;
const routes = [
  ['GET', '/', ANY, pub.home], ['GET', '/learn', ANY, pub.learn], ['GET', '/learn/:s', ANY, pub.lesson], ['GET', '/calm', ANY, pub.calm],
  ['GET', '/help', ANY, pub.help], ['GET', '/places', ANY, pub.places], ['GET', '/talk', ANY, pub.talk], ['GET', '/privacy', ANY, pub.privacy],
  ['GET', '/checkin', ANY, pub.checkin], ['POST', '/checkin', ANY, checkin], ['GET', '/wellbeing', ANY, pub.wellbeing], ['POST', '/wellbeing', ANY, wellbeing],
  ['POST', '/learn/:s/done', ANY, lessonDone],
  ['GET', '/join', ANY, (c) => (c.user ? go(homeFor(c.user.role)) : pub.join())], ['POST', '/join', ANY, join],
  ['GET', '/login', ANY, (c) => (c.user ? go(homeFor(c.user.role)) : pub.login(c))], ['POST', '/login', ANY, login],
  ['GET', '/recover', ANY, () => pub.recover()], ['POST', '/recover', ANY, recover],
  ['POST', '/logout', ANY, (c) => go('/login?ok=out', { cookie: endSession(c) })],
  ['GET', '/leave', ANY, (c) => go(EXIT_URL, { cookie: endSession(c) })], ['POST', '/leave', ANY, (c) => ({ status: 204, raw: '', type: 'text/plain', cookie: endSession(c) })],
  ['GET', '/offline.json', ANY, () => ({ public: true, type: 'application/json', raw: JSON.stringify(['/', '/learn', '/calm', '/help', '/places', '/talk', '/privacy', '/checkin', '/wellbeing', ...all('SELECT slug FROM lessons WHERE published = 1 ORDER BY sort').map((l) => `/learn/${l.slug}`)]) })],
  ['GET', '/healthz', ANY, () => ({ raw: one('SELECT 1 ok').ok ? 'ok' : '', type: 'text/plain' })],

  ['GET', '/me', 'member', priv.space],
  ['POST', '/entries/:n/delete', 'member', (c) => { run('DELETE FROM entries WHERE id = ? AND user_id = ?', c.params[0], c.user.id); return go('/me?ok=removed'); }],
  ['GET', '/chat', 'member', priv.chat], ['POST', '/chat', 'member', sendChat], ['POST', '/chat/contact', 'member', saveContact],
  ['POST', '/chat/delete', 'member', (c) => { run('DELETE FROM chats WHERE user_id = ?', c.user.id); return go('/chat?ok=deleted'); }],
  ['GET', '/chat/updates', 'member', (c) => { const chat = one('SELECT id FROM chats WHERE user_id = ?', c.user.id); return fragment(chat ? priv.messagesOf(chat.id, Number(c.query.after) || 0) : [], false); }],
  ['GET', '/account', 'any', priv.account], ['POST', '/account/password', 'any', changePassword],
  ['GET', '/account/export', 'member', exportData], ['POST', '/account/delete', 'member', deleteAccount],

  ['GET', '/inbox', 'supporter', priv.inbox],
  ['GET', '/inbox/:n', 'supporter', (c) => { const page = priv.inboxChat(c); if (page) audit(c.user, `opened talk ${c.params[0]}`); return page; }],
  ['POST', '/inbox/:n', 'supporter', reply],
  ['GET', '/inbox/:n/updates', 'supporter', (c) => fragment(priv.messagesOf(Number(c.params[0]), Number(c.query.after) || 0), true)],
  ['POST', '/inbox/:n/close', 'supporter', chatUpdate("UPDATE chats SET status = 'closed', urgent = 0 WHERE id = ?", 'closed')],
  ['POST', '/inbox/:n/calm', 'supporter', chatUpdate('UPDATE chats SET urgent = 0 WHERE id = ?', 'removed urgent mark from')],

  ['GET', '/admin', 'admin', priv.admin],
  ['POST', '/admin/settings', 'admin', (c) => { setSetting('reply_time', text(c.form.reply_time, 200) || setting('reply_time')); setSetting('notice', text(c.form.notice, 300)); audit(c.user, 'changed the words people see'); return go('/admin?ok=changed'); }],
  ['GET', '/admin/lessons', 'admin', priv.adminLessons], ['GET', '/admin/lessons/:s', 'admin', priv.adminLesson], ['POST', '/admin/lessons/:s', 'admin', saveLesson],
  ['POST', '/admin/lessons/:n/delete', 'admin', remove('lessons', 'lesson', '/admin/lessons')],
  ['GET', '/admin/referrals', 'admin', priv.adminReferrals], ['GET', '/admin/referrals/:s', 'admin', priv.adminReferral], ['POST', '/admin/referrals/:s', 'admin', saveReferral],
  ['POST', '/admin/referrals/:n/delete', 'admin', remove('referrals', 'referral', '/admin/referrals')],
  ['GET', '/admin/staff', 'admin', priv.adminStaff], ['POST', '/admin/staff', 'admin', addStaff],
  ...['on', 'off'].map((s) => ['POST', `/admin/staff/:n/${s}`, 'admin', (c) => {
    const row = one("SELECT * FROM users WHERE id = ? AND role != 'member'", c.params[0]);
    return row && row.id !== c.user.id ? setActive(row, s === 'on' ? 1 : 0, c) : null;
  }]),
  ['POST', '/admin/block', 'admin', (c) => {
    const row = one("SELECT * FROM users WHERE username = ? AND role = 'member'", text(c.form.username, 50));
    return row ? setActive(row, c.form.active === '1' ? 1 : 0, c) : priv.adminStaff({ ...c, error: 'No member has that name.' });
  }],
].map(([method, path, who, fn]) => ({ method, who, fn, re: new RegExp(`^${path.replace(/:s/g, '([a-z0-9-]{1,120})').replace(/:n/g, '(\\d{1,12})')}$`) }));

// ---- HTTP ----
const files = Object.fromEntries([
  ['/app.css', 'app.css', 'text/css; charset=utf-8'], ['/app.js', 'app.js', 'text/javascript; charset=utf-8'], ['/sw.js', 'sw.js', 'text/javascript; charset=utf-8'],
  ['/manifest.webmanifest', 'manifest.webmanifest', 'application/manifest+json'], ['/icon.svg', 'icon.svg', 'image/svg+xml'],
  ['/icon-192.png', 'icon-192.png', 'image/png'], ['/icon-512.png', 'icon-512.png', 'image/png'],
].map(([url, name, type]) => [url, { public: true, type, raw: readFileSync(new URL(`../public/${name}`, import.meta.url)) }]));

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin',
  ...(production ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};

/** Blocks form posts that come from other websites. Every browser sends Origin or Referer on a form post. */
function sameSite(req) {
  const from = req.headers.origin && req.headers.origin !== 'null' ? req.headers.origin : req.headers.referer;
  if (!from || !URL.canParse(from)) return false;
  return new URL(from).origin === (publicOrigin ?? `http://${req.headers.host}`);
}

async function readForm(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 100000) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

const message = (status, title, words) => ({ status, title, body: html`<h1>${title}</h1><p>${words}</p><p><a href="/">Go to the home page</a> · <a href="/help">Help now</a></p>` });

async function handle(req, url) {
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  if (method === 'GET' && Object.hasOwn(files, url.pathname)) return files[url.pathname];
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : '/';
  const matches = routes.filter((r) => r.re.test(path));
  const route = matches.find((r) => r.method === method);
  if (!route) return matches.length ? message(405, 'That did not work', 'Please go back and try again.') : message(404, 'Page not found', 'This page may have moved.');
  if (method === 'POST' && !sameSite(req)) return message(403, 'That did not work', 'For your safety we stopped this. Please open the app again and try once more.');

  const automatic = path.endsWith('/updates') || url.searchParams.has('auto');
  const ctx = { req, params: path.match(route.re).slice(1), query: Object.fromEntries(url.searchParams), ...readSession(req, !automatic) };
  ctx.ip = (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  if (method === 'POST') { ctx.lists = await readForm(req); ctx.form = Object.fromEntries(ctx.lists); }

  const allowed = !route.who || (ctx.user && (route.who === 'any' || route.who === ctx.user.role));
  let res;
  if (allowed) res = (await route.fn(ctx)) ?? message(404, 'Page not found', 'This page may have moved.');
  else if (ctx.user) res = go(homeFor(ctx.user.role));
  else if (automatic || wantsFragment(ctx)) res = { status: 401, raw: '', type: 'text/plain' };
  else res = go(`/login?next=${encodeURIComponent(path)}`);
  if (route.who && ctx.user && ctx.user.role !== 'member') res.staff = ctx.user.role;
  return res;
}

const squeezed = new Map(); // compressed copies of public responses, by ETag
function compress(req, body, type, tag) {
  if (body.length < 500 || type === 'image/png') return [body];
  const accepts = req.headers['accept-encoding'] ?? '';
  const kind = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
  if (!kind) return [body];
  const key = tag && kind + tag;
  let out = key && squeezed.get(key);
  if (!out) {
    out = kind === 'br' ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: tag ? 9 : 5 } }) : gzipSync(body);
    if (key) { if (squeezed.size > 300) squeezed.clear(); squeezed.set(key, out); }
  }
  return [out, kind];
}

export const server = createServer({ requestTimeout: 120000 }, async (req, res) => {
  const started = Date.now();
  let r;
  let path = '/';
  try {
    const url = new URL(req.url, 'http://x');
    path = url.pathname;
    r = await handle(req, url);
  } catch (e) {
    // Never log form data or addresses: they can hold private words.
    if (!e.status) console.error(new Date().toISOString(), req.method, path.replace(/\d+/g, 'N'), e.stack);
    r = message(e.status ?? 500, 'Something went wrong', e.status === 413 ? 'That was too long to send.' : 'It is our fault, not yours. Please try again in a few minutes.');
  }
  const head = { ...HEADERS };
  if (r.cookie) head['Set-Cookie'] = r.cookie;
  if (r.redirect) {
    res.writeHead(303, { ...head, Location: r.redirect, 'Cache-Control': 'no-store' }).end();
    return;
  }
  const type = r.type ?? 'text/html; charset=utf-8';
  let body = Buffer.from(r.raw ?? layout({ ...r, path }));
  Object.assign(head, r.headers, { 'Content-Type': type, 'Cache-Control': r.public ? 'public, no-cache' : 'no-store', Vary: 'Accept-Encoding' });
  let tag;
  if (r.public) {
    tag = `W/"${createHash('sha1').update(body).digest('base64url')}"`;
    head.ETag = tag;
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head).end(); return; }
  }
  const [out, encoding] = compress(req, body, type, tag);
  if (encoding) head['Content-Encoding'] = encoding;
  if (r.status !== 204) head['Content-Length'] = out.length;
  res.writeHead(r.status ?? 200, head).end(req.method === 'HEAD' ? undefined : out);
  if (Date.now() - started > 3000) console.warn('slow', path.replace(/\d+/g, 'N'), Date.now() - started, 'ms');
});

if (process.argv[1] === new URL(import.meta.url).pathname) {
  server.listen(port, () => console.log(`Easy Mind is running at http://localhost:${port}`));
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
