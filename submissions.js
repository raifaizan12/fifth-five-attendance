const { q, one } = require("./db");
const express = require("express");
const chunk = 2 * 1024 * 1024,
  limit = 100 * 1024 * 1024;
exports.schema = `
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS files_required boolean DEFAULT false;
CREATE TABLE IF NOT EXISTS upload_sets (
 id serial primary key, aid integer references assignments on delete cascade, uid integer references users on delete cascade,
 files jsonb not null, submitted boolean not null default false, stamp timestamptz default now(), unique(aid,uid,submitted)
);
CREATE TABLE IF NOT EXISTS upload_parts(
 batch integer references upload_sets on delete cascade, f integer, n integer, payload bytea not null, primary key(batch,f,n)
);
CREATE OR REPLACE FUNCTION publish_files(b integer,student integer,expected integer) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE a integer;
BEGIN
 SELECT aid INTO a FROM upload_sets WHERE id=b AND uid=student AND NOT submitted FOR UPDATE;
 IF a IS NULL OR (SELECT count(*) FROM upload_parts WHERE batch=b)<>expected THEN RETURN false; END IF;
 DELETE FROM upload_sets WHERE uid=student AND aid=a AND submitted;
 UPDATE upload_sets SET submitted=true,stamp=now() WHERE id=b;
 INSERT INTO completions(user_id,assignment_id) VALUES(student,a) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;`;
exports.register = ({ app, A, need, needCR, today, intId, notify }) => {
  const bad = (res, error, status = 400) => res.status(status).json({ error });
  const open = A(async (req, res, next) => {
    if (req.user.role !== "student") return bad(res, "Students only", 403);
    if (req.params.batch) {
      req.upload = await one(
        "SELECT * FROM upload_sets WHERE id=$1 AND uid=$2 AND NOT submitted",
        [intId(req.params.batch), req.user.id],
      );
      if (!req.upload) return bad(res, "Upload expired. Start again.", 404);
    }
    const a = await one("SELECT * FROM assignments WHERE id=$1", [
      req.upload?.aid || intId(req.params.aid),
    ]);
    if (!a) return bad(res, "Assignment missing", 404);
    if (a.due && a.due < today())
      return bad(res, "Deadline passed (Pakistan time)", 409);
    next();
  });
  app.get(
    "/api/submissions",
    need,
    A(async (req, res) => {
      const data = await q(
        `SELECT id,aid,uid,files,stamp FROM upload_sets WHERE submitted AND ($1 OR uid=$2) ORDER BY stamp DESC`,
        [req.user.role === "cr", req.user.id],
      );
      res
        .set("Cache-Control", "no-store")
        .json({
          data,
          today: today(),
          users:
            req.user.role === "cr"
              ? await q(
                  "SELECT id,name,roll FROM users WHERE role='student' ORDER BY roll,name",
                )
              : [],
        });
    }),
  );
  app.post(
    "/api/submissions/start/:aid",
    need,
    open,
    A(async (req, res) => {
      const files = req.body.files;
      if (
        !Array.isArray(files) ||
        !files.length ||
        files.length > 10 ||
        files.some(
          (f) =>
            !f ||
            typeof f.name !== "string" ||
            !f.name.trim() ||
            f.name.length > 255 ||
            !Number.isSafeInteger(f.size) ||
            f.size < 1,
        ) ||
        files.reduce((s, f) => s + f.size, 0) > limit
      )
        return bad(res, "Choose 1–10 non-empty files up to 100 MB total");
      const meta = files.map((f) => ({
        name: f.name.replace(/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "_"),
        size: f.size,
      }));
      await q(
        "DELETE FROM upload_sets WHERE NOT submitted AND ((uid=$1 AND aid=$2) OR stamp<now()-interval '24 hours')",
        [req.user.id, +req.params.aid],
      );
      const r = await one(
        "INSERT INTO upload_sets(aid,uid,files) VALUES($1,$2,$3) RETURNING id",
        [+req.params.aid, req.user.id, JSON.stringify(meta)],
      );
      res.json({ ...r, chunk });
    }),
  );
  app.put(
    "/api/submissions/:batch/:f/:n",
    need,
    open,
    express.raw({ type: "application/octet-stream", limit: chunk }),
    A(async (req, res) => {
      const { id, files } = req.upload,
        f = Number(req.params.f),
        n = Number(req.params.n);
      if (
        !Number.isInteger(f) ||
        !files[f] ||
        !Number.isInteger(n) ||
        n < 0 ||
        n * chunk >= files[f].size ||
        !Buffer.isBuffer(req.body) ||
        req.body.length !== Math.min(chunk, files[f].size - n * chunk)
      )
        return bad(res, "Incorrect file part");
      await q(
        "INSERT INTO upload_parts(batch,f,n,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
        [id, f, n, req.body],
      );
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/submissions/:batch/finish",
    need,
    open,
    A(async (req, res) => {
      const { id, files } = req.upload;
      const row = await one("SELECT publish_files($1,$2,$3) AS ok", [
        id,
        req.user.id,
        files.reduce((a, f) => a + Math.ceil(f.size / chunk), 0),
      ]);
      if (!row.ok) return bad(res, "Missing file parts. Please retry.", 409);
      res.json(row);
    }),
  );
  app.get(
    "/api/submissions/:batch/:f/:n",
    need,
    A(async (req, res) => {
      const p = await one(
        `SELECT p.payload FROM upload_parts p JOIN upload_sets s ON s.id=p.batch WHERE s.submitted AND (s.uid=$1 OR $2) AND p.batch=$3 AND p.f=$4 AND p.n=$5`,
        [
          req.user.id,
          req.user.role === "cr",
          intId(req.params.batch),
          +req.params.f,
          +req.params.n,
        ],
      );
      if (!p) return bad(res, "File unavailable", 404);
      res
        .set({
          "Cache-Control": "private, no-store",
          "Content-Disposition": 'attachment; filename="chunk.bin"',
          "Content-Type": "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        })
        .send(Buffer.from(p.payload));
    }),
  );
  app.post(
    "/api/submissions/remind/:aid",
    needCR,
    A(async (req, res) => {
      const a = await one("SELECT * FROM assignments WHERE id=$1", [
        intId(req.params.aid),
      ]);
      if (!a || (a.due && a.due < today()))
        return bad(res, "Assignment closed");
      const pending = await q(
        "SELECT id FROM users WHERE role='student' AND NOT EXISTS(SELECT 1 FROM upload_sets WHERE submitted AND aid=$1 AND uid=users.id)",
        [a.id],
      );
      let count = 0;
      for (let i = 0; i < pending.length; i += 5)
        await Promise.all(
          pending.slice(i, i + 5).map(async (u) => {
            if (
              await notify({
                kind: "deadline",
                title: "Submission pending",
                body: a.title + (a.due ? " · Due " + a.due : ""),
                target: u.id,
                tab: "Assignments",
                key: "pending|" + today() + "|" + a.id + "|" + u.id,
              })
            )
              count++;
          }),
        );
      res.json({ count });
    }),
  );
};
