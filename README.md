# Easy Mind: mental health support for Liberia

A light web app that works on cheap phones and slow internet. People can learn about stress, anxiety, sadness, trauma, grief and substance misuse, calm down, track their mood, write privately to a support worker, and find care.

## Before real people use it

The app is built, but these need people:

1. **Check every referral by phone or visit.** The starter list came from public web listings, and nobody has called the numbers. Four are public and labelled "Not yet checked by our team". Six weaker ones are drafts that only admins see. Sources are saved with each one. Sources disagree on the ambulance number (5888 or 4455) and on E. S. Grant Hospital's address.
2. **Have a Liberian mental health clinician read every lesson and the Help now page.** Put their name in "Checked by" on each lesson. Help now is edited in `src/pages-public.js`.
3. **Recruit and train support workers**, and agree who covers which days and what to do when someone is in danger. Until a support worker account exists, the app tells people that messages are not available.
4. **Get advice on Liberian privacy and child protection rules**, and test the wording with people who will use it.

## Run it

Needs Node.js 22.13 or newer. There is nothing to install.

```sh
npm start                              # http://localhost:3000
npm run create-staff -- myname admin   # makes the first admin and prints a password once
npm test
```

Admins add support workers under **Staff**. Admins cannot open messages, and support workers cannot change content.

## Put it online

Copy `.env.example` to `.env`, fill it in, and run behind HTTPS (Caddy, nginx, or a host that provides it):

```sh
docker build -t easymind .
docker run -d --env-file .env -e DATA_DIR=/data -v easymind-data:/data -p 127.0.0.1:3000:3000 easymind
docker exec -it <container> npm run create-staff -- myname admin
```

- `APP_KEY` locks check-ins, scores, messages and call-back numbers. **If it is lost, they cannot be read again.** Keep a copy away from the backups.
- Back up the database with `sqlite3 data/easymind.db ".backup copy.db"`. Deleted accounts stay in old backups, so delete old backups on a schedule.
- Run one copy of the server. The database is one file, and login limits are kept in memory.

## How it works

| Need | What the app does |
|---|---|
| Slow internet | Pages are plain HTML, a few KB each when compressed. No web fonts, no photos, no frameworks. |
| No internet | Public pages and lessons are saved on the phone after the first visit. |
| Old phones | Everything works without JavaScript. Scripts only add extras such as "Listen" and live chat. |
| Privacy | Made-up names only. No phone, email or trackers. "Leave fast" button. People can download or delete everything. |
| Forgotten password | A one-time recovery code, since we hold no email or phone number. |
| Danger words | A simple word check in notes and messages shows emergency steps and marks the talk urgent. It will miss some people, so it never replaces reading messages. |

Code: `src/server.js` (routes and rules), `src/pages-*.js` (screens), `src/content/` (starter lessons, referrals, danger words), `public/` (style, scripts, offline support). Starter content is loaded only once, into an empty database. After that, edit it in the app.

## Known limits

- English only. Audio uses the phone's own voice.
- Messages do not send alerts to staff. Support workers must open the inbox, which refreshes every minute.
- Staff log in with a password only. Add two-step login before the team grows.
- The well-being check uses the WHO-5 index. Check the World Health Organization's licence terms before any commercial use.
