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
    const add = async (due) =>
      (await ok("POST", "/assignments", { title: "Demo", due }, cr)).id;
    const aid = await add(),
      files = [
        { name: "clip.mp4", size: 2097155 },
        { name: "audio.mp3", size: 4 },
        { name: "noextension", size: 1 },
      ];
    const start = (a = aid) =>
      ok("POST", "/submissions/start/" + a, { files }, student);
    const { id } = await start();
    const url = "/submissions/" + id;
    const send = async (f, n, data, j = student) =>
      fetch(base + url + "/" + f + "/" + n, {
        method: "PUT",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Requested-With": "portal",
          Cookie: j.cookie,
        },
        body: data,
      });
    assert.equal(
      (
        await req(
          "POST",
          "/assignments/" + aid + "/done",
          { done: true },
          student,
        )
      ).status,
      409,
    );
    assert.equal((await req("POST", url + "/finish", {}, student)).status, 409);
    assert.equal((await send(0, 1, Buffer.alloc(3), student2)).status, 404);
    const first = Buffer.alloc(2097152, 234);
    for (const [f, n, b] of [
      [0, 0, first],
      [0, 1, Buffer.from("end")],
      [1, 0, Buffer.from("song")],
      [2, 0, Buffer.from("x")],
    ]) {
      const r = await send(f, n, b);
      assert.equal(r.status, 200, await r.text());
    }
    assert.equal((await req("GET", url + "/0/0", undefined, cr)).status, 404);
    await ok("POST", url + "/finish", {}, student);
    assert.equal(
      (await req("GET", url + "/0/0", undefined, student2)).status,
      404,
    );
    assert.equal(
      (await ok("GET", "/submissions", undefined, student2)).data.length,
      0,
    );
    assert.deepEqual(
      (await req("GET", url + "/0/0", undefined, cr)).data,
      first,
    );
    assert.equal(
      (await ok("GET", "/assignments", undefined, student)).items[0].done,
      true,
    );
    await start();
    assert.equal(
      (await req("GET", url + "/1/0", undefined, student)).data.toString(),
      "song",
    );
    const past = await add("2020-01-01");
    assert.equal(
      (await req("POST", "/submissions/start/" + past, { files }, student))
        .status,
      409,
    );
    assert.equal(
      (
        await req(
          "POST",
          "/submissions/start/" + aid,
          { files: [{ name: "huge", size: 104857601 }] },
          student,
        )
      ).status,
      400,
    );
    await ok("DELETE", "/assignments/" + aid, {}, cr);
    assert.equal(
      (await req("GET", url + "/1/0", undefined, student)).status,
      404,
    );
    console.log(
      "PASS: file parts, privacy, incomplete replacements, deadline, size, deletion",
    );
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
