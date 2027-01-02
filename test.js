Object.assign(process.env, {
  PGLITE: "1",
  ADMIN_PASSWORD: "local-test",
  CR_TOTP_SECRET: "",
  CLASS_CODE: "",
});
const app = require("./app"),
  assert = require("node:assert/strict");
const server = app.listen(0, async () => {
  try {
    let cookie = "";
    async function call(
      path,
      data,
      method = data ? "POST" : "GET",
      status = 200,
    ) {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method,
          headers: {
            cookie,
            "Content-Type": "application/json",
            "X-Requested-With": "portal",
          },
          body: data ? JSON.stringify(data) : undefined,
        },
      );
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      if (r.status !== status)
        throw Error(path + " " + r.status + " " + (await r.text()));
      if (r.headers.get("content-type").includes("json")) return r.json();
      const b = Buffer.from(await r.arrayBuffer());
      assert.equal(
        b.subarray(0, 2).toString(),
        path.includes("xlsx") ? "PK" : "%P",
      );
      if (process.env.CHECK_FILES)
        require("fs").writeFileSync(
          "/tmp/" +
            path.split("type=")[1].split("&")[0] +
            "." +
            path.split("format=")[1],
          b,
        );
    }
    await call("login", { username: "cr", password: "local-test" });
    const cr = cookie;
    let uid;
    for (let i = 0; i < 44; i++) {
      const { user } = await call("register", {
        username: "demo" + i,
        password: "fixture",
        name: "Sample Student " + i,
        roll: "F24BINFT1M0" + (i ? 1200 + i : 4001),
      });
      uid = user.id;
    }
    const student = cookie;
    await call("videos", null, "GET", 403);
    await call("videos/1/0/0", null, "GET", 403);
    await call("reports/export?type=attendance", null, "GET", 403);
    await call("students", null, "GET", 403);
    await call("subjects/1", { name: "x" }, "PUT", 403);
    const leave = await call("leaves", {
      from_date: "2027-01-01",
      to_date: "2027-01-02",
      reason: "Test",
    });
    cookie = cr;
    await call("leaves/" + leave.id, { status: "approved" }, "PUT");
    assert.equal((await call("leaves"))[0].status, "approved");
    const demo = await call("students", {
      name: "Demo",
      roll: "TEST100",
      username: "userdemo",
      password: "temporary",
    });
    await call(
      "students/" + demo.id,
      { name: "Demo 2", roll: "TEST101" },
      "PUT",
    );
    await call("students/" + demo.id + "/password", { password: "another123" });
    assert.equal(
      (await call("students")).items.find((u) => u.id === demo.id).roll,
      "TEST101",
    );
    await call("students/" + demo.id, {}, "DELETE");
    const temp = await call("subjects", { name: "Test 1" });
    await call("subjects/" + temp.id, { name: "Test 2" }, "PUT");
    const schedule = await call("timetable", {
      subject_id: temp.id,
      day: 2,
      start: "10:00",
      finish: "11:00",
    });
    assert.equal((await call("timetable"))[0].title, "Test 2");
    await call("timetable/" + schedule.id, {}, "DELETE");
    const ex = await call("exams", {
      title: "Test",
      subject_id: temp.id,
      date: "2026-12-21",
      max_marks: 10,
    });
    await call("exams/" + ex.id + "/marks", { scores: { [uid]: 8 } }, "PUT");
    assert.equal(
      (await call("exams/" + ex.id + "/marks")).students.find(
        (x) => x.id === uid,
      ).score,
      8,
    );
    await call("exams/" + ex.id, {}, "DELETE");
    await call("subjects/" + temp.id, {}, "DELETE");
    console.log(
      "PASS • subjects, students, leave, exams, timetable and permissions",
    );
    assert.equal((await call("videos")).students.length, 44);
    const sub = await call("subjects", { name: "Operating Systems" });
    const list = await call("lists", { title: "Quiz", kind: "tick" });
    await call(
      "lists/" + list.id + "/items",
      { items: { [uid]: { done: true } } },
      "PUT",
    );
    const a = await call("attendance");
    assert.equal(a.students.at(-1).roll.slice(-4), "4001");
    await call(
      "attendance",
      { date: a.date, subject_id: sub.id, marks: { [uid]: "P" } },
      "PUT",
    );
    assert.equal(
      (await call("reports")).students.find((x) => x.id === uid).total.p,
      1,
    );
    for (const type of ["attendance", "list", "student", "subject", "monthly"])
      for (const format of ["pdf", "xlsx"]) {
        cookie = type === "student" ? student : cr;
        await call(
          "reports/export?type=" +
            type +
            "&list_id=" +
            list.id +
            "&subject_id=" +
            sub.id +
            "&format=" +
            format,
        );
      }
    console.log("PASS • attendance, lists, roles and 10 export checks");
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
