import { randomUUID } from 'node:crypto';
import { all, one, setting } from './db.js';
import { decrypt } from './security.js';
import { COUNTIES, KINDS } from './content/referrals.js';
import { TOPICS } from './content/lessons.js';
import { SLEEP, STRESS } from './pages-public.js';
import { MOODS, area, day, face, field, format, html, note, problem, raw, select, urgentBox, when } from './html.js';

const DAY = 86400000;
export const entryContext = (userId, kind) => `entry:${userId}:${kind}`;
export const chatContext = (chatId) => `chat:${chatId}`;

export function entriesOf(userId, kind, limit = 1000) {
  return all('SELECT * FROM entries WHERE user_id = ? AND kind = ? ORDER BY created_at DESC, id DESC LIMIT ?', userId, kind, limit)
    .map((r) => ({ id: r.id, at: r.created_at, ...decrypt(r.data, entryContext(userId, kind)) }));
}

/** Low most of the time lately: at least 3 check-ins in 14 days that average "Bad" or worse. */
export function lowLately(moods, now = Date.now()) {
  const recent = moods.filter((m) => now - m.at < 14 * DAY).slice(0, 5);
  return recent.length >= 3 && recent.reduce((s, m) => s + m.mood, 0) / recent.length <= 2;
}

function chart(moods) {
  const DAYS = 14;
  const today = Math.floor(Date.now() / DAY);
  const byDay = new Map();
  for (const m of moods) {
    const x = Math.floor(m.at / DAY) - (today - DAYS + 1);
    if (x >= 0) byDay.set(x, [...(byDay.get(x) ?? []), m.mood]);
  }
  if (byDay.size < 2) return html`<p>Check in on two different days and you will see a picture of your mood here.</p>`;
  const px = (x) => 58 + x * 19;
  const py = (v) => 14 + (5 - v) * 24;
  const pts = [...byDay].sort((a, b) => a[0] - b[0]).map(([x, v]) => ({ x, v: v.reduce((a, b) => a + b) / v.length }));
  return html`<figure><figcaption>Your mood, last 14 days</figcaption>
<svg class="chart" viewBox="0 0 320 136" role="img" aria-label="Mood over the last 14 days. The same information is in the list below.">
${[1, 2, 3, 4, 5].map((n) => html`<line class="grid" x1="54" x2="312" y1="${py(n)}" y2="${py(n)}"/><text x="0" y="${py(n) + 4}">${MOODS[n]}</text>`)}
<polyline points="${pts.map((p) => `${px(p.x)},${py(p.v)}`).join(' ')}"/>
${pts.map((p) => html`<circle cx="${px(p.x)}" cy="${py(p.v)}" r="4.5"><title>${day((today - DAYS + 1 + p.x) * DAY)}: ${MOODS[Math.round(p.v)]}</title></circle>`)}
<text x="54" y="132">${day((today - DAYS + 1) * DAY)}</text><text x="312" y="132" text-anchor="end">Today</text></svg></figure>`;
}

const describe = (m) => [MOODS[m.mood], m.stress !== null && `Stress: ${STRESS[m.stress].toLowerCase()}`, m.sleep !== null && `Sleep: ${SLEEP[m.sleep].toLowerCase()}`, ...m.feelings].filter(Boolean).join(' · ');

export const adviceFor = (m) => {
  if (m.feelings.includes('Afraid') || m.feelings.includes('Worried')) return ['/learn/ground-yourself', 'Try the 5-4-3-2-1 exercise to settle worry and fear.'];
  if (m.stress >= 2) return ['/calm', 'There is plenty stress on you. Take two minutes to breathe.'];
  if (m.mood <= 2) return ['/learn/small-steps', 'It is a hard day. One very small step can help.'];
  if (m.sleep === 0) return ['/learn/sleep-better', 'Bad sleep makes everything harder. Here is how to rest better.'];
  return null;
};
const adviceLine = (a) => a && html`<p class="note"><a href="${a[0]}">${a[1]}</a></p>`;

export const space = ({ user, query }) => {
  const moods = entriesOf(user.id, 'mood', 200);
  const who5 = entriesOf(user.id, 'who5', 5);
  const done = all('SELECT l.slug, l.title FROM progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.user_id = ? AND l.published = 1 ORDER BY p.done_at DESC', user.id);
  const total = one('SELECT count(*) n FROM lessons WHERE published = 1').n;
  const chat = one('SELECT status FROM chats WHERE user_id = ?', user.id);
  return { title: 'My space', body: html`${query.now && urgentBox()}${note(query.ok)}
<h1>Hello, ${user.username}</h1>
${query.ok === 'saved' && !query.now && moods[0] && adviceLine(adviceFor(moods[0]))}
${lowLately(moods) && html`<section class="choice"><h2>It has been heavy lately</h2><p>Many of your last check-ins were low. This is a good time to tell someone. Getting help early makes it easier to feel better.</p><p class="actions"><a class="button" href="/talk">Talk to someone</a> <a class="button plain" href="/places">Find care</a></p></section>`}
<p class="actions"><a class="button" href="/checkin">Check in now</a> <a class="button plain" href="/chat">${chat?.status === 'answered' ? 'Read your messages' : 'Messages'}</a></p>
<h2>Your mood</h2>${chart(moods)}
${moods.length > 0 && html`<h3>Your check-ins</h3><ul class="entries">${moods.slice(0, query.all ? 200 : 7).map((m) => html`<li>${face(m.mood)}<div><strong>${day(m.at)}</strong><p>${describe(m)}</p>${m.note && html`<p class="words">${m.note}</p>`}
<form method="post" action="/entries/${m.id}/delete"><button class="quiet" aria-label="Delete check-in from ${day(m.at)}">Delete</button></form></div></li>`)}</ul>
${moods.length > 7 && !query.all && html`<p><a href="/me?all=1">Show older check-ins</a></p>`}`}
<h2>Well-being check</h2>${who5.length ? html`<ul class="plain-list">${who5.map((w) => html`<li><strong>${day(w.at)}:</strong> ${w.score} out of 100</li>`)}</ul>` : html`<p>Five questions about your last two weeks.</p>`}
<p><a href="/wellbeing">Take the check</a></p>
<h2>Lessons finished: ${done.length} of ${total}</h2>
${done.length > 0 && html`<ul class="plain-list">${done.map((l) => html`<li><a href="/learn/${l.slug}">${l.title}</a></li>`)}</ul>`}
<p><a href="/learn">Go to lessons</a></p><p><a href="/account">Account and privacy</a></p>` };
};

export const guestCheckin = (m, urgent) => ({ title: 'Thank you', body: html`${urgent && urgentBox()}<h1>Thank you for checking in</h1>
<p>You said: ${describe(m)}.</p>${!urgent && adviceLine(adviceFor(m))}
<p>Noticing how you feel is a good first step. We did not save this, because you are not logged in.</p>
<p class="actions"><a class="button" href="/join">Make a free account to save</a> <a class="button plain" href="/talk">Talk to someone</a></p>` });

export const who5Result = (score, saved) => ({ title: 'Your result', body: html`<h1>Your score: ${score} out of 100</h1>
${score <= 28 ? html`<p class="lead">Your last two weeks sound very hard. Please talk to a health worker soon. With support, this can get better.</p>`
    : score <= 50 ? html`<p class="lead">Your well-being is low right now. It is a good idea to talk to someone you trust or a health worker.</p>`
      : html`<p class="lead">You are doing fairly well. Keep doing the things that help you.</p>`}
<p>This is a guide, not a diagnosis. ${saved ? 'We saved your score in your space.' : 'We did not save it, because you are not logged in.'}</p>
<p class="actions"><a class="button" href="${score <= 50 ? '/talk' : '/learn'}">${score <= 50 ? 'Talk to someone' : 'Go to lessons'}</a></p>
<p>If you are thinking about hurting yourself, <a href="/help">open Help now</a>, whatever your score is.</p>` });

export const guestDone = () => ({ title: 'Well done', body: html`<h1>Well done</h1><p>You finished the lesson. To keep a list of lessons you finish, make a free account.</p>
<p class="actions"><a class="button" href="/learn">More lessons</a> <a class="button plain" href="/join">Make an account</a></p>` });

// Chat
export const supportersReady = () => one("SELECT count(*) n FROM users WHERE role = 'supporter' AND active = 1").n > 0;
export const messagesOf = (chatId, after = 0) => all('SELECT * FROM messages WHERE chat_id = ? AND id > ? ORDER BY id', chatId, after)
  .map((m) => ({ ...m, text: decrypt(m.body, chatContext(chatId)) }));
export const bubbles = (messages, staffView) => messages.map((m) => html`<li data-id="${m.id}" class="${Boolean(m.from_staff) === staffView ? 'mine' : 'theirs'}">
<span class="who">${m.from_staff ? (staffView ? 'Support team' : 'Support worker') : (staffView ? 'Member' : 'You')} · ${when(m.created_at)}</span><p class="words">${m.text}</p></li>`);
const composer = (action, label) => html`<form method="post" action="${action}" data-chat>
<input type="hidden" name="nonce" value="${randomUUID()}">${area(label, 'text', { rows: 3, attrs: 'required maxlength="2000"' })}
<p class="problem" hidden role="alert">Not sent. Your words are still here. Check your internet and try again.</p><button>Send</button></form>`;

export const chat = ({ user, query, error }) => {
  const c = one('SELECT * FROM chats WHERE user_id = ?', user.id);
  const messages = c ? messagesOf(c.id) : [];
  const contact = c?.contact ? decrypt(c.contact, chatContext(c.id)) : null;
  const ready = supportersReady();
  return { title: 'Messages', status: error ? 400 : 200, body: html`${query.now && urgentBox()}${note(query.ok)}<h1>Your messages</h1>${problem(error)}
<p>Only you and our support workers can read this. ${setting('reply_time')} <strong>In danger now? <a href="/help">Open Help now</a>.</strong></p>
<ol class="chat" data-poll="/chat/updates">${bubbles(messages, false)}</ol>
${c?.status === 'closed' && html`<p class="note">This talk was closed. Write again any time to open it.</p>`}
${ready ? composer('/chat', messages.length ? 'Write a message' : 'What would you like to talk about?')
    : html`<p class="note">No support worker is available in the app right now. Please <a href="/places">find a helpline or clinic</a>, or <a href="/talk">reach someone you trust</a>.</p>`}
${c && html`<details${contact ? raw(' open') : ''}><summary>Ask for a phone call</summary><form method="post" action="/chat/contact">
<p>Give a number only if it is safe for us to call. Leave it empty to remove it.</p>
${field('Phone number', 'phone', { type: 'tel', value: contact?.phone ?? '', attrs: 'maxlength="20" autocomplete="off"' })}
${field('Safe time to call', 'time', { value: contact?.time ?? '', hint: 'For example: weekdays after 4 pm', attrs: 'maxlength="80"' })}
<button>Save</button></form></details>
<details><summary>Delete this talk</summary><p>This removes every message for you and for our support workers.</p><form method="post" action="/chat/delete"><button class="danger">Delete all messages</button></form></details>`}` };
};

export const inbox = () => {
  const rows = all(`SELECT c.*, u.username FROM chats c JOIN users u ON u.id = c.user_id
    ORDER BY c.status = 'closed', c.status = 'waiting' AND c.urgent DESC, c.status = 'answered', c.updated_at LIMIT 200`);
  const group = (title, list, empty) => html`<h2>${title} (${list.length})</h2>${list.length ? html`<ul class="rows">${list.map((c) => html`<li><a href="/inbox/${c.id}"><strong>${c.urgent ? html`<span class="tag">Urgent</span> ` : ''}${c.username}</strong><span>Last message ${when(c.updated_at)}${c.contact ? ' · wants a call' : ''}</span></a></li>`)}</ul>` : html`<p>${empty}</p>`}`;
  return { title: 'Messages', body: html`<div data-refresh="60"><h1>Messages</h1>
${group('Waiting for a reply', rows.filter((r) => r.status === 'waiting'), 'Nobody is waiting.')}
${group('Answered', rows.filter((r) => r.status === 'answered'), 'None yet.')}
${group('Closed', rows.filter((r) => r.status === 'closed'), 'None yet.')}</div>` };
};

export const inboxChat = ({ params, query }) => {
  const c = one('SELECT c.*, u.username FROM chats c JOIN users u ON u.id = c.user_id WHERE c.id = ?', params[0]);
  if (!c) return null;
  const contact = c.contact && decrypt(c.contact, chatContext(c.id));
  return { title: c.username, body: html`<p class="crumb"><a href="/inbox">All messages</a></p>${note(query.ok)}<h1>${c.username}</h1>
${c.urgent ? html`<section class="urgent"><h2>May be in danger</h2><p>Something this person wrote sounded like danger. Read it first. Ask clearly about suicide or harm, find out if someone is with them, and guide them to emergency care.</p>
<form method="post" action="/inbox/${c.id}/calm"><button>I checked. Remove urgent mark</button></form></section>` : ''}
${contact && html`<p class="note">Asked for a call: <a href="tel:${contact.phone}">${contact.phone}</a>${contact.time && `. Safe time: ${contact.time}`}. Do not say what the call is about until you know who answered.</p>`}
<ol class="chat" data-poll="/inbox/${c.id}/updates">${bubbles(messagesOf(c.id), true)}</ol>${composer(`/inbox/${c.id}`, 'Reply')}
${c.status !== 'closed' && html`<form method="post" action="/inbox/${c.id}/close"><button class="plain">Close this talk</button></form>`}` };
};

export const account = ({ user, query, error }) => ({ title: 'Account and privacy', status: error ? 400 : 200, body: html`${note(query.ok)}<h1>Account and privacy</h1>${problem(error)}
<p>You are logged in as <strong>${user.username}</strong>.</p>
<h2>Change password</h2><form method="post" action="/account/password">
${field('Current password', 'current', { type: 'password', attrs: 'required maxlength="200" autocomplete="current-password"' })}
${field('New password', 'password', { type: 'password', hint: user.role === 'member' ? 'At least 8 characters.' : 'At least 12 characters.', attrs: 'required maxlength="200" autocomplete="new-password"' })}<button>Change password</button></form>
${user.role === 'member' && html`<h2>Download everything</h2><p>One file with your check-ins, scores, lessons and messages. Anyone who opens the file can read it, so keep it safe.</p><p><a class="button plain" href="/account/export" download>Download my data</a></p>
<h2>Log out</h2><form method="post" action="/logout"><button class="plain">Log out</button></form>
<h2>Delete my account</h2><p>This removes your check-ins, scores and messages. It cannot be undone.</p><form method="post" action="/account/delete">
<div class="field"><label for="del-pw">Your password</label><input id="del-pw" name="current" type="password" required maxlength="200" autocomplete="current-password"></div><button class="danger">Delete my account</button></form>`}` });

// Admin
export const admin = ({ query }) => {
  const n = (sql, ...a) => one(sql, ...a).n;
  const waiting = one("SELECT count(*) n, min(updated_at) oldest, coalesce(sum(urgent), 0) urgent FROM chats WHERE status = 'waiting'");
  const unchecked = n("SELECT count(*) n FROM referrals WHERE published = 1 AND confirmed_on = ''");
  const stale = n("SELECT count(*) n FROM referrals WHERE published = 1 AND confirmed_on != '' AND confirmed_on < date('now', '-180 days')");
  const unreviewed = n("SELECT count(*) n FROM lessons WHERE published = 1 AND reviewed_by = ''");
  const todo = [
    !supportersReady() && html`<li>No support worker is set up, so people cannot send messages. <a href="/admin/staff">Add one</a></li>`,
    unchecked > 0 && html`<li>${unchecked} public referrals have never been checked by phone or visit. <a href="/admin/referrals">Check them</a></li>`,
    stale > 0 && html`<li>${stale} public referrals were last checked over 6 months ago. <a href="/admin/referrals">Check again</a></li>`,
    unreviewed > 0 && html`<li>${unreviewed} public lessons have no named clinical reviewer. <a href="/admin/lessons">Open lessons</a></li>`,
  ].filter(Boolean);
  return { title: 'Overview', body: html`${note(query.ok)}<h1>Overview</h1>
${todo.length > 0 && html`<section class="choice"><h2>To do</h2><ul>${todo}</ul></section>`}
<dl class="stats"><div><dt>People waiting for a reply</dt><dd>${waiting.n}</dd></div><div><dt>Of those, urgent</dt><dd>${waiting.urgent}</dd></div>
<div><dt>Longest wait</dt><dd>${waiting.oldest ? `${Math.floor((Date.now() - waiting.oldest) / 3600000)} h` : 'None'}</dd></div>
<div><dt>Member accounts</dt><dd>${n("SELECT count(*) n FROM users WHERE role = 'member'")}</dd></div>
<div><dt>Check-ins, last 7 days</dt><dd>${n("SELECT count(*) n FROM entries WHERE kind = 'mood' AND created_at > ?", Date.now() - 7 * DAY)}</dd></div>
<div><dt>Lessons finished, last 7 days</dt><dd>${n('SELECT count(*) n FROM progress WHERE done_at > ?', Date.now() - 7 * DAY)}</dd></div></dl>
<p class="small">These are counts only. Admins cannot open check-ins or messages.</p>
<h2>Words people see</h2><form method="post" action="/admin/settings">
${field('Reply time promise', 'reply_time', { value: setting('reply_time'), hint: 'Shown wherever people write messages. Only promise what your team can do.', attrs: 'required maxlength="200"' })}
${field('Notice on the home page', 'notice', { value: setting('notice'), hint: 'Leave empty for none.', attrs: 'maxlength="300"' })}<button>Save</button></form>
<h2>Recent staff actions</h2><ul class="plain-list">${all('SELECT * FROM audit ORDER BY id DESC LIMIT 30').map((a) => html`<li><strong>${when(a.at)}</strong> ${a.actor}: ${a.action}</li>`)}</ul>` };
};

const publishBox = (on) => html`<label class="tick"><input type="checkbox" name="published" value="1"${on ? raw(' checked') : ''}><span>Show to the public</span></label>`;
const deleteBox = (action, what) => html`<details><summary>Delete this ${what}</summary><p>This cannot be undone. To hide it instead, untick "Show to the public".</p><form method="post" action="${action}"><button class="danger">Delete ${what}</button></form></details>`;

export const adminLessons = ({ query }) => ({ title: 'Lessons', body: html`${note(query.ok)}<h1>Lessons</h1><p><a class="button" href="/admin/lessons/new">Add a lesson</a></p>
${Object.entries(TOPICS).map(([id, t]) => html`<h2>${t.name}</h2><ul class="rows">${all('SELECT * FROM lessons WHERE topic = ? ORDER BY sort, id', id).map((l) => html`<li><a href="/admin/lessons/${l.id}"><strong>${l.title}</strong><span>${l.published ? 'Public' : 'Draft'} · ${l.reviewed_by ? `Checked by ${l.reviewed_by}` : 'No clinical reviewer yet'}</span></a></li>`)}</ul>`)}` });

export const adminLesson = ({ params, error, form }) => {
  const saved = params[0] === 'new' ? { topic: 'stress', published: 0, sort: 100 } : one('SELECT * FROM lessons WHERE id = ?', params[0]);
  if (!saved) return null;
  const l = { ...saved, ...form };
  return { title: 'Edit lesson', status: error ? 400 : 200, body: html`<p class="crumb"><a href="/admin/lessons">All lessons</a></p><h1>${saved.id ? 'Edit lesson' : 'Add a lesson'}</h1>${problem(error)}
<form method="post" action="/admin/lessons/${params[0]}">${field('Title', 'title', { value: l.title ?? '', attrs: 'required maxlength="100"' })}
${select('Topic', 'topic', Object.entries(TOPICS).map(([id, t]) => [id, t.name]), l.topic)}
${field('One-line summary', 'summary', { value: l.summary ?? '', attrs: 'required maxlength="200"' })}
${area('Lesson', 'body', { value: l.body ?? '', rows: 20, hint: 'Start a line with "## " for a heading, "- " for a list, "1. " for steps, "! " for an important box. Use **two stars** for bold.', attrs: 'required maxlength="20000"' })}
${field('Checked by', 'reviewed_by', { value: l.reviewed_by ?? '', hint: 'Name and title of the clinician who read this version. People will see it. Clear it if you change health advice.', attrs: 'maxlength="100"' })}
${field('Order', 'sort', { type: 'number', value: l.sort, hint: 'Small numbers come first.', attrs: 'required min="0" max="9999"' })}${publishBox(l.published)}<button>Save lesson</button></form>
${saved.id && html`<h2>How it looks now</h2><div class="preview">${format(saved.body)}</div>${deleteBox(`/admin/lessons/${saved.id}/delete`, 'lesson')}`}` };
};

export const adminReferrals = ({ query }) => {
  const rows = all('SELECT * FROM referrals ORDER BY sort, id');
  const group = (title, list) => html`<h2>${title} (${list.length})</h2><ul class="rows">${list.map((r) => html`<li><a href="/admin/referrals/${r.id}"><strong>${r.name}</strong><span>${KINDS[r.kind]} · ${r.county} · ${r.phone || 'no phone'} · ${r.confirmed_on ? `checked ${r.confirmed_on}` : 'not checked'}</span></a></li>`)}</ul>`;
  return { title: 'Referrals', body: html`${note(query.ok)}<h1>Referrals</h1><p>Call or visit each place before you make it public. A dead number can cost a life.</p><p><a class="button" href="/admin/referrals/new">Add a referral</a></p>
${group('Public', rows.filter((r) => r.published))}${group('Drafts', rows.filter((r) => !r.published))}` };
};

export const adminReferral = ({ params, error, form }) => {
  const saved = params[0] === 'new' ? { kind: 'clinic', county: 'Montserrado', published: 0, sort: 100 } : one('SELECT * FROM referrals WHERE id = ?', params[0]);
  if (!saved) return null;
  const r = { ...saved, ...form };
  const f = (label, name, attrs = 'maxlength="200"', hint) => field(label, name, { value: r[name] ?? '', attrs, hint });
  return { title: 'Edit referral', status: error ? 400 : 200, body: html`<p class="crumb"><a href="/admin/referrals">All referrals</a></p><h1>${saved.id ? 'Edit referral' : 'Add a referral'}</h1>${problem(error)}
<form method="post" action="/admin/referrals/${params[0]}">${f('Name', 'name', 'required maxlength="120"')}
${select('Kind', 'kind', Object.entries(KINDS), r.kind)}${select('County', 'county', COUNTIES.map((c) => [c, c]), r.county)}
${f('Phone', 'phone', 'maxlength="30"')}${f('WhatsApp number', 'whatsapp', 'maxlength="30"', 'With country code, like +231 ...')}${f('Website', 'website', 'maxlength="300"', 'Starts with https://')}
${f('Address', 'address')}${f('Open hours', 'hours')}${area('What they do', 'about', { value: r.about ?? '', attrs: 'required maxlength="600"' })}
${field('Date someone called or visited to check', 'confirmed_on', { type: 'date', value: r.confirmed_on ?? '', hint: 'Leave empty if nobody has. The public will see "Not yet checked".' })}
${area('Where this came from', 'source', { value: r.source ?? '', rows: 3, hint: 'Staff only.', attrs: 'maxlength="600"' })}
${field('Order', 'sort', { type: 'number', value: r.sort, hint: 'Small numbers come first.', attrs: 'required min="0" max="9999"' })}${publishBox(r.published)}<button>Save referral</button></form>
${saved.id && deleteBox(`/admin/referrals/${saved.id}/delete`, 'referral')}` };
};

export const adminStaff = ({ user, query, error }) => ({ title: 'Staff', status: error ? 400 : 200, body: html`${note(query.ok)}<h1>Staff</h1>${problem(error)}
<ul class="entries">${all("SELECT * FROM users WHERE role != 'member' ORDER BY active DESC, username").map((u) => html`<li><div><strong>${u.username}</strong><p>${u.role === 'admin' ? 'Admin' : 'Support worker'} · ${u.active ? 'Active' : 'Turned off'}</p>
${u.id !== user.id && html`<form method="post" action="/admin/staff/${u.id}/${u.active ? 'off' : 'on'}"><button class="quiet">${u.active ? 'Turn off access' : 'Turn on access'}</button></form>`}</div></li>`)}</ul>
<h2>Add staff</h2><p>Support workers read and answer private messages. Only add people who are trained and have agreed to keep them secret.</p>
<form method="post" action="/admin/staff">${field('Login name', 'username', { attrs: 'required minlength="3" maxlength="20" autocapitalize="none" autocomplete="off"' })}
${select('Job', 'role', [['supporter', 'Support worker: messages only'], ['admin', 'Admin: lessons, referrals and staff']])}<button>Add staff</button></form>
<h2>Block a member</h2><p>For abuse. It logs them out and stops them logging in. Nothing is deleted.</p>
<form method="post" action="/admin/block">${field('Their made-up name', 'username', { attrs: 'required maxlength="20" autocapitalize="none" autocomplete="off"' })}
${select('Action', 'active', [['0', 'Block'], ['1', 'Unblock']])}<button>Save</button></form>` });

export const staffCreated = (username, password, code) => ({ title: 'Staff added', body: html`<h1>${username} is added</h1><p>Give them these in person. We show them one time. Ask them to change the password on first login.</p>
<p>Password</p><p class="code">${password}</p><p>Recovery code</p><p class="code">${code}</p><p><a class="button" href="/admin/staff">Done</a></p>` });
