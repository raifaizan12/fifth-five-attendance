"use strict";
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");
const crypto = require("crypto");
const { q, one, exec } = require("./db");

const CLASS_CODE = (process.env.CLASS_CODE || "").trim();
const JWT_SECRET =
  process.env.JWT_SECRET ||
  crypto
    .createHash("sha256")
    .update("portal-jwt:" + (process.env.DATABASE_URL || "dev"))
    .digest("hex");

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
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery TEXT; ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_version integer DEFAULT 0 NOT NULL;
CREATE TABLE IF NOT EXISTS subjects(id SERIAL PRIMARY KEY, name TEXT NOT NULL, created_at DOUBLE PRECISION NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS subjects_name_lower ON subjects(lower(name));
CREATE TABLE IF NOT EXISTS attendance(
  date TEXT NOT NULL,
  subject_id INT REFERENCES subjects(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('P','A','L','E'))
);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS subject_id INT REFERENCES subjects(id) ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS leaves(
  id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  note TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL
);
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
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'Personal';
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false;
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
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY, n INT NOT NULL, t DOUBLE PRECISION NOT NULL);
`;
const SCHEMA2 = `
ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_pkey;
ALTER TABLE attendance ALTER COLUMN subject_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS attendance_uniq ON attendance(date, subject_id, user_id);
CREATE INDEX IF NOT EXISTS attendance_subject ON attendance(subject_id, date);
`;

const DEFAULT_MSG = "The portal is being updated. Please check back soon.";

let ready = null,
  configError = "";
function init() {
  if (!ready)
    ready = (async () => {
      // migrate older single-subject attendance into a "General" subject
      await exec(SCHEMA);
      await exec(require("./submissions").schema);
      if (
        await one(
          "SELECT 1 AS x FROM attendance WHERE subject_id IS NULL LIMIT 1",
        )
      ) {
        await q(
          "INSERT INTO subjects(name,created_at) VALUES('General',$1) ON CONFLICT DO NOTHING",
          [Date.now()],
        );
        await q(
          "UPDATE attendance SET subject_id=(SELECT id FROM subjects WHERE lower(name)='general') WHERE subject_id IS NULL",
        );
      }
      if (!(await one("SELECT to_regclass('public.attendance_uniq') AS r")).r)
        await exec(SCHEMA2);
      // older installs: allow the new 'E' (on leave) status
      if (
        !(await one(
          "SELECT 1 AS x FROM pg_constraint WHERE conname='attendance_status_check' AND pg_get_constraintdef(oid) LIKE '%''E''%'",
        ))
      ) {
        await exec(
          "ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_status_check; ALTER TABLE attendance ADD CONSTRAINT attendance_status_check CHECK(status IN ('P','A','L','E'));",
        );
      }
      const hasCR = await one(
        "SELECT 1 AS x FROM users WHERE role='cr' LIMIT 1",
      );
      if (!hasCR) {
        const pw = process.env.ADMIN_PASSWORD;
        if (!pw) {
          configError =
            "Server is not configured: set ADMIN_PASSWORD in the environment variables and redeploy.";
          return;
        }
        await q(
          "INSERT INTO users(username,name,roll,role,pass_hash,created_at) VALUES($1,$2,'','cr',$3,$4) ON CONFLICT DO NOTHING",
          [
            process.env.ADMIN_USERNAME || "cr",
            "Class Representative",
            bcrypt.hashSync(pw, 10),
            Date.now(),
          ],
        );
      }
      configError = "";
    })().catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}
async function settings() {
  const rows = await q(
    "SELECT key,value FROM settings WHERE key IN ('maint','message','min_pct')",
  );
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const mp = parseInt(m.min_pct, 10);
  return {
    maint: m.maint === "1",
    message: m.message || DEFAULT_MSG,
    min_pct: mp >= 1 && mp <= 100 ? mp : 75,
  };
}
const putSet = (k, v) =>
  q(
    "INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [k, String(v)],
  );

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "320kb" }));
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "geolocation=()",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:",
  });
  next();
});
const A = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
const parseCookies = (h) =>
  Object.fromEntries(
    (h || "")
      .split(";")
      .map((s) => s.trim().split("="))
      .filter((a) => a[0])
      .map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]),
  );
const clean = (s, max) =>
  String(s == null ? "" : s)
    .trim()
    .slice(0, max);
const tidy = (s) =>
  String(s == null ? "" : s)
    .replace(/\s+/g, " ")
    .trim();
const userOut = (u) => ({
  id: u.id,
  username: u.username,
  name: u.name,
  roll: u.roll,
  role: u.role,
  has_photo: !!u.photo,
  pv: (u.photo || "").length,
});
const TZ = process.env.PORTAL_TZ || "Asia/Karachi";
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
const coverList = async () => [];
const byRoll = (a, b) =>
  Number(a.roll.match(/[0-9]+$/)?.[0] || Infinity) -
    Number(b.roll.match(/[0-9]+$/)?.[0] || Infinity) ||
  a.roll.localeCompare(b.roll);
const intId = (v) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n > 0 && n < 2147483647 ? n : null;
};
async function setCookie(req, res, id, v) {
  res.cookie("token", jwt.sign({ id, v }, JWT_SECRET, { expiresIn: "7d" }), {
    httpOnly: true,
    sameSite: "lax",
    secure: req.secure,
    maxAge: 7 * 864e5,
    path: "/",
  });
}

// Open this in the browser (/api/health) to see exactly what is wrong if the portal shows a server error.
app.get("/api/health", async (req, res) => {
  const out = {
    node: process.version,
    has_database_url: !!process.env.DATABASE_URL,
    has_admin_password: !!process.env.ADMIN_PASSWORD,
  };
  try {
    await init();
    out.database = "ok";
    if (configError) out.config = configError;
  } catch (e) {
    out.database =
      "FAILED: " + String(e.code || "") + " " + String(e.message).slice(0, 160);
  }
  res.status(out.database === "ok" ? 200 : 500).json(out);
});
app.use(
  "/api",
  A(async (req, res, next) => {
    await init();
    next();
  }),
);
// CSRF defence: state-changing calls must carry a custom header
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.get("X-Requested-With") !== "portal")
    return res.status(403).json({ error: "Forbidden" });
  next();
});
app.use(
  "/api",
  A(async (req, res, next) => {
    const t = parseCookies(req.headers.cookie).token;
    if (t) {
      try {
        const { id, v } = jwt.verify(t, JWT_SECRET);
        const u = await one(
          "SELECT auth_version,id,name,username,roll,created_at,role,pass_hash" +
            (req.path === "/me" ? ",photo" : "") +
            " FROM users WHERE id=$1",
          [id],
        );
        if (u && v === u.auth_version) req.user = u;
      } catch (e) {
        /* bad token */
      }
    }
    next();
  }),
);
const need = (req, res, next) =>
  req.user ? next() : res.status(401).json({ error: "Please log in" });
const needCR = (req, res, next) =>
  !req.user
    ? res.status(401).json({ error: "Please log in" })
    : req.user.role !== "cr"
      ? res.status(403).json({ error: "Only the CR can do this" })
      : next();

const OPEN = new Set([
  "/portal-logo",
  "/me",
  "/logout",
  "/settings",
  "/login",
  "/register",
]);
app.use(
  "/api",
  A(async (req, res, next) => {
    if (req.user && req.user.role !== "cr" && !OPEN.has(req.path)) {
      const s = await one(
        "SELECT value AS maint FROM settings WHERE key='maint'",
      );
      if (s && s.maint === "1")
        return res
          .status(503)
          .json({ error: "maintenance", message: s.message });
    }
    next();
  }),
);

async function throttled(key) {
  const now = Date.now();
  const r = await one(
    `INSERT INTO throttle(key,n,t) VALUES($1,1,$2) ON CONFLICT(key) DO UPDATE SET
    n=CASE WHEN $2 - throttle.t > 900000 THEN 1 ELSE throttle.n+1 END,
    t=CASE WHEN $2 - throttle.t > 900000 THEN $2 ELSE throttle.t END RETURNING n`,
    [key, now],
  );
  return r.n > 10;
}

app.post(
  "/api/login",
  A(async (req, res) => {
    if (configError) return res.status(500).json({ error: configError });
    const username = clean(req.body.username, 40),
      password = String(req.body.password || "");
    const key = req.ip + "|" + username.toLowerCase();
    if (await throttled(key))
      return res
        .status(429)
        .json({ error: "Too many attempts. Try again in 15 minutes." });
    const u = await one("SELECT * FROM users WHERE lower(username)=lower($1)", [
      username,
    ]);
    if (!u || !bcrypt.compareSync(password, u.pass_hash))
      return res.status(401).json({ error: "Wrong username or password" });
    if (u.role === "cr" && !require("./otp").check(req.body.otp))
      return res
        .status(401)
        .json({ error: "Enter your authenticator code", otp: true });
    const s = await settings();
    if (s.maint && u.role !== "cr")
      return res.status(503).json({ error: "maintenance", message: s.message });
    await q("DELETE FROM throttle WHERE key=$1", [key]);
    await setCookie(req, res, u.id, u.auth_version);
    res.json({ user: userOut(u), settings: s, covers: await coverList() });
  }),
);
app.post(
  "/api/register",
  A(async (req, res) => {
    if (CLASS_CODE && clean(req.body.code, 80) !== CLASS_CODE)
      return res.status(403).json({ error: "Wrong class code" });
    const username = clean(req.body.username, 30),
      name = clean(req.body.name, 80),
      roll = clean(req.body.roll, 20),
      password = String(req.body.password || "");
    if (!/^[a-z0-9._-]{3,30}$/i.test(username))
      return res
        .status(400)
        .json({ error: "Username: 3-30 letters, numbers, . _ -" });
    if (!name) return res.status(400).json({ error: "Enter your name" });
    if (!roll) return res.status(400).json({ error: "Enter your roll number" });
    if (password.length < 6)
      return res
        .status(400)
        .json({ error: "Password must be at least 6 characters" });
    const u = await one(
      "INSERT INTO users(username,name,roll,role,pass_hash,created_at) VALUES($1,$2,$3,'student',$4,$5) ON CONFLICT DO NOTHING RETURNING *",
      [username, name, roll, bcrypt.hashSync(password, 10), Date.now()],
    );
    if (!u) return res.status(409).json({ error: "That username is taken" });
    await setCookie(req, res, u.id, u.auth_version);
    res.json({
      user: userOut(u),
      settings: await settings(),
      covers: await coverList(),
    });
  }),
);
app.post("/api/logout", (req, res) => {
  res.clearCookie("token", { path: "/" });
  res.json({ ok: true });
});
app.get(
  "/api/me",
  A(async (req, res) => {
    const [config, covers] = await Promise.all([
      settings(),
      req.user ? coverList() : [],
    ]);
    res.set("Cache-Control", "no-store").json({
      user: req.user ? userOut(req.user) : null,
      settings: config,
      covers,
    });
  }),
);
app.get(
  "/api/settings",
  A(async (req, res) => res.json(await settings())),
);
app.post(
  "/api/me/password",
  need,
  A(async (req, res) => {
    const cur = String(req.body.current || ""),
      nw = String(req.body.password || "");
    if (!bcrypt.compareSync(cur, req.user.pass_hash))
      return res.status(400).json({ error: "Current password is wrong" });
    if (nw.length < 6)
      return res
        .status(400)
        .json({ error: "New password must be at least 6 characters" });
    await q(
      "UPDATE users SET pass_hash=$1,recovery=NULL,auth_version=auth_version+1 WHERE id=$2",
      [bcrypt.hashSync(nw, 10), req.user.id],
    );
    await setCookie(req, res, req.user.id, req.user.auth_version + 1);
    res.json({ ok: true });
  }),
);
const listSubjects = () =>
  q("SELECT id,name FROM subjects ORDER BY lower(name)");
app.get(
  "/api/subjects",
  need,
  A(async (req, res) => res.json(await listSubjects())),
);
app.post(
  "/api/subjects",
  needCR,
  A(async (req, res) => {
    const name = clean(req.body.name, 60);
    if (!name) return res.status(400).json({ error: "Enter a subject name" });
    const r = await one(
      "INSERT INTO subjects(name,created_at) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",
      [name, Date.now()],
    );
    if (!r)
      return res.status(409).json({ error: "That subject already exists" });
    res.json({ id: r.id });
  }),
);

// ---------- attendance (per subject) ----------
app.get(
  "/api/attendance",
  needCR,
  A(async (req, res) => {
    const date = validDate(req.query.date) ? req.query.date : today();
    const subjects = await listSubjects();
    let sid = intId(req.query.subject_id);
    if (!sid || !subjects.some((s) => s.id === sid))
      sid = subjects.length ? subjects[0].id : null;
    const marks = {};
    if (sid)
      (
        await q(
          "SELECT user_id,status FROM attendance WHERE date=$1 AND subject_id=$2",
          [date, sid],
        )
      ).forEach((r) => {
        marks[r.user_id] = r.status;
      });
    const students = await q(
      "SELECT id,name,roll FROM users WHERE role='student'",
    );
    const onLeave = {};
    (
      await q(
        "SELECT DISTINCT user_id FROM leaves WHERE status='approved' AND from_date<=$1 AND to_date>=$1",
        [date],
      )
    ).forEach((r) => {
      onLeave[r.user_id] = true;
    });
    res.json({
      date,
      subjects,
      subject_id: sid,
      students: students.sort(byRoll),
      marks,
      on_leave: onLeave,
    });
  }),
);
app.put(
  "/api/attendance",
  needCR,
  A(async (req, res) => {
    const date = clean(req.body.date, 10),
      marks = req.body.marks,
      sid = intId(req.body.subject_id);
    if (!validDate(date))
      return res.status(400).json({ error: "Invalid date" });
    if (date > today())
      return res.status(400).json({ error: "Cannot mark a future date" });
    if (!sid || !(await one("SELECT 1 AS x FROM subjects WHERE id=$1", [sid])))
      return res.status(400).json({ error: "Choose a subject first" });
    if (!marks || typeof marks !== "object")
      return res.status(400).json({ error: "Invalid marks" });
    const ups = [],
      dels = [];
    for (const [k, st] of Object.entries(marks)) {
      const id = intId(k);
      if (!id) continue;
      if (st === "P" || st === "A" || st === "L" || st === "E")
        ups.push([id, st]);
      else if (st === "" || st === null) dels.push(id);
    }
    if (ups.length)
      await q(
        `INSERT INTO attendance(date,subject_id,user_id,status)
    SELECT $1, $2, x.uid, x.st FROM unnest($3::int[], $4::text[]) AS x(uid,st) JOIN users u ON u.id=x.uid AND u.role='student'
    ON CONFLICT(date,subject_id,user_id) DO UPDATE SET status=excluded.status`,
        [date, sid, ups.map((u) => u[0]), ups.map((u) => u[1])],
      );
    if (dels.length)
      await q(
        "DELETE FROM attendance WHERE date=$1 AND subject_id=$2 AND user_id = ANY($3::int[])",
        [date, sid, dels],
      );
    res.json({ ok: true });
  }),
);
const pctOf = (p, l, a) => {
  const t = p + l + a;
  return t ? Math.round(((p + l) / t) * 100) : null;
};
app.get(
  "/api/attendance/me",
  need,
  A(async (req, res) => {
    const records = await q(
      "SELECT a.date,a.status,a.subject_id,s.name AS subject FROM attendance a JOIN subjects s ON s.id=a.subject_id WHERE a.user_id=$1 ORDER BY a.date DESC, lower(s.name) LIMIT 700",
      [req.user.id],
    );
    const rows = await q(
      `SELECT s.id,s.name,
    COUNT(*) FILTER (WHERE a.status='P')::int AS present, COUNT(*) FILTER (WHERE a.status='L')::int AS late, COUNT(*) FILTER (WHERE a.status='A')::int AS absent, COUNT(*) FILTER (WHERE a.status='E')::int AS excused
    FROM attendance a JOIN subjects s ON s.id=a.subject_id WHERE a.user_id=$1 GROUP BY s.id,s.name ORDER BY lower(s.name)`,
      [req.user.id],
    );
    const by = rows.map((r) => ({
      ...r,
      pct: pctOf(r.present, r.late, r.absent),
    }));
    const tot = by.reduce(
      (x, r) => ({
        p: x.p + r.present,
        l: x.l + r.late,
        a: x.a + r.absent,
        e: x.e + r.excused,
      }),
      { p: 0, l: 0, a: 0, e: 0 },
    );
    res.json({
      records,
      by_subject: by,
      pct: pctOf(tot.p, tot.l, tot.a),
      totals: tot,
    });
  }),
);

// ---------- reports (CR) ----------
app.get(
  "/api/reports",
  needCR,
  A(async (req, res) => {
    const to = validDate(req.query.to) ? req.query.to : today();
    const from = validDate(req.query.from)
      ? req.query.from
      : to.slice(0, 8) + "01";
    if (from > to)
      return res
        .status(400)
        .json({ error: "The start date must be before the end date" });
    const sid = intId(req.query.subject_id);
    const subjects = (await listSubjects()).filter((s) => !sid || s.id === sid);
    const params = [from, to];
    let w = "date>=$1 AND date<=$2";
    if (sid) {
      params.push(sid);
      w += " AND subject_id=$3";
    }
    const [agg, held, allStu, st] = await Promise.all([
      q(
        `SELECT user_id,subject_id,
      COUNT(*) FILTER (WHERE status='P')::int AS p, COUNT(*) FILTER (WHERE status='L')::int AS l, COUNT(*) FILTER (WHERE status='A')::int AS a, COUNT(*) FILTER (WHERE status='E')::int AS e
      FROM attendance WHERE ${w} GROUP BY user_id,subject_id`,
        params,
      ),
      q(
        `SELECT subject_id, COUNT(DISTINCT date)::int AS c FROM attendance WHERE ${w} GROUP BY subject_id`,
        params,
      ),
      q("SELECT id,name,roll FROM users WHERE role='student'"),
      settings(),
    ]);
    const students = allStu.sort(byRoll);
    const byStu = {},
      bySub = {};
    agg.forEach((r) => {
      (byStu[r.user_id] = byStu[r.user_id] || {})[r.subject_id] = r;
      const x = (bySub[r.subject_id] = bySub[r.subject_id] || {
        p: 0,
        l: 0,
        a: 0,
        e: 0,
      });
      x.p += r.p;
      x.l += r.l;
      x.a += r.a;
      x.e += r.e;
    });
    const heldMap = Object.fromEntries(held.map((h) => [h.subject_id, h.c]));
    const out = {
      from,
      to,
      subject_id: sid,
      min_pct: st.min_pct,
      subjects: subjects.map((s) => {
        const x = bySub[s.id] || { p: 0, l: 0, a: 0, e: 0 };
        return {
          id: s.id,
          name: s.name,
          classes: heldMap[s.id] || 0,
          avg_pct: pctOf(x.p, x.l, x.a),
        };
      }),
      students: students.map((s) => {
        const by = {},
          tot = { p: 0, l: 0, a: 0, e: 0 };
        subjects.forEach((sub) => {
          const r = (byStu[s.id] || {})[sub.id];
          if (r) {
            by[sub.id] = {
              p: r.p,
              l: r.l,
              a: r.a,
              e: r.e,
              pct: pctOf(r.p, r.l, r.a),
            };
            tot.p += r.p;
            tot.l += r.l;
            tot.a += r.a;
            tot.e += r.e;
          }
        });
        return {
          id: s.id,
          name: s.name,
          roll: s.roll,
          by,
          total: { ...tot, pct: pctOf(tot.p, tot.l, tot.a) },
        };
      }),
    };
    out.trend = await q(
      `SELECT date,COUNT(*) FILTER(WHERE status='P')::int AS p,COUNT(*) FILTER(WHERE status='L')::int AS l,COUNT(*) FILTER(WHERE status='A')::int AS a,COUNT(*) FILTER(WHERE status='E')::int AS e FROM attendance WHERE ${w} GROUP BY date ORDER BY date`,
      params,
    );
    // day-by-day register for a single subject
    if (sid) {
      const rows = await q(
        "SELECT date,user_id,status FROM attendance WHERE subject_id=$1 AND date>=$2 AND date<=$3 ORDER BY date",
        [sid, from, to],
      );
      const dates = [...new Set(rows.map((r) => r.date))];
      if (dates.length <= 62) {
        const cells = {};
        rows.forEach((r) => {
          (cells[r.user_id] = cells[r.user_id] || {})[r.date] = r.status;
        });
        out.register = { dates, cells };
      }
    }
    res.json(out);
  }),
);
const LKINDS = ["tick", "marks", "text"];
const listFields = (b) => {
  const kind = LKINDS.includes(b.kind) ? b.kind : "tick",
    due = clean(b.due, 10);
  const mm =
    kind === "marks"
      ? b.max_marks === "" || b.max_marks == null
        ? 100
        : Number(b.max_marks)
      : null;
  return {
    title: clean(b.title, 120),
    description: clean(b.description, 300),
    kind,
    due: validDate(due) ? due : "",
    max: mm,
    self: !!b.self_mark && kind !== "marks",
  };
};
app.get(
  "/api/lists",
  need,
  A(async (req, res) => {
    if (req.user.role === "cr") {
      return res.json(
        await q(`SELECT l.id,l.title,l.description,l.kind,l.max_marks,l.due,l.self_mark,l.created_at,
      (SELECT COUNT(*)::int FROM custom_list_items i WHERE i.list_id=l.id) AS members,
      (SELECT COUNT(*)::int FROM custom_list_items i WHERE i.list_id=l.id AND (i.done OR (l.kind='marks' AND i.value<>''))) AS done
      FROM custom_lists l ORDER BY l.created_at DESC, l.id DESC`),
      );
    }
    res.json(
      await q(
        `SELECT l.id,l.title,l.description,l.kind,l.max_marks,l.due,l.self_mark,l.created_at,i.done,i.value
    FROM custom_lists l JOIN custom_list_items i ON i.list_id=l.id AND i.user_id=$1 ORDER BY l.created_at DESC, l.id DESC`,
        [req.user.id],
      ),
    );
  }),
);
app.post(
  "/api/lists",
  needCR,
  A(async (req, res) => {
    const f = listFields(req.body);
    if (!f.title)
      return res.status(400).json({ error: "Give the list a title" });
    if (f.kind === "marks" && !(f.max > 0 && f.max <= 1000))
      return res
        .status(400)
        .json({ error: "Total marks must be between 1 and 1000" });
    const r = await one(
      "INSERT INTO custom_lists(title,description,kind,max_marks,due,self_mark,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
      [f.title, f.description, f.kind, f.max, f.due, f.self, Date.now()],
    );
    const ids = Array.isArray(req.body.members)
      ? req.body.members.map(intId).filter(Boolean)
      : null;
    await q(
      `INSERT INTO custom_list_items(list_id,user_id,updated_at) SELECT $1,u.id,$2 FROM users u WHERE u.role='student' ${ids ? "AND u.id = ANY($3::int[])" : ""} ON CONFLICT DO NOTHING`,
      ids ? [r.id, Date.now(), ids] : [r.id, Date.now()],
    );
    res.json({ id: r.id });
  }),
);
app.get(
  "/api/lists/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      l =
        id &&
        (await one(
          "SELECT id,title,description,kind,max_marks,due,self_mark FROM custom_lists WHERE id=$1",
          [id],
        ));
    if (!l) return res.status(404).json({ error: "List not found" });
    const rows = await q(
      "SELECT u.id,u.name,u.roll,i.done,i.value,(i.user_id IS NOT NULL) AS member FROM users u LEFT JOIN custom_list_items i ON i.user_id=u.id AND i.list_id=$1 WHERE u.role='student'",
      [id],
    );
    res.json({ list: l, rows: rows.sort(byRoll) });
  }),
);
app.put(
  "/api/lists/:id/items",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      l =
        id &&
        (await one("SELECT kind,max_marks FROM custom_lists WHERE id=$1", [
          id,
        ]));
    if (!l) return res.status(404).json({ error: "List not found" });
    const items = req.body.items;
    if (!items || typeof items !== "object")
      return res.status(400).json({ error: "Invalid data" });
    const uid = [],
      done = [],
      val = [];
    for (const [k, it] of Object.entries(items)) {
      const u = intId(k);
      if (!u || !it || typeof it !== "object") continue;
      let v = it.value == null ? "" : clean(it.value, 300);
      if (l.kind === "marks" && v !== "") {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > l.max_marks)
          return res
            .status(400)
            .json({ error: "Marks must be between 0 and " + l.max_marks });
        v = String(n);
      }
      uid.push(u);
      done.push(!!it.done);
      val.push(v);
    }
    if (uid.length)
      await q(
        `INSERT INTO custom_list_items(list_id,user_id,done,value,updated_at) SELECT $1,x.u,x.d,x.v,$5 FROM unnest($2::int[],$3::bool[],$4::text[]) AS x(u,d,v)
    JOIN users us ON us.id=x.u AND us.role='student' ON CONFLICT(list_id,user_id) DO UPDATE SET done=excluded.done, value=excluded.value, updated_at=excluded.updated_at`,
        [id, uid, done, val, Date.now()],
      );
    res.json({ ok: true });
  }),
);
app.get(
  "/api/announcements",
  need,
  A(async (req, res) =>
    res.json(
      await q(
        "SELECT id,title,body,pinned,created_at FROM announcements ORDER BY pinned DESC, created_at DESC LIMIT 100",
      ),
    ),
  ),
);
app.put(
  "/api/announcements/:id/pin",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id)
      await q(`UPDATE announcements SET pinned=$1 WHERE id=$2`, [
        !!req.body.pinned,
        id,
      ]);
    res.json({ ok: true });
  }),
);
app.post(
  "/api/announcements",
  needCR,
  A(async (req, res) => {
    const title = clean(req.body.title, 120);
    if (!title) return res.status(400).json({ error: "Add a title" });
    const r = await one(
      "INSERT INTO announcements(title,body,created_at) VALUES($1,$2,$3) RETURNING id",
      [title, clean(req.body.body, 2000), Date.now()],
    );
    res.json({ id: r.id });
  }),
);
app.delete(
  "/api/announcements/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id) await q(`DELETE FROM announcements WHERE id=$1`, [id]);
    res.json({ ok: true });
  }),
);

// ---------- assignments ----------
app.get(
  "/api/assignments",
  need,
  A(async (req, res) => {
    const rows = await q(
      `SELECT a.id,a.title,a.subject,a.due,a.files_required,
    (SELECT COUNT(*) FROM completions c WHERE c.assignment_id=a.id)::int AS done_count,
    EXISTS(SELECT 1 FROM completions c WHERE c.assignment_id=a.id AND c.user_id=$1) AS done
    FROM assignments a ORDER BY CASE WHEN a.due='' THEN 1 ELSE 0 END, a.due, a.id`,
      [req.user.id],
    );
    const t = await one(
      "SELECT COUNT(*)::int AS c FROM users WHERE role='student'",
    );
    res.json({ total_students: t.c, items: rows });
  }),
);
app.post(
  "/api/assignments",
  needCR,
  A(async (req, res) => {
    const title = clean(req.body.title, 120),
      due = clean(req.body.due, 10);
    if (!title) return res.status(400).json({ error: "Add a title" });
    if (due && !validDate(due))
      return res.status(400).json({ error: "Invalid due date" });
    const r = await one(
      "INSERT INTO assignments(title,subject,due,created_at,files_required) VALUES($1,$2,$3,$4,true) RETURNING id",
      [title, clean(req.body.subject, 60), due, Date.now()],
    );
    res.json({ id: r.id });
  }),
);
app.delete(
  "/api/assignments/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id) await q("DELETE FROM assignments WHERE id=$1", [id]);
    res.json({ ok: true });
  }),
);
app.post(
  "/api/assignments/:id/done",
  need,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (!id || !(await one("SELECT 1 AS x FROM assignments WHERE id=$1", [id])))
      return res.status(404).json({ error: "Not found" });
    if (
      await one(
        "SELECT 1 FROM assignments WHERE id=$1 AND (files_required OR EXISTS(SELECT 1 FROM upload_sets WHERE aid=$1 AND uid=$2 AND submitted))",
        [id, req.user.id],
      )
    )
      return res
        .status(409)
        .json({ error: "Upload files to complete this assignment" });
    if (req.body.done)
      await q(
        "INSERT INTO completions(user_id,assignment_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [req.user.id, id],
      );
    else
      await q("DELETE FROM completions WHERE user_id=$1 AND assignment_id=$2", [
        req.user.id,
        id,
      ]);
    res.json({ ok: true });
  }),
);

// ---------- students (CR) ----------
app.get(
  "/api/students",
  needCR,
  A(async (req, res) => {
    const total = (await one("SELECT COUNT(*)::int AS c FROM assignments")).c;
    const rows = await q(`SELECT u.id,u.username,u.name,u.roll,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='P')::int AS present,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='L')::int AS late,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='A')::int AS absent,
    (SELECT COUNT(*) FROM attendance a WHERE a.user_id=u.id AND a.status='E')::int AS excused,
    (SELECT COUNT(*) FROM completions c WHERE c.user_id=u.id)::int AS done
    FROM users u WHERE u.role='student'`);
    rows.sort(byRoll);
    res.json({
      total_assignments: total,
      items: rows.map((r) => {
        const t = r.present + r.late + r.absent;
        return {
          ...r,
          pct: t ? Math.round(((r.present + r.late) / t) * 100) : null,
        };
      }),
    });
  }),
);
app.post(
  "/api/students",
  needCR,
  A(async (req, res) => {
    const username = clean(req.body.username, 30),
      name = clean(req.body.name, 80),
      roll = clean(req.body.roll, 20),
      password = String(req.body.password || "");
    const role = "student";
    if (
      !roll ||
      (await one("SELECT 1 FROM users WHERE lower(roll)=lower($1)", [roll]))
    )
      return res.status(409).json({ error: "Enter a unique roll number" });
    if (!/^[a-z0-9._-]{3,30}$/i.test(username))
      return res
        .status(400)
        .json({ error: "Username: 3-30 letters, numbers, . _ -" });
    if (!name) return res.status(400).json({ error: "Enter a name" });
    if (password.length < 6)
      return res
        .status(400)
        .json({ error: "Password must be at least 6 characters" });
    const r = await one(
      "INSERT INTO users(username,name,roll,role,pass_hash,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",
      [username, name, roll, role, bcrypt.hashSync(password, 10), Date.now()],
    );
    if (!r) return res.status(409).json({ error: "That username is taken" });
    res.json({ id: r.id });
  }),
);
app.post(
  "/api/students/:id/password",
  needCR,
  A(async (req, res) => {
    const pw = String(req.body.password || ""),
      id = intId(req.params.id);
    if (pw.length < 6)
      return res
        .status(400)
        .json({ error: "Password must be at least 6 characters" });
    const r =
      id &&
      (await one(
        "UPDATE users SET pass_hash=$1,recovery=NULL,auth_version=auth_version+1 WHERE id=$2 AND role='student' RETURNING id",
        [bcrypt.hashSync(pw, 10), id],
      ));
    res
      .status(r ? 200 : 404)
      .json(r ? { ok: true } : { error: "Student not found" });
  }),
);
app.put(
  "/api/students/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      name = clean(req.body.name, 80),
      roll = clean(req.body.roll, 20);
    if (!name) return res.status(400).json({ error: "Enter a name" });
    if (
      !roll ||
      (await one("SELECT 1 FROM users WHERE lower(roll)=lower($1) AND id<>$2", [
        roll,
        id,
      ]))
    )
      return res.status(409).json({ error: "Enter a unique roll number" });
    const r =
      id &&
      (await one(
        "UPDATE users SET name=$1, roll=$2 WHERE id=$3 AND role='student' RETURNING id",
        [name, roll, id],
      ));
    res
      .status(r ? 200 : 404)
      .json(r ? { ok: true } : { error: "Student not found" });
  }),
);
app.delete(
  "/api/students/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    const r =
      id &&
      (await one(
        "DELETE FROM users WHERE id=$1 AND role='student' RETURNING id",
        [id],
      ));
    res
      .status(r ? 200 : 404)
      .json(r ? { ok: true } : { error: "Student not found" });
  }),
);
app.delete(
  "/api/subjects/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id) await q("DELETE FROM subjects WHERE id=$1", [id]);
    res.json({ ok: true });
  }),
);
app.get(
  "/api/attendance/sessions",
  needCR,
  A(async (req, res) => {
    res.json(
      await q(`SELECT a.date,a.subject_id,s.name AS subject,
    COUNT(*) FILTER (WHERE a.status='P')::int AS present, COUNT(*) FILTER (WHERE a.status='L')::int AS late, COUNT(*) FILTER (WHERE a.status='A')::int AS absent, COUNT(*) FILTER (WHERE a.status='E')::int AS excused
    FROM attendance a JOIN subjects s ON s.id=a.subject_id GROUP BY a.date,a.subject_id,s.name ORDER BY a.date DESC, lower(s.name) LIMIT 60`),
    );
  }),
);
app.delete(
  "/api/attendance",
  needCR,
  A(async (req, res) => {
    const sid = intId(req.query.subject_id);
    if (!validDate(req.query.date) || !sid)
      return res.status(400).json({ error: "Invalid session" });
    await q("DELETE FROM attendance WHERE date=$1 AND subject_id=$2", [
      req.query.date,
      sid,
    ]);
    res.json({ ok: true });
  }),
);

// ---------- timetable ----------
const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const optSubject = async (v) => {
  const id = intId(v);
  return id && (await one("SELECT 1 AS x FROM subjects WHERE id=$1", [id]))
    ? id
    : null;
};
app.get(
  "/api/timetable",
  need,
  A(async (req, res) =>
    res.json(
      await q(`SELECT t.id,t.day,t.t_start AS start,t.t_end AS finish,t.subject_id,
  COALESCE(NULLIF(t.title,''),s.name,'Class') AS title,t.room,t.teacher FROM timetable t LEFT JOIN subjects s ON s.id=t.subject_id ORDER BY t.day,t.t_start`),
    ),
  ),
);
app.post(
  "/api/timetable",
  needCR,
  A(async (req, res) => {
    const day = parseInt(req.body.day, 10),
      start = clean(req.body.start, 5),
      end = clean(req.body.finish, 5),
      title = clean(req.body.title, 60);
    const sid = await optSubject(req.body.subject_id);
    if (!(day >= 1 && day <= 7))
      return res.status(400).json({ error: "Choose a day" });
    if (!validTime(start) || !validTime(end) || start >= end)
      return res
        .status(400)
        .json({ error: "Enter a valid start and end time" });
    if (!sid && !title)
      return res
        .status(400)
        .json({ error: "Choose a subject or type a title" });
    const r = await one(
      "INSERT INTO timetable(day,t_start,t_end,subject_id,title,room,teacher) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
      [
        day,
        start,
        end,
        sid,
        title,
        clean(req.body.room, 30),
        clean(req.body.teacher, 60),
      ],
    );
    res.json({ id: r.id });
  }),
);
app.delete(
  "/api/timetable/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id) await q("DELETE FROM timetable WHERE id=$1", [id]);
    res.json({ ok: true });
  }),
);

// ---------- resources ----------
app.get(
  "/api/resources",
  need,
  A(async (req, res) =>
    res.json(
      await q(
        "SELECT r.id,r.title,r.url,r.created_at,s.name AS subject FROM resources r LEFT JOIN subjects s ON s.id=r.subject_id ORDER BY r.created_at DESC LIMIT 200",
      ),
    ),
  ),
);
app.post(
  "/api/resources",
  needCR,
  A(async (req, res) => {
    const title = clean(req.body.title, 120),
      url = clean(req.body.url, 500);
    if (!title) return res.status(400).json({ error: "Add a title" });
    if (!/^https?:\/\/[^\s]+$/i.test(url))
      return res
        .status(400)
        .json({ error: "Enter a full link starting with http:// or https://" });
    const r = await one(
      "INSERT INTO resources(title,url,subject_id,created_at) VALUES($1,$2,$3,$4) RETURNING id",
      [title, url, await optSubject(req.body.subject_id), Date.now()],
    );
    res.json({ id: r.id });
  }),
);
app.delete(
  "/api/resources/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id) await q(`DELETE FROM resources WHERE id=$1`, [id]);
    res.json({ ok: true });
  }),
);

// ---------- exams and marks ----------
app.get(
  "/api/exams",
  need,
  A(async (req, res) => {
    const cr = req.user.role === "cr";
    const rows = await q(
      `SELECT e.id,e.title,e.date,e.max_marks,e.subject_id,s.name AS subject,
    (SELECT score FROM marks m WHERE m.exam_id=e.id AND m.user_id=$1) AS score
    ${cr ? ",(SELECT COUNT(*)::int FROM marks m WHERE m.exam_id=e.id) AS graded,(SELECT AVG(score) FROM marks m WHERE m.exam_id=e.id) AS avg" : ""}
    FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id ORDER BY e.date DESC, e.id DESC`,
      [req.user.id],
    );
    res.json(rows);
  }),
);
app.post(
  "/api/exams",
  needCR,
  A(async (req, res) => {
    const title = clean(req.body.title, 120),
      date = clean(req.body.date, 10),
      max =
        req.body.max_marks === "" || req.body.max_marks == null
          ? 100
          : Number(req.body.max_marks);
    if (!title) return res.status(400).json({ error: "Add a title" });
    if (!validDate(date))
      return res.status(400).json({ error: "Choose the exam date" });
    if (!(max > 0 && max <= 1000))
      return res
        .status(400)
        .json({ error: "Total marks must be between 1 and 1000" });
    const r = await one(
      "INSERT INTO exams(title,subject_id,date,max_marks,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id",
      [title, await optSubject(req.body.subject_id), date, max, Date.now()],
    );
    res.json({ id: r.id });
  }),
);
app.delete(
  "/api/exams/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id) await q("DELETE FROM exams WHERE id=$1", [id]);
    res.json({ ok: true });
  }),
);
app.get(
  "/api/exams/:id/marks",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    const exam =
      id &&
      (await one(
        "SELECT e.id,e.title,e.date,e.max_marks,s.name AS subject FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.id=$1",
        [id],
      ));
    if (!exam) return res.status(404).json({ error: "Exam not found" });
    const students = await q(
      "SELECT u.id,u.name,u.roll,m.score FROM users u LEFT JOIN marks m ON m.user_id=u.id AND m.exam_id=$1 WHERE u.role='student'",
      [id],
    );
    res.json({ exam, students: students.sort(byRoll) });
  }),
);
app.put(
  "/api/exams/:id/marks",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      scores = req.body.scores;
    const exam =
      id && (await one("SELECT max_marks FROM exams WHERE id=$1", [id]));
    if (!exam) return res.status(404).json({ error: "Exam not found" });
    if (!scores || typeof scores !== "object")
      return res.status(400).json({ error: "Invalid marks" });
    const ups = [],
      dels = [];
    for (const [k, v] of Object.entries(scores)) {
      const uid = intId(k);
      if (!uid) continue;
      if (v === "" || v === null) {
        dels.push(uid);
        continue;
      }
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > exam.max_marks)
        return res
          .status(400)
          .json({ error: "Marks must be between 0 and " + exam.max_marks });
      ups.push([uid, n]);
    }
    if (ups.length)
      await q(
        `INSERT INTO marks(exam_id,user_id,score) SELECT $1, x.uid, x.sc FROM unnest($2::int[], $3::float8[]) AS x(uid,sc)
    JOIN users u ON u.id=x.uid AND u.role='student' ON CONFLICT(exam_id,user_id) DO UPDATE SET score=excluded.score`,
        [id, ups.map((u) => u[0]), ups.map((u) => u[1])],
      );
    if (dels.length)
      await q(
        "DELETE FROM marks WHERE exam_id=$1 AND user_id = ANY($2::int[])",
        [id, dels],
      );
    res.json({ ok: true });
  }),
);

// ---------- leave requests ----------
app.get(
  "/api/leaves",
  need,
  A(async (req, res) => {
    const cr = req.user.role === "cr";
    res.json(
      await q(
        `SELECT l.id,l.from_date,l.to_date,l.reason,l.kind,l.status,l.note,l.created_at,u.name,u.roll FROM leaves l JOIN users u ON u.id=l.user_id
    ${cr ? "" : "WHERE l.user_id=$1"} ORDER BY CASE WHEN l.status='pending' THEN 0 ELSE 1 END, l.created_at DESC LIMIT 200`,
        cr ? [] : [req.user.id],
      ),
    );
  }),
);
app.post(
  "/api/leaves",
  need,
  A(async (req, res) => {
    if (req.user.role === "cr")
      return res.status(403).json({ error: "Only students request leave" });
    const from = clean(req.body.from_date, 10),
      to = clean(req.body.to_date, 10),
      reason = clean(req.body.reason, 300);
    const kind = ["Sick", "Personal", "Family", "Event", "Other"].includes(
      req.body.kind,
    )
      ? req.body.kind
      : "Personal";
    if (!validDate(from) || !validDate(to) || from > to)
      return res
        .status(400)
        .json({ error: "Choose valid dates (start before end)" });
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 60)
      return res.status(400).json({ error: "A leave can be at most 60 days" });
    if (!reason) return res.status(400).json({ error: "Write a reason" });
    if (
      (
        await one(
          "SELECT COUNT(*)::int AS n FROM leaves WHERE user_id=$1 AND status='pending'",
          [req.user.id],
        )
      ).n >= 5
    )
      return res
        .status(400)
        .json({ error: "You already have 5 pending requests" });
    const r = await one(
      "INSERT INTO leaves(user_id,from_date,to_date,reason,kind,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
      [req.user.id, from, to, reason, kind, Date.now()],
    );
    res.json({ id: r.id });
  }),
);
app.put(
  "/api/leaves/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      st = req.body.status;
    if (!id || !["approved", "rejected", "pending"].includes(st))
      return res.status(400).json({ error: "Invalid status" });
    const r = await one(
      "UPDATE leaves SET status=$1, note=$2 WHERE id=$3 RETURNING id",
      [st, clean(req.body.note, 200), id],
    );
    res
      .status(r ? 200 : 404)
      .json(r ? { ok: true } : { error: "Request not found" });
  }),
);
app.delete(
  "/api/leaves/:id",
  need,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (!id) return res.json({ ok: true });
    if (req.user.role === "cr") await q("DELETE FROM leaves WHERE id=$1", [id]);
    else
      await q(
        "DELETE FROM leaves WHERE id=$1 AND user_id=$2 AND status='pending'",
        [id, req.user.id],
      );
    res.json({ ok: true });
  }),
);

// ---------- subjects: rename ----------
app.put(
  "/api/subjects/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      name = tidy(req.body.name).slice(0, 60);
    if (!id || !(await one("SELECT 1 AS x FROM subjects WHERE id=$1", [id])))
      return res.status(404).json({ error: "Subject not found" });
    if (!name) return res.status(400).json({ error: "Enter a subject name" });
    if (
      await one(
        "SELECT 1 AS x FROM subjects WHERE lower(name)=lower($1) AND id<>$2",
        [name, id],
      )
    )
      return res
        .status(409)
        .json({ error: "Another subject already has that name" });
    await q("UPDATE subjects SET name=$1 WHERE id=$2", [name, id]);
    res.json({ ok: true });
  }),
);
app.put(
  "/api/lists/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      f = listFields(req.body);
    const cur =
      id && (await one("SELECT kind FROM custom_lists WHERE id=$1", [id]));
    if (!cur) return res.status(404).json({ error: "List not found" });
    if (!f.title)
      return res.status(400).json({ error: "Give the list a title" });
    if (cur.kind === "marks" && !(f.max > 0 && f.max <= 1000)) f.max = 100;
    await q(
      "UPDATE custom_lists SET title=$1, description=$2, due=$3, self_mark=$4, max_marks=CASE WHEN kind='marks' THEN $5 ELSE max_marks END WHERE id=$6",
      [
        f.title,
        f.description,
        f.due,
        cur.kind === "marks" ? false : f.self,
        cur.kind === "marks" ? f.max : null,
        id,
      ],
    );
    res.json({ ok: true });
  }),
);
app.delete(
  "/api/lists/:id",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id);
    if (id) await q("DELETE FROM custom_lists WHERE id=$1", [id]);
    res.json({ ok: true });
  }),
);
app.post(
  "/api/lists/:id/duplicate",
  needCR,
  A(async (req, res) => {
    const id = intId(req.params.id),
      l = id && (await one("SELECT * FROM custom_lists WHERE id=$1", [id]));
    if (!l) return res.status(404).json({ error: "List not found" });
    const r = await one(
      "INSERT INTO custom_lists(title,description,kind,max_marks,due,self_mark,created_at) VALUES($1,$2,$3,$4,'',$5,$6) RETURNING id",
      [
        clean(l.title + " (copy)", 120),
        l.description,
        l.kind,
        l.max_marks,
        l.self_mark,
        Date.now(),
      ],
    );
    await q(
      "INSERT INTO custom_list_items(list_id,user_id,updated_at) SELECT $1,user_id,$2 FROM custom_list_items WHERE list_id=$3",
      [r.id, Date.now(), id],
    );
    res.json({ id: r.id });
  }),
);

require("./submissions").register({ app, A, need, needCR, today, intId });
app.put(
  "/api/assignments/:id",
  needCR,
  A(async (req, res) => {
    const due = clean(req.body.due, 10),
      title = clean(req.body.title, 120);
    if (!title || (due && !validDate(due)))
      return res.status(400).json({ error: "Check title and due date" });
    await q("UPDATE assignments SET title=$1,due=$2,subject=$3 WHERE id=$4", [
      title,
      due,
      clean(req.body.subject, 60),
      intId(req.params.id),
    ]);
    res.json({ ok: true });
  }),
);
require("./videos")({ app, q, one, A, needCR, byRoll });
require("./reports")({
  q,
  one,
  today,
  intId,
  validDate,
  byRoll,
  settings,
  A,
  need,
}).register(app);
app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
app.use(express.static(path.join(__dirname, "public"), { maxAge: "5m" }));
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ error: "Bad request" });
  if (err.message === "Attendance frozen")
    return res
      .status(409)
      .json({ error: "Attendance frozen. A date lock is active." });
  console.error(err);
  res.status(500).json({
    error: "Server error. Open /api/health on your site to see what is wrong.",
    code: err.code || undefined,
  });
});
module.exports = app;
