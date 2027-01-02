// Read-only access to published uploads from the existing portal.
module.exports = ({ app, q, one, A, needCR, byRoll }) => {
  app.get(
    "/api/videos",
    needCR,
    A(async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      const students = (
        await q("SELECT id,name,roll FROM users WHERE role='student'")
      ).sort(byRoll);
      const ready = await one(
        "SELECT to_regclass('public.upload_sets') AS uploads, to_regclass('public.assignments') AS tasks",
      );
      if (!ready.uploads || !ready.tasks)
        return res.json({ students, tasks: [], sets: [] });
      const tasks = await q(
        "SELECT id,title,subject,due FROM assignments ORDER BY id DESC",
      );
      const sets = await q(
        "SELECT id,uid,aid,files,stamp FROM upload_sets WHERE submitted ORDER BY aid,id",
      );
      res.json({ students, tasks, sets });
    }),
  );
  app.get(
    "/api/videos/:batch/:file/:part",
    needCR,
    A(async (req, res) => {
      const ids = [req.params.batch, req.params.file, req.params.part].map(
        Number,
      );
      if (ids.some((i) => !Number.isInteger(i) || i < 0 || i > 2147483647))
        return res.sendStatus(400);
      const row = await one(
        "SELECT p.payload FROM upload_parts p JOIN upload_sets s ON s.id=p.batch WHERE s.submitted AND p.batch=$1 AND p.f=$2 AND p.n=$3",
        ids,
      );
      if (!row)
        return res
          .status(404)
          .json({
            error: "Upload changed or missing. Refresh the video list.",
          });
      res
        .set({
          "Cache-Control": "private, no-store",
          "Content-Type": "application/octet-stream",
          "Content-Disposition": 'attachment; filename="part.bin"',
        })
        .send(Buffer.from(row.payload));
    }),
  );
};
