// Student Career Portal - notification server (email + SMS, deadline reminders, login alerts)
require('dotenv').config();
const express = require('express'), nodemailer = require('nodemailer'), cron = require('node-cron');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const env = process.env, TZ = env.PORTAL_TZ || 'Asia/Kolkata', CC = env.DEFAULT_COUNTRY_CODE || '+91';
const DAYS = (env.REMINDER_DAYS || '7,3,1,0').split(',').map(Number);
// Same SHA-256 digests the web page already uses for the admin (sha256(email), sha256(email+password))
const AEH = env.ADMIN_EMAIL_HASH || '37ebba3a13664c33d606be3158062f8abb20ca6d1d22eadb8b5058eb2915885c';
const ACH = env.ADMIN_PASS_HASH || '0b530155f07d18840be8450c9e2dbd4cf72f4432e6ce29326d85d2025ba0f98f';
const SECRET = env.TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
const LB = { sch: 'Scholarship', crs: 'Course', apt: 'Aptitude', gov: 'Govt job/exam', int: 'Internship/job' };

// ---- tiny JSON store ----
const DIR = path.join(__dirname, 'data'), DB = path.join(DIR, 'db.json');
fs.mkdirSync(DIR, { recursive: true });
let db = { students: {}, notices: {}, sent: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB, 'utf8')) }; } catch {}
const save = () => fs.writeFileSync(DB, JSON.stringify(db, null, 1));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

// ---- helpers ----
const phone = p => { let d = String(p || '').replace(/[^\d+]/g, ''); if (d.startsWith('+')) return /^\+\d{8,15}$/.test(d) ? d : '';
  d = d.replace(/^0+/, ''); return d.length === 10 ? CC + d : /^\d{11,15}$/.test(d) ? '+' + d : ''; };
const cats = a => (Array.isArray(a) ? a : []).filter(c => LB[c]);
const wants = (s, n) => !s.i.length || s.i.includes(n.c);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const when = k => k <= 0 ? 'today' : k == 1 ? 'tomorrow' : 'in ' + k + ' days';
const sign = exp => exp + '.' + crypto.createHmac('sha256', SECRET).update(String(exp)).digest('hex');
const okToken = t => { const [e, s] = String(t || '').split('.'); return e && +e > Date.now() && s === sign(e).split('.')[1]; };

// ---- delivery (falls back to a log file when SMTP/Twilio are not configured) ----
const mailer = env.SMTP_HOST ? nodemailer.createTransport({ host: env.SMTP_HOST, port: +env.SMTP_PORT || 465,
  secure: (+env.SMTP_PORT || 465) == 465, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }) : null;
const twilio = env.TWILIO_SID && env.TWILIO_TOKEN && env.TWILIO_FROM;
const outbox = (k, to, text) => { const l = `[${new Date().toISOString()}] ${k} -> ${to}: ${text}`; console.log('DRY-RUN', l); fs.appendFileSync(path.join(DIR, 'outbox.log'), l + '\n'); };
async function sms(to, body) {
  if (!twilio) return outbox('SMS', to, body), 'dry-run';
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_SID}/Messages.json`, { method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(env.TWILIO_SID + ':' + env.TWILIO_TOKEN).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: env.TWILIO_FROM, Body: body }) });
  if (!r.ok) throw new Error('Twilio ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return 'sent';
}
async function mail(to, subject, text) {
  if (!mailer) return outbox('EMAIL', to, subject + ' | ' + text), 'dry-run';
  await mailer.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to, subject, text }); return 'sent';
}
async function notify(s, subject, text) {
  const out = {};
  if (s.ch.includes('email') && s.e) try { out.email = await mail(s.e, subject, text); } catch (e) { out.email = 'failed: ' + e.message; console.error(e.message); }
  if (s.ch.includes('sms') && s.p) try { out.sms = await sms(s.p, text.length > 300 ? text.slice(0, 297) + '...' : text); } catch (e) { out.sms = 'failed: ' + e.message; console.error(e.message); }
  return out;
}

// ---- reminders ----
async function runReminders() {
  let n = 0;
  for (const x of Object.values(db.notices)) {
    const k = Math.round((Date.parse(x.d) - Date.parse(today())) / 864e5);
    if (!DAYS.includes(k)) continue;
    for (const s of Object.values(db.students)) {
      const key = `r${k}:${x.id}:${s.id}`;
      if (db.sent[key] || !wants(s, x)) continue;
      db.sent[key] = 1; n++;
      await notify(s, `Deadline ${when(k)}: ${x.t}`, `Student Career Portal: ${LB[x.c]} deadline ${when(k)} - ${x.t}. Details: ${x.u}`);
    }
  }
  save(); console.log('Reminders sent:', n); return n;
}

// ---- API ----
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS' }); req.method == 'OPTIONS' ? res.sendStatus(204) : next(); });
const hits = new Map();
app.use('/api', (req, res, next) => { const n = Date.now(), h = (hits.get(req.ip) || []).filter(t => n - t < 6e4); h.push(n); hits.set(req.ip, h); h.length > 30 ? res.status(429).json({ error: 'Too many requests' }) : next(); });
const admin = (req, res, next) => okToken((req.get('Authorization') || '').slice(7)) ? next() : res.status(401).json({ error: 'Admin login required' });

function cleanStudent(b) {
  const s = { id: String(b.id || ''), n: String(b.n || '').slice(0, 80), e: String(b.e || '').toLowerCase(), p: phone(b.p), i: cats(b.i),
    ch: (Array.isArray(b.ch) ? b.ch : []).filter(c => c == 'email' || c == 'sms'), h: String(b.h || '') };
  return /^SCP\d{4}$/.test(s.id) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.e) && /^[0-9a-f]{64}$/.test(s.h) ? s : null;
}
function upsert(b) {
  const s = cleanStudent(b); if (!s) return { err: 'Invalid student details' };
  const old = db.students[s.id]; if (old && old.h !== s.h) return { err: 'Student ID already in use' };
  const known = Object.values(db.students).some(x => x.id != s.id && (x.e == s.e || (s.p && x.p == s.p)));
  db.students[s.id] = s; save(); return { s, isNew: !old && !known };
}

app.post('/api/students', async (req, res) => {
  const r = upsert(req.body || {}); if (r.err) return res.status(400).json({ error: r.err });
  let sent = {};
  if (r.isNew) sent = await notify(r.s, 'Welcome to Student Career Portal', `Hi ${r.s.n}, your Student ID is ${r.s.id}. You will get email/SMS alerts for exam, scholarship and job deadlines.`);
  res.json({ ok: true, sent });
});
app.post('/api/login-alert', async (req, res) => {
  const s = db.students[String((req.body || {}).id)];
  if (!s) return res.status(404).json({ error: 'Unknown student' });
  if (s.h !== (req.body || {}).h) return res.status(401).json({ error: 'Not allowed' });
  if (Date.now() - (s.lastLogin || 0) < 6e4) return res.json({ ok: true, skipped: 'recent alert' });
  s.lastLogin = Date.now(); save();
  const t = new Date().toLocaleString('en-IN', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
  res.json({ ok: true, sent: await notify(s, 'New login to Student Career Portal', `Hi ${s.n}, you logged in to Student Career Portal on ${t} (${TZ}). If this was not you, contact the portal admin.`) });
});
app.post('/api/admin/login', (req, res) => {
  const { email = '', pw = '' } = req.body || {}, e = String(email).trim().toLowerCase();
  if (sha(e) !== AEH || sha(e + pw) !== ACH) return res.status(401).json({ error: 'Invalid admin login' });
  res.json({ ok: true, token: sign(Date.now() + 12 * 36e5) });
});
function cleanNotice(b) {
  const n = { id: String(b.id || '').slice(0, 40), t: String(b.t || '').slice(0, 140), c: b.c, d: String(b.d || ''), u: String(b.u || ''), f: b.f ? 1 : 0 };
  return n.id && n.t && LB[n.c] && /^\d{4}-\d{2}-\d{2}$/.test(n.d) && /^https?:\/\//.test(n.u) ? n : null;
}
app.post('/api/admin/sync', admin, (req, res) => {
  let a = 0, b = 0;
  for (const x of (req.body.notices || []).slice(0, 500)) { const n = cleanNotice(x); if (n && !db.notices[n.id]) { db.notices[n.id] = n; a++; } }
  for (const x of (req.body.students || []).slice(0, 5000)) { const s = cleanStudent(x); if (s && !db.students[s.id]) { db.students[s.id] = s; b++; } }
  save(); res.json({ ok: true, notices: a, students: b });
});
app.post('/api/notices', admin, async (req, res) => {
  const n = cleanNotice(req.body || {}); if (!n) return res.status(400).json({ error: 'Invalid notice' });
  db.notices[n.id] = n; let sent = 0;
  for (const s of Object.values(db.students)) if (wants(s, n)) { sent++; db.sent['new:' + n.id + ':' + s.id] = 1;
    await notify(s, `New ${LB[n.c]}: ${n.t}`, `Student Career Portal: new ${LB[n.c]} - ${n.t}. Deadline: ${n.d}. Details: ${n.u}`); }
  save(); res.json({ ok: true, sent });
});
app.delete('/api/notices/:id', admin, (req, res) => { delete db.notices[req.params.id]; save(); res.json({ ok: true }); });
app.post('/api/admin/run-reminders', admin, async (req, res) => res.json({ ok: true, sent: await runReminders() }));

app.use(express.static(path.join(__dirname, '..', 'dist')));
cron.schedule(env.REMINDER_CRON || '0 9 * * *', () => runReminders().catch(console.error), { timezone: TZ });
app.listen(+env.PORT || 3000, () => {
  console.log(`Portal on http://localhost:${+env.PORT || 3000}  | email: ${mailer ? 'SMTP' : 'dry-run'} | sms: ${twilio ? 'Twilio' : 'dry-run'}`);
  if (!env.TOKEN_SECRET) console.warn('TOKEN_SECRET not set: admin tokens reset on every restart.');
  setTimeout(() => runReminders().catch(console.error), 5000);
});
