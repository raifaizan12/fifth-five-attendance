"use strict";
// Advanced classroom management: live class status, syllabus coverage, teacher / substitute log, lecture notes tracker,
// duty roster (auto-rotating), resource booking, anonymous lecture feedback, subject comparison, class location (geofence).
const crypto = require("crypto");

const SCHEMA = `
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'code';
CREATE TABLE IF NOT EXISTS self_marks(session_id INT NOT NULL REFERENCES open_sessions(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, distance DOUBLE PRECISION, accuracy DOUBLE PRECISION, at DOUBLE PRECISION NOT NULL, PRIMARY KEY(session_id,user_id));
CREATE TABLE IF NOT EXISTS class_status(id SERIAL PRIMARY KEY, tt_id INT NOT NULL REFERENCES timetable(id) ON DELETE CASCADE, date TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', new_date TEXT NOT NULL DEFAULT '', new_start TEXT NOT NULL DEFAULT '', new_end TEXT NOT NULL DEFAULT '', new_room TEXT NOT NULL DEFAULT '', updated_at DOUBLE PRECISION NOT NULL, UNIQUE(tt_id,date));
CREATE TABLE IF NOT EXISTS topics(id SERIAL PRIMARY KEY, subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', done_date TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS lectures(id SERIAL PRIMARY KEY, date TEXT NOT NULL, subject_id INT REFERENCES subjects(id) ON DELETE SET NULL, teacher TEXT NOT NULL, t_start TEXT NOT NULL DEFAULT '', t_end TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'regular', substitute_for TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'held', note TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS lecture_notes(id SERIAL PRIMARY KEY, subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, date TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', created_at DOUBLE PRECISION NOT NULL, UNIQUE(subject_id,date));
CREATE TABLE IF NOT EXISTS notes_requests(note_id INT NOT NULL REFERENCES lecture_notes(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(note_id,user_id));
CREATE TABLE IF NOT EXISTS duties(id SERIAL PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'daily', offset_n INT NOT NULL DEFAULT 0, created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS duty_overrides(duty_id INT NOT NULL REFERENCES duties(id) ON DELETE CASCADE, period TEXT NOT NULL, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(duty_id,period));
CREATE TABLE IF NOT EXISTS bookables(id SERIAL PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'Other', note TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS bookings(id SERIAL PRIMARY KEY, bookable_id INT NOT NULL REFERENCES bookables(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL, t_start TEXT NOT NULL, t_end TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS fb_forms(id SERIAL PRIMARY KEY, subject_id INT REFERENCES subjects(id) ON DELETE SET NULL, date TEXT NOT NULL, teacher TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', open BOOLEAN NOT NULL DEFAULT true, created_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS fb_answers(form_id INT NOT NULL REFERENCES fb_forms(id) ON DELETE CASCADE, voter TEXT NOT NULL, clarity INT NOT NULL, pace INT NOT NULL, engagement INT NOT NULL, materials INT NOT NULL, overall INT NOT NULL, comment TEXT NOT NULL DEFAULT '', created_at DOUBLE PRECISION NOT NULL, PRIMARY KEY(form_id,voter));
`;

module.exports = function (d) {
  const { q, one, today, clean, intId, validDate, validTime, A, need, needCR, settings, byRoll, notify, TZ, secret, NT } = d;

  const dayNum = (s) => Math.floor(Date.parse(s + "T12:00:00Z") / 864e5);
  const addDays = (s, n) => new Date(Date.parse(s + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const dowOf = (s) => new Date(s + "T12:00:00Z").getUTCDay() || 7;
  const weekStart = (s) => addDays(s, -(dowOf(s) - 1));
  const nowHM = () => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const DAYN = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const label = (s) => `${DAYN[dowOf(s)]} ${s.slice(8)}/${s.slice(5, 7)}`;
  const crIds = async () => (await q("SELECT id FROM users WHERE role='cr'")).map((r) => r.id);
  const optSubject = async (v) => { const id = intId(v); return id && (await one("SELECT 1 AS x FROM subjects WHERE id=$1", [id])) ? id : null; };
  const stamp = () => Math.floor(Date.now() / 60000);

  // =====================  class location (geofence)  =====================
  const geoGet = async () => {
    const rows = await q("SELECT key,value FROM settings WHERE key IN ('geo_lat','geo_lng','geo_radius','geo_label')");
    const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    if (!m.geo_lat) return { set: false };
    return { set: true, lat: +m.geo_lat, lng: +m.geo_lng, radius: +m.geo_radius || 100, label: m.geo_label || "" };
  };

  // =====================  live status  =====================
  async function todayClasses(date) {
    const dow = dowOf(date), hm = nowHM(), isToday = date === today();
    const base = `SELECT t.id,t.day,t.t_start,t.t_end,t.subject_id,COALESCE(NULLIF(t.title,''),s.name,'Class') AS title,s.name AS subject,t.room,t.teacher FROM timetable t LEFT JOIN subjects s ON s.id=t.subject_id`;
    const rows = await q(base + " WHERE t.day=$1 ORDER BY t.t_start", [dow]);
    const sts = await q("SELECT * FROM class_status WHERE date=$1 OR new_date=$1", [date]);
    const clock = (s, e) => (!isToday ? (date < today() ? "completed" : "upcoming") : hm < s ? "upcoming" : hm < e ? "ongoing" : "completed");
    const out = [];
    for (const r of rows) {
      const o = sts.find((x) => x.tt_id === r.id && x.date === date);
      let status = clock(r.t_start, r.t_end), auto = true, room = r.room;
      if (o) {
        if (o.new_room) room = o.new_room;
        if (o.status !== "scheduled") { status = o.status; auto = false; }
      }
      out.push({ tt_id: r.id, subject_id: r.subject_id, subject: r.subject || "", title: r.title, start: r.t_start, finish: r.t_end, room, base_room: r.room, room_changed: !!(o && o.new_room && o.new_room !== r.room), teacher: r.teacher,
        status, auto, note: o ? o.note : "", moved_to: o && o.status === "rescheduled" ? { date: o.new_date, start: o.new_start || r.t_start, end: o.new_end || r.t_end, room: o.new_room || r.room } : null });
    }
    for (const o of sts.filter((x) => x.status === "rescheduled" && x.new_date === date)) {
      const r = await one(base + " WHERE t.id=$1", [o.tt_id]);
      if (!r) continue;
      const s = o.new_start || r.t_start, e = o.new_end || r.t_end;
      out.push({ tt_id: r.id, subject_id: r.subject_id, subject: r.subject || "", title: r.title, start: s, finish: e, room: o.new_room || r.room, base_room: r.room, room_changed: false, teacher: r.teacher,
        status: clock(s, e), auto: true, note: o.note, moved_from: o.date, moved: true });
    }
    out.sort((a, b) => a.start.localeCompare(b.start));
    return out;
  }

  const STATUS_KINDS = { start: "ongoing", end: "completed", cancel: "cancelled", reschedule: "rescheduled" };

  function register(app) {
    // ----- class location -----
    app.get("/api/classroom/geo", needCR, A(async (req, res) => res.json(await geoGet())));
    app.put("/api/classroom/geo", needCR, A(async (req, res) => {
      const put = (k, v) => q("INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [k, String(v)]);
      if (req.body.clear) { await q("DELETE FROM settings WHERE key IN ('geo_lat','geo_lng','geo_radius','geo_label')"); return res.json({ set: false }); }
      const lat = Number(req.body.lat), lng = Number(req.body.lng), radius = Math.round(Number(req.body.radius) || 100);
      if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180) || (lat === 0 && lng === 0)) return res.status(400).json({ error: "Could not read your location. Allow location access and try again." });
      if (!(radius >= 30 && radius <= 1000)) return res.status(400).json({ error: "Radius must be between 30 and 1000 metres" });
      await put("geo_lat", lat); await put("geo_lng", lng); await put("geo_radius", radius); await put("geo_label", clean(req.body.label, 60));
      res.json(await geoGet());
    }));

    // ----- live status board -----
    app.get("/api/classroom/today", need, A(async (req, res) => {
      const date = validDate(req.query.date) ? req.query.date : today();
      res.json({ date, now: nowHM(), classes: await todayClasses(date) });
    }));
    app.post("/api/classroom/status", needCR, A(async (req, res) => {
      const tt = intId(req.body.tt_id), date = validDate(req.body.date) ? req.body.date : today(), action = String(req.body.action || "");
      const c = tt && await one("SELECT t.*,s.name AS subject,COALESCE(NULLIF(t.title,''),s.name,'Class') AS ttl FROM timetable t LEFT JOIN subjects s ON s.id=t.subject_id WHERE t.id=$1", [tt]);
      if (!c) return res.status(404).json({ error: "Class not found" });
      if (dowOf(date) !== c.day) return res.status(400).json({ error: "That class is not scheduled on this date" });
      const note = clean(req.body.note, 200), what = `${c.ttl} (${c.t_start}-${c.t_end})`;
      const up = (st, extra) => q(`INSERT INTO class_status(tt_id,date,status,note,new_date,new_start,new_end,new_room,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT(tt_id,date) DO UPDATE SET status=excluded.status,note=excluded.note,new_date=excluded.new_date,new_start=excluded.new_start,new_end=excluded.new_end,new_room=excluded.new_room,updated_at=excluded.updated_at`,
      [tt, date, st, extra.note !== undefined ? extra.note : note, extra.new_date || "", extra.new_start || "", extra.new_end || "", extra.new_room || "", Date.now()]);
      if (action === "reset") { await q("DELETE FROM class_status WHERE tt_id=$1 AND date=$2", [tt, date]); return res.json({ ok: true }); }
      if (action === "start" || action === "end") {
        await up(STATUS_KINDS[action], {});
        if (action === "end" && c.subject_id) await q("INSERT INTO lecture_notes(subject_id,date,title,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [c.subject_id, date, c.ttl, Date.now()]);
        return res.json({ ok: true });
      }
      if (action === "cancel") {
        await up("cancelled", {});
        await notify({ kind: "cancel", title: `Class cancelled: ${what}`, body: `${label(date)}${note ? " · " + note : ""}`, tab: "Classroom", important: true, key: `cs:${tt}:${date}:cancel:${stamp()}`, by: req.user.id });
        return res.json({ ok: true });
      }
      if (action === "reschedule") {
        const nd = validDate(req.body.new_date) ? req.body.new_date : "", ns = clean(req.body.new_start, 5), ne = clean(req.body.new_end, 5), nr = clean(req.body.new_room, 30);
        if (!nd || nd < today()) return res.status(400).json({ error: "Choose a new date (today or later)" });
        if ((ns && !validTime(ns)) || (ne && !validTime(ne)) || (ns && ne && ns >= ne)) return res.status(400).json({ error: "Enter a valid new time" });
        await up("rescheduled", { new_date: nd, new_start: ns || c.t_start, new_end: ne || c.t_end, new_room: nr });
        await notify({ kind: "reschedule", title: `Class rescheduled: ${what}`, body: `From ${label(date)} to ${label(nd)} at ${ns || c.t_start}${nr ? ", room " + nr : ""}${note ? " · " + note : ""}`, tab: "Classroom", important: true, key: `cs:${tt}:${date}:re:${nd}:${stamp()}`, by: req.user.id });
        return res.json({ ok: true });
      }
      if (action === "room") {
        const nr = clean(req.body.new_room, 30);
        if (!nr) return res.status(400).json({ error: "Enter the new room" });
        if (req.body.scope === "permanent") await q("UPDATE timetable SET room=$1 WHERE id=$2", [nr, tt]);
        else {
          const cur = await one("SELECT * FROM class_status WHERE tt_id=$1 AND date=$2", [tt, date]);
          await up(cur ? cur.status : "scheduled", cur ? { note: cur.note, new_date: cur.new_date, new_start: cur.new_start, new_end: cur.new_end, new_room: nr } : { new_room: nr, note: "" });
        }
        await notify({ kind: "room", title: `Classroom changed: ${c.ttl}`, body: `${label(date)} ${c.t_start}-${c.t_end} is now in ${nr}${c.room ? " (was " + c.room + ")" : ""}${req.body.scope === "permanent" ? ". This is the new room from now on." : "."}`, tab: "Classroom", important: true, key: `cs:${tt}:${date}:room:${nr}:${stamp()}`, by: req.user.id });
        return res.json({ ok: true });
      }
      res.status(400).json({ error: "Unknown action" });
    }));

    // ----- syllabus coverage -----
    app.get("/api/classroom/coverage", need, A(async (req, res) => {
      const subs = await q("SELECT id,name FROM subjects ORDER BY lower(name)");
      const tp = await q("SELECT id,subject_id,title,status,done_date FROM topics ORDER BY id");
      res.json(subs.map((s) => { const t = tp.filter((x) => x.subject_id === s.id); return { subject_id: s.id, name: s.name, total: t.length, done: t.filter((x) => x.status === "done").length, topics: t }; }));
    }));
    app.post("/api/classroom/topics", needCR, A(async (req, res) => {
      const sid = await optSubject(req.body.subject_id);
      if (!sid) return res.status(400).json({ error: "Choose a subject" });
      const titles = String(req.body.text || "").split(/\r?\n/).map((l) => clean(l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, ""), 120)).filter(Boolean).slice(0, 80);
      if (!titles.length) return res.status(400).json({ error: "Type at least one topic (one per line)" });
      for (const t of titles) await q("INSERT INTO topics(subject_id,title,created_at) VALUES($1,$2,$3)", [sid, t, Date.now()]);
      res.json({ added: titles.length });
    }));
    app.put("/api/classroom/topics/:id", needCR, A(async (req, res) => {
      const id = intId(req.params.id), cur = id && await one("SELECT * FROM topics WHERE id=$1", [id]);
      if (!cur) return res.status(404).json({ error: "Topic not found" });
      const st = req.body.status === "done" ? "done" : req.body.status === "pending" ? "pending" : cur.status, title = req.body.title !== undefined ? clean(req.body.title, 120) || cur.title : cur.title;
      const dd = st === "done" ? (validDate(req.body.date) ? req.body.date : cur.done_date || today()) : "";
      await q("UPDATE topics SET status=$1,done_date=$2,title=$3 WHERE id=$4", [st, dd, title, id]);
      res.json({ ok: true });
    }));
    app.delete("/api/classroom/topics/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM topics WHERE id=$1", [id]); res.json({ ok: true }); }));

    // ----- teacher visit log + substitute lectures -----
    app.get("/api/classroom/lectures", need, A(async (req, res) => {
      const sid = intId(req.query.subject_id), kind = ["regular", "substitute", "extra", "guest"].includes(req.query.kind) ? req.query.kind : "";
      const from = validDate(req.query.from) ? req.query.from : "2000-01-01", to = validDate(req.query.to) ? req.query.to : "2999-12-31";
      const w = [`l.date>=$1`, `l.date<=$2`], p = [from, to];
      if (sid) { p.push(sid); w.push(`l.subject_id=$${p.length}`); }
      if (kind) { p.push(kind); w.push(`l.kind=$${p.length}`); }
      const items = await q(`SELECT l.id,l.date,l.subject_id,s.name AS subject,l.teacher,l.t_start,l.t_end,l.topic,l.kind,l.substitute_for,l.reason,l.status,l.note FROM lectures l LEFT JOIN subjects s ON s.id=l.subject_id WHERE ${w.join(" AND ")} ORDER BY l.date DESC,l.t_start DESC,l.id DESC LIMIT 300`, p);
      const mins = (a, b) => (a && b && b > a ? (+b.slice(0, 2) * 60 + +b.slice(3)) - (+a.slice(0, 2) * 60 + +a.slice(3)) : 0);
      const by = new Map();
      items.forEach((l) => {
        const t = by.get(l.teacher.toLowerCase()) || { teacher: l.teacher, held: 0, missed: 0, substitute: 0, minutes: 0, last_date: "" };
        if (l.status === "held") { t.held++; t.minutes += mins(l.t_start, l.t_end); if (l.kind === "substitute") t.substitute++; } else t.missed++;
        if (l.date > t.last_date) t.last_date = l.date;
        by.set(l.teacher.toLowerCase(), t);
      });
      res.json({ items, teachers: [...by.values()].sort((a, b) => b.held - a.held), substitutes: items.filter((l) => l.kind === "substitute").length });
    }));
    app.post("/api/classroom/lectures", needCR, A(async (req, res) => {
      const date = validDate(req.body.date) ? req.body.date : today(), teacher = clean(req.body.teacher, 60), sid = await optSubject(req.body.subject_id);
      const kind = ["regular", "substitute", "extra", "guest"].includes(req.body.kind) ? req.body.kind : "regular", status = req.body.status === "missed" ? "missed" : "held";
      const ts = clean(req.body.t_start, 5), te = clean(req.body.t_end, 5), topic = clean(req.body.topic, 120);
      if (!teacher) return res.status(400).json({ error: "Enter the teacher’s name" });
      if (date > today()) return res.status(400).json({ error: "You can only log lectures that have already happened" });
      if ((ts && !validTime(ts)) || (te && !validTime(te)) || (ts && te && ts >= te)) return res.status(400).json({ error: "Enter a valid start and end time" });
      const subst = kind === "substitute" ? clean(req.body.substitute_for, 60) : "";
      const r = await one(`INSERT INTO lectures(date,subject_id,teacher,t_start,t_end,topic,kind,substitute_for,reason,status,note,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [date, sid, teacher, ts, te, topic, kind, subst, clean(req.body.reason, 160), status, clean(req.body.note, 200), Date.now()]);
      const sb = sid ? (await one("SELECT name FROM subjects WHERE id=$1", [sid])).name : "";
      if (status === "held" && sid) {
        const tid = intId(req.body.topic_id);
        if (tid) await q("UPDATE topics SET status='done',done_date=$1 WHERE id=$2 AND subject_id=$3", [date, tid, sid]);
        await q("INSERT INTO lecture_notes(subject_id,date,title,created_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [sid, date, topic || sb, Date.now()]);
      }
      if (kind === "substitute" && status === "held" && date >= addDays(today(), -1)) {
        await notify({ kind: "substitute", title: `Substitute lecture: ${sb || "class"} by ${teacher}`, body: `${label(date)}${ts ? " " + ts : ""}${subst ? " · instead of " + subst : ""}${topic ? " · " + topic : ""}`, tab: "Classroom", important: true, key: `sub:${r.id}`, by: req.user.id });
      }
      res.json({ id: r.id });
    }));
    app.delete("/api/classroom/lectures/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM lectures WHERE id=$1", [id]); res.json({ ok: true }); }));

    // ----- lecture notes tracker -----
    app.get("/api/classroom/notes", need, A(async (req, res) => {
      const items = await q(`SELECT n.id,n.subject_id,s.name AS subject,n.date,n.title,n.url,n.status,
        (SELECT COUNT(*)::int FROM notes_requests r WHERE r.note_id=n.id) AS requests,
        EXISTS(SELECT 1 FROM notes_requests r WHERE r.note_id=n.id AND r.user_id=$1) AS requested
        FROM lecture_notes n JOIN subjects s ON s.id=n.subject_id ORDER BY n.date DESC,n.id DESC LIMIT 200`, [req.user.id]);
      const sum = {};
      items.forEach((n) => { const x = sum[n.subject_id] = sum[n.subject_id] || { subject_id: n.subject_id, subject: n.subject, uploaded: 0, pending: 0 }; if (n.status === "uploaded") x.uploaded++; else x.pending++; });
      res.json({ items, summary: Object.values(sum).sort((a, b) => b.pending - a.pending) });
    }));
    app.post("/api/classroom/notes", needCR, A(async (req, res) => {
      const sid = await optSubject(req.body.subject_id), date = validDate(req.body.date) ? req.body.date : today();
      if (!sid) return res.status(400).json({ error: "Choose a subject" });
      const r = await one("INSERT INTO lecture_notes(subject_id,date,title,created_at) VALUES($1,$2,$3,$4) ON CONFLICT(subject_id,date) DO UPDATE SET title=CASE WHEN EXCLUDED.title<>'' THEN EXCLUDED.title ELSE lecture_notes.title END RETURNING id", [sid, date, clean(req.body.title, 120), Date.now()]);
      res.json({ id: r.id });
    }));
    app.put("/api/classroom/notes/:id", needCR, A(async (req, res) => {
      const id = intId(req.params.id), n = id && await one("SELECT n.*,s.name AS subject FROM lecture_notes n JOIN subjects s ON s.id=n.subject_id WHERE n.id=$1", [id]);
      if (!n) return res.status(404).json({ error: "Not found" });
      const url = clean(req.body.url, 500), title = clean(req.body.title, 120) || n.title;
      if (!url) { await q("UPDATE lecture_notes SET status='pending',url='',title=$1 WHERE id=$2", [title, id]); return res.json({ ok: true }); }
      if (!/^https?:\/\/[^\s]+$/i.test(url)) return res.status(400).json({ error: "Enter a full link starting with http:// or https://" });
      await q("UPDATE lecture_notes SET status='uploaded',url=$1,title=$2 WHERE id=$3", [url, title, id]);
      if (n.status !== "uploaded") {
        if (!(await one("SELECT 1 AS x FROM resources WHERE url=$1", [url]))) await q("INSERT INTO resources(title,url,subject_id,created_at) VALUES($1,$2,$3,$4)", [clean(`${n.subject}: ${title || n.date}`, 120), url, n.subject_id, Date.now()]);
        await notify({ kind: "notes", title: `Notes uploaded: ${n.subject}`, body: `${title || "Lecture"} · ${label(n.date)}`, tab: "Resources", key: `notes:${id}`, by: req.user.id });
      }
      res.json({ ok: true });
    }));
    app.post("/api/classroom/notes/:id/request", need, A(async (req, res) => {
      if (req.user.role === "cr") return res.status(403).json({ error: "Students request notes" });
      const id = intId(req.params.id);
      if (!id || !(await one("SELECT 1 AS x FROM lecture_notes WHERE id=$1", [id]))) return res.status(404).json({ error: "Not found" });
      const del = await q("DELETE FROM notes_requests WHERE note_id=$1 AND user_id=$2 RETURNING 1 AS x", [id, req.user.id]);
      if (!del.length) await q("INSERT INTO notes_requests(note_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [id, req.user.id]);
      res.json({ ok: true, requested: !del.length });
    }));
    app.delete("/api/classroom/notes/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM lecture_notes WHERE id=$1", [id]); res.json({ ok: true }); }));

    // ----- duty roster (automatic rotation) -----
    async function members() { return (await q("SELECT id,name,roll FROM users WHERE role='student'")).sort(byRoll); }
    function assignee(duty, period, ppl, onLeave, overrides) {
      const ov = overrides.get(duty.id + "|" + period);
      if (ov) return ppl.find((p) => p.id === ov) || null;
      if (!ppl.length) return null;
      const n = ppl.length;
      if (duty.kind === "weekly") return ppl[((Math.floor(dayNum(period) / 7) + duty.offset_n) % n + n) % n];
      if (dowOf(period) === 7) return null; // no daily duty on Sunday
      const dn = dayNum(period), work = dn - Math.floor((dn + 4) / 7);
      for (let i = 0; i < n; i++) { const p = ppl[(((work + duty.offset_n + i) % n) + n) % n]; if (!(onLeave.get(period) || new Set()).has(p.id)) return p; }
      return ppl[((work + duty.offset_n) % n + n) % n];
    }
    async function roster(uid) {
      const duties = await q("SELECT * FROM duties ORDER BY id"), ppl = await members(), t = today();
      const days = Array.from({ length: 7 }, (_, i) => addDays(t, i)), weeks = Array.from({ length: 4 }, (_, i) => addDays(weekStart(t), i * 7));
      const lv = await q("SELECT user_id,from_date,to_date FROM leaves WHERE status='approved' AND to_date>=$1 AND from_date<=$2", [t, days[6]]);
      const onLeave = new Map(); days.forEach((dd) => onLeave.set(dd, new Set(lv.filter((l) => l.from_date <= dd && l.to_date >= dd).map((l) => l.user_id))));
      const ovs = new Map((await q("SELECT duty_id,period,user_id FROM duty_overrides")).map((o) => [o.duty_id + "|" + o.period, o.user_id]));
      const out = duties.map((du) => {
        const periods = du.kind === "weekly" ? weeks : days;
        const slots = periods.map((p) => { const a = assignee(du, p, ppl, onLeave, ovs); return { period: p, label: du.kind === "weekly" ? "Week of " + label(p) : label(p), today: du.kind === "weekly" ? p === weekStart(t) : p === t, user: a ? { id: a.id, name: a.name, roll: a.roll } : null, mine: !!(a && a.id === uid), swapped: ovs.has(du.id + "|" + p) }; });
        return { id: du.id, name: du.name, kind: du.kind, slots };
      });
      return { duties: out, mine: out.flatMap((du) => du.slots.filter((s) => s.mine).map((s) => ({ duty: du.name, label: s.label, today: s.today }))), students: ppl.length };
    }
    app.get("/api/classroom/duties", need, A(async (req, res) => res.json(await roster(req.user.id))));
    app.post("/api/classroom/duties", needCR, A(async (req, res) => {
      const name = clean(req.body.name, 60), kind = req.body.kind === "weekly" ? "weekly" : "daily";
      if (!name) return res.status(400).json({ error: "Name the duty (for example “Board cleaning”)" });
      const n = (await one("SELECT COUNT(*)::int AS n FROM duties")).n;
      const r = await one("INSERT INTO duties(name,kind,offset_n,created_at) VALUES($1,$2,$3,$4) RETURNING id", [name, kind, n * 3, Date.now()]);
      res.json({ id: r.id });
    }));
    app.delete("/api/classroom/duties/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM duties WHERE id=$1", [id]); res.json({ ok: true }); }));
    app.post("/api/classroom/duties/:id/swap", needCR, A(async (req, res) => {
      const id = intId(req.params.id), period = clean(req.body.period, 10), uid = intId(req.body.user_id);
      if (!id || !validDate(period) || !(await one("SELECT 1 AS x FROM duties WHERE id=$1", [id]))) return res.status(400).json({ error: "Invalid duty" });
      if (!uid) { await q("DELETE FROM duty_overrides WHERE duty_id=$1 AND period=$2", [id, period]); return res.json({ ok: true }); }
      if (!(await one("SELECT 1 AS x FROM users WHERE id=$1 AND role='student'", [uid]))) return res.status(400).json({ error: "Choose a student" });
      await q("INSERT INTO duty_overrides(duty_id,period,user_id) VALUES($1,$2,$3) ON CONFLICT(duty_id,period) DO UPDATE SET user_id=excluded.user_id", [id, period, uid]);
      res.json({ ok: true });
    }));
    // morning reminder for whoever is on duty (runs with the daily alerts job)
    if (NT && NT.onDaily) NT.onDaily(async (t) => {
      const duties = await q("SELECT * FROM duties"), ppl = await members(), jobs = [];
      if (!duties.length || !ppl.length) return jobs;
      const lv = await q("SELECT user_id FROM leaves WHERE status='approved' AND from_date<=$1 AND to_date>=$1", [t]);
      const onLeave = new Map([[t, new Set(lv.map((l) => l.user_id))]]);
      const ovs = new Map((await q("SELECT duty_id,period,user_id FROM duty_overrides")).map((o) => [o.duty_id + "|" + o.period, o.user_id]));
      duties.forEach((du) => {
        const period = du.kind === "weekly" ? weekStart(t) : t;
        if (du.kind === "weekly" && dowOf(t) !== 1) return; // weekly duties are announced on Monday
        const a = assignee(du, period, ppl, onLeave, ovs);
        if (a) jobs.push(() => notify({ kind: "duty", title: `You are on duty ${du.kind === "weekly" ? "this week" : "today"}: ${du.name}`, body: "Class duty roster. Swap with a classmate through the CR if you cannot do it.", tab: "Classroom", target: a.id, key: `duty:${du.id}:${period}` }));
      });
      return jobs;
    });

    // ----- resource booking -----
    app.get("/api/classroom/bookables", need, A(async (req, res) => {
      const date = validDate(req.query.date) ? req.query.date : today();
      const items = await q("SELECT id,name,kind,note FROM bookables ORDER BY lower(name)");
      const bk = await q(`SELECT b.id,b.bookable_id,b.date,b.t_start,b.t_end,b.purpose,b.status,b.user_id,u.name AS who FROM bookings b JOIN users u ON u.id=b.user_id
        WHERE b.date=$1 AND b.status IN ('approved','pending') ORDER BY b.t_start`, [date]);
      res.json({ date, items: items.map((i) => ({ ...i, bookings: bk.filter((b) => b.bookable_id === i.id).map((b) => ({ id: b.id, start: b.t_start, end: b.t_end, purpose: b.purpose, status: b.status, who: b.who, mine: b.user_id === req.user.id })) })) });
    }));
    app.post("/api/classroom/bookables", needCR, A(async (req, res) => {
      const name = clean(req.body.name, 60);
      if (!name) return res.status(400).json({ error: "Enter a name (for example “Computer Lab 1”)" });
      const kind = ["Lab", "Projector", "Room", "Equipment", "Other"].includes(req.body.kind) ? req.body.kind : "Other";
      const r = await one("INSERT INTO bookables(name,kind,note,created_at) VALUES($1,$2,$3,$4) RETURNING id", [name, kind, clean(req.body.note, 120), Date.now()]);
      res.json({ id: r.id });
    }));
    app.delete("/api/classroom/bookables/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM bookables WHERE id=$1", [id]); res.json({ ok: true }); }));
    app.get("/api/classroom/bookings", need, A(async (req, res) => {
      const cr = req.user.role === "cr", from = addDays(today(), -7);
      const sel = `SELECT b.id,b.date,b.t_start,b.t_end,b.purpose,b.status,b.user_id,u.name AS who,bk.name AS resource FROM bookings b JOIN users u ON u.id=b.user_id JOIN bookables bk ON bk.id=b.bookable_id`;
      const rows = cr ? await q(sel + " WHERE b.date>=$1 OR b.status='pending' ORDER BY b.date,b.t_start LIMIT 100", [from])
        : await q(sel + " WHERE b.user_id=$2 AND b.date>=$1 ORDER BY b.date,b.t_start LIMIT 100", [from, req.user.id]);
      res.json(rows.map((b) => ({ id: b.id, date: b.date, start: b.t_start, end: b.t_end, purpose: b.purpose, status: b.status, who: b.who, resource: b.resource, mine: b.user_id === req.user.id })));
    }));
    const clash = (bid, date, s, e, skip) => one(`SELECT b.id FROM bookings b WHERE b.bookable_id=$1 AND b.date=$2 AND b.status='approved' AND b.t_start<$4 AND b.t_end>$3 AND b.id<>$5 LIMIT 1`, [bid, date, s, e, skip || 0]);
    app.post("/api/classroom/bookings", need, A(async (req, res) => {
      const bid = intId(req.body.bookable_id), date = validDate(req.body.date) ? req.body.date : "", s = clean(req.body.start, 5), e = clean(req.body.end, 5), purpose = clean(req.body.purpose, 140);
      const bk = bid && await one("SELECT * FROM bookables WHERE id=$1", [bid]);
      if (!bk) return res.status(400).json({ error: "Choose what you want to book" });
      if (!date || date < today()) return res.status(400).json({ error: "Choose today or a later date" });
      if (!validTime(s) || !validTime(e) || s >= e) return res.status(400).json({ error: "Enter a valid start and end time" });
      if (!purpose) return res.status(400).json({ error: "Write what it is for" });
      if (await clash(bid, date, s, e)) return res.status(409).json({ error: `${bk.name} is already booked at that time. Pick another slot.` });
      const cr = req.user.role === "cr";
      if (!cr && (await one("SELECT COUNT(*)::int AS n FROM bookings WHERE user_id=$1 AND status='pending'", [req.user.id])).n >= 5) return res.status(400).json({ error: "You already have 5 requests waiting for approval" });
      const r = await one("INSERT INTO bookings(bookable_id,user_id,date,t_start,t_end,purpose,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [bid, req.user.id, date, s, e, purpose, cr ? "approved" : "pending", Date.now()]);
      if (!cr) for (const c of await crIds()) await notify({ kind: "booking", title: `Booking request: ${bk.name}`, body: `${req.user.name} · ${label(date)} ${s}-${e} · ${purpose}`, tab: "Classroom", target: c, key: `bk:req:${r.id}:${c}` });
      res.json({ id: r.id, status: cr ? "approved" : "pending" });
    }));
    app.put("/api/classroom/bookings/:id", need, A(async (req, res) => {
      const id = intId(req.params.id), b = id && await one("SELECT b.*,bk.name AS resource FROM bookings b JOIN bookables bk ON bk.id=b.bookable_id WHERE b.id=$1", [id]), st = String(req.body.status || "");
      if (!b) return res.status(404).json({ error: "Booking not found" });
      const cr = req.user.role === "cr";
      if (st === "cancelled") { if (!cr && b.user_id !== req.user.id) return res.status(403).json({ error: "Only you or the CR can cancel this" }); await q("UPDATE bookings SET status='cancelled' WHERE id=$1", [id]); return res.json({ ok: true }); }
      if (!cr) return res.status(403).json({ error: "Only the CR can approve or reject" });
      if (st !== "approved" && st !== "rejected") return res.status(400).json({ error: "Invalid status" });
      if (st === "approved" && (await clash(b.bookable_id, b.date, b.t_start, b.t_end, id))) return res.status(409).json({ error: "Another approved booking already uses that time" });
      await q("UPDATE bookings SET status=$1 WHERE id=$2", [st, id]);
      if (b.user_id !== req.user.id) await notify({ kind: "booking", title: `Booking ${st}: ${b.resource}`, body: `${label(b.date)} ${b.t_start}-${b.t_end}`, tab: "Classroom", target: b.user_id, key: `bk:${st}:${id}` });
      res.json({ ok: true });
    }));

    // ----- lecture feedback (anonymous) -----
    const voter = (form, uid) => crypto.createHmac("sha256", secret).update(`fb|${form}|${uid}`).digest("hex").slice(0, 40);
    app.post("/api/classroom/feedback/forms", needCR, A(async (req, res) => {
      const sid = await optSubject(req.body.subject_id), date = validDate(req.body.date) ? req.body.date : today(), teacher = clean(req.body.teacher, 60);
      if (!sid) return res.status(400).json({ error: "Choose the subject" });
      const ex = await one("SELECT id FROM fb_forms WHERE subject_id=$1 AND date=$2 AND teacher=$3", [sid, date, teacher]);
      if (ex) { await q("UPDATE fb_forms SET open=true WHERE id=$1", [ex.id]); return res.json({ id: ex.id, existing: true }); }
      const r = await one("INSERT INTO fb_forms(subject_id,date,teacher,topic,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id", [sid, date, teacher, clean(req.body.topic, 120), Date.now()]);
      const sb = (await one("SELECT name FROM subjects WHERE id=$1", [sid])).name;
      await notify({ kind: "feedback", title: `How was today’s ${sb} lecture?`, body: "Rate it in 30 seconds. Your answers are anonymous.", tab: "Classroom", key: `fb:${r.id}`, by: req.user.id });
      res.json({ id: r.id });
    }));
    app.get("/api/classroom/feedback", need, A(async (req, res) => {
      const cr = req.user.role === "cr";
      const forms = await q(`SELECT f.id,f.subject_id,s.name AS subject,f.date,f.teacher,f.topic,f.open,
        (SELECT COUNT(*)::int FROM fb_answers a WHERE a.form_id=f.id) AS responses,
        (SELECT ROUND(AVG(a.overall)::numeric,2)::float FROM fb_answers a WHERE a.form_id=f.id) AS avg_overall
        FROM fb_forms f LEFT JOIN subjects s ON s.id=f.subject_id ORDER BY f.date DESC,f.id DESC LIMIT 60`);
      if (cr) return res.json({ forms });
      const mineRows = forms.length ? await q("SELECT form_id FROM fb_answers WHERE voter = ANY($1::text[])", [forms.map((f) => voter(f.id, req.user.id))]) : [];
      const mine = new Set(mineRows.map((r) => r.form_id));
      res.json({ forms: forms.filter((f) => f.open || mine.has(f.id)).map((f) => ({ id: f.id, subject: f.subject, date: f.date, teacher: f.teacher, topic: f.topic, open: f.open, done: mine.has(f.id) })) });
    }));
    app.post("/api/classroom/feedback/:id/submit", need, A(async (req, res) => {
      if (req.user.role === "cr") return res.status(403).json({ error: "Students give feedback" });
      const id = intId(req.params.id), f = id && await one("SELECT * FROM fb_forms WHERE id=$1", [id]);
      if (!f || !f.open) return res.status(400).json({ error: "This feedback form is closed" });
      const rate = (v) => { const n = parseInt(v, 10); return n >= 1 && n <= 5 ? n : 0; };
      const c = rate(req.body.clarity), p = rate(req.body.pace), e = rate(req.body.engagement), m = rate(req.body.materials), o = rate(req.body.overall);
      if (!(c && p && e && m && o)) return res.status(400).json({ error: "Give every question a rating from 1 to 5" });
      const r = await q(`INSERT INTO fb_answers(form_id,voter,clarity,pace,engagement,materials,overall,comment,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING 1 AS x`, [id, voter(id, req.user.id), c, p, e, m, o, clean(req.body.comment, 400), Date.now()]);
      if (!r.length) return res.status(409).json({ error: "You already gave feedback for this lecture" });
      res.json({ ok: true });
    }));
    app.get("/api/classroom/feedback/:id/results", needCR, A(async (req, res) => {
      const id = intId(req.params.id), f = id && await one("SELECT f.*,s.name AS subject FROM fb_forms f LEFT JOIN subjects s ON s.id=f.subject_id WHERE f.id=$1", [id]);
      if (!f) return res.status(404).json({ error: "Form not found" });
      const a = await one(`SELECT COUNT(*)::int AS n, ROUND(AVG(clarity)::numeric,2)::float AS clarity, ROUND(AVG(pace)::numeric,2)::float AS pace, ROUND(AVG(engagement)::numeric,2)::float AS engagement,
        ROUND(AVG(materials)::numeric,2)::float AS materials, ROUND(AVG(overall)::numeric,2)::float AS overall FROM fb_answers WHERE form_id=$1`, [id]);
      const dist = await q("SELECT overall,COUNT(*)::int AS n FROM fb_answers WHERE form_id=$1 GROUP BY overall", [id]);
      const comments = (await q("SELECT comment,created_at FROM fb_answers WHERE form_id=$1 AND comment<>'' ORDER BY created_at DESC LIMIT 60", [id])).map((c) => ({ text: c.comment }));
      const total = (await one("SELECT COUNT(*)::int AS n FROM users WHERE role='student'")).n;
      res.json({ form: { id: f.id, subject: f.subject, date: f.date, teacher: f.teacher, topic: f.topic, open: f.open }, responses: a.n, students: total, avg: a.n ? { clarity: a.clarity, pace: a.pace, engagement: a.engagement, materials: a.materials, overall: a.overall } : null, distribution: [1, 2, 3, 4, 5].map((k) => (dist.find((x) => x.overall === k) || { n: 0 }).n), comments });
    }));
    app.put("/api/classroom/feedback/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("UPDATE fb_forms SET open=$1 WHERE id=$2", [!!req.body.open, id]); res.json({ ok: true }); }));
    app.delete("/api/classroom/feedback/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM fb_forms WHERE id=$1", [id]); res.json({ ok: true }); }));

    // ----- subject-wise attendance comparison -----
    app.get("/api/classroom/compare", need, A(async (req, res) => {
      const cr = req.user.role === "cr", min = (await settings()).min_pct;
      const subs = await q("SELECT id,name FROM subjects ORDER BY lower(name)");
      const rows = await q(`SELECT a.user_id,a.subject_id,COUNT(*) FILTER (WHERE a.status IN ('P','L'))::int AS att,COUNT(*) FILTER (WHERE a.status='A')::int AS ab FROM attendance a JOIN users u ON u.id=a.user_id AND u.role='student' GROUP BY a.user_id,a.subject_id`);
      const held = new Map((await q("SELECT subject_id,COUNT(DISTINCT date)::int AS n FROM attendance GROUP BY subject_id")).map((r) => [r.subject_id, r.n]));
      const pct = (r) => (r && r.att + r.ab ? Math.round(r.att / (r.att + r.ab) * 100) : null);
      const by = new Map(rows.map((r) => [r.user_id + "|" + r.subject_id, r]));
      const stu = (await q("SELECT id,name,roll FROM users WHERE role='student'")).sort(byRoll);
      const subjects = subs.map((s) => {
        const ps = stu.map((u) => pct(by.get(u.id + "|" + s.id))).filter((v) => v !== null);
        const avg = ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : null;
        const o = { subject_id: s.id, name: s.name, classes: held.get(s.id) || 0, avg, below: ps.filter((v) => v < min).length, students: ps.length };
        if (!cr) { o.mine = pct(by.get(req.user.id + "|" + s.id)); if (o.mine !== null) o.rank = 1 + stu.filter((u) => { const v = pct(by.get(u.id + "|" + s.id)); return v !== null && v > o.mine; }).length; }
        return o;
      });
      const out = { min_pct: min, subjects };
      const ranked = subjects.filter((s) => s.avg !== null).sort((a, b) => b.avg - a.avg);
      if (ranked.length > 1) { out.best = ranked[0].name; out.weakest = ranked[ranked.length - 1].name; }
      if (cr) out.heat = stu.map((u) => ({ id: u.id, name: u.name, roll: u.roll, cells: subs.map((s) => pct(by.get(u.id + "|" + s.id))) }));
      res.json(out);
    }));
  }
  return { register, geoGet };
};
module.exports.SCHEMA = SCHEMA;
