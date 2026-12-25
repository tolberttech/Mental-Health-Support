import { all, one, setting } from './db.js';
import { TOPICS } from './content/lessons.js';
import { COUNTIES, KINDS } from './content/referrals.js';
import { MOODS, callButton, checkedLabel, emergencyCalls, face, field, format, html, note, raw, select } from './html.js';

const page = (title, body) => ({ title, body, public: true });
const lessonList = (rows) => html`<ul class="rows">${rows.map((l) => html`<li><a href="/learn/${l.slug}"><strong>${l.title}</strong><span>${l.summary}</span></a></li>`)}</ul>`;

export const home = () => page('Home', html`
${setting('notice') && html`<p class="note">${setting('notice')}</p>`}
<h1>How is your heart today?</h1>
<p>Tap the one closest to how you feel.</p>
<ul class="moods">${[1, 2, 3, 4, 5].map((n) => html`<li><a href="/checkin?mood=${n}">${face(n)}<span>${MOODS[n]}</span></a></li>`)}</ul>
<p class="actions"><a class="button" href="/calm">Calm down now</a> <a class="button plain" href="/talk">Talk to someone</a></p>
<h2>What is on your mind?</h2>
<ul class="rows">${Object.entries(TOPICS).map(([id, t]) => html`<li><a href="/learn#${id}"><strong>${t.name}</strong><span>${t.line}</span></a></li>`)}</ul>
<h2>Free and private</h2>
<p>You can read everything here without an account. If you want to save your check-ins or send a message, you only need a made-up name and a password. We do not ask for your real name or phone number.</p>
<p><a href="/privacy">How we protect you</a></p>`);

export const learn = () => {
  const lessons = all('SELECT slug, topic, title, summary FROM lessons WHERE published = 1 ORDER BY sort, id');
  return page('Learn', html`<h1>Learn</h1><p>Short lessons in plain words. Once you open the app online, most of them stay on your phone and work without internet.</p>
${Object.entries(TOPICS).map(([id, t]) => {
    const rows = lessons.filter((l) => l.topic === id);
    return rows.length > 0 && html`<section id="${id}"><h2>${t.name}</h2>${lessonList(rows)}</section>`;
  })}`);
};

export const lesson = ({ params }) => {
  const l = one('SELECT * FROM lessons WHERE slug = ? AND published = 1', params[0]);
  if (!l) return null;
  const next = all('SELECT slug, title, summary FROM lessons WHERE topic = ? AND published = 1 AND id != ? ORDER BY sort, id', l.topic, l.id);
  return page(l.title, html`<p class="crumb"><a href="/learn#${l.topic}">${TOPICS[l.topic]?.name ?? 'Learn'}</a></p>
<article data-listen><h1>${l.title}</h1><p class="lead">${l.summary}</p>${format(l.body)}</article>
${l.reviewed_by && html`<p class="small">Checked by ${l.reviewed_by}.</p>`}
<form method="post" action="/learn/${l.slug}/done"><button>I finished this lesson</button></form>
${next.length > 0 && html`<h2>More on this</h2>${lessonList(next)}`}
<p><a href="/talk">I want to talk to someone</a></p>`);
};

export const calm = () => page('Calm down now', html`<h1>Breathe with the circle</h1>
<p>In as it grows, out as it gets small. Keep going for about ten breaths. If you feel dizzy, breathe the normal way.</p>
<div class="breath" aria-hidden="true"><div class="breath-circle"></div><span class="breath-in">Breathe in</span><span class="breath-out">Breathe out</span></div>
<p class="small">Without the circle: in through your nose for 4 counts, out through your mouth for 6.</p>
<h2>Still not calm?</h2>
<ul class="rows"><li><a href="/learn/ground-yourself"><strong>5-4-3-2-1</strong><span>Use your eyes, ears and hands to come back to now</span></a></li>
<li><a href="/talk"><strong>Talk to someone</strong><span>Send a message or find a number to call</span></a></li></ul>`);

export const help = () => page('Help now', html`<h1>Help now</h1>
<p class="lead">If someone could die or be badly hurt, act now. Call, and at the same time get a person near you to help.</p>
${emergencyCalls()}
<nav class="jump" aria-label="What is happening"><p>What is happening?</p><ul>
<li><a href="#self">I am thinking about ending my life</a></li><li><a href="#other">I am afraid for someone else</a></li>
<li><a href="#hurt">Someone hurt or raped me</a></li><li><a href="#passed-out">Someone passed out</a></li></ul></nav>
<section id="self"><h2>I am thinking about ending my life</h2>
<p>This pain can change, even if it does not feel so now. You only need to get through the next few minutes.</p>
<ol><li>Go where there are people. Do not stay alone.</li>
<li>Tell one person: "I am thinking about killing myself. Please stay with me."</li>
<li>Give them any medicine, poison, rope or weapon, or move far away from it.</li>
<li>Do not drink alcohol or use drugs now. They make it harder to stay safe.</li>
<li>Go to the nearest hospital or clinic with someone.</li></ol>
<p>If you already took something or hurt yourself, go to a hospital now, even if you feel fine.</p></section>
<section id="other"><h2>I am afraid for someone else</h2>
<ol><li>Stay with them. Do not leave them alone.</li><li>Ask clearly: "Are you thinking about killing yourself?" Asking does not make it worse.</li>
<li>Listen. Do not shout, shame or preach.</li><li>Take away medicines, poison, ropes and weapons, if it is safe for you.</li><li>Go with them to a hospital or clinic.</li></ol>
<p>If they are violent, keep yourself and children safe first, then call for help.</p></section>
<section id="hurt"><h2>Someone hurt or raped me</h2>
<p>It is not your fault.</p>
<ol><li>Get to a safe place.</li><li>Go to a hospital as soon as you can, within 72 hours (3 days) if possible. Medicine can help prevent HIV and pregnancy. Go even if it has been longer.</li>
<li>If you can, do not bathe or wash your clothes before you go. If you already did, still go.</li><li>Take someone you trust with you.</li></ol>
<p><a href="/places">Numbers and places that can help</a></p></section>
<section id="passed-out"><h2>Someone passed out from drugs, alcohol or poison</h2>
<ol><li>Shout their name and shake their shoulder.</li><li>If they do not wake, get help to take them to a hospital now.</li>
<li>If they are breathing, lay them on their side and stay with them.</li><li>If they are not breathing, start chest compressions if you know how.</li>
<li>Do not give food, drink or milk, or make them vomit.</li></ol></section>`);

export const places = ({ query }) => {
  const county = COUNTIES.includes(query.county) ? query.county : '';
  const rows = county
    ? all("SELECT * FROM referrals WHERE published = 1 AND county IN (?, 'All Liberia') ORDER BY county = 'All Liberia', sort, id", county)
    : all('SELECT * FROM referrals WHERE published = 1 ORDER BY sort, id');
  return page('Find care', html`<h1>Find care</h1>
<p>Helplines, clinics and counselors. If a number does not work, go to the nearest clinic or hospital and ask for the mental health clinician.</p>
<form method="get" action="/places" class="inline">${select('County', 'county', [['', 'Show all'], ...COUNTIES.slice(1).map((c) => [c, c])], county)}<button>Show</button></form>
${county && !rows.some((r) => r.county === county) && html`<p class="note">We have no listing inside ${county} yet. These serve all of Liberia.</p>`}
<ul class="places">${rows.map((r) => html`<li><h2>${r.name}</h2><p class="small">${KINDS[r.kind]} · ${r.county}</p><p>${r.about}</p>
${r.address && html`<p><strong>Where:</strong> ${r.address}</p>`}${r.hours && html`<p><strong>When:</strong> ${r.hours}</p>`}
<p class="actions">${callButton(r)} ${r.whatsapp && html`<a class="button plain" href="https://wa.me/${r.whatsapp.replace(/\D/g, '')}" rel="noreferrer">WhatsApp</a>`} ${r.website && html`<a href="${r.website}" rel="noreferrer">Website</a>`}</p>
<p class="small">${checkedLabel(r)}</p></li>`)}</ul>`);
};

const FRIEND = 'I am having a hard time. Can we talk today?';
export const talk = () => page('Talk to someone', html`<h1>Talk to someone</h1><p>Pick what feels easiest.</p>
<section class="choice"><h2>Someone you trust</h2><p>Choose one person. You do not have to explain everything. You can send this:</p>
<blockquote>${FRIEND}</blockquote><p class="actions"><a class="button" href="sms:?body=${encodeURIComponent(FRIEND)}">Open as SMS</a> <a class="button plain" href="https://wa.me/?text=${encodeURIComponent(FRIEND)}" rel="noreferrer">Open in WhatsApp</a></p></section>
<section class="choice"><h2>Our support workers</h2><p>Write privately under your made-up name. ${setting('reply_time')}</p>
<p><a class="button" href="/chat">Write a message</a></p></section>
<section class="choice"><h2>A helpline, clinic or counselor</h2><p>Call or visit a place that gives care.</p><p><a class="button" href="/places">Find care</a></p></section>
<p>In danger now? <a href="/help">Open Help now</a>.</p>`);

export const FEELINGS = ['Peaceful', 'Hopeful', 'Thankful', 'Tired', 'Worried', 'Afraid', 'Angry', 'Lonely', 'Ashamed', 'Numb'];
export const STRESS = ['None', 'Small', 'Plenty', 'Too much'];
export const SLEEP = ['Bad', 'So-so', 'Good'];
const radios = (legend, name, options) => html`<fieldset><legend>${legend}</legend><div class="chips">${options.map((o, i) => html`<label><input type="radio" name="${name}" value="${i}"><span>${o}</span></label>`)}</div></fieldset>`;

export const checkin = ({ query }) => page('Check in', html`<h1>Check in</h1><p>Takes one minute. Only the first question is needed.</p>
<form method="post" action="/checkin" data-keep>
<fieldset><legend>How is your heart today?</legend><div class="moods">${[1, 2, 3, 4, 5].map((n) => html`<label><input type="radio" name="mood" value="${n}" required${query.mood === String(n) ? raw(' checked') : ''}>${face(n)}<span>${MOODS[n]}</span></label>`)}</div></fieldset>
${radios('How much stress is on you?', 'stress', STRESS)}${radios('How did you sleep?', 'sleep', SLEEP)}
<fieldset><legend>What do you feel? Pick any.</legend><div class="chips">${FEELINGS.map((f) => html`<label><input type="checkbox" name="feelings" value="${f}"><span>${f}</span></label>`)}</div></fieldset>
<div class="field"><label for="note">Anything you want to write?</label><p class="hint" id="note-h">Only you can read this in the app. Our staff cannot open it.</p><textarea id="note" name="note" rows="3" maxlength="2000" aria-describedby="note-h"></textarea></div>
<button>Finish check-in</button></form>
<p>Want to look at the last two weeks? <a href="/wellbeing">Take the 5-question well-being check</a>.</p>`);

export const WHO5 = ['I have felt cheerful and in good spirits', 'I have felt calm and relaxed', 'I have felt active and vigorous',
  'I woke up feeling fresh and rested', 'My daily life has been filled with things that interest me'];
const WHO5_OPTIONS = ['At no time', 'Some of the time', 'Less than half of the time', 'More than half of the time', 'Most of the time', 'All of the time'];
export const wellbeing = () => page('Well-being check', html`<h1>Well-being check</h1><p>Think about the <strong>last two weeks</strong>. For each line, pick the answer closest to how you have been feeling.</p>
<form method="post" action="/wellbeing" data-keep>${WHO5.map((q, i) => html`<fieldset><legend>${i + 1}. ${q}</legend><div class="stack">
${WHO5_OPTIONS.map((o, v) => html`<label><input type="radio" name="q${i}" value="${v}" required><span>${o}</span></label>`).reverse()}</div></fieldset>`)}
<button>See my result</button></form><p class="small">These are the WHO-5 Well-Being Index questions from the World Health Organization. The score is a guide, not a diagnosis.</p>`);

export const privacy = () => page('Your privacy', html`<h1>Your privacy</h1>
<h2>What we ask for</h2><p>A made-up name and a password. Do not use your real name if you want to stay unknown. We do not ask for your phone number, email, location or contacts. We use no ads and no trackers.</p>
<h2>Who can see what</h2><ul>
<li><strong>Your check-ins and notes:</strong> only you can open them in the app. They are stored locked (encrypted).</li>
<li><strong>Your messages:</strong> you and our support workers. They are stored locked too. Admins who manage the app cannot open them in the app.</li>
<li><strong>Your phone number:</strong> only support workers, and only if you choose to give it for a call back.</li></ul>
<p>To be honest with you: the people who run the server hold the key, so a court order or a serious break-in could expose what is stored. If something would put you in danger, tell it face to face.</p>
<p>If a support worker believes someone's life is in danger, they may need to bring in others to help. They should tell you first when they can.</p>
<h2>On a shared phone</h2><ul><li>"Leave fast" at the top logs you out and opens another website.</li><li>It does not erase the browser history. Use a private window, or clear the history after.</li>
<li>Do not tick "Keep me logged in".</li><li>Lessons and help pages are saved on the phone so they open without internet. Your check-ins and messages are not saved there.</li></ul>
<h2>You are in control</h2><p>In <a href="/account">your account</a> you can download everything we have about you, or delete it all. Deleting removes it from the app straight away. Backup copies may remain until they are replaced.</p>`);

export const join = ({ error, form = {} } = {}) => ({ title: 'Make an account', status: error ? 400 : 200, body: html`<h1>Make an account</h1>
<p>Save your check-ins and write to a support worker.</p>${error && html`<p class="problem" role="alert">${error}</p>`}
<form method="post" action="/join">
${field('Made-up name', 'username', { value: form.username ?? '', hint: 'Do not use your real name. 3 to 20 letters or numbers.', attrs: 'required minlength="3" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false"' })}
${field('Password', 'password', { type: 'password', hint: 'At least 8 characters. Three words together is easy to remember and hard to guess.', attrs: 'required minlength="8" maxlength="200" autocomplete="new-password"' })}
<label class="tick"><input type="checkbox" name="agree" value="1" required><span>I have read <a href="/privacy">how my privacy works</a>, and I know this is not an emergency service.</span></label>
<label class="tick"><input type="checkbox" name="keep" value="1"><span>Keep me logged in. Only for a phone nobody else uses.</span></label>
<button>Make my account</button></form><p>Already have one? <a href="/login">Log in</a></p>` });

export const login = ({ query = {}, error, form = {} } = {}) => ({ title: 'Log in', status: error ? 400 : 200, body: html`${note(query.ok)}<h1>Log in</h1>
${error && html`<p class="problem" role="alert">${error}</p>`}<form method="post" action="/login"><input type="hidden" name="next" value="${form.next ?? query.next ?? ''}">
${field('Your made-up name', 'username', { value: form.username ?? '', attrs: 'required maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false"' })}
${field('Password', 'password', { type: 'password', attrs: 'required maxlength="200" autocomplete="current-password"' })}
<label class="tick"><input type="checkbox" name="keep" value="1"><span>Keep me logged in. Only for a phone nobody else uses.</span></label>
<button>Log in</button></form><p><a href="/join">Make an account</a> · <a href="/recover">I forgot my password</a></p>` });

export const recover = ({ error, form = {} } = {}) => ({ title: 'Get back in', status: error ? 400 : 200, body: html`<h1>Get back in</h1>
<p>Use the recovery code you got when you made your account. Without it we cannot open your account, because we do not know who you are. You can always make a new one.</p>
${error && html`<p class="problem" role="alert">${error}</p>`}<form method="post" action="/recover">
${field('Your made-up name', 'username', { value: form.username ?? '', attrs: 'required maxlength="20" autocomplete="username" autocapitalize="none"' })}
${field('Recovery code', 'code', { hint: 'Looks like ABCD-EFGH-JKMN-PQRS', attrs: 'required maxlength="40" autocomplete="off" autocapitalize="characters"' })}
${field('New password', 'password', { type: 'password', attrs: 'required minlength="8" maxlength="200" autocomplete="new-password"' })}
<button>Change password</button></form>` });

export const showCode = (code, next = '/me') => ({ title: 'Save your code', body: html`<h1>Save your recovery code</h1>
<p>This is the only way back in if you forget your password. We show it one time.</p><p class="code">${code}</p>
<p>Write it on paper and keep it where only you will find it.</p><p><a class="button" href="${next}">I wrote it down</a></p>` });
