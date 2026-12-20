"use strict";
// Notification centre: in-app inbox (read/unread, history) + Web Push to phones/browsers, even when the portal is closed.
let _wp = null;
const wp = () => (_wp = _wp || require("web-push")); // lazy: never blocks startup

module.exports = function (d) {
  const { q, one, today, clean, intId, A, need, needCR, settings, byRoll } = d;
  let vap = null, sender = null, lastRun = 0;
  const hooks = [];

  const addDays = (s, n) => new Date(Date.parse(s + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const diffDays = (a, b) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 864e5);
  const weekStart = (t) => addDays(t, -((new Date(t + "T12:00:00Z").getUTCDay() + 6) % 7));

  async function vapid() {
    if (vap) return vap;
    const read = async () => {
      const r = await q("SELECT key,value FROM settings WHERE key IN ('vapid_pub','vapid_priv')");
      const m = Object.fromEntries(r.map((x) => [x.key, x.value]));
      return m.vapid_pub && m.vapid_priv ? { publicKey: m.vapid_pub, privateKey: m.vapid_priv } : null;
    };
    let keys = await read();
    if (!keys) {
      const k = wp().generateVAPIDKeys();
      await q("INSERT INTO settings(key,value) VALUES('vapid_pub',$1),('vapid_priv',$2) ON CONFLICT(key) DO NOTHING", [k.publicKey, k.privateKey]);
      keys = await read();
    }
    wp().setVapidDetails(process.env.VAPID_SUBJECT || "mailto:portal@example.com", keys.publicKey, keys.privateKey);
    vap = keys;
    return vap;
  }

  async function deliver(subs, payload) {
    if (!subs.length) return { sent: 0, failed: 0 };
    await vapid();
    const send = sender || ((sub, body) => wp().sendNotification(sub, body, { TTL: 86400, urgency: "high" }));
    let sent = 0, failed = 0;
    const dead = [];
    await Promise.race([
      Promise.allSettled(subs.map(async (s) => {
        try { await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
        catch (e) { failed++; if (e && (e.statusCode === 404 || e.statusCode === 410)) dead.push(s.id); }
      })),
      new Promise((r) => setTimeout(r, 9000))
    ]);
    if (dead.length) await q("DELETE FROM push_subs WHERE id = ANY($1::int[])", [dead]);
    return { sent, failed };
  }

  // Creates the notification (once per key) and pushes it. target = a user id, or empty for every student.
  async function notify(o) {
    try {
      const r = await one(`INSERT INTO notifications(kind,title,body,tab,target_user,important,nkey,created_by,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(nkey) DO NOTHING RETURNING *`,
      [o.kind || "general", String(o.title).slice(0, 140), String(o.body || "").slice(0, 500), o.tab || "", o.target || null, !!o.important, o.key || null, o.by || null, Date.now()]);
      if (!r) return null;
      const subs = r.target_user
        ? await q("SELECT * FROM push_subs WHERE user_id=$1", [r.target_user])
        : await q("SELECT s.* FROM push_subs s JOIN users u ON u.id=s.user_id WHERE u.role='student'");
      const res = await deliver(subs, JSON.stringify({ title: r.title, body: r.body, tab: r.tab, id: r.id, important: r.important, tag: "n" + r.id }));
      return { id: r.id, ...res };
    } catch (e) { console.error("notify failed:", e.message); return null; }
  }
  async function pool(jobs, n) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n || 8, jobs.length) }, async () => { while (i < jobs.length) { const j = jobs[i++]; await j(); } }));
  }

  const need2 = (att, total, min) => { const n = Math.ceil((min * total / 100 - att) / (1 - min / 100)); return n > 0 ? n : 0; };
  async function shortageJobs(rows, min, t) {
    const wk = weekStart(t), jobs = [];
    rows.forEach((r) => {
      const total = r.att + r.ab;
      if (total < 3) return;
      const pct = Math.round(r.att / total * 100);
      if (pct >= min) return;
      const n = need2(r.att, total, min);
      jobs.push(() => notify({ kind: "shortage", title: `Low attendance in ${r.name}: ${pct}%`, body: `You need ${min}%. Attend the next ${n} class${n === 1 ? "" : "es"} to get back on track.`, tab: "Attendance", target: r.user_id, important: true, key: `short|${r.sid}|${r.user_id}|${wk}` }));
    });
    return jobs;
  }

  // Deadlines, exam / presentation reminders and weekly attendance-shortage alerts. Safe to run any number of times.
  async function ensureAlerts(force) {
    if (!force && Date.now() - lastRun < 10 * 60000) return;
    lastRun = Date.now();
    const t = today(), jobs = [];
    const asg = await q("SELECT id,title,subject,due FROM assignments WHERE due<>'' AND due>=$1 AND due<=$2", [t, addDays(t, 2)]);
    for (const a of asg) {
      const left = diffDays(a.due, t), label = left === 0 ? "today" : left === 1 ? "tomorrow" : "in 2 days";
      const pend = await q("SELECT u.id FROM users u WHERE u.role='student' AND NOT EXISTS (SELECT 1 FROM completions c WHERE c.user_id=u.id AND c.assignment_id=$1)", [a.id]);
      pend.forEach((u) => jobs.push(() => notify({ kind: "deadline", title: `Deadline ${label}: ${a.title}`, body: `${a.subject ? a.subject + " · " : ""}Due ${a.due}. Mark it done once you submit.`, tab: "Assignments", target: u.id, important: left <= 1, key: `due|${a.id}|${left}|${u.id}` })));
    }
    const ev = await q("SELECT id,title,kind,date,time FROM events WHERE date>=$1 AND date<=$2", [t, addDays(t, 1)]);
    ev.forEach((e) => {
      const left = diffDays(e.date, t), kind = e.kind === "Presentation" ? "presentation" : ["Midterm", "Final", "Quiz"].includes(e.kind) ? "exam" : "general";
      jobs.push(() => notify({ kind, title: left ? `Tomorrow: ${e.title}` : `Today: ${e.title}${e.time ? " at " + e.time : ""}`, body: `${e.kind}${e.time ? " · " + e.time : ""} · ${e.date}`, tab: "Countdown", important: true, key: `ev|${e.id}|${left}` }));
    });
    const min = (await settings()).min_pct;
    const sh = await q(`SELECT a.user_id,s.id AS sid,s.name,COUNT(*) FILTER (WHERE a.status IN ('P','L'))::int AS att,COUNT(*) FILTER (WHERE a.status='A')::int AS ab
      FROM attendance a JOIN subjects s ON s.id=a.subject_id JOIN users u ON u.id=a.user_id AND u.role='student' GROUP BY a.user_id,s.id,s.name`);
    jobs.push(...await shortageJobs(sh, min, t));
    for (const h of hooks) { try { jobs.push(...(await h(t))); } catch (e) { console.error("daily hook failed:", e.message); } }
    await pool(jobs, 8);
    return jobs.length;
  }

  function register(app) {
    // ----- push subscriptions -----
    app.get("/api/push/key", need, A(async (req, res) => res.json({ key: (await vapid()).publicKey })));
    app.post("/api/push/subscribe", need, A(async (req, res) => {
      const s = req.body.subscription || {}, k = s.keys || {};
      if (typeof s.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || s.endpoint.length > 800 || !k.p256dh || !k.auth) return res.status(400).json({ error: "Invalid subscription" });
      await q(`INSERT INTO push_subs(user_id,endpoint,p256dh,auth,created_at) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth`, [req.user.id, s.endpoint, String(k.p256dh).slice(0, 200), String(k.auth).slice(0, 100), Date.now()]);
      res.json({ ok: true });
    }));
    app.post("/api/push/unsubscribe", need, A(async (req, res) => { await q("DELETE FROM push_subs WHERE endpoint=$1 AND user_id=$2", [String(req.body.endpoint || ""), req.user.id]); res.json({ ok: true }); }));
    app.post("/api/push/test", need, A(async (req, res) => {
      const subs = await q("SELECT * FROM push_subs WHERE user_id=$1", [req.user.id]);
      if (!subs.length) return res.status(400).json({ error: "Notifications are not enabled on this device yet" });
      const r = await deliver(subs, JSON.stringify({ title: "Test notification", body: "Great! Alerts from your class will reach you here, even when the portal is closed.", tab: "Alerts", tag: "test" }));
      res.json(r);
    }));

    // ----- inbox -----
    const visible = "(n.target_user IS NULL OR n.target_user=$1) AND n.created_at>=$2";
    app.get("/api/notifications/unread", need, A(async (req, res) => {
      const r = await one(`SELECT COUNT(*)::int AS n FROM notifications n WHERE ${visible} AND NOT EXISTS (SELECT 1 FROM notif_reads r WHERE r.notif_id=n.id AND r.user_id=$1)`, [req.user.id, req.user.created_at]);
      res.json({ unread: r.n });
    }));
    app.get("/api/notifications", need, A(async (req, res) => {
      await ensureAlerts().catch((e) => console.error("alerts failed:", e.message));
      const before = intId(req.query.before), unreadOnly = req.query.filter === "unread";
      const rows = await q(`SELECT n.id,n.kind,n.title,n.body,n.tab,n.important,n.created_at,(n.target_user IS NOT NULL) AS personal,
        EXISTS(SELECT 1 FROM notif_reads r WHERE r.notif_id=n.id AND r.user_id=$1) AS read FROM notifications n
        WHERE ${visible} ${before ? "AND n.id<" + before : ""} ${unreadOnly ? "AND NOT EXISTS (SELECT 1 FROM notif_reads r WHERE r.notif_id=n.id AND r.user_id=$1)" : ""}
        ORDER BY n.id DESC LIMIT 50`, [req.user.id, req.user.created_at]);
      const un = await one(`SELECT COUNT(*)::int AS n FROM notifications n WHERE ${visible} AND NOT EXISTS (SELECT 1 FROM notif_reads r WHERE r.notif_id=n.id AND r.user_id=$1)`, [req.user.id, req.user.created_at]);
      const out = { items: rows, unread: un.n, more: rows.length === 50 };
      if (req.user.role === "cr") {
        const c = await one("SELECT (SELECT COUNT(DISTINCT s.user_id) FROM push_subs s JOIN users u ON u.id=s.user_id WHERE u.role='student')::int AS subscribed,(SELECT COUNT(*) FROM users WHERE role='student')::int AS students");
        out.push = c;
      }
      const mine = await one("SELECT COUNT(*)::int AS n FROM push_subs WHERE user_id=$1", [req.user.id]);
      out.my_devices = mine.n;
      res.json(out);
    }));
    app.post("/api/notifications/read", need, A(async (req, res) => {
      if (req.body.all) await q(`INSERT INTO notif_reads(user_id,notif_id) SELECT $1,n.id FROM notifications n WHERE ${visible} ON CONFLICT DO NOTHING`, [req.user.id, req.user.created_at]);
      else { const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(intId).filter(Boolean).slice(0, 200); if (ids.length) await q("INSERT INTO notif_reads(user_id,notif_id) SELECT $1,x FROM unnest($2::int[]) AS x ON CONFLICT DO NOTHING", [req.user.id, ids]); }
      res.json({ ok: true });
    }));
    const KINDS = { cancel: "Class cancelled", exam: "Exam announcement", presentation: "Presentation reminder", result: "Result announcement", important: "Important announcement", general: "Announcement" };
    const TABS = { cancel: "Home", exam: "Exams", presentation: "Countdown", result: "Exams", important: "Home", general: "Home" };
    app.post("/api/notifications/send", needCR, A(async (req, res) => {
      const kind = KINDS[req.body.kind] ? req.body.kind : "general", title = clean(req.body.title, 140), body = clean(req.body.body, 500);
      if (!title) return res.status(400).json({ error: "Write a title" });
      const r = await notify({ kind, title, body, tab: TABS[kind], important: kind !== "general", by: req.user.id });
      res.json({ ok: true, ...(r || { sent: 0, failed: 0 }), label: KINDS[kind] });
    }));
    app.delete("/api/notifications/:id", needCR, A(async (req, res) => { const id = intId(req.params.id); if (id) await q("DELETE FROM notifications WHERE id=$1", [id]); res.json({ ok: true }); }));

    // ----- attendance: tell every student their own result -----
    app.post("/api/attendance/notify", needCR, A(async (req, res) => {
      const date = clean(req.body.date, 10), sid = intId(req.body.subject_id);
      const sub = sid && await one("SELECT name FROM subjects WHERE id=$1", [sid]);
      if (!sub || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "Choose a subject and date" });
      const marks = await q("SELECT user_id,status FROM attendance WHERE date=$1 AND subject_id=$2", [date, sid]);
      if (!marks.length) return res.status(400).json({ error: "Mark attendance first" });
      const st = await q(`SELECT user_id,COUNT(*) FILTER (WHERE status IN ('P','L'))::int AS att,COUNT(*) FILTER (WHERE status='A')::int AS ab FROM attendance WHERE subject_id=$1 GROUP BY user_id`, [sid]);
      const by = new Map(st.map((r) => [r.user_id, r])), min = (await settings()).min_pct, L = { P: "Present", L: "Late", A: "Absent", E: "On leave" };
      const jobs = [], short = [];
      marks.forEach((m) => {
        const s = by.get(m.user_id) || { att: 0, ab: 0 }, tot = s.att + s.ab, pct = tot ? Math.round(s.att / tot * 100) : null;
        jobs.push(() => notify({ kind: "attendance", title: `${sub.name}: you are marked ${L[m.status]}`, body: `${date}${pct === null ? "" : " · your attendance in this subject: " + pct + "%"}`, tab: "Attendance", target: m.user_id, important: m.status === "A", by: req.user.id, key: `att|${date}|${sid}|${m.user_id}|${m.status}` }));
        if (m.status === "A") short.push({ user_id: m.user_id, sid, name: sub.name, att: s.att, ab: s.ab });
      });
      jobs.push(...await shortageJobs(short, min, today()));
      await pool(jobs, 8);
      res.json({ ok: true, notified: marks.length });
    }));

    // ----- daily job (Vercel Cron) -----
    app.get("/api/cron/daily", A(async (req, res) => {
      const secret = process.env.CRON_SECRET;
      if (secret && req.headers.authorization !== "Bearer " + secret) return res.status(401).json({ error: "Unauthorized" });
      const n = await ensureAlerts(true);
      res.json({ ok: true, checked: n });
    }));
  }
  return { notify, ensureAlerts, register, onDaily: (f) => hooks.push(f), setSender: (f) => { sender = f; }, pool };
};
