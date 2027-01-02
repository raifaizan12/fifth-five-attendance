const $ = (s) => document.querySelector(s),
  main = $("main"),
  nav = $("nav"),
  msg = $("#msg");
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const val = (id) => $("#" + id).value,
  params = (o) => new URLSearchParams(o).toString();
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi",
}).format(new Date());
let user,
  cr,
  min,
  dirty = false;
async function run(fn) {
  msg.textContent = "";
  try {
    await fn();
  } catch (e) {
    msg.textContent = e.message;
    msg.scrollIntoView({ block: "nearest" });
  }
}
function on(id, f, event = "onclick") {
  $("#" + id)[event] = (e) => {
    e.preventDefault();
    run(() => f(e));
  };
}
async function api(path, data, method = data ? "POST" : "GET") {
  const r = await fetch("/api/" + path, {
    method,
    headers: {
      "X-Requested-With": "portal",
      "Content-Type": "application/json",
    },
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store",
  });
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error ||
        "Request failed (" + r.status + ")",
    );
  if (path.startsWith("reports/export")) return r;
  if (!r.headers.get("content-type")?.includes("json"))
    throw Error("Check the /api rewrite in Vercel.");
  return r.json();
}
const table = (h, rows) =>
  `<div class="scroll"><table><thead><tr>${h.map((x) => "<th>" + esc(x) + "</th>").join("")}</tr></thead><tbody>${rows.map((r) => "<tr>" + r.map((x) => "<td>" + x + "</td>").join("") + "</tr>").join("")}</tbody></table>${rows.length ? "" : "<p>No records found.</p>"}</div>`;
const stats = (o) =>
  '<div class="stats">' +
  Object.entries(o)
    .map(([k, v]) => `<div><b>${esc(v)}</b>${esc(k)}</div>`)
    .join("") +
  "</div>";
const options = (arr, id) =>
  arr
    .map(
      (x) =>
        `<option value="${x.id}" ${x.id == id ? "selected" : ""}>${esc(x.name || x.title)}</option>`,
    )
    .join("");
const buttons =
  '<div class="bar"><button class="primary" id="pdf">Download PDF</button><button id="xlsx">Excel</button><button onclick="print()">Print</button></div>';
function exportsFor(o) {
  for (const format of ["pdf", "xlsx"])
    on(format, async () => {
      if (dirty) throw Error("Save your edits before downloading.");
      const r = await api("reports/export?" + params({ ...o, format })),
        b = await r.blob();
      if ((await b.slice(0, 2).text()) !== (format === "pdf" ? "%P" : "PK"))
        throw Error("Invalid report response. Use Print to save a PDF.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download =
        r.headers.get("content-disposition")?.split('"')[1] || "DIT." + format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    });
}
function login(reg = false) {
  nav.innerHTML = "";
  main.innerHTML = `<form id="auth"><h2>${reg ? "Student registration" : "Class sign in"}</h2>${reg ? '<label>Full name<input required name="name"></label><label>Roll number<input required name="roll"></label><label>Class code<input name="code"></label>' : ""}<label>Username<input name="username" required autocomplete="username"></label><label>Password<input type="password" name="password" required></label>${reg ? "" : '<details><summary>CR authenticator code</summary><input name="otp" inputmode="numeric"></details>'}<button class="primary">${reg ? "Create account" : "Sign in"}</button><button type="button" id="switch">${reg ? "Return to sign in" : "Register as a student"}</button></form>`;
  on("switch", () => login(!reg));
  on(
    "auth",
    async (e) => {
      await api(
        reg ? "register" : "login",
        Object.fromEntries(new FormData(e.target)),
      );
      await start();
    },
    "onsubmit",
  );
}
const leave = () => !dirty || confirm("Discard unsaved changes?");
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
async function start() {
  const d = await api("me");
  user = d.user;
  if (!user) return login();
  cr = user.role === "cr";
  min = d.settings.min_pct;
  const tabs = cr
    ? {
        Attendance: attendance,
        Students: studentsPage,
        Subjects: subjectsPage,
        Assignments: assignmentsPage,
        History: historyPage,
        "Quiz lists": lists,
        Seating: seating,
        Reports: reports,
        "Video ZIP": videoPage,
        "Recovery plan": recovery,
        "Class board": classPage,
      }
    : {
        "My attendance": personal,
        Assignments: assignmentsPage,
        "My lists": lists,
        "Recovery plan": recovery,
        "Class board": classPage,
      };
  nav.innerHTML =
    Object.keys(tabs)
      .map((k, i) => `<button id="tab${i}">${k}</button>`)
      .join("") + '<button id="logout">Sign out</button>';
  Object.values(tabs).forEach((fn, i) =>
    on("tab" + i, async () => {
      if (!leave()) return;
      dirty = false;
      nav
        .querySelectorAll("button")
        .forEach((b, j) => b.classList.toggle("active", i === j));
      main.innerHTML = "Loading…";
      await fn();
    }),
  );
  on("logout", async () => {
    if (leave()) {
      await api("logout", {});
      dirty = false;
      login();
    }
  });
  $("#tab0").click();
}
function search() {
  on(
    "search",
    () => {
      for (const r of document.querySelectorAll("tbody tr"))
        r.hidden = !r.textContent
          .toLowerCase()
          .includes(val("search").toLowerCase());
    },
    "oninput",
  );
}
const find =
  '<input id="search" type="search" placeholder="Find name or roll" aria-label="Find name or roll">';
async function attendance(date = today, sid = "") {
  const a = await api("attendance?" + params({ date, subject_id: sid })),
    rows = a.students;
  main.innerHTML = `<h2>Daily attendance</h2><div class="bar"><label>Subject<select id="sub">${options(a.subjects, a.subject_id)}</select></label><label>Class date<input type="date" id="day" value="${a.date}" max="${today}"></label><button id="open">Open register</button></div><details class="screen"><summary>Add subject</summary><div class="bar"><input id="newsub" placeholder="Subject name"><button id="add">Add</button></div></details><div id="register"></div>`;
  on("add", async () => {
    if (leave()) {
      const x = await api("subjects", { name: val("newsub") });
      dirty = false;
      await attendance(date, x.id);
    }
  });
  on("open", () => {
    if (leave()) {
      dirty = false;
      return attendance(val("day"), val("sub"));
    }
  });
  if (!a.subject_id) {
    $("#register").innerHTML = "<p>Add a subject to begin.</p>";
    return;
  }
  const marks = () =>
    Object.fromEntries(rows.map((x) => [x.id, val("m" + x.id)]));
  function count() {
    const ar = Object.values(marks());
    $("#counts").innerHTML = stats({
      Present: ar.filter((x) => x === "P").length,
      Absent: ar.filter((x) => x === "A").length,
      Late: ar.filter((x) => x === "L").length,
      Unmarked: ar.filter((x) => !x).length,
    });
  }
  $("#register").innerHTML =
    `<h3>${esc(a.subjects.find((x) => x.id === a.subject_id).name)} · ${date}</h3><div id="counts"></div><div class="bar">${find}<button id="fill">All unmarked → present</button><button class="primary" id="save">Save attendance</button></div>` +
    table(
      ["Roll number", "Name", "Status"],
      rows.map((x) => [
        esc(x.roll),
        esc(x.name),
        `<select aria-label="Status ${esc(x.roll)}" id="m${x.id}">${Object.entries(
          {
            "": "Unmarked",
            P: "Present",
            A: "Absent",
            L: "Late",
            E: "Excused",
          },
        )
          .map(
            ([k, v]) =>
              `<option value="${k}" ${a.marks[x.id] === k ? "selected" : ""}>${v}</option>`,
          )
          .join("")}</select>`,
      ]),
    );
  search();
  count();
  $("#register").onchange = () => {
    dirty = true;
    count();
  };
  on("fill", () => {
    rows.forEach((x) => {
      if (!val("m" + x.id)) $("#m" + x.id).value = a.on_leave[x.id] ? "E" : "P";
    });
    dirty = true;
    count();
  });
  on("save", async () => {
    if (val("day") !== date || +val("sub") !== a.subject_id)
      throw Error("Open the selected register first.");
    const m = marks();
    await api(
      "attendance",
      { date, subject_id: a.subject_id, marks: m },
      "PUT",
    );
    dirty = JSON.stringify(m) !== JSON.stringify(marks());
    msg.textContent = dirty
      ? "Newer edits still need saving."
      : "Attendance saved.";
  });
}
async function lists(id) {
  const data = await api("lists");
  if (!cr) {
    main.innerHTML =
      "<h2>My lists</h2>" +
      table(
        ["List", "Due", "Result"],
        data.map((l) => [
          esc(l.title),
          esc(l.due),
          l.kind === "marks"
            ? esc(l.value || "Ungraded") + " / " + l.max_marks
            : l.done
              ? "Done"
              : "Pending",
        ]),
      );
    return;
  }
  main.innerHTML = `<h2>Quiz lists</h2><div class="bar"><select id="list">${options(data, id)}</select><button id="view">Open list</button></div><details class="screen"><summary>Create list</summary><div class="bar"><input id="title" placeholder="Quiz title"><select id="kind"><option value="tick">Checklist</option><option value="marks">Marks</option></select><label>Out of<input id="max" type="number" value="10"></label><label>Due date<input id="due" type="date"></label><button id="create">Create</button></div></details><section></section>`;
  on("create", async () => {
    if (!leave()) return;
    const x = await api("lists", {
      title: val("title"),
      kind: val("kind"),
      max_marks: val("max"),
      due: val("due"),
    });
    dirty = false;
    await lists(x.id);
  });
  on("view", () => {
    if (leave()) {
      dirty = false;
      return lists(val("list"));
    }
  });
  if (!data.length) return;
  const { list: l, rows } = await api("lists/" + val("list")),
    members = rows.filter((x) => x.member),
    m = l.kind === "marks";
  $("section").innerHTML =
    "<h3>" +
    esc(l.title) +
    '</h3><div class="bar">' +
    find +
    '<button class="primary" id="save">Save list</button></div>' +
    table(
      [
        "Roll number",
        "Student",
        m ? "Marks / " + l.max_marks : "Done",
        m ? "" : "Note",
      ],
      members.map((x) => [
        esc(x.roll),
        esc(x.name),
        m
          ? `<input id="v${x.id}" type="number" step="any" value="${esc(x.value)}">`
          : `<input id="d${x.id}" type="checkbox" ${x.done ? "checked" : ""}>`,
        m ? "" : `<input id="v${x.id}" value="${esc(x.value)}">`,
      ]),
    ) +
    buttons;
  search();
  $("tbody").oninput = () => (dirty = true);
  on("save", async () => {
    const items = Object.fromEntries(
      members.map((x) => [
        x.id,
        { done: !!$("#d" + x.id)?.checked, value: val("v" + x.id) },
      ]),
    );
    await api("lists/" + l.id + "/items", { items }, "PUT");
    dirty = false;
    msg.textContent = "List saved.";
  });
  exportsFor({ type: "list", list_id: l.id });
  $("section").insertAdjacentHTML(
    "beforeend",
    button("copyList", "Duplicate list") + button("deleteList", "Delete list"),
  );
  on("copyList", async () => {
    if (!leave()) return;
    const copy = await api("lists/" + l.id + "/duplicate", {});
    dirty = false;
    await lists(copy.id);
  });
  erase(
    "deleteList",
    "lists/" + l.id,
    "Delete this list and its results?",
    () => {
      dirty = false;
      return lists();
    },
  );
}
async function seating() {
  const { students } = await api("attendance");
  main.innerHTML = `<h2>Exam seating plan</h2><div class="bar"><label>Room<input id="name" placeholder="Room number"></label><label>Columns<input type="number" min="1" max="10" value="4" id="cols"></label><label>Pin roll (optional)<input id="roll" placeholder="e.g. 4001"></label><label>Seat number<input id="seat" type="number" value="1" min="1"></label><button id="arrange" class="primary">Arrange</button><button onclick="print()">Print / PDF</button></div><div id="plan"></div>`;
  function arrange() {
    const arr = [...students],
      c = +val("cols"),
      r = val("roll").trim().toLowerCase(),
      n = +val("seat");
    if (!Number.isInteger(c) || c < 1 || c > 10)
      throw Error("Choose 1–10 columns.");
    if (r) {
      const matches = arr.filter(
        (x) =>
          x.roll.toLowerCase() === r ||
          (/^\d+$/.test(r) && Number(x.roll.match(/\d+$/)?.[0]) === Number(r)),
      );
      if (
        matches.length !== 1 ||
        !Number.isInteger(n) ||
        n < 1 ||
        n > arr.length
      )
        throw Error("Choose one matching roll and an available seat.");
      arr.splice(n - 1, 0, ...arr.splice(arr.indexOf(matches[0]), 1));
    }
    $("#plan").innerHTML =
      `<h3>${esc(val("name"))} · ${arr.length} students</h3><div class="front">Front of room</div><div class="scroll"><div id="room" style="--width:${c * 122}px;grid-template-columns:repeat(${c},1fr)">${arr.map((x, i) => `<div class="seat ${r && i + 1 === n ? "pin" : ""}">Seat ${i + 1}<b>${esc(x.roll.match(/\d+$/)?.[0] || x.roll)}</b>${esc(x.name)}</div>`).join("")}</div></div>`;
  }
  on("arrange", arrange);
  arrange();
}
async function personal() {
  const d = await api("attendance/me");
  main.innerHTML =
    "<h2>" +
    esc(user.name) +
    "</h2>" +
    stats({
      Present: d.totals.p,
      Late: d.totals.l,
      Absent: d.totals.a,
      Attendance: d.pct == null ? "—" : d.pct + "%",
    }) +
    buttons +
    table(
      ["Date", "Subject", "Status"],
      d.records.map((x) => [
        esc(x.date),
        esc(x.subject),
        { A: "Absent", P: "Present", E: "Excused", L: "Late" }[x.status],
      ]),
    );
  exportsFor({ type: "student" });
}
function needed(p, l, a) {
  const t = p + l + a,
    delta = min * t - 100 * (p + l);
  return !t
    ? "No records"
    : delta <= 0
      ? "On target"
      : min === 100
        ? "Unreachable"
        : Math.ceil(delta / (100 - min)) + " more";
}
async function reports(plan = false) {
  const subjects = await api("subjects");
  main.innerHTML = `<h2>${plan ? "Attendance recovery" : "Attendance reports"}</h2><div class="bar"><label>Subject<select id="sub"><option value="">All subjects</option>${options(subjects)}</select></label><label>From<input id="from" type="date" value="${plan ? "2024-01-01" : today.slice(0, 8) + "01"}"></label><label>Through<input type="date" id="to" value="${today}"></label><button class="primary" id="show">Apply</button></div><section></section>`;
  async function show() {
    const o = { from: val("from"), to: val("to"), subject_id: val("sub") };
    if (!o.from || !o.to || o.from > o.to) throw Error("Check the date range.");
    const d = await api("reports?" + params(o));
    $("section").innerHTML =
      `<h3>${esc($("#sub").selectedOptions[0].text)} · ${o.from} to ${o.to}</h3>` +
      (plan
        ? `<p>Consecutive classes to attend to reach ${min}%. Late counts as attended. Excused classes are excluded.</p><button onclick="print()">Print / PDF</button>`
        : buttons) +
      table(
        [
          "Roll number",
          "Name",
          "Present",
          "Late",
          "Absent",
          "Rate",
          plan ? "Recovery" : "Excused",
        ],
        d.students.map((x) => {
          const t = x.total;
          return [
            esc(x.roll),
            esc(x.name),
            t.p,
            t.l,
            t.a,
            t.pct === null ? "—" : t.pct + "%",
            plan ? needed(t.p, t.l, t.a) : t.e,
          ];
        }),
      );
    if (!plan) exportsFor({ type: "attendance", ...o });
  }
  on("show", show);
  await show();
}
async function recovery() {
  if (cr) return reports(true);
  const d = await api("attendance/me");
  main.innerHTML =
    `<h2>Attendance recovery</h2><p>Classes to attend in a row to reach ${min}%.</p>` +
    table(
      ["Subject", "Current", "Classes needed"],
      d.by_subject.map((x) => [
        esc(x.name),
        x.pct === null ? "—" : x.pct + "%",
        needed(x.present, x.late, x.absent),
      ]),
    );
}
run(start);
