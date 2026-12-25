import { appName } from './config.js';
import { all } from './db.js';

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(s);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (v) => (v === null || v === undefined || v === false || v === true ? ''
  : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : esc(v));
/** Template tag. Everything placed inside ${} is escaped unless it is itself html`...`. */
export const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + put(vals[i - 1]) + p));

const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
/** Small, safe formatter for lessons: headings, lists, bold, important box. No raw HTML gets through. */
export function format(text) {
  const out = [];
  let list = null;
  let para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join(' ')}</p>`);
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
    para = []; list = null;
  };
  for (const line of text.replace(/\r/g, '').split('\n').map((l) => l.trim())) {
    const item = line.match(/^(?:(-)|\d+\.)\s+(.*)$/);
    if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (para.length || (list && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      list.items.push(item[2]);
    } else if (!line) flush();
    else if (line.startsWith('## ')) { flush(); out.push(`<h2>${inline(line.slice(3))}</h2>`); }
    else if (line.startsWith('! ')) { flush(); out.push(`<p class="important">${inline(line.slice(2))}</p>`); }
    else { if (list) flush(); para.push(line); }
  }
  flush();
  return raw(out.join('\n'));
}

export const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const when = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

export const MOODS = { 1: 'Very bad', 2: 'Bad', 3: 'So-so', 4: 'Good', 5: 'Very good' };
const MOUTHS = { 1: 'M12 29q8-9 16 0', 2: 'M13 28q7-5 14 0', 3: 'M13 27h14', 4: 'M13 25q7 6 14 0', 5: 'M11 23q9 13 18 0z' };
export const face = (n) => raw(`<svg class="face" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><path d="M14 15v2M26 15v2${MOUTHS[n]}"/></svg>`);

const NAV = [['/', 'Home'], ['/learn', 'Learn'], ['/checkin', 'Check in'], ['/talk', 'Talk'], ['/me', 'My space']];
const STAFF_NAV = { supporter: [['/inbox', 'Messages'], ['/account', 'Account']],
  admin: [['/admin', 'Overview'], ['/admin/lessons', 'Lessons'], ['/admin/referrals', 'Referrals'], ['/admin/staff', 'Staff'], ['/account', 'Account']] };

export function layout({ title, path, body, staff }) {
  const nav = staff ? STAFF_NAV[staff] : NAV;
  const current = nav.filter(([href]) => path === href || (href !== '/' && path.startsWith(`${href}/`))).at(-1)?.[0];
  return html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title} · ${appName}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#2b3f8c">
<link rel="stylesheet" href="/app.css">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<script src="/app.js" defer></script>
</head>
<body${staff ? raw(' class="staff"') : ''}>
<a class="skip" href="#main">Skip to main content</a>
<header>
<div class="bar"><a class="brand" href="${staff ? nav[0][0] : '/'}">${appName}</a>
${staff ? html`<form method="post" action="/logout"><button class="quiet">Log out</button></form>`
    : html`<span class="bar-links"><a class="helpnow" href="/help">Help now</a><a class="leave" href="/leave" rel="noreferrer">Leave fast</a></span>`}</div>
<div class="cloth" aria-hidden="true"></div>
<nav aria-label="Main">${nav.map(([href, label]) => html`<a href="${href}"${href === current ? raw(' aria-current="page"') : ''}>${label}</a>`)}</nav>
</header>
<p class="offline" hidden>You are offline. Pages you see may be old. Saved pages still work.</p>
<main id="main">
${body}
</main>
${staff ? '' : html`<footer><p>This app gives general information. It does not replace a doctor or counselor.</p>
<p><a href="/privacy">Your privacy</a> · <a href="/places">Find care</a> · <a href="/calm">Calm down now</a></p></footer>`}
</body>
</html>`.s;
}

const digits = (s) => s.replace(/[^\d+]/g, '');
export const callButton = (r) => r.phone && html`<a class="button call" href="tel:${digits(r.phone)}">Call ${r.phone}</a>`;
export const checkedLabel = (r) => (r.confirmed_on
  ? html`<span class="ok">Checked by our team on ${day(Date.parse(r.confirmed_on))} ${r.confirmed_on.slice(0, 4)}</span>`
  : html`<span class="unsure">Not yet checked by our team. It may not work.</span>`);

export const emergencyContacts = () => all("SELECT * FROM referrals WHERE published = 1 AND kind = 'emergency' ORDER BY sort, id");
export const emergencyCalls = () => html`<ul class="calls">${emergencyContacts().map((r) => html`<li>
<strong>${r.name}</strong> ${callButton(r)}<p class="small">${r.about} ${checkedLabel(r)}</p></li>`)}</ul>`;

/** Shown right after someone writes something that sounds dangerous. */
export const urgentBox = () => html`<section class="urgent" role="alert">
<h2>Are you safe right now?</h2>
<p>What you wrote sounds very heavy. You matter, and you do not have to face this alone. Messages here are not read right away, so please reach a person now.</p>
<ol><li>Go to someone near you, or call them. Say: "I need you to stay with me."</li>
<li>Move away from anything you could use to hurt yourself.</li>
<li>If you are in danger, call or go to the nearest hospital.</li></ol>
${emergencyCalls()}
<p><a href="/help">See all emergency steps</a></p></section>`;

const NOTES = {
  saved: 'Saved. Thank you for checking in.', done: 'Lesson marked as done.', changed: 'Your changes are saved.',
  password: 'Your password is changed. Other phones are logged out.', deleted: 'Deleted.', gone: 'Your account and everything in it are deleted.',
  out: 'You are logged out.', sent: 'Your message is sent.', removed: 'Entry deleted.',
};
export const note = (key) => Object.hasOwn(NOTES, key ?? '') && html`<p class="note" role="status">${NOTES[key]}</p>`;
export const problem = (text) => text && html`<p class="problem" role="alert">${text}</p>`;
export const field = (label, name, { type = 'text', value = '', hint, attrs = '' } = {}) => html`<div class="field">
<label for="f-${name}">${label}</label>${hint && html`<p class="hint" id="h-${name}">${hint}</p>`}
<input id="f-${name}" name="${name}" type="${type}" value="${value}"${hint ? html` aria-describedby="h-${name}"` : ''} ${raw(attrs)}></div>`;
export const area = (label, name, { value = '', hint, rows = 4, attrs = '' } = {}) => html`<div class="field">
<label for="f-${name}">${label}</label>${hint && html`<p class="hint" id="h-${name}">${hint}</p>`}
<textarea id="f-${name}" name="${name}" rows="${rows}"${hint ? html` aria-describedby="h-${name}"` : ''} ${raw(attrs)}>
${value}</textarea></div>`;
export const select = (label, name, options, value = '') => html`<div class="field"><label for="f-${name}">${label}</label>
<select id="f-${name}" name="${name}">${options.map(([v, l]) => html`<option value="${v}"${v === value ? raw(' selected') : ''}>${l}</option>`)}</select></div>`;
