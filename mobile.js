const { q, one } = require("./db"),
  OTP = require("otpauth");
exports.check = (token) =>
  process.env.CR_TOTP_SECRET
    ? new OTP.TOTP({
        secret: OTP.Secret.fromBase32(process.env.CR_TOTP_SECRET),
      }).validate({ token: String(token || ""), window: 1 }) !== null
    : true;
exports.schema = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_version integer DEFAULT 0 NOT NULL;
ALTER TABLE attendance_reviews ADD COLUMN IF NOT EXISTS proof text DEFAULT '';
CREATE TABLE IF NOT EXISTS mobile_log(id serial PRIMARY KEY, uid int, event text, stamp timestamptz default now());
CREATE TABLE IF NOT EXISTS mobile_items(id serial PRIMARY KEY,kind text, owner_id int REFERENCES users ON DELETE CASCADE, member int REFERENCES users ON DELETE CASCADE, title text, body text, amount int, proof text, publish timestamptz default now(),until_at timestamptz, removed boolean default false, approved boolean default false);
CREATE TABLE IF NOT EXISTS mobile_reads(item int REFERENCES mobile_items ON DELETE CASCADE,uid int REFERENCES users ON DELETE CASCADE,primary key(item,uid));
CREATE TABLE IF NOT EXISTS mark_history(id serial PRIMARY KEY,uid int,sid int,day text,before_mark text,after_mark text,stamp timestamptz default now());
CREATE TABLE IF NOT EXISTS mark_checks(uid int,sid int,day text,mark text,primary key(uid,sid,day));
CREATE OR REPLACE FUNCTION mobile_mark() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d text; s int; u int; cutoff text;
BEGIN
 d:=coalesce(new.date,old.date);s:=coalesce(new.subject_id,old.subject_id);u:=coalesce(new.user_id,old.user_id);
 IF TG_OP='UPDATE' AND old.status=new.status AND old.date=new.date AND old.subject_id=new.subject_id THEN RETURN NEW; END IF;
 SELECT value INTO cutoff FROM settings WHERE key='lockedUntil';
 IF d<=cutoff OR old.date<=cutoff THEN RAISE EXCEPTION 'Attendance frozen'; END IF;
 INSERT INTO mark_history(uid,sid,day,before_mark,after_mark) VALUES(u,s,d,old.status,new.status);
 DELETE FROM mark_checks WHERE uid=u AND sid=s AND day=d;
 RETURN coalesce(new,old);
END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='mobile_marks') THEN
CREATE TRIGGER mobile_marks AFTER INSERT OR UPDATE OR DELETE ON attendance FOR EACH ROW EXECUTE FUNCTION mobile_mark();
END IF;END $$;`;
exports.audit = (uid, event) =>
  q("INSERT INTO mobile_log(uid,event) VALUES($1,$2)", [uid, event]);
exports.register = ({
  app,
  A,
  need,
  needCR,
  notify,
  today,
  validDate,
  NT,
  throttled,
}) => {
  const kinds =
    "Status Room Queue Notice Emergency Faculty Scholarship Checklist Fee Transport Office Link Opportunity Holiday Viva Course Groups Budget Expense Payment Grant Standing Complaint Suggestion".split(
      " ",
    );
  const staff = ["Status", "Room", "Queue", "Notice", "Viva"];
  const grant = async (id) =>
    (
      await q(
        "SELECT title FROM mobile_items WHERE member=$1 AND kind='Grant' AND NOT removed AND until_at>now()",
        [id],
      )
    ).map((x) => x.title);
  const err = (r, m) => r.status(400).json({ error: m || "Check the form" });
  const push = (x) =>
    notify({
      kind: "general",
      title: x.kind + " · " + x.title,
      body: x.body,
      important: x.kind === "Emergency",
      tab: "Hub",
      key: "mobile|" + x.id,
    });
  NT.onDaily(async (t) => {
    const notices = await q(
      "SELECT * FROM mobile_items WHERE kind='Notice' AND NOT removed AND publish BETWEEN now()-interval '1 day' AND now() AND NOT EXISTS(SELECT 1 FROM notifications WHERE nkey='mobile|'||mobile_items.id) LIMIT 20",
    );
    for (const x of notices) await push(x);
    const day = new Date(t).getUTCDay() || 7;
    const classes = await q(
      "SELECT t_start AS start,room FROM timetable WHERE day=$1 ORDER BY t_start",
      [day],
    );
    const users = await q(
      "SELECT u.id,(SELECT count(*) FROM assignments a WHERE NOT EXISTS (SELECT 1 FROM completions c WHERE c.user_id=u.id AND c.assignment_id=a.id)) pending FROM users u WHERE role='student'",
    );
    return users.map(
      (u) => () =>
        notify({
          kind: "general",
          title: "Your morning briefing",
          target: u.id,
          body:
            classes.length +
            " lectures · " +
            u.pending +
            " pending assignments" +
            (classes.length
              ? " · First at " + classes[0].start + " " + classes[0].room
              : ""),
          tab: "Hub",
          key: "brief|" + u.id + "|" + t,
        }),
    );
  });
  NT.onDaily(async (t) =>
    (
      await q(
        "SELECT * FROM mobile_items WHERE NOT removed AND kind IN ('Fee','Scholarship','Opportunity','Viva') AND (until_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN $1::date AND $1::date+1",
        [t],
      )
    ).map(
      (x) => () =>
        notify({
          kind: "deadline",
          title: x.title,
          body: x.kind + " deadline within two calendar days",
          tab: "Hub",
          key: "dueMobile|" + x.id + "|" + t,
        }),
    ),
  );
  app.use("/api", (req, res, next) => {
    if (
      req.user &&
      req.method !== "GET" &&
      !(req.path === "/hub" && req.body?.kind === "Complaint")
    )
      res.on("finish", () => {
        if (res.statusCode < 300)
          exports
            .audit(req.user.id, req.method + " " + req.path.slice(0, 150))
            .catch(console.error);
      });
    next();
  });
  app.get(
    "/api/hub",
    need,
    A(async (req, res) => {
      const id = req.user.id,
        cr = req.user.role === "cr";
      const rows = await q(
        `SELECT m.id,kind,title,body,amount,publish,until_at,removed,approved,owner_id=$1 mine,
 CASE WHEN $2 THEN member END member,proof<>'' attached,
 EXISTS(SELECT 1 FROM mobile_reads WHERE uid=$1 AND item=m.id) seen,
 (SELECT count(*)::int FROM mobile_reads WHERE item=m.id) votes
 FROM mobile_items m WHERE $2 OR (NOT removed AND publish<=now() AND
 (kind NOT IN ('Standing','Payment','Grant','Complaint') OR member=$1 OR owner_id=$1))
 ORDER BY m.id DESC`,
        [id, cr],
      );
      const data = {
        count: (
          await one("SELECT count(*)::int n FROM users WHERE role='student'")
        ).n,
        rows,
        grant: await grant(id),
        today: today(),
        ai: !!process.env.OPENAI_API_KEY,
        devices: await q(
          "SELECT event,stamp FROM mobile_log WHERE uid=$1 AND event LIKE 'Login %' ORDER BY id DESC LIMIT 10",
          [id],
        ),
        marks: await q(
          `SELECT a.date,a.user_id,a.status,a.subject_id,s.name subject,c.mark IS NOT NULL verified FROM attendance a JOIN subjects s ON s.id=a.subject_id LEFT JOIN mark_checks c ON c.uid=a.user_id AND c.sid=a.subject_id AND c.day=a.date WHERE $1 OR a.user_id=$2 ORDER BY a.date DESC`,
          [cr, id],
        ),
        balance: (
          await one(
            "SELECT coalesce(sum(CASE WHEN kind='Payment' AND approved THEN amount WHEN kind='Expense' THEN -amount ELSE 0 END),0)::int n FROM mobile_items WHERE NOT removed",
          )
        ).n,
      };
      if (cr)
        Object.assign(data, {
          users: await q(
            "SELECT id,name,roll FROM users WHERE role='student' ORDER BY roll,name",
          ),
          reads: await q("SELECT * FROM mobile_reads"),
          history: await q(
            "SELECT h.*,s.name FROM mark_history h JOIN subjects s ON h.sid=s.id ORDER BY h.id DESC LIMIT 100",
          ),
          log: await q(
            "SELECT l.*,u.name FROM mobile_log l LEFT JOIN users u ON l.uid=u.id ORDER BY l.id DESC LIMIT 100",
          ),
          lock:
            (await one("SELECT value FROM settings WHERE key='lockedUntil'"))
              ?.value || "",
        });
      res.set("Cache-Control", "no-store").json(data);
    }),
  );
  app.get(
    "/api/hub/proof/:id",
    needCR,
    A(async (req, res) =>
      res.json(
        (await one("SELECT proof FROM mobile_items WHERE id=$1", [
          +req.params.id,
        ])) || {},
      ),
    ),
  );
  app.post(
    "/api/hub",
    need,
    A(async (req, res) => {
      const id = req.user.id,
        cr = req.user.role === "cr",
        {
          kind,
          title,
          body = "",
          amount = 0,
          member,
          proof = "",
          publish,
          until,
        } = req.body;
      if (!cr && (await throttled("board-" + id)))
        return err(res, "Try again in 15 minutes");
      if (
        !kinds.includes(kind) ||
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 200 ||
        typeof body !== "string" ||
        body.length > 6000
      )
        return err(res);
      if (
        !cr &&
        !["Complaint", "Payment", "Suggestion"].includes(kind) &&
        !(staff.includes(kind) && (await grant(id)).includes(kind))
      )
        return res.sendStatus(403);
      const money = ["Expense", "Budget", "Payment"].includes(kind);
      if (
        money &&
        (!Number.isInteger(+amount) || amount < 1 || amount > 10000000)
      )
        return err(res, "Enter whole rupees");
      if (proof && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(proof))
        return err(res);
      if (
        kind === "Grant" &&
        (!staff.includes(title) || !(Date.parse(until) > Date.now()))
      )
        return err(res, "Choose a future expiry");
      const uid = ["Standing", "Payment", "Grant"].includes(kind)
        ? cr
          ? +member
          : id
        : null;
      if (
        uid !== null &&
        (!uid ||
          !(await one("SELECT id FROM users WHERE role='student' AND id=$1", [
            uid,
          ])))
      )
        return err(res, "Choose a student");
      const x = await one(
        `INSERT INTO mobile_items(kind,owner_id,member,title,body,amount,proof,publish,until_at,approved) VALUES($1,$2,$3,$4,$5,$6,$7,coalesce($8,now()),$9,$10) RETURNING *`,
        [
          kind,
          kind === "Complaint" ? null : id,
          uid,
          title,
          body,
          money ? +amount : 0,
          proof,
          kind === "Notice" && publish ? publish : null,
          until || null,
          cr,
        ],
      );
      if (
        ["Status", "Room", "Emergency", "Queue", "Notice"].includes(kind) &&
        +new Date(x.publish) <= Date.now() + 500
      )
        await push(x);
      res.json({ id: x.id });
    }),
  );
  app.post(
    "/api/hub/read",
    need,
    A(async (req, res) => {
      await q(
        `INSERT INTO mobile_reads SELECT id,$1 FROM mobile_items WHERE id=$2 AND publish<=now() AND NOT removed AND kind IN ('Notice','Emergency','Checklist','Suggestion') ON CONFLICT DO NOTHING`,
        [req.user.id, +req.body.id],
      );
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/hub/check",
    need,
    A(async (req, res) => {
      await q(
        `INSERT INTO mark_checks SELECT user_id,subject_id,date,status FROM attendance WHERE user_id=$1 AND date=$2 ON CONFLICT DO NOTHING`,
        [req.user.id, today()],
      );
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/hub/logout",
    need,
    A(async (req, res) => {
      await q("UPDATE users SET auth_version=auth_version+1 WHERE id=$1", [
        req.user.id,
      ]);
      await q("DELETE FROM push_subs WHERE user_id=$1", [req.user.id]);
      res.clearCookie("token", { path: "/" }).json({ ok: true });
    }),
  );
  app.post(
    "/api/hub/manage",
    needCR,
    A(async (req, res) => {
      const { action, id, date } = req.body;
      if (action === "freeze" && (!date || validDate(date)))
        await q(
          "INSERT INTO settings(key,value) VALUES('lockedUntil',$1) ON CONFLICT(key) DO UPDATE SET value=$1",
          [date || ""],
        );
      else if (action === "undo") {
        const h = await one("SELECT * FROM mark_history WHERE id=$1", [+id]);
        if (!h) return err(res);
        const p = [h.uid, h.sid, h.day, h.after_mark];
        const changed = !h.before_mark
          ? await q(
              "DELETE FROM attendance WHERE user_id=$1 AND subject_id=$2 AND date=$3 AND status=$4 RETURNING status",
              p,
            )
          : h.after_mark
            ? await q(
                "UPDATE attendance SET status=$5 WHERE user_id=$1 AND subject_id=$2 AND date=$3 AND status=$4 RETURNING status",
                [...p, h.before_mark],
              )
            : await q(
                "INSERT INTO attendance(user_id,subject_id,date,status) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING status",
                [...p.slice(0, 3), h.before_mark],
              );
        if (!changed.length) return err(res, "Record changed. Refresh first.");
      } else if (action === "approve")
        await q(
          "UPDATE mobile_items SET approved=true WHERE id=$1 AND kind='Payment' AND NOT removed",
          [+id],
        );
      else if (["remove", "restore"].includes(action))
        await q("UPDATE mobile_items SET removed=$2 WHERE id=$1", [
          +id,
          action === "remove",
        ]);
      else return err(res);
      await exports.audit(req.user.id, action + " " + (id || date || "clear"));
      res.json({ ok: true });
    }),
  );

  const bcrypt = require("bcryptjs");
  app.post(
    "/api/hub/key",
    need,
    A(async (req, res) => {
      if (
        (await throttled("key-" + req.user.id)) ||
        !bcrypt.compareSync(String(req.body.password || ""), req.user.pass_hash)
      )
        return err(res, "Check your password or try later");
      const key = require("crypto").randomBytes(20).toString("hex");
      await q("UPDATE users SET recovery=$1 WHERE id=$2", [
        bcrypt.hashSync(key, 10),
        req.user.id,
      ]);
      res.set("Cache-Control", "no-store").json({ key });
    }),
  );
  app.post(
    "/api/recover",
    A(async (req, res) => {
      const { username, key, password } = req.body;
      if (
        (await throttled("recover-" + req.ip)) ||
        typeof password !== "string" ||
        password.length < 10 ||
        password.length > 64
      )
        return err(res, "Try later or use a password of 10–64 characters.");
      const u = await one(
        "SELECT id,recovery FROM users WHERE lower(username)=lower($1)",
        [String(username)],
      );
      if (!u?.recovery || !bcrypt.compareSync(String(key), u.recovery))
        return err(res, "Invalid or used recovery key");
      const changed = await one(
        "UPDATE users SET recovery=NULL,auth_version=auth_version+1,pass_hash=$1 WHERE id=$2 AND recovery=$3 RETURNING id",
        [bcrypt.hashSync(password, 10), u.id, u.recovery],
      );
      if (!changed) return err(res, "Key already used");
      await q("DELETE FROM push_subs WHERE user_id=$1", [u.id]);
      await exports.audit(u.id, "Password recovered");
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/hub/ai",
    need,
    A(async (req, res) => {
      const { task, input, image } = req.body;
      if (!process.env.OPENAI_API_KEY) return err(res, "AI is not configured");
      if (await throttled("mobile-ai-" + req.user.id))
        return err(res, "Try again in 15 minutes");
      const scan = ["Timetable", "Exams"].includes(task);
      if (scan && req.user.role !== "cr") return res.sendStatus(403);
      const instruction = scan
        ? "Extract only readable rows. Return only a JSON array, no fences, of " +
          (task === "Exams"
            ? '{title,date:"YYYY-MM-DD"}'
            : '{title,day:1 (Monday) through 7, start:"HH:MM",finish:"HH:MM",room,teacher}')
        : "Help a university student with " +
          String(task).slice(0, 60) +
          ". Use supplied facts only. Flag missing information. Use plain text.";
      const content = [{ type: "text", text: String(input).slice(0, 14000) }];
      if (image && /^data:image\/jpeg;base64,/.test(image))
        content.push({ type: "image_url", image_url: { url: image } });
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env.OPENAI_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          store: false,
          messages: [
            { role: "system", content: instruction },
            { role: "user", content },
          ],
          max_tokens: 2200,
        }),
        signal: AbortSignal.timeout(24000),
      });
      if (!r.ok)
        return err(res, "AI request failed. Check model, key and quota.");
      res.json({ answer: (await r.json()).choices[0].message.content });
    }),
  );
  app.get(
    "/api/cron/notices",
    A(async (req, res) => {
      if (
        !process.env.CRON_SECRET ||
        req.headers.authorization !== "Bearer " + process.env.CRON_SECRET
      )
        return res.sendStatus(403);
      for (const x of await q(
        "SELECT * FROM mobile_items WHERE kind='Notice' AND NOT removed AND publish BETWEEN now()-interval '1 day' AND now() AND NOT EXISTS(SELECT 1 FROM notifications WHERE nkey='mobile|'||mobile_items.id) LIMIT 20",
      ))
        await push(x);
      res.json({ ok: true });
    }),
  );
};
