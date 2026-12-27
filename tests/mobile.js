"use strict";
process.env.PGLITE = "1";
process.env.ADMIN_PASSWORD = "TestPortal123";
process.env.CLASS_CODE = "test-class";
const assert = require("node:assert/strict");
const app = require("../app");
(async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.on("listening", r));
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  const req = async (method, path, body, jar) => {
    const r = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "portal",
        ...(jar?.cookie ? { Cookie: jar.cookie } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (r.headers.get("set-cookie") && jar)
      jar.cookie = r.headers.get("set-cookie").split(";")[0];
    const data = r.headers.get("content-type")?.includes("application/json")
      ? await r.json()
      : Buffer.from(await r.arrayBuffer());
    return { status: r.status, data };
  };
  const ok = async (...a) => {
    const r = await req(...a);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data;
  };
  const cr = {},
    student = {},
    student2 = {};
  try {
    assert.equal((await ok("GET", "/health")).database, "ok");
    await ok(
      "POST",
      "/login",
      { username: "cr", password: "TestPortal123" },
      cr,
    );
    await ok(
      "POST",
      "/register",
      {
        username: "student1",
        name: "Student One",
        roll: "01",
        password: "Secret123",
        code: "test-class",
      },
      student,
    );
    await ok(
      "POST",
      "/register",
      {
        username: "student2",
        name: "Student Two",
        roll: "02",
        password: "Secret123",
        code: "test-class",
      },
      student2,
    );
    await ok("POST", "/subjects", { name: "Operating Systems" }, cr);
    const sid = (await ok("GET", "/subjects", undefined, cr))[0].id;
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Karachi",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const hub = (j) => ok("GET", "/hub", undefined, j);
    const write = (b, j) => ok("POST", "/hub", b, j);
    const manage = (b) => ok("POST", "/hub/manage", b, cr);
    const uid = (await hub(cr)).users[0].id;
    const payment = await write(
      { kind: "Payment", title: "Trip", amount: 500 },
      student,
    );
    assert.equal((await hub(student2)).rows.length, 0);
    assert.equal(
      (
        await req(
          "POST",
          "/hub/manage",
          { action: "approve", id: payment.id },
          student,
        )
      ).status,
      403,
    );
    await manage({ action: "approve", id: payment.id });
    assert.equal((await hub(student2)).balance, 500);
    await write({ kind: "Expense", title: "Transport", amount: 200 }, cr);
    assert.equal((await hub(student)).balance, 300);
    const status = { kind: "Status", title: "Lab" };
    assert.equal((await req("POST", "/hub", status, student)).status, 403);
    const grant = await write(
      {
        kind: "Grant",
        title: "Status",
        member: uid,
        until: new Date(Date.now() + 60000).toISOString(),
      },
      cr,
    );
    await write(status, student);
    await manage({ action: "remove", id: grant.id });
    assert.equal((await req("POST", "/hub", status, student)).status, 403);
    await write(
      {
        kind: "Notice",
        title: "Tomorrow",
        publish: new Date(Date.now() + 60000).toISOString(),
      },
      cr,
    );
    assert(!(await hub(student)).rows.some((x) => x.title === "Tomorrow"));
    const mark = (s) =>
      req(
        "PUT",
        "/attendance",
        { date, subject_id: sid, marks: { [uid]: s } },
        cr,
      );
    assert.equal((await mark("P")).status, 200);
    await ok("POST", "/hub/check", {}, student);
    assert((await hub(cr)).marks[0].verified);
    assert.equal((await hub(student2)).marks.length, 0);
    await manage({ action: "freeze", date });
    assert.equal((await mark("A")).status, 409);
    await manage({ action: "freeze", date: "" });
    assert.equal((await mark("A")).status, 200);
    await manage({ action: "undo", id: (await hub(cr)).history[0].id });
    assert.equal((await hub(student)).marks[0].status, "P");
    const key = (
      await ok("POST", "/hub/key", { password: "Secret123" }, student2)
    ).key;
    const restore = { username: "student2", key, password: "NewPassword123" };
    await ok("POST", "/recover", restore);
    assert.equal((await req("POST", "/recover", restore)).status, 400);
    assert.equal((await req("GET", "/hub", undefined, student2)).status, 401);
    process.env.CR_TOTP_SECRET = new (require("otpauth").Secret)({
      size: 20,
    }).base32;
    const auth = { username: "cr", password: "TestPortal123" };
    assert.equal((await req("POST", "/login", auth)).status, 401);
    auth.otp = new (require("otpauth").TOTP)({
      secret: process.env.CR_TOTP_SECRET,
    }).generate();
    await ok("POST", "/login", auth, {});
    const other = { cookie: student.cookie };
    await ok("POST", "/hub/logout", {}, student);
    assert.equal((await req("GET", "/hub", undefined, other)).status, 401);
    console.log(
      "PASS: privacy, payment approvals, delegated access, scheduling, lock, undo, verification, session revocation.",
    );
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
