"use strict";
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");
const crypto = require("crypto");
const { q, one, exec } = require("./db");
const PLUS = require("./enhancements");

const CLASS_CODE = (process.env.CLASS_CODE || "").trim();
const JWT_SECRET = process.env.JWT_SECRET || crypto.createHash("sha256").update("portal-jwt:" + (process.env.DATABASE_URL || "dev")).digest("hex");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  roll TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK(role IN ('cr','student')),
  pass_hash TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users(lower(username));
ALTER TABLE users ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS announcements(
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS assignments(
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS completions(
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id INT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id, assignment_id)
);
CREATE TABLE IF NOT EXISTS subjects(id SERIAL PRIMARY KEY, name TEXT NOT NULL, created_at DOUBLE PRECISION NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS subjects_name_lower ON subjects(lower(name));
CREATE TABLE IF NOT EXISTS attendance(
  date TEXT NOT NULL,
  subject_id INT REFERENCES subjects(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('P','A','L','E'))
);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS subject_id INT REFERENCES subjects(id) ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS timetable(
  id SERIAL PRIMARY KEY, day INT NOT NULL CHECK(day BETWEEN 1 AND 7), t_start TEXT NOT NULL, t_end TEXT NOT NULL,
  subject_id INT REFERENCES subjects(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT '', room TEXT NOT NULL DEFAULT '', teacher TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS resources(
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL,
  subject_id INT REFERENCES subjects(id) ON DELETE SET NULL, created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS exams(
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, subject_id INT REFERENCES subjects(id) ON DELETE SET NULL,
  date TEXT NOT NULL, max_marks DOUBLE PRECISION NOT NULL DEFAULT 100, created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS marks(
  exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score DOUBLE PRECISION NOT NULL, PRIMARY KEY(exam_id, user_id)
);
CREATE TABLE IF NOT EXISTS leaves(
  id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  note TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL
);
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'Personal';
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS open_sessions(
  id SERIAL PRIMARY KEY, subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, date TEXT NOT NULL, code TEXT NOT NULL,
  opened_at DOUBLE PRECISION NOT NULL, closes_at DOUBLE PRECISION NOT NULL, late_after INT NOT NULL DEFAULT 10, closed BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS custom_lists(
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'tick' CHECK(kind IN ('tick','marks','text')),
  max_marks DOUBLE PRECISION, due TEXT NOT NULL DEFAULT '', self_mark BOOLEAN NOT NULL DEFAULT false, created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS custom_list_items(
  list_id INT NOT NULL REFERENCES custom_lists(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  done BOOLEAN NOT NULL DEFAULT false, value TEXT NOT NULL DEFAULT '', updated_at DOUBLE PRECISION NOT NULL, PRIMARY KEY(list_id,user_id)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS confessions(id SERIAL PRIMARY KEY, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS confession_likes(confession_id INT NOT NULL REFERENCES confessions(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(confession_id,user_id));
CREATE TABLE IF NOT EXISTS lost_found(id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', photo TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS market(id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', photo TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS events(id SERIAL PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'Event', date TEXT NOT NULL, time TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS qotd_questions(id SERIAL PRIMARY KEY, question TEXT NOT NULL, options TEXT NOT NULL, correct INT NOT NULL, explanation TEXT NOT NULL DEFAULT '', date TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS qotd_answers(date TEXT NOT NULL, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, qkey TEXT NOT NULL, choice INT NOT NULL, correct BOOLEAN NOT NULL, answered_at DOUBLE PRECISION NOT NULL, PRIMARY KEY(date,user_id));
CREATE TABLE IF NOT EXISTS battles(id SERIAL PRIMARY KEY, status TEXT NOT NULL DEFAULT 'lobby', q_count INT NOT NULL, secs INT NOT NULL, questions TEXT NOT NULL, date TEXT NOT NULL, started_at DOUBLE PRECISION, created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS battle_players(battle_id INT NOT NULL REFERENCES battles(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, score INT NOT NULL DEFAULT 0, correct INT NOT NULL DEFAULT 0, PRIMARY KEY(battle_id,user_id));
CREATE TABLE IF NOT EXISTS battle_answers(battle_id INT NOT NULL REFERENCES battles(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, qi INT NOT NULL, choice INT NOT NULL, correct BOOLEAN NOT NULL, points INT NOT NULL, at DOUBLE PRECISION NOT NULL, PRIMARY KEY(battle_id,user_id,qi));
CREATE TABLE IF NOT EXISTS challenge_claims(user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, week TEXT NOT NULL, ckey TEXT NOT NULL, xp INT NOT NULL, PRIMARY KEY(user_id,week,ckey));
CREATE TABLE IF NOT EXISTS notifications(id SERIAL PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'general', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', tab TEXT NOT NULL DEFAULT '', target_user INT REFERENCES users(id) ON DELETE CASCADE, important BOOLEAN NOT NULL DEFAULT false, nkey TEXT UNIQUE, created_by INT, created_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS notifications_target_idx ON notifications(target_user, id DESC);
CREATE TABLE IF NOT EXISTS notif_reads(user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, notif_id INT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE, PRIMARY KEY(user_id,notif_id));
CREATE TABLE IF NOT EXISTS push_subs(id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY, n INT NOT NULL, t DOUBLE PRECISION NOT NULL);
`;
const SCHEMA2 = `
ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_pkey;
ALTER TABLE attendance ALTER COLUMN subject_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS attendance_uniq ON attendance(date, subject_id, user_id);
CREATE INDEX IF NOT EXISTS attendance_subject ON attendance(subject_id, date);
`;
const FEATURES = ["timetable", "resources", "exams", "leaves", "quiz", "countdown", "community", "battle"];
const DEFAULT_MSG = "The portal is being updated. Please check back soon.";

let ready = null, configError = "";
function init() {
  if (!ready) ready = (async () => {
    await exec(SCHEMA);await exec(require("./submissions").schema);
    await exec(`ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'code';
CREATE TABLE IF NOT EXISTS self_marks(session_id INT NOT NULL REFERENCES open_sessions(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at DOUBLE PRECISION NOT NULL, PRIMARY KEY(session_id,user_id));`);
    await exec(PLUS.SCHEMA);await exec(require("./mobile").schema);
    await exec(require("./live").SCHEMA);
    await exec(require("./memories").schema);
    // migrate older single-subject attendance into a "General" subject
    if (await one("SELECT 1 AS x FROM attendance WHERE subject_id IS NULL LIMIT 1")) {
      await q("INSERT INTO subjects(name,created_at) VALUES('General',$1) ON CONFLICT DO NOTHING", [Date.now()]);
      await q("UPDATE attendance SET subject_id=(SELECT id FROM subjects WHERE lower(name)='general') WHERE subject_id IS NULL");
    }
    if (!(await one("SELECT to_regclass('public.attendance_uniq') AS r")).r) await exec(SCHEMA2);
    // older installs: allow the new 'E' (on leave) status
    if (!(await one("SELECT 1 AS x FROM pg_constraint WHERE conname='attendance_status_check' AND pg_get_constraintdef(oid) LIKE '%''E''%'"))) {
      await exec("ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_status_check; ALTER TABLE attendance ADD CONSTRAINT attendance_status_check CHECK(status IN ('P','A','L','E'));");
    }
    const hasCR = await one("SELECT 1 AS x FROM users WHERE role='cr' LIMIT 1");
    if (!hasCR) {
      const pw = process.env.ADMIN_PASSWORD;
      if (!pw) { configError = "Server is not configured: set ADMIN_PASSWORD in the environment variables and redeploy."; return; }
      await q("INSERT INTO users(username,name,roll,role,pass_hash,created_at) VALUES($1,$2,'','cr',$3,$4) ON CONFLICT DO NOTHING",
        [process.env.ADMIN_USERNAME || "cr", "Class Representative", bcrypt.hashSync(pw, 10), Date.now()]);
    }
    configError = "";
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
async function settings() {
  const rows = await q("SELECT key,value FROM settings WHERE key NOT LIKE 'geo%'");
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const mp = parseInt(m.min_pct, 10);
  return { logo: !!m.portal_logo, logo_version: m.portal_logo ? crypto.createHash("sha256").update(m.portal_logo).digest("hex").slice(0,12) : "", wa_link: m.wa_link || "", maint: m.maint === "1", message: m.message || DEFAULT_MSG, min_pct: mp >= 1 && mp <= 100 ? mp : 75, features: Object.fromEntries(FEATURES.map((f) => [f, m["feat_" + f] !== "0"])) };
}
const putSet = (k, v) => q("INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [k, String(v)]);

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "320kb" }));
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin", "Permissions-Policy": "geolocation=()",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:"
  });
  next();
});
const A = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const parseCookies = (h) => Object.fromEntries((h || "").split(";").map((s) => s.trim().split("=")).filter((a) => a[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
const clean = (s, max) => String(s == null ? "" : s).trim().slice(0, max);
const tidy = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
const coverList = () => q("SELECT slot,version,framing FROM covers ORDER BY slot");
const userOut = (u) => ({ id: u.id, username: u.username, name: u.name, roll: u.roll, role: u.role, has_photo: !!u.photo, pv: (u.photo || "").length });
const TZ = process.env.PORTAL_TZ || "Asia/Karachi";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
const byRoll = (a, b) => String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true }) || a.name.localeCompare(b.name);
const intId = (v) => { const n = parseInt(v, 10); return Number.isInteger(n) && n > 0 && n < 2147483647 ? n : null; };
async function setCookie(req, res, id,v) {
  const device='Login '+String(req.get('user-agent')||'Unknown').slice(0,170);
  const prior=await one("SELECT event FROM mobile_log WHERE uid=$1 AND event LIKE 'Login %' ORDER BY id DESC LIMIT 1",[id]);
  await require('./mobile').audit(id,device);
  if(prior&&prior.event!==device)await notify({target:id,title:'New browser sign-in',body:device,tab:'Hub',important:true});
  res.cookie("token", jwt.sign({ id,v }, JWT_SECRET, { expiresIn: "7d" }), { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: 7 * 864e5, path: "/" });
}

// Open this in the browser (/api/health) to see exactly what is wrong if the portal shows a server error.
app.get("/api/health", async (req, res) => {
  const out = { node: process.version, has_database_url: !!process.env.DATABASE_URL, has_admin_password: !!process.env.ADMIN_PASSWORD };
  try { await init(); out.database = "ok"; if (configError) out.config = configError; } catch (e) { out.database = "FAILED: " + String(e.code || "") + " " + String(e.message).slice(0, 160); }
  for (const m of ["pdfkit", "exceljs", "web-push"]) { try { require(m); out[m] = "ok"; } catch (e) { out[m] = "FAILED: " + String(e.code || e.message).slice(0, 100); } }
  res.status(out.database === "ok" ? 200 : 500).json(out);
});
app.use("/api", A(async (req, res, next) => { await init(); next(); }));
// CSRF defence: state-changing calls must carry a custom header
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.get("X-Requested-With") !== "portal") return res.status(403).json({ error: "Forbidden" });
  next();
});
app.use("/api", A(async (req, res, next) => {
  const t = parseCookies(req.headers.cookie).token;
  if (t) {
    try { const { id,v } = jwt.verify(t, JWT_SECRET); const u = await one("SELECT auth_version,id,name,username,roll,created_at,role,pass_hash"+(req.path==="/me"?",photo":"")+" FROM users WHERE id=$1", [id]); if (u && v===u.auth_version) req.user = u; } catch (e) { /* bad token */ }
  }
  next();
}));
const need = (req, res, next) => req.user ? next() : res.status(401).json({ error: "Please log in" });
const needCR = (req, res, next) => !req.user ? res.status(401).json({ error: "Please log in" }) : req.user.role !== "cr" ? res.status(403).json({ error: "Only the CR can do this" }) : next();

const OPEN = new Set(["/portal-logo","/me", "/logout", "/settings", "/login", "/register"]);
app.use("/api", A(async (req, res, next) => {
  if (req.user && req.user.role !== "cr" && !OPEN.has(req.path)) {
    const s = await one("SELECT value AS maint FROM settings WHERE key='maint'");
    if (s && s.maint==="1") return res.status(503).json({ error: "maintenance", message: s.message });
  }
  next();
}));

const FEATURE_PATHS = { timetable: "timetable", resources: "resources", exams: "exams", leaves: "leaves", qotd: "quiz", events: "countdown", confessions: "community", lostfound: "community", market: "community", battles: "battle" };
app.use("/api", A(async (req, res, next) => {
  if (req.user && req.user.role !== "cr") {
    const f = FEATURE_PATHS[req.path.split("/")[1]];
    if (f && !(await settings()).features[f]) return res.status(403).json({ error: "This section is turned off by your CR" });
  }
  next();
}));

async function throttled(key) {
  const now = Date.now();
  const r = await one(`INSERT INTO throttle(key,n,t) VALUES($1,1,$2) ON CONFLICT(key) DO UPDATE SET
    n=CASE WHEN $2 - throttle.t > 900000 THEN 1 ELSE throttle.n+1 END,
    t=CASE WHEN $2 - throttle.t > 900000 THEN $2 ELSE throttle.t END RETURNING n`, [key, now]);
  return r.n > 10;
}

require("./live").register({app,q,one,A,need,needCR,today,clean,intId,validDate,notify:(o)=>notify(o),throttled});
require("./memories").register({app,q,one,A,need,needCR,clean,intId});
// ---------- auth ----------
app.post("/api/login", A(async (req, res) => {
  if (configError) return res.status(500).json({ error: configError });
  const username = clean(req.body.username, 40), password = String(req.body.password || "");
  const key = req.ip + "|" + username.toLowerCase();
  if (await throttled(key)) return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  const u = await one("SELECT * FROM users WHERE lower(username)=lower($1)", [username]);
  if (!u || !bcrypt.compareSync(password, u.pass_hash)) return res.status(401).json({ error: "Wrong username or password" });
  if(u.role==="cr"&&!require("./mobile").check(req.body.otp))return res.status(401).json({error:"Enter your authenticator code",otp:true});
  const s = await settings();
  if (s.maint && u.role !== "cr") return res.status(503).json({ error: "maintenance", message: s.message });
  await q("DELETE FROM throttle WHERE key=$1", [key]);
  await setCookie(req, res, u.id,u.auth_version);
  res.json({ user: userOut(u), settings: s, covers:await coverList() });
}));
app.post("/api/register", A(async (req, res) => {
  if (CLASS_CODE && clean(req.body.code, 80) !== CLASS_CODE) return res.status(403).json({ error: "Wrong class code" });
  const username = clean(req.body.username, 30), name = clean(req.body.name, 80), roll = clean(req.body.roll, 20), password = String(req.body.password || "");
  if (!/^[a-z0-9._-]{3,30}$/i.test(username)) return res.status(400).json({ error: "Username: 3-30 letters, numbers, . _ -" });
  if (!name) return res.status(400).json({ error: "Enter your name" });
  if (!roll) return res.status(400).json({ error: "Enter your roll number" });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  const u = await one("INSERT INTO users(username,name,roll,role,pass_hash,created_at) VALUES($1,$2,$3,'student',$4,$5) ON CONFLICT DO NOTHING RETURNING *",
    [username, name, roll, bcrypt.hashSync(password, 10), Date.now()]);
  if (!u) return res.status(409).json({ error: "That username is taken" });
  await setCookie(req, res, u.id,u.auth_version);
  res.json({ user: userOut(u), settings: await settings(), covers:await coverList() });
}));
app.post("/api/logout", (req, res) => { res.clearCookie("token", { path: "/" }); res.json({ ok: true }); });
app.get("/api/me", A(async (req, res) => {
  const [config,covers]=await Promise.all([settings(),req.user?coverList():[]]);
  res.set("Cache-Control","no-store").json({user:req.user?userOut(req.user):null,settings:config,covers});
}));
app.get("/api/settings", A(async (req, res) => res.json(await settings())));
app.put("/api/settings", needCR, A(async (req, res) => {
  if (req.body.maint !== undefined) await putSet("maint", req.body.maint ? "1" : "0");
  if (req.body.message !== undefined) await putSet("message", clean(req.body.message, 300) || DEFAULT_MSG);
  if (req.body.wa_link !== undefined) {
    const w = String(req.body.wa_link || "").trim();
    if (w && !/^https:\/\/(chat\.whatsapp\.com|wa\.me|whatsapp\.com\/channel)\/[A-Za-z0-9_\/.?=&-]{3,120}$/.test(w)) return res.status(400).json({ error: "Paste the WhatsApp group invite link (it starts with https://chat.whatsapp.com/)" });
    await putSet("wa_link", w);
  }
  if (req.body.min_pct !== undefined) { const n = parseInt(req.body.min_pct, 10); if (!(n >= 1 && n <= 100)) return res.status(400).json({ error: "Minimum attendance must be between 1 and 100" }); await putSet("min_pct", n); }
  if (req.body.features && typeof req.body.features === "object") for (const f of FEATURES) if (typeof req.body.features[f] === "boolean") await putSet("feat_" + f, req.body.features[f] ? "1" : "0");
  res.json(await settings());
}));
app.put("/api/me", need, A(async (req, res) => {
  const name = clean(req.body.name, 80), roll = clean(req.body.roll, 20);
  if (!name) return res.status(400).json({ error: "Enter your name" });
  const u = await one("UPDATE users SET name=$1, roll=$2 WHERE id=$3 RETURNING *", [name, roll, req.user.id]);
  res.json({ user: userOut(u) });
}));
app.post("/api/me/password", need, A(async (req, res) => {
  const cur = String(req.body.current || ""), nw = String(req.body.password || "");
  if (!bcrypt.compareSync(cur, req.user.pass_hash)) return res.status(400).json({ error: "Current password is wrong" });
  if (nw.length < 6) return res.status(400).json({ error: "New password must be at least 6 characters" });
  await q("UPDATE users SET pass_hash=$1,recovery=NULL,auth_version=auth_version+1 WHERE id=$2", [bcrypt.hashSync(nw, 10), req.user.id]);
  await setCookie(req,res,req.user.id,req.user.auth_version+1);
  res.json({ ok: true });
}));

// ---------- summary ----------
app.get("/api/summary", need, A(async (req, res) => {
  const c = await one("SELECT (SELECT COUNT(*) FROM users WHERE role='student')::int AS students, (SELECT COUNT(*) FROM assignments)::int AS assignments, (SELECT COUNT(*) FROM announcements)::int AS announcements");
  if (req.user.role === "cr") return res.json({ ...c, pending_leaves: (await one("SELECT COUNT(*)::int AS n FROM leaves WHERE status='pending'")).n });
  const d = await one("SELECT COUNT(*)::int AS c FROM completions WHERE user_id=$1", [req.user.id]);
  const a = await one("SELECT COALESCE(SUM(CASE WHEN status<>'A' THEN 1 ELSE 0 END),0)::int AS p, COUNT(*)::int AS t FROM attendance WHERE user_id=$1 AND status<>'E'", [req.user.id]);
  const pl = await one("SELECT COUNT(*)::int AS n FROM custom_list_items i JOIN custom_lists l ON l.id=i.list_id WHERE i.user_id=$1 AND l.kind<>'marks' AND NOT i.done", [req.user.id]);
  res.json({ students: c.students, pending: Math.max(c.assignments - d.c, 0), pending_lists: pl.n, pct: a.t ? Math.round(a.p / a.t * 100) : null });
}));

// ---------- announcements ----------
app.get("/api/announcements", need, A(async (req, res) => res.json(await q("SELECT id,title,body,pinned,created_at FROM announcements ORDER BY pinned DESC, created_at DESC LIMIT 100"))));
app.put("/api/announcements/:id/pin", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q(`UPDATE announcements SET pinned=$1 WHERE id=$2`,[!!req.body.pinned,id]); res.json({ ok: true }); }));
app.post("/api/announcements", needCR, A(async (req, res) => {
  const title = clean(req.body.title, 120);
  if (!title) return res.status(400).json({ error: "Add a title" });
  const r = await one("INSERT INTO announcements(title,body,created_at) VALUES($1,$2,$3) RETURNING id", [title, clean(req.body.body, 2000), Date.now()]);
  await notify({ kind: "announcement", title: "Announcement: " + title, body: clean(req.body.body, 200), tab: "Home", important: true, by: req.user.id });
  res.json({ id: r.id });
}));
app.delete("/api/announcements/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q(`DELETE FROM announcements WHERE id=$1`, [id]); res.json({ ok: true }); }));

// ---------- assignments ----------
app.get("/api/assignments", need, A(async (req, res) => {
  const rows = await q(`SELECT a.id,a.title,a.subject,a.due,a.files_required,
    (SELECT COUNT(*) FROM completions c WHERE c.assignment_id=a.id)::int AS done_count,
    EXISTS(SELECT 1 FROM completions c WHERE c.assignment_id=a.id AND c.user_id=$1) AS done
    FROM assignments a ORDER BY CASE WHEN a.due='' THEN 1 ELSE 0 END, a.due, a.id`, [req.user.id]);
  const t = await one("SELECT COUNT(*)::int AS c FROM users WHERE role='student'");
  res.json({ total_students: t.c, items: rows });
}));
app.post("/api/assignments", needCR, A(async (req, res) => {
  const title = clean(req.body.title, 120), due = clean(req.body.due, 10);
  if (!title) return res.status(400).json({ error: "Add a title" });
  if (due && !validDate(due)) return res.status(400).json({ error: "Invalid due date" });
  const r = await one("INSERT INTO assignments(title,subject,due,created_at,files_required) VALUES($1,$2,$3,$4,true) RETURNING id", [title, clean(req.body.subject, 60), due, Date.now()]);
  await notify({ kind: "assignment", title: "New assignment: " + title, body: (clean(req.body.subject, 60) ? clean(req.body.subject, 60) + " · " : "") + (due ? "Due " + due : "No due date"), tab: "Assignments", by: req.user.id });
  res.json({ id: r.id });
}));
app.delete("/api/assignments/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM assignments WHERE id=$1", [id]); res.json({ ok: true }); }));
app.post("/api/assignments/:id/done", need, A(async (req, res) => {
  const id = intId(req.params.id);
  if (!id || !(await one("SELECT 1 AS x FROM assignments WHERE id=$1", [id]))) return res.status(404).json({ error: "Not found" });
  if(await one("SELECT 1 FROM assignments WHERE id=$1 AND (files_required OR EXISTS(SELECT 1 FROM upload_sets WHERE aid=$1 AND uid=$2 AND submitted))",[id,req.user.id]))return res.status(409).json({error:"Upload files to complete this assignment"});
  if (req.body.done) await q("INSERT INTO completions(user_id,assignment_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [req.user.id, id]);
  else await q("DELETE FROM completions WHERE user_id=$1 AND assignment_id=$2", [req.user.id, id]);
  res.json({ ok: true });
}));

// ---------- students (CR) ----------
app.get("/api/students", needCR, A(async (req, res) => {
  const total = (await one("SELECT COUNT(*)::int AS c FROM assignments")).c;
  const rows = await q(`SELECT u.id,u.username,u.name,u.roll,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='P')::int AS present,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='L')::int AS late,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='A')::int AS absent,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='E')::int AS excused,
    (SELECT COUNT(*) FROM completions c WHERE c.user_id=u.id)::int AS done
    FROM users u WHERE u.role='student'`);
  rows.sort(byRoll);
  res.json({ total_assignments: total, items: rows.map((r) => { const t = r.present + r.late + r.absent; return { ...r, pct: t ? Math.round((r.present + r.late) / t * 100) : null }; }) });
}));
app.post("/api/students", needCR, A(async (req, res) => {
  const username = clean(req.body.username, 30), name = clean(req.body.name, 80), roll = clean(req.body.roll, 20), password = String(req.body.password || ""); 
  const role = req.body.role === "cr" ? "cr" : "student";
  if (!/^[a-z0-9._-]{3,30}$/i.test(username)) return res.status(400).json({ error: "Username: 3-30 letters, numbers, . _ -" });
  if (!name) return res.status(400).json({ error: "Enter a name" });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  const r = await one("INSERT INTO users(username,name,roll,role,pass_hash,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id", [username, name, roll, role, bcrypt.hashSync(password, 10), Date.now()]);
  if (!r) return res.status(409).json({ error: "That username is taken" });
  res.json({ id: r.id });
}));
app.post("/api/students/:id/password", needCR, A(async (req, res) => {
  const pw = String(req.body.password || ""), id = intId(req.params.id);
  if (pw.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  const r = id && await one("UPDATE users SET pass_hash=$1,recovery=NULL,auth_version=auth_version+1 WHERE id=$2 AND role='student' RETURNING id", [bcrypt.hashSync(pw, 10), id]);
  res.status(r ? 200 : 404).json(r ? { ok: true } : { error: "Student not found" });
}));
app.put("/api/students/:id", needCR, A(async (req, res) => {
  const id = intId(req.params.id), name = clean(req.body.name, 80), roll = clean(req.body.roll, 20);
  if (!name) return res.status(400).json({ error: "Enter a name" });
  const r = id && await one("UPDATE users SET name=$1, roll=$2 WHERE id=$3 AND role='student' RETURNING id", [name, roll, id]);
  res.status(r ? 200 : 404).json(r ? { ok: true } : { error: "Student not found" });
}));
app.delete("/api/students/:id", needCR, A(async (req, res) => {
  const id = intId(req.params.id);
  const r = id && await one("DELETE FROM users WHERE id=$1 AND role='student' RETURNING id", [id]);
  res.status(r ? 200 : 404).json(r ? { ok: true } : { error: "Student not found" });
}));

// ---------- subjects ----------
const listSubjects = () => q("SELECT id,name FROM subjects ORDER BY lower(name)");
app.get("/api/subjects", need, A(async (req, res) => res.json(await listSubjects())));
app.post("/api/subjects", needCR, A(async (req, res) => {
  const name = clean(req.body.name, 60);
  if (!name) return res.status(400).json({ error: "Enter a subject name" });
  const r = await one("INSERT INTO subjects(name,created_at) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id", [name, Date.now()]);
  if (!r) return res.status(409).json({ error: "That subject already exists" });
  res.json({ id: r.id });
}));
app.delete("/api/subjects/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM subjects WHERE id=$1", [id]); res.json({ ok: true }); }));

// ---------- attendance (per subject) ----------
app.get("/api/attendance", needCR, A(async (req, res) => {
  const date = validDate(req.query.date) ? req.query.date : today();
  const subjects = await listSubjects();
  let sid = intId(req.query.subject_id);
  if (!sid || !subjects.some((s) => s.id === sid)) sid = subjects.length ? subjects[0].id : null;
  const marks = {};
  if (sid) (await q("SELECT user_id,status FROM attendance WHERE date=$1 AND subject_id=$2", [date, sid])).forEach((r) => { marks[r.user_id] = r.status; });
  const students = await q("SELECT id,name,roll FROM users WHERE role='student'");
  const onLeave = {};
  (await q("SELECT DISTINCT user_id FROM leaves WHERE status='approved' AND from_date<=$1 AND to_date>=$1", [date])).forEach((r) => { onLeave[r.user_id] = true; });
  res.json({ date, subjects, subject_id: sid, students: students.sort(byRoll), marks, on_leave: onLeave });
}));
app.put("/api/attendance", needCR, A(async (req, res) => {
  const date = clean(req.body.date, 10), marks = req.body.marks, sid = intId(req.body.subject_id);
  if (!validDate(date)) return res.status(400).json({ error: "Invalid date" });
  if (date > today()) return res.status(400).json({ error: "Cannot mark a future date" });
  if (!sid || !(await one("SELECT 1 AS x FROM subjects WHERE id=$1", [sid]))) return res.status(400).json({ error: "Choose a subject first" });
  if (!marks || typeof marks !== "object") return res.status(400).json({ error: "Invalid marks" });
  const ups = [], dels = [];
  for (const [k, st] of Object.entries(marks)) {
    const id = intId(k); if (!id) continue;
    if (st === "P" || st === "A" || st === "L" || st === "E") ups.push([id, st]); else if (st === "" || st === null) dels.push(id);
  }
  if (ups.length) await q(`INSERT INTO attendance(date,subject_id,user_id,status)
    SELECT $1, $2, x.uid, x.st FROM unnest($3::int[], $4::text[]) AS x(uid,st) JOIN users u ON u.id=x.uid AND u.role='student'
    ON CONFLICT(date,subject_id,user_id) DO UPDATE SET status=excluded.status`, [date, sid, ups.map((u) => u[0]), ups.map((u) => u[1])]);
  if (dels.length) await q("DELETE FROM attendance WHERE date=$1 AND subject_id=$2 AND user_id = ANY($3::int[])", [date, sid, dels]);
  if (ups.length) { const sb = await one("SELECT name FROM subjects WHERE id=$1", [sid]); await notify({ kind: "attendance", title: "Attendance uploaded: " + sb.name, body: date + " · open the portal to check your attendance", tab: "Attendance", key: "attgen|" + date + "|" + sid, by: req.user.id }); }
  res.json({ ok: true });
}));
// Marks every student with an approved leave on this date as "on leave" (E), unless they were already marked present or late.
app.post("/api/attendance/apply-leaves", needCR, A(async (req, res) => {
  const date = clean(req.body.date, 10), sid = intId(req.body.subject_id);
  if (!validDate(date) || date > today()) return res.status(400).json({ error: "Invalid date" });
  if (!sid || !(await one("SELECT 1 AS x FROM subjects WHERE id=$1", [sid]))) return res.status(400).json({ error: "Choose a subject first" });
  const rows = await q(`INSERT INTO attendance(date,subject_id,user_id,status)
    SELECT $1,$2,u.id,'E' FROM users u WHERE u.role='student' AND EXISTS (SELECT 1 FROM leaves l WHERE l.user_id=u.id AND l.status='approved' AND l.from_date<=$1 AND l.to_date>=$1)
    ON CONFLICT(date,subject_id,user_id) DO UPDATE SET status='E' WHERE attendance.status IN ('A','E') RETURNING user_id`, [date, sid]);
  res.json({ ok: true, count: rows.length });
}));
const pctOf = (p, l, a) => { const t = p + l + a; return t ? Math.round((p + l) / t * 100) : null; };
app.get("/api/attendance/me", need, A(async (req, res) => {
  const records = await q("SELECT a.date,a.status,a.subject_id,s.name AS subject FROM attendance a JOIN subjects s ON s.id=a.subject_id WHERE a.user_id=$1 ORDER BY a.date DESC, lower(s.name) LIMIT 700", [req.user.id]);
  const rows = await q(`SELECT s.id,s.name,
    COUNT(*) FILTER (WHERE a.status='P')::int AS present, COUNT(*) FILTER (WHERE a.status='L')::int AS late, COUNT(*) FILTER (WHERE a.status='A')::int AS absent, COUNT(*) FILTER (WHERE a.status='E')::int AS excused
    FROM attendance a JOIN subjects s ON s.id=a.subject_id WHERE a.user_id=$1 GROUP BY s.id,s.name ORDER BY lower(s.name)`, [req.user.id]);
  const by = rows.map((r) => ({ ...r, pct: pctOf(r.present, r.late, r.absent) }));
  const tot = by.reduce((x, r) => ({ p: x.p + r.present, l: x.l + r.late, a: x.a + r.absent, e: x.e + r.excused }), { p: 0, l: 0, a: 0, e: 0 });
  res.json({ records, by_subject: by, pct: pctOf(tot.p, tot.l, tot.a), totals: tot });
}));

// ---------- reports (CR) ----------
app.get("/api/reports", needCR, A(async (req, res) => {
  const to = validDate(req.query.to) ? req.query.to : today();
  const from = validDate(req.query.from) ? req.query.from : to.slice(0, 8) + "01";
  if (from > to) return res.status(400).json({ error: "The start date must be before the end date" });
  const sid = intId(req.query.subject_id);
  const subjects = (await listSubjects()).filter((s) => !sid || s.id === sid);
  const params = [from, to]; let w = "date>=$1 AND date<=$2";
  if (sid) { params.push(sid); w += " AND subject_id=$3"; }
  const [agg, held, allStu, st] = await Promise.all([
    q(`SELECT user_id,subject_id,
      COUNT(*) FILTER (WHERE status='P')::int AS p, COUNT(*) FILTER (WHERE status='L')::int AS l, COUNT(*) FILTER (WHERE status='A')::int AS a, COUNT(*) FILTER (WHERE status='E')::int AS e
      FROM attendance WHERE ${w} GROUP BY user_id,subject_id`, params),
    q(`SELECT subject_id, COUNT(DISTINCT date)::int AS c FROM attendance WHERE ${w} GROUP BY subject_id`, params),
    q("SELECT id,name,roll FROM users WHERE role='student'"),
    settings()
  ]);
  const students = allStu.sort(byRoll);
  const byStu = {}, bySub = {};
  agg.forEach((r) => {
    (byStu[r.user_id] = byStu[r.user_id] || {})[r.subject_id] = r;
    const x = bySub[r.subject_id] = bySub[r.subject_id] || { p: 0, l: 0, a: 0, e: 0 }; x.p += r.p; x.l += r.l; x.a += r.a; x.e += r.e;
  });
  const heldMap = Object.fromEntries(held.map((h) => [h.subject_id, h.c]));
  const out = {
    from, to, subject_id: sid, min_pct: st.min_pct,
    subjects: subjects.map((s) => { const x = bySub[s.id] || { p: 0, l: 0, a: 0, e: 0 }; return { id: s.id, name: s.name, classes: heldMap[s.id] || 0, avg_pct: pctOf(x.p, x.l, x.a) }; }),
    students: students.map((s) => {
      const by = {}, tot = { p: 0, l: 0, a: 0, e: 0 };
      subjects.forEach((sub) => { const r = (byStu[s.id] || {})[sub.id]; if (r) { by[sub.id] = { p: r.p, l: r.l, a: r.a, e: r.e, pct: pctOf(r.p, r.l, r.a) }; tot.p += r.p; tot.l += r.l; tot.a += r.a; tot.e += r.e; } });
      return { id: s.id, name: s.name, roll: s.roll, by, total: { ...tot, pct: pctOf(tot.p, tot.l, tot.a) } };
    })
  };
  out.trend=await q(`SELECT date,COUNT(*) FILTER(WHERE status='P')::int AS p,COUNT(*) FILTER(WHERE status='L')::int AS l,COUNT(*) FILTER(WHERE status='A')::int AS a,COUNT(*) FILTER(WHERE status='E')::int AS e FROM attendance WHERE ${w} GROUP BY date ORDER BY date`,params);
  // day-by-day register for a single subject
  if (sid) {
    const rows = await q("SELECT date,user_id,status FROM attendance WHERE subject_id=$1 AND date>=$2 AND date<=$3 ORDER BY date", [sid, from, to]);
    const dates = [...new Set(rows.map((r) => r.date))];
    if (dates.length <= 62) {
      const cells = {}; rows.forEach((r) => { (cells[r.user_id] = cells[r.user_id] || {})[r.date] = r.status; });
      out.register = { dates, cells };
    }
  }
  res.json(out);
}));

// ---------- attendance sessions (edit / delete past records, CR) ----------
app.get("/api/attendance/sessions", needCR, A(async (req, res) => {
  res.json(await q(`SELECT a.date,a.subject_id,s.name AS subject,
    COUNT(*) FILTER (WHERE a.status='P')::int AS present, COUNT(*) FILTER (WHERE a.status='L')::int AS late, COUNT(*) FILTER (WHERE a.status='A')::int AS absent, COUNT(*) FILTER (WHERE a.status='E')::int AS excused
    FROM attendance a JOIN subjects s ON s.id=a.subject_id GROUP BY a.date,a.subject_id,s.name ORDER BY a.date DESC, lower(s.name) LIMIT 60`));
}));
app.delete("/api/attendance", needCR, A(async (req, res) => {
  const sid = intId(req.query.subject_id);
  if (!validDate(req.query.date) || !sid) return res.status(400).json({ error: "Invalid session" });
  await q("DELETE FROM attendance WHERE date=$1 AND subject_id=$2", [req.query.date, sid]);
  res.json({ ok: true });
}));

// ---------- timetable ----------
const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const optSubject = async (v) => { const id = intId(v); return id && (await one("SELECT 1 AS x FROM subjects WHERE id=$1", [id])) ? id : null; };
app.get("/api/timetable", need, A(async (req, res) => res.json(await q(`SELECT t.id,t.day,t.t_start AS start,t.t_end AS finish,t.subject_id,
  COALESCE(NULLIF(t.title,''),s.name,'Class') AS title,t.room,t.teacher FROM timetable t LEFT JOIN subjects s ON s.id=t.subject_id ORDER BY t.day,t.t_start`))));
app.post("/api/timetable", needCR, A(async (req, res) => {
  const day = parseInt(req.body.day, 10), start = clean(req.body.start, 5), end = clean(req.body.finish, 5), title = clean(req.body.title, 60);
  const sid = await optSubject(req.body.subject_id);
  if (!(day >= 1 && day <= 7)) return res.status(400).json({ error: "Choose a day" });
  if (!validTime(start) || !validTime(end) || start >= end) return res.status(400).json({ error: "Enter a valid start and end time" });
  if (!sid && !title) return res.status(400).json({ error: "Choose a subject or type a title" });
  const r = await one("INSERT INTO timetable(day,t_start,t_end,subject_id,title,room,teacher) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id", [day, start, end, sid, title, clean(req.body.room, 30), clean(req.body.teacher, 60)]);
  res.json({ id: r.id });
}));
app.delete("/api/timetable/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM timetable WHERE id=$1", [id]); res.json({ ok: true }); }));

// ---------- resources ----------
app.get("/api/resources", need, A(async (req, res) => res.json(await q("SELECT r.id,r.title,r.url,r.created_at,s.name AS subject FROM resources r LEFT JOIN subjects s ON s.id=r.subject_id ORDER BY r.created_at DESC LIMIT 200"))));
app.post("/api/resources", needCR, A(async (req, res) => {
  const title = clean(req.body.title, 120), url = clean(req.body.url, 500);
  if (!title) return res.status(400).json({ error: "Add a title" });
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return res.status(400).json({ error: "Enter a full link starting with http:// or https://" });
  const r = await one("INSERT INTO resources(title,url,subject_id,created_at) VALUES($1,$2,$3,$4) RETURNING id", [title, url, await optSubject(req.body.subject_id), Date.now()]);
  res.json({ id: r.id });
}));
app.delete("/api/resources/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q(`DELETE FROM resources WHERE id=$1`, [id]); res.json({ ok: true }); }));

// ---------- exams and marks ----------
app.get("/api/exams", need, A(async (req, res) => {
  const cr = req.user.role === "cr";
  const rows = await q(`SELECT e.id,e.title,e.date,e.max_marks,e.subject_id,s.name AS subject,
    (SELECT score FROM marks m WHERE m.exam_id=e.id AND m.user_id=$1) AS score
    ${cr ? ",(SELECT COUNT(*)::int FROM marks m WHERE m.exam_id=e.id) AS graded,(SELECT AVG(score) FROM marks m WHERE m.exam_id=e.id) AS avg" : ""}
    FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id ORDER BY e.date DESC, e.id DESC`, [req.user.id]);
  res.json(rows);
}));
app.post("/api/exams", needCR, A(async (req, res) => {
  const title = clean(req.body.title, 120), date = clean(req.body.date, 10), max = req.body.max_marks === "" || req.body.max_marks == null ? 100 : Number(req.body.max_marks);
  if (!title) return res.status(400).json({ error: "Add a title" });
  if (!validDate(date)) return res.status(400).json({ error: "Choose the exam date" });
  if (!(max > 0 && max <= 1000)) return res.status(400).json({ error: "Total marks must be between 1 and 1000" });
  const r = await one("INSERT INTO exams(title,subject_id,date,max_marks,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id", [title, await optSubject(req.body.subject_id), date, max, Date.now()]);
  await notify({ kind: "exam", title: "Exam announced: " + title, body: "Date " + date + " · out of " + max + " marks", tab: "Exams", important: true, by: req.user.id });
  res.json({ id: r.id });
}));
app.delete("/api/exams/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM exams WHERE id=$1", [id]); res.json({ ok: true }); }));
app.get("/api/exams/:id/marks", needCR, A(async (req, res) => {
  const id = intId(req.params.id);
  const exam = id && await one("SELECT e.id,e.title,e.date,e.max_marks,s.name AS subject FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.id=$1", [id]);
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  const students = await q("SELECT u.id,u.name,u.roll,m.score FROM users u LEFT JOIN marks m ON m.user_id=u.id AND m.exam_id=$1 WHERE u.role='student'", [id]);
  res.json({ exam, students: students.sort(byRoll) });
}));
app.put("/api/exams/:id/marks", needCR, A(async (req, res) => {
  const id = intId(req.params.id), scores = req.body.scores;
  const exam = id && await one("SELECT max_marks FROM exams WHERE id=$1", [id]);
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  if (!scores || typeof scores !== "object") return res.status(400).json({ error: "Invalid marks" });
  const ups = [], dels = [];
  for (const [k, v] of Object.entries(scores)) {
    const uid = intId(k); if (!uid) continue;
    if (v === "" || v === null) { dels.push(uid); continue; }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > exam.max_marks) return res.status(400).json({ error: "Marks must be between 0 and " + exam.max_marks });
    ups.push([uid, n]);
  }
  if (ups.length) await q(`INSERT INTO marks(exam_id,user_id,score) SELECT $1, x.uid, x.sc FROM unnest($2::int[], $3::float8[]) AS x(uid,sc)
    JOIN users u ON u.id=x.uid AND u.role='student' ON CONFLICT(exam_id,user_id) DO UPDATE SET score=excluded.score`, [id, ups.map((u) => u[0]), ups.map((u) => u[1])]);
  if (dels.length) await q("DELETE FROM marks WHERE exam_id=$1 AND user_id = ANY($2::int[])", [id, dels]);
  if (ups.length) { const ex = await one("SELECT title FROM exams WHERE id=$1", [id]); await notify({ kind: "result", title: "Result announced: " + ex.title, body: "Open Exams to see your marks.", tab: "Exams", important: true, key: "result|" + id, by: req.user.id }); }
  res.json({ ok: true });
}));

// ---------- leave requests ----------
app.get("/api/leaves", need, A(async (req, res) => {
  const cr = req.user.role === "cr";
  res.json(await q(`SELECT l.id,l.from_date,l.to_date,l.reason,l.kind,l.status,l.note,l.created_at,u.name,u.roll FROM leaves l JOIN users u ON u.id=l.user_id
    ${cr ? "" : "WHERE l.user_id=$1"} ORDER BY CASE WHEN l.status='pending' THEN 0 ELSE 1 END, l.created_at DESC LIMIT 200`, cr ? [] : [req.user.id]));
}));
app.post("/api/leaves", need, A(async (req, res) => {
  if (req.user.role === "cr") return res.status(403).json({ error: "Only students request leave" });
  const from = clean(req.body.from_date, 10), to = clean(req.body.to_date, 10), reason = clean(req.body.reason, 300);
  const kind = ["Sick", "Personal", "Family", "Event", "Other"].includes(req.body.kind) ? req.body.kind : "Personal";
  if (!validDate(from) || !validDate(to) || from > to) return res.status(400).json({ error: "Choose valid dates (start before end)" });
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 60) return res.status(400).json({ error: "A leave can be at most 60 days" });
  if (!reason) return res.status(400).json({ error: "Write a reason" });
  if ((await one("SELECT COUNT(*)::int AS n FROM leaves WHERE user_id=$1 AND status='pending'", [req.user.id])).n >= 5) return res.status(400).json({ error: "You already have 5 pending requests" });
  const r = await one("INSERT INTO leaves(user_id,from_date,to_date,reason,kind,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id", [req.user.id, from, to, reason, kind, Date.now()]);
  res.json({ id: r.id });
}));
app.put("/api/leaves/:id", needCR, A(async (req, res) => {
  const id = intId(req.params.id), st = req.body.status;
  if (!id || !["approved", "rejected", "pending"].includes(st)) return res.status(400).json({ error: "Invalid status" });
  const r = await one("UPDATE leaves SET status=$1, note=$2 WHERE id=$3 RETURNING id", [st, clean(req.body.note, 200), id]);
  res.status(r ? 200 : 404).json(r ? { ok: true } : { error: "Request not found" });
}));
app.delete("/api/leaves/:id", need, A(async (req, res) => {
  const id = intId(req.params.id); if (!id) return res.json({ ok: true });
  if (req.user.role === "cr") await q("DELETE FROM leaves WHERE id=$1", [id]);
  else await q("DELETE FROM leaves WHERE id=$1 AND user_id=$2 AND status='pending'", [id, req.user.id]);
  res.json({ ok: true });
}));

// ---------- subjects: rename ----------
app.put("/api/subjects/:id", needCR, A(async (req, res) => {
  const id = intId(req.params.id), name = tidy(req.body.name).slice(0, 60);
  if (!id || !(await one("SELECT 1 AS x FROM subjects WHERE id=$1", [id]))) return res.status(404).json({ error: "Subject not found" });
  if (!name) return res.status(400).json({ error: "Enter a subject name" });
  if (await one("SELECT 1 AS x FROM subjects WHERE lower(name)=lower($1) AND id<>$2", [name, id])) return res.status(409).json({ error: "Another subject already has that name" });
  await q("UPDATE subjects SET name=$1 WHERE id=$2", [name, id]);
  res.json({ ok: true });
}));

// ---------- attendance: move a whole session to another subject (and/or date) ----------
app.put("/api/attendance/session", needCR, A(async (req, res) => {
  const date = clean(req.body.date, 10), from = intId(req.body.from_subject_id), to = intId(req.body.to_subject_id);
  const nd = req.body.new_date ? clean(req.body.new_date, 10) : date;
  if (!validDate(date) || !validDate(nd) || !from || !to) return res.status(400).json({ error: "Invalid session" });
  if (nd > today()) return res.status(400).json({ error: "Cannot move a session to a future date" });
  if (!(await one("SELECT 1 AS x FROM subjects WHERE id=$1", [to]))) return res.status(404).json({ error: "Subject not found" });
  if (date === nd && from === to) return res.json({ ok: true, moved: 0 });
  const clash = await one("SELECT COUNT(*)::int AS n FROM attendance WHERE date=$1 AND subject_id=$2", [nd, to]);
  if (clash.n && !req.body.merge) return res.status(409).json({ error: "clash", message: "That subject already has attendance on that date.", existing: clash.n });
  const moved = await q(`WITH moved AS (DELETE FROM attendance WHERE date=$1 AND subject_id=$2 RETURNING user_id,status)
    INSERT INTO attendance(date,subject_id,user_id,status) SELECT $3,$4,user_id,status FROM moved
    ON CONFLICT(date,subject_id,user_id) DO UPDATE SET status=excluded.status RETURNING user_id`, [date, from, nd, to]);
  res.json({ ok: true, moved: moved.length });
}));

// ---------- self-marking: the CR opens a session with a code, students in class enter it ----------
const newCode = () => String(crypto.randomInt(0, 10000)).padStart(4, "0");
const sessionCode=(o,now)=>require('./live').code(o,now,JWT_SECRET);
const sessState = (x, now) => (x.closed ? "closed" : now >= x.closes_at ? "expired" : "open");
app.post("/api/attendance/open", needCR, A(async (req, res) => {
  const sid = intId(req.body.subject_id), date = validDate(req.body.date) ? req.body.date : today();
  const mins = Math.min(Math.max(parseInt(req.body.minutes, 10) || 15, 2), 180);
  const late = Math.min(Math.max(parseInt(req.body.late_after, 10) || 0, 0), mins);
  if (date !== today()) return res.status(400).json({ error: "Self-marking can only be opened for today" });
  if (!sid || !(await one("SELECT 1 AS x FROM subjects WHERE id=$1", [sid]))) return res.status(400).json({ error: "Choose a subject first" });
  const mode = "code", venue=req.body.venue||"Classroom", rotating=req.body.rotating===true;
  const prompt=clean(req.body.prompt,140),solution=clean(req.body.solution,60).toLowerCase();
  if(!["Classroom","Online","Hybrid"].includes(venue)||!!prompt!==!!solution)
    return res.status(400).json({error:"Choose a format and fill both question and answer, or leave both blank."});
  const now = Date.now();
  await q("UPDATE open_sessions SET closed=true WHERE subject_id=$1 AND date=$2 AND NOT closed", [sid, date]);
  const r = await one("INSERT INTO open_sessions(subject_id,date,code,opened_at,closes_at,late_after,mode,venue,rotating,prompt,solution) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,code,opened_at,rotating",[sid,date,newCode(),now,now+mins*60000,late,mode,venue,rotating,prompt,solution]);
  const sbn = await one("SELECT name FROM subjects WHERE id=$1", [sid]);
  await notify({ kind: "attendance_open", title: venue+" attendance: " + sbn.name, body: "Enter the class code in the portal now to mark yourself present (open for " + mins + " min).", tab: "Attendance", important: true, key: "open|" + r.id, by: req.user.id });
  res.json({ id: r.id, code: sessionCode(r,Date.now()) });
}));
app.get("/api/attendance/open", need, A(async (req, res) => {
  const now = Date.now(), cr = req.user.role === "cr";
  const rows = await q(`SELECT o.id,o.subject_id,s.name AS subject,o.date,o.code,o.opened_at,o.closes_at,o.late_after,o.closed,o.mode,o.venue,o.rotating,o.prompt,
    (SELECT COUNT(*)::int FROM self_marks m WHERE m.session_id=o.id) AS verified,
    (SELECT COUNT(*)::int FROM attendance a WHERE a.date=o.date AND a.subject_id=o.subject_id AND a.status IN ('P','L')) AS marked,
    (SELECT status FROM attendance a WHERE a.date=o.date AND a.subject_id=o.subject_id AND a.user_id=$1) AS mine
    FROM open_sessions o JOIN subjects s ON s.id=o.subject_id WHERE o.date=$2 ORDER BY o.opened_at DESC LIMIT 20`, [req.user.id, today()]);
  const total = (await one("SELECT COUNT(*)::int AS n FROM users WHERE role='student'")).n;
  const list = rows.map((x) => ({ id: x.id, subject_id: x.subject_id, subject: x.subject, date: x.date, opened_at: x.opened_at, closes_at: x.closes_at, late_after: x.late_after,
    state: sessState(x, now), marked: x.marked, total, mine: x.mine || "", mode: x.mode,verified:x.verified, venue:x.venue,rotating:x.rotating,prompt:x.prompt,...(cr ? { code: sessionCode(x,now), code_until:x.rotating?Math.min(x.closes_at,x.opened_at+60000*(1+Math.floor((now-x.opened_at)/60000))):x.closes_at } : {}) }));
  res.json({ now, items: cr ? list : list.filter((x) => x.state === "open") });
}));
app.post("/api/attendance/open/:id/close", needCR, A(async (req, res) => {
  const id = intId(req.params.id), o = id && await one("UPDATE open_sessions SET closed=true WHERE id=$1 RETURNING date,subject_id", [id]);
  if (!o) return res.status(404).json({ error: "Session not found" });
  let absent = 0;
  if (req.body.mark_absent) {
    const r = await q(`INSERT INTO attendance(date,subject_id,user_id,status)
      SELECT $1,$2,u.id, CASE WHEN EXISTS (SELECT 1 FROM leaves l WHERE l.user_id=u.id AND l.status='approved' AND l.from_date<=$1 AND l.to_date>=$1) THEN 'E' ELSE 'A' END
      FROM users u WHERE u.role='student' ON CONFLICT(date,subject_id,user_id) DO NOTHING RETURNING user_id`, [o.date, o.subject_id]);
    absent = r.length;
  }
  res.json({ ok: true, absent });
}));
// CR session controls: rotating a code does not change accepted marks.
app.post("/api/attendance/open/:id/control",needCR,A(async(req,res)=>{
  const id=intId(req.params.id),now=Date.now(),action=req.body.action;
  if(!id||!["rotate","extend"].includes(action)) return res.status(400).json({error:"Invalid action"});
  const o=await one("SELECT id,closed,code,closes_at,rotating,opened_at FROM open_sessions WHERE id=$1",[id]);
  if(!o||o.closed||o.closes_at<=now) return res.status(409).json({error:"Session is no longer active"});
  let fresh=newCode();while(sessionCode({...o,code:fresh},now)===sessionCode(o,now)) fresh=newCode();
  const r=action==="rotate"
    ?await one("UPDATE open_sessions SET code=$2 WHERE id=$1 AND NOT closed AND closes_at>$3 RETURNING id,code,closes_at,rotating,opened_at",[id,fresh,now])
    :await one("UPDATE open_sessions SET closes_at=LEAST(closes_at+300000,opened_at+10800000) WHERE id=$1 AND NOT closed AND closes_at>$2 RETURNING id,code,closes_at,rotating,opened_at",[id,now]);
  if(!r)return res.status(409).json({error:"Session is no longer active"});
  res.json({...r,code:sessionCode(r,Date.now())});
}));
app.post("/api/attendance/self", need, A(async (req, res) => {
  if (req.user.role !== "student") return res.status(403).json({ error: "Only students mark themselves" });
  const id = intId(req.body.id), code = clean(req.body.code, 8);
  if (await throttled("self|" + req.user.id+"|"+id)) return res.status(429).json({ error: "Too many tries. Wait 15 minutes." });
  const o = id && await one("SELECT o.id,o.code,o.venue,o.rotating,o.solution,o.subject_id,o.date,o.closed,o.closes_at,o.opened_at,o.late_after,s.name AS subject FROM open_sessions o JOIN subjects s ON s.id=o.subject_id WHERE o.id=$1", [id]);
  if (!o || o.closed || Date.now() >= o.closes_at || o.date !== today()) return res.status(400).json({ error: "This attendance session is closed" });
  if (!/^\d{4}$/.test(code)||code !== sessionCode(o,Date.now())) return res.status(400).json({ error: "Wrong code. Ask your CR for the current code." });
  const now=Date.now();
  const channel=o.venue==="Hybrid"?req.body.channel:o.venue;
  if(!["Classroom","Online"].includes(channel))return res.status(400).json({error:"Choose how you are attending."});
  if(o.solution&&clean(req.body.answer,61).toLowerCase()!==o.solution)return res.status(400).json({error:"Check your lesson answer and try again."});
  const st=o.late_after>0&&now>o.opened_at+o.late_after*60000?"L":"P";
  // Recheck the active session and code at write time, lock it against close/rotate.
  // Preserve a CR's existing present, late or approved leave marks.
  const marked=await one(`WITH live AS (
    SELECT id,date,subject_id FROM open_sessions WHERE id=$1 AND code=$2 AND NOT closed AND closes_at>$3 FOR UPDATE
  ), mark AS (
    INSERT INTO attendance(date,subject_id,user_id,status) SELECT date,subject_id,$4,$5 FROM live
    ON CONFLICT(date,subject_id,user_id) DO UPDATE SET status=excluded.status WHERE attendance.status='A'
    RETURNING status
  ), receipt AS (
    INSERT INTO self_marks(session_id,user_id,at,channel)
    SELECT id,$4,$3,$6 FROM live WHERE EXISTS(SELECT 1 FROM mark)
    ON CONFLICT(session_id,user_id) DO UPDATE SET at=excluded.at,channel=excluded.channel RETURNING session_id
  ) SELECT status FROM mark`,[id,o.code,now,req.user.id,st,channel]);
  if(!marked){
    const active=await one("SELECT id FROM open_sessions WHERE id=$1 AND code=$2 AND NOT closed AND closes_at>$3",[id,o.code,Date.now()]);
    if(!active)return res.status(409).json({error:"Session closed or code changed. Ask your CR."});
    const cur=await one("SELECT status FROM attendance WHERE date=$1 AND subject_id=$2 AND user_id=$3",[o.date,o.subject_id,req.user.id]);
    if(!cur)return res.status(409).json({error:"Attendance changed. Please try again."});
    return res.json({ok:true,status:cur.status,already:true,subject:o.subject});
  }
  await q("DELETE FROM throttle WHERE key=$1",["self|"+req.user.id+"|"+id]);
  res.json({ok:true,status:marked.status,subject:o.subject});
}));

// ---------- bulk add students (paste a list) ----------
app.post("/api/students/bulk", needCR, A(async (req, res) => {
  const text = String(req.body.text || "").slice(0, 20000), pw = String(req.body.password || "");
  if (pw.length < 6) return res.status(400).json({ error: "Default password must be at least 6 characters" });
  const hash = bcrypt.hashSync(pw, 10), made = [], skipped = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 200);
  for (const line of lines) {
    const m = line.match(/^([A-Za-z0-9._\/-]*\d[A-Za-z0-9._\/-]*)\s*[,;\t -]\s*(.+)$/) || line.match(/^(.+?)\s*[,;\t]\s*([A-Za-z0-9._\/-]*\d[A-Za-z0-9._\/-]*)$/) && [0, line.split(/[,;\t]/)[1].trim(), line.split(/[,;\t]/)[0].trim()];
    const roll = m ? clean(m[1], 20) : "", name = clean(m ? m[2] : line, 80);
    if (!name) { skipped.push(line); continue; }
    let base = (roll || name.split(" ")[0]).toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 26) || "student", uname = base, n = 1, row = null;
    while (!row && n < 50) {
      row = await one("INSERT INTO users(username,name,roll,role,pass_hash,created_at) VALUES($1,$2,$3,'student',$4,$5) ON CONFLICT DO NOTHING RETURNING id", [uname.length >= 3 ? uname : uname + "000", name, roll, hash, Date.now()]);
      if (!row) uname = base + (++n);
    }
    if (row) made.push({ name, roll, username: uname.length >= 3 ? uname : uname + "000" }); else skipped.push(line);
  }
  res.json({ made, skipped });
}));

// ---------- backup (CR) ----------
app.get("/api/export", needCR, A(async (req, res) => {
  const [users, subjects, attendance, leaves, lists, items] = await Promise.all([
    q("SELECT id,username,name,roll,role FROM users ORDER BY id"), q("SELECT id,name FROM subjects ORDER BY id"),
    q("SELECT date,subject_id,user_id,status FROM attendance ORDER BY date,subject_id,user_id"), q("SELECT user_id,from_date,to_date,kind,reason,status,note FROM leaves ORDER BY id"),
    q("SELECT id,title,description,kind,max_marks,due,self_mark FROM custom_lists ORDER BY id"), q("SELECT list_id,user_id,done,value FROM custom_list_items")
  ]);
  res.set("Content-Disposition", 'attachment; filename="portal-backup-' + today() + '.json"');
  res.json({ exported: today(), users, subjects, attendance, leaves, lists, list_items: items });
}));

// ---------- custom lists (CR builds any list: submissions, fees, forms, marks...) ----------
const LKINDS = ["tick", "marks", "text"];
const listFields = (b) => {
  const kind = LKINDS.includes(b.kind) ? b.kind : "tick", due = clean(b.due, 10);
  const mm = kind === "marks" ? (b.max_marks === "" || b.max_marks == null ? 100 : Number(b.max_marks)) : null;
  return { title: clean(b.title, 120), description: clean(b.description, 300), kind, due: validDate(due) ? due : "", max: mm, self: !!b.self_mark && kind !== "marks" };
};
app.get("/api/lists", need, A(async (req, res) => {
  if (req.user.role === "cr") {
    return res.json(await q(`SELECT l.id,l.title,l.description,l.kind,l.max_marks,l.due,l.self_mark,l.created_at,
      (SELECT COUNT(*)::int FROM custom_list_items i WHERE i.list_id=l.id) AS members,
      (SELECT COUNT(*)::int FROM custom_list_items i WHERE i.list_id=l.id AND (i.done OR (l.kind='marks' AND i.value<>''))) AS done
      FROM custom_lists l ORDER BY l.created_at DESC, l.id DESC`));
  }
  res.json(await q(`SELECT l.id,l.title,l.description,l.kind,l.max_marks,l.due,l.self_mark,l.created_at,i.done,i.value
    FROM custom_lists l JOIN custom_list_items i ON i.list_id=l.id AND i.user_id=$1 ORDER BY l.created_at DESC, l.id DESC`, [req.user.id]));
}));
app.post("/api/lists", needCR, A(async (req, res) => {
  const f = listFields(req.body);
  if (!f.title) return res.status(400).json({ error: "Give the list a title" });
  if (f.kind === "marks" && !(f.max > 0 && f.max <= 1000)) return res.status(400).json({ error: "Total marks must be between 1 and 1000" });
  const r = await one("INSERT INTO custom_lists(title,description,kind,max_marks,due,self_mark,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id", [f.title, f.description, f.kind, f.max, f.due, f.self, Date.now()]);
  if (f.kind !== "marks") await notify({ kind: "list", title: "New list: " + f.title, body: f.due ? "Due " + f.due : f.description, tab: "Lists", by: req.user.id });
  const ids = Array.isArray(req.body.members) ? req.body.members.map(intId).filter(Boolean) : null;
  await q(`INSERT INTO custom_list_items(list_id,user_id,updated_at) SELECT $1,u.id,$2 FROM users u WHERE u.role='student' ${ids ? "AND u.id = ANY($3::int[])" : ""} ON CONFLICT DO NOTHING`, ids ? [r.id, Date.now(), ids] : [r.id, Date.now()]);
  res.json({ id: r.id });
}));
app.put("/api/lists/:id", needCR, A(async (req, res) => {
  const id = intId(req.params.id), f = listFields(req.body);
  const cur = id && await one("SELECT kind FROM custom_lists WHERE id=$1", [id]);
  if (!cur) return res.status(404).json({ error: "List not found" });
  if (!f.title) return res.status(400).json({ error: "Give the list a title" });
  if (cur.kind === "marks" && !(f.max > 0 && f.max <= 1000)) f.max = 100;
  await q("UPDATE custom_lists SET title=$1, description=$2, due=$3, self_mark=$4, max_marks=CASE WHEN kind='marks' THEN $5 ELSE max_marks END WHERE id=$6", [f.title, f.description, f.due, cur.kind === "marks" ? false : f.self, cur.kind === "marks" ? f.max : null, id]);
  res.json({ ok: true });
}));
app.delete("/api/lists/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM custom_lists WHERE id=$1", [id]); res.json({ ok: true }); }));
app.post("/api/lists/:id/duplicate", needCR, A(async (req, res) => {
  const id = intId(req.params.id), l = id && await one("SELECT * FROM custom_lists WHERE id=$1", [id]);
  if (!l) return res.status(404).json({ error: "List not found" });
  const r = await one("INSERT INTO custom_lists(title,description,kind,max_marks,due,self_mark,created_at) VALUES($1,$2,$3,$4,'',$5,$6) RETURNING id", [clean(l.title + " (copy)", 120), l.description, l.kind, l.max_marks, l.self_mark, Date.now()]);
  await q("INSERT INTO custom_list_items(list_id,user_id,updated_at) SELECT $1,user_id,$2 FROM custom_list_items WHERE list_id=$3", [r.id, Date.now(), id]);
  res.json({ id: r.id });
}));
app.get("/api/lists/:id", needCR, A(async (req, res) => {
  const id = intId(req.params.id), l = id && await one("SELECT id,title,description,kind,max_marks,due,self_mark FROM custom_lists WHERE id=$1", [id]);
  if (!l) return res.status(404).json({ error: "List not found" });
  const rows = await q("SELECT u.id,u.name,u.roll,i.done,i.value,(i.user_id IS NOT NULL) AS member FROM users u LEFT JOIN custom_list_items i ON i.user_id=u.id AND i.list_id=$1 WHERE u.role='student'", [id]);
  res.json({ list: l, rows: rows.sort(byRoll) });
}));
app.put("/api/lists/:id/items", needCR, A(async (req, res) => {
  const id = intId(req.params.id), l = id && await one("SELECT kind,max_marks FROM custom_lists WHERE id=$1", [id]);
  if (!l) return res.status(404).json({ error: "List not found" });
  const items = req.body.items;
  if (!items || typeof items !== "object") return res.status(400).json({ error: "Invalid data" });
  const uid = [], done = [], val = [];
  for (const [k, it] of Object.entries(items)) {
    const u = intId(k); if (!u || !it || typeof it !== "object") continue;
    let v = it.value == null ? "" : clean(it.value, 300);
    if (l.kind === "marks" && v !== "") { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > l.max_marks) return res.status(400).json({ error: "Marks must be between 0 and " + l.max_marks }); v = String(n); }
    uid.push(u); done.push(!!it.done); val.push(v);
  }
  if (uid.length) await q(`INSERT INTO custom_list_items(list_id,user_id,done,value,updated_at) SELECT $1,x.u,x.d,x.v,$5 FROM unnest($2::int[],$3::bool[],$4::text[]) AS x(u,d,v)
    JOIN users us ON us.id=x.u AND us.role='student' ON CONFLICT(list_id,user_id) DO UPDATE SET done=excluded.done, value=excluded.value, updated_at=excluded.updated_at`, [id, uid, done, val, Date.now()]);
  res.json({ ok: true });
}));
app.put("/api/lists/:id/members", needCR, A(async (req, res) => {
  const id = intId(req.params.id);
  if (!id || !(await one("SELECT 1 AS x FROM custom_lists WHERE id=$1", [id]))) return res.status(404).json({ error: "List not found" });
  const list = (v) => (Array.isArray(v) ? v.map(intId).filter(Boolean) : []);
  if (req.body.all) await q("INSERT INTO custom_list_items(list_id,user_id,updated_at) SELECT $1,u.id,$2 FROM users u WHERE u.role='student' ON CONFLICT DO NOTHING", [id, Date.now()]);
  const add = list(req.body.add), remove = list(req.body.remove);
  if (add.length) await q("INSERT INTO custom_list_items(list_id,user_id,updated_at) SELECT $1,u.id,$2 FROM users u WHERE u.role='student' AND u.id = ANY($3::int[]) ON CONFLICT DO NOTHING", [id, Date.now(), add]);
  if (remove.length) await q("DELETE FROM custom_list_items WHERE list_id=$1 AND user_id = ANY($2::int[])", [id, remove]);
  res.json({ ok: true });
}));
app.post("/api/lists/:id/self", need, A(async (req, res) => {
  const id = intId(req.params.id), l = id && await one("SELECT kind,self_mark FROM custom_lists WHERE id=$1", [id]);
  if (!l) return res.status(404).json({ error: "List not found" });
  if (!l.self_mark) return res.status(403).json({ error: "Only the CR can update this list" });
  const value = l.kind === "text" ? clean(req.body.value, 300) : "";
  const r = await one("UPDATE custom_list_items SET done=$1, value=CASE WHEN $4 THEN $2 ELSE value END, updated_at=$3 WHERE list_id=$5 AND user_id=$6 RETURNING list_id", [!!req.body.done, value, Date.now(), l.kind === "text", id, req.user.id]);
  if (!r) return res.status(403).json({ error: "You are not on this list" });
  res.json({ ok: true });
}));

// =====================================================================
// v5: photos, ID card + XP, Wrapped, confession box, lost & found, countdown, marketplace, question of the day
// =====================================================================
const cleanPhoto = (p) => {
  p = String(p || "");
  if (!p) return "";
  const m = p.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  return m && p.length <= 200000 ? p : null;
};
const IMG_TABLES = { user: "users", lost: "lost_found", market: "market" };
app.get("/api/img/:type/:id", need, A(async (req, res) => {
  const t = IMG_TABLES[req.params.type], id = intId(req.params.id);
  if (!t || !id) return res.status(404).end();
  const r = await one(`SELECT photo FROM ${t} WHERE id=$1`, [id]);
  const m = r && r.photo && r.photo.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return res.status(404).end();
  res.set({ "Content-Type": m[1], "Cache-Control": "private, max-age=86400" });
  res.send(Buffer.from(m[2], "base64"));
}));
app.put("/api/me/photo", need, A(async (req, res) => {
  const p = cleanPhoto(req.body.photo);
  if (p === null) return res.status(400).json({ error: "Use a smaller JPG or PNG photo" });
  const u = await one("UPDATE users SET photo=$1 WHERE id=$2 RETURNING *", [p, req.user.id]);
  statCache = null;
  res.json({ user: userOut(u) });
}));

// ---------- XP, levels, badges (computed from what students actually did) ----------
let statCache = null;
const dayNum = (d) => Math.floor(Date.parse(d + "T12:00:00Z") / 864e5);
const LEVEL_XP = 250;
async function allStats() {
  if (statCache && Date.now() - statCache.t < 20000) return statCache.v;
  const [users, att, bySub, days, exams, asgDone, asgTot, lst, quiz, posts, mkt, found] = await Promise.all([
    q("SELECT id,name,roll,(photo<>'') AS has_photo,length(photo) AS pv FROM users WHERE role='student'"),
    q(`SELECT user_id,COUNT(*) FILTER (WHERE status='P')::int AS p,COUNT(*) FILTER (WHERE status='L')::int AS l,COUNT(*) FILTER (WHERE status='A')::int AS a,COUNT(*) FILTER (WHERE status='E')::int AS e FROM attendance GROUP BY user_id`),
    q(`SELECT a.user_id,s.name,COUNT(*) FILTER (WHERE a.status='P')::int AS p,COUNT(*) FILTER (WHERE a.status='L')::int AS l,COUNT(*) FILTER (WHERE a.status='A')::int AS a FROM attendance a JOIN subjects s ON s.id=a.subject_id GROUP BY a.user_id,s.id,s.name`),
    q(`SELECT user_id,date,bool_or(status='A') AS bad,bool_or(status IN ('P','L')) AS ok FROM attendance GROUP BY user_id,date ORDER BY user_id,date`),
    q(`SELECT m.user_id,e.title,COALESCE(s.name,'General') AS subject,m.score/e.max_marks*100 AS pct FROM marks m JOIN exams e ON e.id=m.exam_id LEFT JOIN subjects s ON s.id=e.subject_id`),
    q("SELECT user_id,COUNT(*)::int AS c FROM completions GROUP BY user_id"),
    one("SELECT COUNT(*)::int AS c FROM assignments"),
    q("SELECT i.user_id,COUNT(*)::int AS c FROM custom_list_items i JOIN custom_lists l ON l.id=i.list_id WHERE l.kind<>'marks' AND i.done GROUP BY i.user_id"),
    q("SELECT user_id,date,correct FROM qotd_answers ORDER BY user_id,date"),
    q("SELECT user_id,COUNT(*)::int AS c FROM (SELECT user_id FROM market UNION ALL SELECT user_id FROM lost_found) t GROUP BY user_id"),
    q("SELECT user_id,COUNT(*)::int AS c FROM market GROUP BY user_id"),
    q("SELECT user_id,COUNT(*)::int AS c FROM lost_found WHERE kind='found' GROUP BY user_id")
  ]);
  const [claims, bplay] = await Promise.all([
    q("SELECT user_id,SUM(xp)::int AS c,COUNT(*)::int AS n FROM challenge_claims GROUP BY user_id"),
    q("SELECT p.battle_id,p.user_id,p.score,p.correct FROM battle_players p JOIN battles b ON b.id=p.battle_id WHERE b.status='done' ORDER BY p.battle_id,p.score DESC,p.correct DESC")
  ]);
  const mClaim = new Map(claims.map((r) => [r.user_id, r])), mBat = new Map();
  { let cur = null, rank = 0, n = 0; const grp = new Map(); bplay.forEach((r) => { if (!grp.has(r.battle_id)) grp.set(r.battle_id, []); grp.get(r.battle_id).push(r); });
    grp.forEach((arr) => arr.forEach((r, i) => { const o = mBat.get(r.user_id) || { xp: 0, played: 0, wins: 0 };
      o.played++; o.xp += 10 + r.correct * 5 + (arr.length >= 2 ? [30, 20, 10][i] || 0 : 0); if (i === 0 && arr.length >= 2 && r.score > 0) o.wins++; mBat.set(r.user_id, o); })); }
  const by = (rows) => { const m = new Map(); rows.forEach((r) => { if (!m.has(r.user_id)) m.set(r.user_id, []); m.get(r.user_id).push(r); }); return m; };
  const mAtt = new Map(att.map((r) => [r.user_id, r])), mSub = by(bySub), mDays = by(days), mEx = by(exams), mQ = by(quiz);
  const num = (rows) => new Map(rows.map((r) => [r.user_id, r.c]));
  const mAsg = num(asgDone), mLst = num(lst), mPost = num(posts), mMkt = num(mkt), mFound = num(found);
  const pct = (p, l, a) => (p + l + a ? Math.round((p + l) / (p + l + a) * 100) : null);
  const out = users.map((u) => {
    const a = mAtt.get(u.id) || { p: 0, l: 0, a: 0, e: 0 };
    const subs = (mSub.get(u.id) || []).map((x) => ({ name: x.name, classes: x.p + x.l + x.a, pct: pct(x.p, x.l, x.a) })).filter((x) => x.pct !== null);
    let longest = 0, run = 0;
    const ds = mDays.get(u.id) || [];
    ds.forEach((d) => { if (!d.bad && d.ok) { run++; longest = Math.max(longest, run); } else if (d.bad) run = 0; });
    let current = 0; for (let i = ds.length - 1; i >= 0; i--) { if (ds[i].bad) break; if (ds[i].ok) current++; }
    const ex = mEx.get(u.id) || [], exAvg = ex.length ? Math.round(ex.reduce((s, x) => s + x.pct, 0) / ex.length) : null;
    const bestEx = ex.slice().sort((x, y) => y.pct - x.pct)[0];
    const exSub = {}; ex.forEach((x) => { (exSub[x.subject] = exSub[x.subject] || []).push(x.pct); });
    const bestExSub = Object.entries(exSub).map(([n, v]) => ({ name: n, avg: Math.round(v.reduce((s, y) => s + y, 0) / v.length) })).sort((x, y) => y.avg - x.avg)[0] || null;
    const qs = mQ.get(u.id) || [], qCorrect = qs.filter((x) => x.correct).length;
    let qStreak = 0, qRun = 0, prev = null;
    qs.forEach((x) => { qRun = prev !== null && dayNum(x.date) - prev === 1 ? qRun + 1 : 1; prev = dayNum(x.date); qStreak = Math.max(qStreak, qRun); });
    const s = {
      id: u.id, name: u.name, roll: u.roll, has_photo: u.has_photo, pv: u.pv || 0,
      att: { present: a.p, late: a.l, absent: a.a, leave: a.e, classes: a.p + a.l + a.a, pct: pct(a.p, a.l, a.a) },
      subjects: subs, streak: { longest, current },
      exams: { count: ex.length, avg: exAvg, best: bestEx ? { title: bestEx.title, subject: bestEx.subject, pct: Math.round(bestEx.pct) } : null, best_subject: bestExSub },
      assignments: { done: mAsg.get(u.id) || 0, total: asgTot.c }, lists_done: mLst.get(u.id) || 0,
      quiz: { answered: qs.length, correct: qCorrect, streak: qStreak }, posts: mPost.get(u.id) || 0, found: mFound.get(u.id) || 0
    };
    const cl = mClaim.get(u.id) || { c: 0, n: 0 }, bb = mBat.get(u.id) || { xp: 0, played: 0, wins: 0 };
    s.battles = bb; s.challenges_done = cl.n;
    s.xp = a.p * 10 + a.l * 5 + qCorrect * 15 + (qs.length - qCorrect) * 3 + s.assignments.done * 10 + s.lists_done * 5 + (exAvg || 0) * 2 + longest * 2 + s.posts * 5 + cl.c + bb.xp;
    s.level = Math.floor(s.xp / LEVEL_XP) + 1;
    const P = (c, g) => Math.max(0, Math.min(1, c / g));
    const B = (id, emoji, name, desc, earned, prog, hint) => ({ id, emoji, name, desc, earned: !!earned, prog: earned ? 1 : +(prog || 0).toFixed(2), hint: hint || "" });
    s.badges = [
      B("member", "🎓", "Class Member", "Joined the BS IT 5M portal", true),
      B("perfect", "💯", "Perfect Attendance", "95%+ attendance after 10 classes", s.att.pct !== null && s.att.pct >= 95 && s.att.classes >= 10, (s.att.pct === null ? 0 : P(s.att.pct, 95)) * P(s.att.classes, 10), `${s.att.pct === null ? 0 : s.att.pct}% attendance, ${Math.min(s.att.classes, 10)}/10 classes`),
      B("fire", "🔥", "On Fire", "5 class days in a row without an absence", longest >= 5, P(longest, 5), `${Math.min(longest, 5)}/5 days`),
      B("unstop", "⚡", "Unstoppable", "15 class days in a row without an absence", longest >= 15, P(longest, 15), `${Math.min(longest, 15)}/15 days`),
      B("thinker", "📅", "Daily Thinker", "Answered 5 daily questions", qs.length >= 5, P(qs.length, 5), `${Math.min(qs.length, 5)}/5 answers`),
      B("quiz", "🧠", "Quiz Master", "10 correct daily answers", qCorrect >= 10, P(qCorrect, 10), `${Math.min(qCorrect, 10)}/10 correct`),
      B("scorer", "🏆", "Top Scorer", "80%+ average in exams", exAvg !== null && exAvg >= 80, exAvg === null ? 0 : P(exAvg, 80), exAvg === null ? "No exam marks yet" : `${exAvg}% average`),
      B("hero", "📚", "Homework Hero", "Finished every assignment (3 or more)", asgTot.c >= 3 && s.assignments.done >= asgTot.c, asgTot.c >= 3 ? P(s.assignments.done, asgTot.c) : 0, asgTot.c >= 3 ? `${s.assignments.done}/${asgTot.c} done` : "Needs 3 assignments"),
      B("organized", "✅", "Organized", "Completed 3 lists", s.lists_done >= 3, P(s.lists_done, 3), `${Math.min(s.lists_done, 3)}/3 lists`),
      B("battler", "⚔️", "Battle Ready", "Played a live class battle", bb.played >= 1, P(bb.played, 1), "Join the next battle"),
      B("champ", "👑", "Class Champion", "Won a live class battle", bb.wins >= 1, bb.played ? 0.4 : 0, "Finish 1st in a battle"),
      B("challenger", "🎯", "Challenge Accepted", "Completed a weekly challenge", cl.n >= 1, 0.3, "Finish any weekly challenge"),
      B("samaritan", "🤝", "Good Samaritan", "Posted a found item", s.found >= 1, P(s.found, 1), "Post a found item"),
      B("trader", "🛍️", "Entrepreneur", "Posted in the marketplace", mMkt.get(u.id) >= 1, P(mMkt.get(u.id) || 0, 1), "Post in the marketplace"),
      B("star", "⭐", "Rising Star", "Reached level 2", s.level >= 2, P(s.xp, LEVEL_XP), `${s.xp}/${LEVEL_XP} XP`)
    ];
    return s;
  });
  out.sort((x, y) => y.xp - x.xp || x.name.localeCompare(y.name));
  out.forEach((s, i) => { s.rank = i + 1; });
  statCache = { t: Date.now(), v: out };
  return out;
}
const statOut = (s, of) => ({ ...s, of, level_base: (s.level - 1) * LEVEL_XP, level_next: s.level * LEVEL_XP });
app.get("/api/me/stats", need, A(async (req, res) => {
  let uid = req.user.id;
  if (req.user.role === "cr") { uid = intId(req.query.user_id); if (!uid) return res.json({ stats: null }); }
  const all = await allStats(), s = all.find((x) => x.id === uid);
  res.json({ stats: s ? statOut(s, all.length) : null });
}));
app.get("/api/leaderboard", need, A(async (req, res) => {
  const all = await allStats();
  res.json({ top: all.slice(0, 10).map((s) => ({ id: s.id, name: s.name, roll: s.roll, xp: s.xp, level: s.level, rank: s.rank, has_photo: s.has_photo, pv: s.pv, badges: s.badges.filter((b) => b.earned).length })), total: all.length });
}));

// ---------- confession box (anonymous: the author is never stored) ----------
app.post("/api/confessions", need, A(async (req, res) => {
  if (req.user.role === "cr") return res.status(403).json({ error: "Only students send confessions" });
  const body = clean(req.body.body, 600);
  if (body.length < 5) return res.status(400).json({ error: "Write at least a few words" });
  if (await throttled("conf|" + req.user.id)) return res.status(429).json({ error: "Slow down. Try again in a few minutes." });
  await q("INSERT INTO confessions(body,status,created_at) VALUES($1,'pending',$2)", [body, Date.now()]);
  res.json({ ok: true });
}));
app.get("/api/confessions", need, A(async (req, res) => {
  const cr = req.user.role === "cr", st = ["pending", "approved", "rejected"].includes(req.query.status) ? req.query.status : "approved";
  const rows = await q(`SELECT c.id,c.body,c.status,c.created_at,(SELECT COUNT(*)::int FROM confession_likes l WHERE l.confession_id=c.id) AS likes,
    EXISTS(SELECT 1 FROM confession_likes l WHERE l.confession_id=c.id AND l.user_id=$1) AS liked FROM confessions c WHERE c.status=$2 ORDER BY c.created_at DESC LIMIT 100`, [req.user.id, cr ? st : "approved"]);
  const counts = cr ? await one("SELECT COUNT(*) FILTER (WHERE status='pending')::int AS pending, COUNT(*) FILTER (WHERE status='approved')::int AS approved, COUNT(*) FILTER (WHERE status='rejected')::int AS rejected FROM confessions") : null;
  res.json({ items: rows, counts });
}));
app.put("/api/confessions/:id", needCR, A(async (req, res) => {
  const id = intId(req.params.id), st = req.body.status;
  if (!id || !["approved", "rejected", "pending"].includes(st)) return res.status(400).json({ error: "Invalid status" });
  await q("UPDATE confessions SET status=$1 WHERE id=$2", [st, id]);
  res.json({ ok: true });
}));
app.delete("/api/confessions/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM confessions WHERE id=$1", [id]); res.json({ ok: true }); }));
app.post("/api/confessions/:id/like", need, A(async (req, res) => {
  const id = intId(req.params.id);
  if (!id || !(await one("SELECT 1 AS x FROM confessions WHERE id=$1 AND status='approved'", [id]))) return res.status(404).json({ error: "Not found" });
  const del = await q("DELETE FROM confession_likes WHERE confession_id=$1 AND user_id=$2 RETURNING 1 AS x", [id, req.user.id]);
  if (!del.length) await q("INSERT INTO confession_likes(confession_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [id, req.user.id]);
  res.json({ ok: true });
}));

// ---------- lost & found / marketplace (same shape: posts with an optional photo) ----------
const postRoutes = (path, table, kinds, extra) => {
  const cols = extra.concat([]);
  app.get("/api/" + path, need, A(async (req, res) => {
    res.json(await q(`SELECT p.id,p.kind,p.title,p.description,p.contact,p.status,p.created_at,(p.photo<>'') AS has_photo,${cols.map((c) => "p." + c).join(",")}${cols.length ? "," : ""}u.name AS poster,(p.user_id=$1) AS mine
      FROM ${table} p JOIN users u ON u.id=p.user_id ORDER BY CASE WHEN p.status='open' THEN 0 ELSE 1 END, p.created_at DESC LIMIT 150`, [req.user.id]));
  }));
  app.post("/api/" + path, need, A(async (req, res) => {
    const kind = kinds.includes(req.body.kind) ? req.body.kind : kinds[0], title = clean(req.body.title, 100);
    const photo = cleanPhoto(req.body.photo);
    if (!title) return res.status(400).json({ error: "Add a title" });
    if (photo === null) return res.status(400).json({ error: "That photo is too large. Try another." });
    const contact = clean(req.body.contact, 80);
    if (!contact) return res.status(400).json({ error: "Add how people can contact you" });
    const vals = [req.user.id, kind, title, clean(req.body.description, 500), contact, photo, Date.now()];
    let sql = `INSERT INTO ${table}(user_id,kind,title,description,contact,photo,created_at${cols.length ? "," + cols.join(",") : ""}) VALUES($1,$2,$3,$4,$5,$6,$7${cols.length ? "," + cols.map((c, i) => "$" + (8 + i)).join(",") : ""}) RETURNING id`;
    cols.forEach((c) => vals.push(clean(req.body[c], 40)));
    const r = await one(sql, vals);
    statCache = null;
    res.json({ id: r.id });
  }));
  app.put("/api/" + path + "/:id/status", need, A(async (req, res) => {
    const id = intId(req.params.id), p = id && await one(`SELECT user_id,status FROM ${table} WHERE id=$1`, [id]);
    if (!p) return res.status(404).json({ error: "Not found" });
    if (p.user_id !== req.user.id && req.user.role !== "cr") return res.status(403).json({ error: "Only the poster can change this" });
    await q(`UPDATE ${table} SET status=$1 WHERE id=$2`, [p.status === "open" ? "closed" : "open", id]);
    res.json({ ok: true });
  }));
  app.delete("/api/" + path + "/:id", need, A(async (req, res) => {
    const id = intId(req.params.id), p = id && await one(`SELECT user_id FROM ${table} WHERE id=$1`, [id]);
    if (!p) return res.json({ ok: true });
    if (p.user_id !== req.user.id && req.user.role !== "cr") return res.status(403).json({ error: "Only the poster can delete this" });
    await q(`DELETE FROM ${table} WHERE id=$1`, [id]);
    res.json({ ok: true });
  }));
};
postRoutes("lostfound", "lost_found", ["lost", "found"], []);
postRoutes("market", "market", ["sell", "exchange", "free"], ["price"]);

// ---------- class countdown ----------
const EVENT_KINDS = ["Midterm", "Final", "Presentation", "Quiz", "Assignment", "Holiday", "Event"];
app.get("/api/events", need, A(async (req, res) => res.json(await q("SELECT id,title,kind,date,time FROM events WHERE date>=$1 OR date>=$2 ORDER BY date,time", [today(), new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)]))));
app.post("/api/events", needCR, A(async (req, res) => {
  const title = clean(req.body.title, 100), date = clean(req.body.date, 10), time = clean(req.body.time, 5);
  if (!title) return res.status(400).json({ error: "Add a title" });
  if (!validDate(date)) return res.status(400).json({ error: "Choose a date" });
  if (time && !validTime(time)) return res.status(400).json({ error: "Invalid time" });
  const ek = EVENT_KINDS.includes(req.body.kind) ? req.body.kind : "Event";
  const r = await one("INSERT INTO events(title,kind,date,time,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id", [title, ek, date, time, Date.now()]);
  await notify({ kind: ek === "Presentation" ? "presentation" : ["Midterm", "Final", "Quiz"].includes(ek) ? "exam" : "general", title: ek + " scheduled: " + title, body: date + (time ? " at " + time : ""), tab: "Countdown", important: ek !== "Event" && ek !== "Holiday", by: req.user.id });
  res.json({ id: r.id });
}));
app.delete("/api/events/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM events WHERE id=$1", [id]); res.json({ ok: true }); }));

// ---------- question of the day ----------
const BANK = [
  ["What is the capital of Pakistan?", ["Karachi", "Lahore", "Islamabad", "Peshawar"], 2, "Islamabad has been the capital since the 1960s."],
  ["Which language is used to style web pages?", ["HTML", "CSS", "SQL", "Python"], 1, "CSS controls colors, layout and fonts."],
  ["What is decimal 10 in binary?", ["1000", "1010", "1100", "1001"], 1, "8 + 2 = 10, so 1010."],
  ["Who wrote the words of the Pakistan national anthem?", ["Allama Iqbal", "Faiz Ahmed Faiz", "Hafeez Jalandhari", "Ahmed Faraz"], 2, "Hafeez Jalandhari wrote “Qaumi Tarana”."],
  ["HTTP stands for…", ["HyperText Transfer Protocol", "High Transfer Text Process", "Hyper Tool Transfer Program", "Home Text Transfer Protocol"], 0, "It is the protocol browsers use to talk to web servers."],
  ["Which is the largest planet in our solar system?", ["Saturn", "Earth", "Jupiter", "Neptune"], 2, "Jupiter is more than 1,300 times the volume of Earth."],
  ["SQL is mainly used to…", ["Style pages", "Manage data in databases", "Draw graphics", "Compile C code"], 1, "SQL queries and changes relational data."],
  ["Who founded Microsoft with Paul Allen?", ["Steve Jobs", "Bill Gates", "Linus Torvalds", "Mark Zuckerberg"], 1, "Bill Gates and Paul Allen founded Microsoft in 1975."],
  ["Which data structure works on LIFO?", ["Queue", "Stack", "Array", "Tree"], 1, "Last In, First Out: the last item pushed is popped first."],
  ["K2, in Pakistan, is the ___ highest mountain in the world.", ["Highest", "Second", "Third", "Fifth"], 1, "K2 is the second highest after Mount Everest."],
  ["What is the time complexity of binary search?", ["O(n)", "O(n²)", "O(log n)", "O(1)"], 2, "Each step halves the search range."],
  ["The Islamia University of Bahawalpur is in which province?", ["Sindh", "Punjab", "Balochistan", "KPK"], 1, "Bahawalpur is in southern Punjab."],
  ["Which gas do plants absorb for photosynthesis?", ["Oxygen", "Nitrogen", "Carbon dioxide", "Hydrogen"], 2, "Plants turn CO₂ and water into glucose and oxygen."],
  ["CPU stands for…", ["Central Processing Unit", "Computer Personal Unit", "Central Program Utility", "Core Processing Unit"], 0, "The CPU executes instructions."],
  ["Which keyword declares a constant in JavaScript?", ["var", "let", "const", "static"], 2, "const cannot be reassigned."],
  ["Which is the largest ocean?", ["Atlantic", "Indian", "Arctic", "Pacific"], 3, "The Pacific covers about a third of the Earth."],
  ["What is 2 to the power 8?", ["128", "256", "512", "64"], 1, "2⁸ = 256, the number of values in one byte."],
  ["Which protocol secures websites with encryption?", ["HTTPS", "FTP", "SMTP", "DNS"], 0, "HTTPS = HTTP over TLS."],
  ["What is the smallest prime number?", ["0", "1", "2", "3"], 2, "2 is the smallest and the only even prime."],
  ["Which of these is NOT an operating system?", ["Linux", "Android", "macOS", "Python"], 3, "Python is a programming language."],
  ["Which is the longest river in Pakistan?", ["Jhelum", "Indus", "Ravi", "Chenab"], 1, "The Indus flows through the whole country."],
  ["RAM stands for…", ["Random Access Memory", "Read All Memory", "Rapid Action Module", "Run Access Method"], 0, "RAM is the computer’s fast working memory."],
  ["Git is used for…", ["Version control", "Video editing", "Web hosting", "Drawing"], 0, "Git tracks changes to code over time."],
  ["Which planet is known as the Red Planet?", ["Venus", "Mars", "Mercury", "Saturn"], 1, "Iron oxide on its surface gives Mars its colour."],
  ["Which HTML tag makes the biggest heading?", ["<h6>", "<head>", "<h1>", "<title>"], 2, "<h1> is the top-level heading."],
  ["How many bits are in a byte?", ["4", "8", "16", "32"], 1, "1 byte = 8 bits."],
  ["What is the chemical formula of water?", ["CO₂", "H₂O", "O₂", "NaCl"], 1, "Two hydrogen atoms and one oxygen atom."],
  ["In which city was Quaid-e-Azam Muhammad Ali Jinnah born?", ["Lahore", "Delhi", "Karachi", "Bombay"], 2, "He was born in Karachi in 1876."],
  ["Which company developed the Android operating system?", ["Apple", "Google", "Microsoft", "Nokia"], 1, "Google bought Android Inc. in 2005."]
];
async function questionFor(date) {
  const sched = await one("SELECT * FROM qotd_questions WHERE date=$1 ORDER BY id LIMIT 1", [date]);
  const toQ = (key, qs, opts, c, ex, src) => ({ key, question: qs, options: opts, correct: c, explanation: ex, source: src });
  if (sched) return toQ("q" + sched.id, sched.question, JSON.parse(sched.options), sched.correct, sched.explanation, "CR");
  const custom = await q("SELECT * FROM qotd_questions WHERE date='' ORDER BY id");
  const pool = BANK.map((b, i) => toQ("b" + i, b[0], b[1], b[2], b[3], "Portal")).concat(custom.map((c) => toQ("q" + c.id, c.question, JSON.parse(c.options), c.correct, c.explanation, "CR")));
  return pool[dayNum(date) % pool.length];
}
app.get("/api/qotd", need, A(async (req, res) => {
  const d = today(), Q = await questionFor(d), cr = req.user.role === "cr";
  const mine = await one("SELECT choice,correct FROM qotd_answers WHERE date=$1 AND user_id=$2", [d, req.user.id]);
  const rank = await q("SELECT u.id,u.name,u.roll,a.correct,a.answered_at FROM qotd_answers a JOIN users u ON u.id=a.user_id WHERE a.date=$1 ORDER BY a.correct DESC, a.answered_at ASC LIMIT 15", [d]);
  const board = await q(`SELECT u.id,u.name,u.roll,COUNT(*) FILTER (WHERE a.correct)::int AS correct,COUNT(*)::int AS answered FROM qotd_answers a JOIN users u ON u.id=a.user_id GROUP BY u.id,u.name,u.roll ORDER BY correct DESC, answered DESC, u.name LIMIT 10`);
  const stats = await one("SELECT COUNT(*)::int AS answered, COUNT(*) FILTER (WHERE correct)::int AS correct FROM qotd_answers WHERE date=$1", [d]);
  const all = await allStats(), me = all.find((x) => x.id === req.user.id);
  const out = { date: d, question: Q.question, options: Q.options, source: Q.source, answered: stats.answered, correct_count: stats.correct, ranking: rank, board, my_streak: me ? me.quiz.streak : 0, mine: null };
  if (mine || cr) { out.answer = Q.correct; out.explanation = Q.explanation; }
  if (mine) out.mine = { choice: mine.choice, correct: mine.correct };
  if (cr) out.custom = await q("SELECT id,question,date FROM qotd_questions ORDER BY id DESC LIMIT 50");
  res.json(out);
}));
app.post("/api/qotd/answer", need, A(async (req, res) => {
  if (req.user.role === "cr") return res.status(403).json({ error: "Only students answer" });
  const d = today(), Q = await questionFor(d), choice = parseInt(req.body.choice, 10);
  if (!(choice >= 0 && choice < Q.options.length)) return res.status(400).json({ error: "Pick an answer" });
  const r = await one("INSERT INTO qotd_answers(date,user_id,qkey,choice,correct,answered_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING correct", [d, req.user.id, Q.key, choice, choice === Q.correct, Date.now()]);
  statCache = null;
  if (!r) return res.status(409).json({ error: "You already answered today" });
  res.json({ ok: true, correct: r.correct, answer: Q.correct, explanation: Q.explanation });
}));
app.post("/api/qotd/questions", needCR, A(async (req, res) => {
  const question = clean(req.body.question, 300), opts = (Array.isArray(req.body.options) ? req.body.options : []).map((o) => clean(o, 120)).filter(Boolean), c = parseInt(req.body.correct, 10), date = clean(req.body.date, 10);
  if (!question) return res.status(400).json({ error: "Write the question" });
  if (opts.length < 2 || opts.length > 4) return res.status(400).json({ error: "Give 2 to 4 options" });
  if (!(c >= 0 && c < opts.length)) return res.status(400).json({ error: "Choose the correct option" });
  if (date && !validDate(date)) return res.status(400).json({ error: "Invalid date" });
  const r = await one("INSERT INTO qotd_questions(question,options,correct,explanation,date,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id", [question, JSON.stringify(opts), c, clean(req.body.explanation, 300), date, Date.now()]);
  res.json({ id: r.id });
}));
app.delete("/api/qotd/questions/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM qotd_questions WHERE id=$1", [id]); res.json({ ok: true }); }));

// =====================================================================
// v6: game dashboard (weekly challenges), live class battles
// =====================================================================
const tzOffset = () => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" }).formatToParts(new Date()).find((x) => x.type === "timeZoneName");
  const m = p && p.value.match(/GMT([+-]\d\d):?(\d\d)?/);
  return m ? m[1] + ":" + (m[2] || "00") : "+00:00";
};
const weekInfo = () => {
  const t = today(), dow = (new Date(t + "T12:00:00Z").getUTCDay() + 6) % 7;
  const start = new Date(Date.parse(t + "T12:00:00Z") - dow * 864e5).toISOString().slice(0, 10);
  return { start, ms: Date.parse(start + "T00:00:00" + tzOffset()), days_left: 7 - dow };
};
const CHALLENGES = [
  { key: "show", title: "Show up", desc: "Attend 4 classes this week", goal: 4, xp: 40 },
  { key: "perfect", title: "Perfect week", desc: "Attend a class and no absences this week", goal: 1, xp: 30 },
  { key: "think", title: "Daily thinker", desc: "Answer 5 daily questions", goal: 5, xp: 30 },
  { key: "sharp", title: "Sharp mind", desc: "Get 3 daily questions right", goal: 3, xp: 40 },
  { key: "battle", title: "Battle ready", desc: "Play 2 live class battles", goal: 2, xp: 30 },
  { key: "lists", title: "Get organized", desc: "Tick off 2 lists or submissions", goal: 2, xp: 30 }
];
app.get("/api/game", need, A(async (req, res) => {
  if (req.user.role === "cr") return res.json({ game: null });
  const uid = req.user.id, wk = weekInfo();
  const [att, qa, bt, ls] = await Promise.all([
    one("SELECT COUNT(*) FILTER (WHERE status IN ('P','L'))::int AS cls, COUNT(*) FILTER (WHERE status='A')::int AS abs FROM attendance WHERE user_id=$1 AND date>=$2", [uid, wk.start]),
    one("SELECT COUNT(*)::int AS ans, COUNT(*) FILTER (WHERE correct)::int AS cor FROM qotd_answers WHERE user_id=$1 AND date>=$2", [uid, wk.start]),
    one("SELECT COUNT(*)::int AS n FROM battle_players p JOIN battles b ON b.id=p.battle_id WHERE p.user_id=$1 AND b.date>=$2", [uid, wk.start]),
    one("SELECT COUNT(*)::int AS n FROM custom_list_items i JOIN custom_lists l ON l.id=i.list_id WHERE i.user_id=$1 AND i.done AND l.kind<>'marks' AND i.updated_at>=$2", [uid, wk.ms])
  ]);
  const cur = { show: att.cls, perfect: att.cls >= 1 && att.abs === 0 ? 1 : 0, think: qa.ans, sharp: qa.cor, battle: bt.n, lists: ls.n };
  const claimed = new Set((await q("SELECT ckey FROM challenge_claims WHERE user_id=$1 AND week=$2", [uid, wk.start])).map((r) => r.ckey));
  let fresh = 0;
  for (const c of CHALLENGES) {
    if (cur[c.key] >= c.goal && !claimed.has(c.key)) {
      const r = await q("INSERT INTO challenge_claims(user_id,week,ckey,xp) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1 AS x", [uid, wk.start, c.key, c.xp]);
      if (r.length) { fresh += c.xp; claimed.add(c.key); }
    }
  }
  if (fresh) statCache = null;
  const all = await allStats(), s = all.find((x) => x.id === uid);
  if (!s) return res.json({ game: null });
  const next = s.badges.filter((b) => !b.earned).sort((a, b) => b.prog - a.prog)[0] || null;
  const bt2 = await one("SELECT id,status FROM battles WHERE status IN ('lobby','live') ORDER BY id DESC LIMIT 1");
  res.json({ game: {
    name: s.name, xp: s.xp, level: s.level, level_base: (s.level - 1) * LEVEL_XP, level_next: s.level * LEVEL_XP, rank: s.rank, of: all.length,
    next_badge: next, earned: s.badges.filter((b) => b.earned).length, badges: s.badges.length, fresh_xp: fresh,
    week: { start: wk.start, days_left: wk.days_left },
    challenges: CHALLENGES.map((c) => ({ key: c.key, title: c.title, desc: c.desc, goal: c.goal, xp: c.xp, cur: Math.min(cur[c.key], c.goal), done: claimed.has(c.key) })),
    battle: bt2 || null
  } });
}));

// ---------- live class battles (server-timed, clients poll) ----------
const BGAP = 5000, BLEAD = 3000;
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
async function battleView(b, user) {
  const cr = user.role === "cr", now = Date.now(), qs = JSON.parse(b.questions);
  if (b.status === "live" && now >= b.started_at + b.q_count * (b.secs * 1000 + BGAP)) { await q("UPDATE battles SET status='done' WHERE id=$1 AND status='live'", [b.id]); b.status = "done"; statCache = null; }
  const players = await q("SELECT p.user_id AS id,u.name,p.score,p.correct FROM battle_players p JOIN users u ON u.id=p.user_id WHERE p.battle_id=$1 ORDER BY p.score DESC,p.correct DESC,u.name", [b.id]);
  const mi = players.findIndex((p) => p.id === user.id);
  const out = { now, id: b.id, status: b.status, count: b.q_count, secs: b.secs, players: players.length, joined: mi >= 0,
    board: players.slice(0, b.status === "done" ? 10 : 5).map((p, i) => ({ rank: i + 1, id: p.id, name: p.name, score: p.score, correct: p.correct })),
    me: mi >= 0 ? { rank: mi + 1, score: players[mi].score, correct: players[mi].correct } : null, class_score: players.reduce((s, p) => s + p.score, 0) };
  if (b.status === "lobby") out.names = players.slice(0, 40).map((p) => p.name);
  if (b.status === "live") {
    const slot = b.secs * 1000 + BGAP, el = now - b.started_at;
    if (el < 0) { out.phase = "countdown"; out.starts_at = b.started_at; }
    else {
      const qi = Math.min(Math.floor(el / slot), b.q_count - 1), qStart = b.started_at + qi * slot, qEnd = qStart + b.secs * 1000, Q = qs[qi];
      out.qi = qi; out.phase = now < qEnd ? "question" : "reveal"; out.q_end = qEnd; out.next_at = qStart + slot;
      out.question = { text: Q.question, options: Q.options };
      const mine = await one("SELECT choice,correct,points FROM battle_answers WHERE battle_id=$1 AND user_id=$2 AND qi=$3", [b.id, user.id, qi]);
      out.answered = (await one("SELECT COUNT(*)::int AS n FROM battle_answers WHERE battle_id=$1 AND qi=$2", [b.id, qi])).n;
      if (mine) out.mine = out.phase === "reveal" ? mine : { choice: mine.choice };
      if (out.phase === "reveal" || cr) { out.correct = Q.correct; out.explanation = Q.explanation || ""; }
    }
  }
  return out;
}
app.get("/api/battles/current", need, A(async (req, res) => {
  const b = await one("SELECT * FROM battles ORDER BY id DESC LIMIT 1");
  if (!b || (b.status === "done" && Date.now() - b.created_at > 3600e3)) return res.json({ battle: null, now: Date.now() });
  res.json({ battle: await battleView(b, req.user), now: Date.now() });
}));
app.post("/api/battles", needCR, A(async (req, res) => {
  const count = [5, 10, 15].includes(+req.body.count) ? +req.body.count : 10, secs = [15, 20, 30].includes(+req.body.secs) ? +req.body.secs : 20;
  await q("UPDATE battles SET status='done' WHERE status IN ('lobby','live')");
  const custom = await q("SELECT * FROM qotd_questions");
  const pool = BANK.map((b) => ({ question: b[0], options: b[1], correct: b[2], explanation: b[3] }))
    .concat(custom.map((c) => ({ question: c.question, options: JSON.parse(c.options), correct: c.correct, explanation: c.explanation })));
  const picked = shuffle(pool).slice(0, count);
  const r = await one("INSERT INTO battles(status,q_count,secs,questions,date,created_at) VALUES('lobby',$1,$2,$3,$4,$5) RETURNING id", [picked.length, secs, JSON.stringify(picked), today(), Date.now()]);
  res.json({ id: r.id });
}));
app.post("/api/battles/:id/start", needCR, A(async (req, res) => {
  const id = intId(req.params.id), r = id && await one("UPDATE battles SET status='live', started_at=$1 WHERE id=$2 AND status='lobby' RETURNING id", [Date.now() + BLEAD, id]);
  if (!r) return res.status(409).json({ error: "This battle cannot be started" });
  res.json({ ok: true });
}));
app.post("/api/battles/:id/end", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) { await q("UPDATE battles SET status='done' WHERE id=$1", [id]); statCache = null; } res.json({ ok: true }); }));
app.post("/api/battles/:id/join", need, A(async (req, res) => {
  if (req.user.role === "cr") return res.status(403).json({ error: "Students play, the CR hosts" });
  const id = intId(req.params.id), b = id && await one("SELECT status FROM battles WHERE id=$1", [id]);
  if (!b || b.status === "done") return res.status(409).json({ error: "This battle is over" });
  await q("INSERT INTO battle_players(battle_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [id, req.user.id]);
  res.json({ ok: true });
}));
app.post("/api/battles/:id/answer", need, A(async (req, res) => {
  if (req.user.role === "cr") return res.status(403).json({ error: "Students play, the CR hosts" });
  const id = intId(req.params.id), b = id && await one("SELECT * FROM battles WHERE id=$1", [id]), choice = parseInt(req.body.choice, 10), qi = parseInt(req.body.qi, 10);
  if (!b || b.status !== "live") return res.status(409).json({ error: "No live question" });
  const slot = b.secs * 1000 + BGAP, now = Date.now(), el = now - b.started_at, cur = Math.floor(el / slot);
  const qEnd = b.started_at + cur * slot + b.secs * 1000;
  if (el < 0 || cur !== qi || cur >= b.q_count || now > qEnd + 400) return res.status(409).json({ error: "Too late for this question" });
  const Q = JSON.parse(b.questions)[qi];
  if (!(choice >= 0 && choice < Q.options.length)) return res.status(400).json({ error: "Pick an answer" });
  await q("INSERT INTO battle_players(battle_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [id, req.user.id]);
  const ok = choice === Q.correct, left = Math.max(0, qEnd - now) / (b.secs * 1000), pts = ok ? 100 + Math.round(50 * left) : 0;
  const ins = await q("INSERT INTO battle_answers(battle_id,user_id,qi,choice,correct,points,at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING 1 AS x", [id, req.user.id, qi, choice, ok, pts, now]);
  if (!ins.length) return res.status(409).json({ error: "You already answered" });
  await q("UPDATE battle_players SET score=score+$1, correct=correct+$2 WHERE battle_id=$3 AND user_id=$4", [pts, ok ? 1 : 0, id, req.user.id]);
  res.json({ ok: true });
}));

// ---------- v7: notification centre + report downloads ----------
const NT = require("./notify")({ q, one, today, clean, intId, A, need, needCR, settings, byRoll });
const notify = NT.notify;
NT.register(app);
require("./submissions").register({app,A,need,needCR,today,intId,notify});
require("./mobile").register({app,A,need,needCR,notify,today,validDate,NT,throttled});
require("./reports")({ q, one, today, intId, validDate, byRoll, settings, A, need }).register(app);
app.NT = NT;
PLUS({app,q,one,need,needCR,A,intId,today,validDate,clean,settings,notify});

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
app.use(express.static(path.join(__dirname, "public"), { maxAge: "5m" }));
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Bad request" });
  if(err.message==="Attendance frozen")return res.status(409).json({error:"Attendance frozen. Review the lock in Hub first."});
  console.error(err);
  res.status(500).json({ error: "Server error. Open /api/health on your site to see what is wrong.", code: err.code || undefined });
});
module.exports = app;
