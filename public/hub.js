var Hub = (() => {
  let page = "Today",
    D,
    cr,
    install,
    brief,
    ctx,
    lastUser;
  const sections = {
    Today: "Status Room Emergency Notice Queue",
    Attendance: "",
    Study: "Course Groups Viva",
    Services:
      "Scholarship Checklist Fee Opportunity Holiday Transport Faculty Office Link",
    Funds: "Budget Expense Payment",
    Voice: "Suggestion Complaint",
    Assistant: "",
    Account: "",
    Manage: "Grant Standing",
    Archive: "",
  };
  const labels = {
    Status: "Lecture & teacher status",
    Room: "Room availability",
    Queue: "Presentation queue",
    Emergency: "Emergency broadcast",
    Notice: "Class notice",
    Grant: "Temporary access",
    Standing: "Enrollment status",
    Payment: "Contribution",
    Checklist: "Document to prepare",
    Course: "Course progress",
    Groups: "Presentation groups",
    Office: "Department office",
    Fee: "Fee reminder",
    Link: "University link",
    Opportunity: "Internship or certification",
    Viva: "Viva schedule",
  };
  const get = (p) => api("GET", "/" + p),
    post = (p, b) => api("POST", "/" + p, b);
  const btn = (a, t, id = "", primary = false) =>
    `<button type="button" class="btn ${primary ? "" : "ghost"} sm" data-hub="${a}" data-hid="${esc(id)}">${esc(t)}</button>`;
  const jump = (p, t) =>
    `<button class="btn ghost sm" data-act="tab" data-t="${p}">${esc(t)}</button>`;
  const card = (title, body) =>
    `<section class="card"><h3>${esc(title)}</h3>${body}</section>`;
  const field = (id, label, type = "text", v = "") =>
    `<label class="lbl">${esc(label)}<input class="field" type="${type}" id="mh${id}" value="${esc(v)}"></label>`;
  const select = (id, label, opts) =>
    `<label class="lbl">${label}<select class="field" id="mh${id}">${opts.map((o) => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join("")}</select></label>`;
  const area = (id, label, v = "") =>
    `<label class="lbl">${label}<textarea class="field" rows="4" id="mh${id}">${esc(v)}</textarea></label>`;
  const v = (id) => val("mh" + id),
    name = (id) => {
      const u = D.users?.find((x) => x.id === id);
      return u ? u.roll + " " + u.name : "Student";
    };
  const date = (x) =>
    new Date(x).toLocaleString("en-PK", {
      timeZone: "Asia/Karachi",
      dateStyle: "medium",
      timeStyle: "short",
    });
  const cash = (x) => "Rs " + x.toLocaleString("en-PK");
  const stamp = (id) =>
    v(id) ? new Date(v(id) + ":00+05:00").toISOString() : null;
  const options = () =>
    sections[page]
      .split(" ")
      .filter(
        (k) =>
          k &&
          (cr ||
            ["Suggestion", "Complaint", "Payment"].includes(k) ||
            D.grant.includes(k)),
      );
  const active = () => D.rows.filter((x) => !x.removed);
  async function photo(el) {
    const f = el?.files?.[0];
    if (!f) return "";
    if (!f.type.startsWith("image/") || f.size > 16000000)
      throw Error("Choose a photo under 16 MB");
    const img = await createImageBitmap(f),
      c = document.createElement("canvas");
    for (let n = 1600; n >= 400; n -= 200) {
      const scale = Math.min(1, n / Math.max(img.width, img.height));
      c.width = img.width * scale;
      c.height = img.height * scale;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL("image/jpeg", 0.78);
      if (out.length < 285000) return out;
    }
    throw Error("Choose a smaller image");
  }
  async function pdfText(f) {
    if (f.size > 16000000) throw Error("Choose a PDF below 16 MB");
    const lib = await import("/pdf/pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";
    const doc = await lib.getDocument({
      data: await f.arrayBuffer(),
      isEvalSupported: false,
    }).promise;
    let text = "";
    try {
      for (let i = 1; i <= doc.numPages && text.length < 12000; i++) {
        const page = await doc.getPage(i);
        text +=
          (await page.getTextContent()).items.map((x) => x.str).join(" ") +
          "\n";
      }
    } finally {
      await doc.destroy();
    }
    if (!text.trim())
      throw Error("No readable text. Upload a page image instead.");
    return text.slice(0, 12000);
  }
  async function login() {
    const b = { username: val("un"), password: $("pw").value };
    try {
      return await post("login", b);
    } catch (e) {
      if (!e.data?.otp) throw e;
      b.otp = prompt("Six-digit authenticator code");
      return post("login", b);
    }
  }
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    install = e;
  });
  function compose() {
    const k = v("Kind");
    $("mhFields").innerHTML =
      (["Grant", "Payment", "Standing"].includes(k) && cr
        ? select(
            "Member",
            "Student",
            D.users.map((u) => [u.id, name(u.id)]),
          )
        : "") +
      (k === "Grant"
        ? select(
            "Title",
            "Permission",
            ["Status", "Room", "Notice", "Queue", "Viva"].map((t) => [
              t,
              labels[t],
            ]),
          )
        : k === "Standing"
          ? select(
              "Title",
              "Enrollment",
              ["Active", "Frozen", "Transferred", "Withdrawn"].map((t) => [
                t,
                t,
              ]),
            )
          : field(
              "Title",
              {
                Payment: "Fund name (match the budget)",
                Expense: "Fund name",
                Budget: "Fund name",
                Course: "Subject",
                Room: "Room number",
                Status: "Subject",
                Queue: "Now presenting",
                Checklist: "Document",
                Groups: "Presentation topic",
              }[k] || "Title",
            )) +
      (k === "Status"
        ? select(
            "State",
            "Teacher / class",
            [
              "Arrived",
              "Delayed",
              "Ongoing",
              "Cancelled",
              "Rescheduled",
              "Finished",
            ].map((t) => [t, t]),
          )
        : "") +
      (k === "Room"
        ? select("State", "Availability", [
            ["Available", "Available"],
            ["Occupied", "Occupied"],
          ])
        : "") +
      (k === "Groups"
        ? field("Size", "Students per group", "number", 5) +
          btn("shuffle", "Generate random groups")
        : "") +
      (k === "Course"
        ? field("Credits", "Credit hours", "number", 3) +
          field("Coverage", "Coverage (%)", "number", 0)
        : "") +
      (["Payment", "Expense", "Budget"].includes(k)
        ? field("Amount", "Whole rupees", "number")
        : "") +
      (["Expense", "Payment"].includes(k)
        ? field("Receipt", "Receipt image (private)", "file")
        : "") +
      (k === "Notice"
        ? field(
            "Publish",
            "Schedule in Pakistan time (blank for now)",
            "datetime-local",
          )
        : "") +
      ([
        "Grant",
        "Viva",
        "Fee",
        "Scholarship",
        "Opportunity",
        "Holiday",
        "Status",
        "Room",
        "Queue",
      ].includes(k)
        ? field(
            "Until",
            k === "Grant"
              ? "Access ends (PKT)"
              : k === "Viva" || k === "Holiday"
                ? "Starts (PKT)"
                : "Deadline or expiry (PKT)",
            "datetime-local",
          )
        : "") +
      area(
        "Body",
        {
          Queue: "Up next, in order",
          Link: "Paste one HTTPS link",
          Faculty: "Office, hours and contact",
          Scholarship: "Requirements and verification details",
          Complaint: "Private to CR. Avoid identifying details.",
          Status: "Room, time and details",
          Expense: "Public expense description",
        }[k] || "Details",
      ) +
      btn("save", "Save " + (labels[k] || k), "", true);
  }
  function list() {
    return D.rows
      .filter((x) =>
        page === "Archive"
          ? x.removed
          : !x.removed && sections[page].split(" ").includes(x.kind),
      )
      .map((x) => {
        const k = x.kind,
          read = ["Checklist", "Notice", "Emergency", "Suggestion"].includes(k),
          future = Date.parse(x.publish) > Date.now();
        const expired = x.until_at && Date.parse(x.until_at) < Date.now();
        return `<article class="card"><div class="meta">${esc(labels[k] || k)} · ${future ? "Scheduled " : " "}${date(x.publish)}</div><h3>${esc(x.title)}${x.amount ? " · " + cash(x.amount) : ""}</h3>
   ${x.member ? esc(name(x.member)) : ""} ${k === "Payment" ? (x.approved ? "Confirmed" : "Pending") : ""}
   <p>${k === "Link" && /^https:\/\/[^\s]+$/.test(x.body) ? `<a rel="noopener" target="_blank" href="${esc(x.body)}">${esc(x.body)}</a>` : esc(x.body)}</p>
   ${x.until_at ? `<b>${expired ? "Past · " : ""}${date(x.until_at)} PKT</b>` : ""}
   <div class="fl">${
     x.removed
       ? btn("restore", "Restore", x.id)
       : (read && !future && !cr
           ? x.seen
             ? "✓ Saved"
             : btn(
                 "read",
                 k === "Suggestion"
                   ? "Vote"
                   : k === "Checklist"
                     ? "Prepared"
                     : "Acknowledge",
                 x.id,
               )
           : "") +
         (read && (cr || k === "Suggestion")
           ? " " + x.votes + " responses "
           : "") +
         (cr && x.attached ? btn("proof", "Receipt", x.id) : "") +
         (cr && k === "Payment" && !x.approved
           ? btn("approve", "Confirm payment", x.id)
           : "") +
         (["Notice", "Emergency", "Status", "Queue"].includes(k) && cr
           ? btn("share", "WhatsApp", x.id)
           : "") +
         (cr ? btn("remove", "Archive", x.id) : "")
   }</div>
   ${
     cr && read
       ? `<details><summary>Waiting for</summary>${esc(
           D.users
             .filter(
               (u) => !D.reads.some((r) => r.item === x.id && r.uid === u.id),
             )
             .map((u) => name(u.id))
             .join(", ") || "Everyone responded",
         )}</details>`
       : ""
   }</article>`;
      })
      .join("");
  }
  function attendance() {
    const groups = {};
    for (const m of D.marks)
      if (m.status !== "E")
        (groups[m.user_id + "-" + m.subject_id] ??= []).push(m);
    const rows = Object.values(groups)
      .map((g) => {
        const m = g[0],
          n = g.length,
          p = g.filter((z) => z.status !== "A").length,
          t = MIN(),
          pct = (100 * p) / n,
          miss = (100 * p) / (n + 1);
        const absent = g.findIndex((x) => x.status !== "A"),
          run = absent < 0 ? n : absent;
        return {
          risk: pct < t || run >= 2,
          text:
            (cr ? name(m.user_id) + " · " : "") +
            m.subject +
            " · " +
            pct.toFixed(1) +
            "% · " +
            p +
            "/" +
            n +
            " attended\nAfter one absence " +
            miss.toFixed(1) +
            "% · " +
            (pct < t
              ? t === 100
                ? "Cannot reach 100%"
                : Math.ceil((t * n - 100 * p) / (100 - t)) +
                  " consecutive classes needed"
              : Math.floor((100 * p) / t - n) + " safe absences") +
            (run >= 2 ? " · " + run + " consecutive absences" : ""),
        };
      })
      .sort((a, b) => Number(b.risk) - Number(a.risk));
    const marks = D.marks.filter((x) => x.date === D.today);
    return (
      card(
        "Today’s register",
        marks
          .map(
            (m) =>
              `<p>${esc((cr ? name(m.user_id) + " · " : "") + m.subject)} · ${m.status} ${m.verified ? "✓ Verified" : ""}</p>`,
          )
          .join("") || "No marks yet",
      ) +
      (!cr && marks.length
        ? btn("check", "Confirm today’s marks", "", true)
        : "") +
      jump("Plus", "Corrections & evidence") +
      jump("Attendance", "Full register") +
      card(
        "Attendance outlook · " + MIN() + "%",
        rows
          .map((r) => `<p>${r.risk ? "⚠ " : ""}${esc(r.text)}</p>`)
          .join("") || "No lectures recorded",
      ) +
      (cr
        ? card(
            "Freeze & rollback",
            field(
              "Freeze",
              "Lock through this day (clear to unlock)",
              "date",
              D.lock,
            ) +
              btn("freeze", "Apply lock") +
              D.history
                .map(
                  (h) =>
                    `<p>${esc(name(h.uid) + " · " + h.name + " · " + h.day)}<br>${h.before_mark || "–"} → ${h.after_mark || "–"} ${btn("undo", "Undo", h.id)}</p>`,
                )
                .join(""),
          )
        : "")
    );
  }
  function funds() {
    return card(
      "Class balance · " + cash(D.balance),
      "<p>Confirmed contributions less expenses</p>" +
        active()
          .filter((x) => x.kind === "Budget")
          .map((b) => {
            const related = active().filter((x) => x.title === b.title),
              paid = related.filter((x) => x.kind === "Payment" && x.approved),
              share = Math.ceil(b.amount / Math.max(1, D.count));
            return `<p><b>${esc(b.title)}</b> · ${cash(share)} each</p>${
              cr
                ? D.users
                    .map((u) => {
                      const total = paid
                        .filter((x) => x.member === u.id)
                        .reduce((a, x) => a + x.amount, 0);
                      return (
                        esc(name(u.id)) +
                        " · " +
                        cash(total) +
                        (total >= share
                          ? " ✓"
                          : " · due " + cash(share - total))
                      );
                    })
                    .join("<br>")
                : ""
            }`;
          })
          .join("") +
        btn("print", "Save statement as PDF"),
    );
  }
  function study() {
    return (
      card(
        "Grade simulator",
        area(
          "Grades",
          "One course per line · credit hours, grade points (0–4)",
          "3, 3.5\n2, 4",
        ) +
          field("Prior", "Previous credits", "number", 0) +
          field("Cg", "Previous CGPA", "number", 0) +
          btn("gpa", "Calculate") +
          '<p id="mhGrade"></p>',
      ) +
      card(
        "Final exam target",
        field("Earn", "Points already earned", "number", 40) +
          field("Target", "Desired total", "number", 75) +
          field("Max", "Final exam maximum", "number", 50) +
          btn("target", "Calculate") +
          '<p id="mhResult"></p>',
      ) +
      jump("Exams", "Internal, midterm & final marks") +
      jump("Resources", "Past papers & resources")
    );
  }

  function assistant() {
    return (
      card(
        "Write a class notice",
        area("Note", "Message") +
          btn("draft", "English") +
          btn("urdu", "Urdu") +
          btn("send", "Share on WhatsApp") +
          '<p id="mhDraft"></p>',
      ) +
      card(
        "AI assistant",
        D.ai
          ? select(
              "Task",
              "Task",
              [
                "Ask my portal",
                "Study plan",
                "Attendance insights",
                "Daily briefing",
                "Weekly report",
                "Formal English notice",
                "Formal Urdu notice",
                "Notes and MCQs from text or photo",
                ...(cr ? ["Timetable", "Exams"] : []),
              ].map((t) => [t, t]),
            ) +
              area("Ask", "Instructions or study material") +
              field(
                "Scan",
                "Optional image or PDF (first 12,000 characters)",
                "file",
              ) +
              '<p class="meta">Sends your question, image and, for portal tasks, the daily summary and attendance totals to OpenAI. Review the answer before using it.</p>' +
              btn("ask", "Generate", "", true) +
              '<div id="mhAnswer"></div>'
          : "Ask the administrator to configure OPENAI_API_KEY to enable AI and schedule scanning.",
      )
    );
  }
  function dashboard() {
    return (
      card(
        "Daily briefing",
        `<p>${esc(brief)}</p>` +
          btn("cache", "Save timetable offline") +
          jump("Timetable", "Full timetable") +
          jump("Plus", "Polls & planner") +
          (cr
            ? '<a class="btn ghost sm" href="/api/reports/export?type=attendance&format=pdf&from=' +
              D.today +
              "&to=" +
              D.today +
              '">Daily PDF</a>'
            : ""),
      ) +
      card(
        "Deadlines",
        ctx.pending
          .map(
            (x) =>
              `<p>${esc(x.title)} · ${x.due ? esc(x.due) + " · " + Math.ceil((Date.parse(x.due + "T23:59:59+05:00") - Date.now()) / 86400000) + " days left" : "No date"}</p>`,
          )
          .join("") || "No pending assignments",
      ) +
      card(
        "Install on your phone",
        install
          ? btn("install", "Install app", "", true)
          : "Android · Chrome menu → Install app or Add to Home screen. iPhone · Safari → Share → Add to Home Screen.",
      )
    );
  }
  function manage() {
    const latest = D.users.map((u) => [
      name(u.id),
      active().find((x) => x.kind === "Standing" && x.member === u.id)?.title ||
        "Active",
    ]);
    return (
      card(
        "Enrollment · " +
          latest.filter((x) => x[1] === "Active").length +
          " active",
        latest.map((u) => esc(u.join(" · "))).join("<br>"),
      ) +
      card(
        "Recent activity",
        D.log
          .map(
            (x) =>
              `<p>${esc(x.name + " · " + x.event)}<br>${date(x.stamp)}</p>`,
          )
          .join(""),
      )
    );
  }
  async function view() {
    if (lastUser !== me.id) {
      lastUser = me.id;
      page = "Today";
    }
    cr = me.role === "cr";
    const [data, tt, assign] = await Promise.all([
      get("hub"),
      cfg.features?.timetable === false && !cr ? [] : get("timetable"),
      get("assignments"),
    ]);
    D = data;
    const now = new Date(Date.now() + 18000000).toISOString().slice(11, 16),
      day = new Date(D.today).getUTCDay() || 7,
      classes = tt.filter((x) => x.day === day),
      next = classes.find((x) => x.finish > now),
      pending = assign.items.filter((x) =>
        cr ? x.done_count < assign.total_students : !x.done,
      );
    const marks = D.marks.filter((x) => x.date === D.today);
    const lines = classes.map(
      (x, i) =>
        x.start +
        "–" +
        x.finish +
        "  " +
        x.title +
        " · " +
        (x.room || "Room TBA") +
        (classes.slice(0, i).some((y) => y.finish > x.start)
          ? " ⚠ Overlap"
          : ""),
    );
    brief =
      (lines.join("\n") || "No lectures scheduled today.") +
      "\n" +
      pending.length +
      " pending assignments · " +
      marks.length +
      " marks today\n" +
      ["P", "L", "A", "E"]
        .map(
          (s, i) =>
            ["Present", "Late", "Absent", "Leave"][i] +
            " " +
            marks.filter((m) => m.status === s).length,
        )
        .join(" · ");
    ctx = { tt, pending };
    const links = Object.keys(sections).filter(
      (x) => cr || !["Manage", "Archive"].includes(x),
    );
    const board =
      {
        Today: dashboard,
        Attendance: attendance,
        Study: study,
        Funds: funds,
        Assistant: assistant,
        Manage: manage,
        Account: () =>
          card(
            "Sign-in history",
            field("Password", "Current password", "password") +
              btn("key", "Generate one-use recovery key") +
              btn("logout", "Sign out all devices") +
              btn("clear", "Clear offline timetable") +
              D.devices
                .map((x) => `<p>${date(x.stamp)}<br>${esc(x.event)}</p>`)
                .join(""),
          ) + jump("Account", "Profile & settings"),
        Voice: () =>
          "<p>Suggestions are public to your class. Complaints are visible only to the CR. Activity times may identify you.</p>",
      }[page]?.() || "";
    return `<div id="mobileHub">
  <header><small>BS IT 5M &nbsp; / &nbsp; ${esc(D.today)} · PKT</small>
  <h2>${esc(next ? next.title : "Your class hub")}</h2>
  <div>${esc(next ? next.start + " – " + next.finish + "  ·  " + (next.room || "Room TBA") : "No more lectures scheduled today")}</div>
  <div class="mstats"><span><b>${classes.length}</b> Lectures</span><span><b>${pending.length}</b> Pending</span><span><b>${D.count}</b> Students</span></div></header>
  <div class="mnav">${links.map((x) => btn("go", x, x, page === x)).join("")}</div>
  <div class="row"><h2>${page}</h2>${btn("refresh", "Refresh")}</div>
  ${
    options().length
      ? `<details class="card" id="mhCompose"><summary>＋ ${cr ? "Add an update" : "New entry"}</summary>${select(
          "Kind",
          "Category",
          options().map((k) => [k, labels[k] || k]),
        )}<div id="mhFields"></div></details>`
      : ""
  }
  <div id="mhFeed">${list()}</div><div id="mhBoard">${board}</div>
  </div>`;
  }
  document.addEventListener(
    "toggle",
    (e) => {
      if (
        e.target.id === "mhCompose" &&
        e.target.open &&
        !$("mhFields").innerHTML
      )
        compose();
    },
    true,
  );
  document.addEventListener("change", (e) => {
    if (e.target.id === "mhKind") compose();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-hub]");
    if (!b) return;
    const a = b.dataset.hub,
      id = b.dataset.hid,
      x = D?.rows.find((r) => r.id === +id);
    act(async () => {
      if (a === "recover") {
        const username = val("un"),
          password = $("pw").value;
        if (!username || password.length < 10)
          return toast(
            "Enter your username and new password first (10+ characters)",
          );
        const key = prompt(
          "Enter the one-use key to set the password you just typed",
        );
        if (!key) return;
        await post("recover", { username, password, key });
        return toast("Password reset. Log in now.");
      }
      if (a === "key") {
        const r = await post("hub/key", { password: v("Password") });
        $("mhPassword").value = "";
        prompt(
          "Store privately. This replaces any previous recovery key.",
          r.key,
        );
        return;
      }
      if (a === "go") {
        page = id;
        window.scrollTo(0, 0);
      }
      if (a === "install") return install.prompt();
      if (a === "print") return window.print();
      if (a === "cache") {
        localStorage.setItem(
          "5m-offline",
          JSON.stringify({
            saved: date(Date.now()),
            items: ctx.tt.map((t) => [
              t.day,
              t.start,
              t.finish,
              t.title,
              t.room,
            ]),
          }),
        );
        return toast("Saved on this device until cleared");
      }
      if (a === "clear") {
        localStorage.removeItem("5m-offline");
        return toast("Cleared");
      }
      if (a === "shuffle") {
        const size = +v("Size"),
          u = D.users.map((x) => name(x.id));
        if (!Number.isInteger(size) || size < 1 || size > 5)
          return toast("Choose 1–5 members");
        for (let i = u.length - 1; i > 0; i--) {
          let j = Math.floor(Math.random() * (i + 1));
          [u[i], u[j]] = [u[j], u[i]];
        }
        const groups = [];
        while (u.length)
          groups.push(
            "Group " +
              (groups.length + 1) +
              " · " +
              u.splice(0, size).join(", "),
          );
        $("mhBody").value = groups.join("\n");
        return;
      }
      if (a === "save") {
        const kind = v("Kind"),
          body = [
            v("State"),
            kind === "Course"
              ? v("Credits") + " credits · " + v("Coverage") + "% covered"
              : "",
            v("Body"),
          ]
            .filter(Boolean)
            .join("\n");
        await post("hub", {
          kind,
          title: v("Title"),
          body,
          member: v("Member"),
          amount: v("Amount"),
          until: stamp("Until"),
          publish: stamp("Publish"),
          proof: await photo($("mhReceipt")),
        });
      }
      if (a === "read" || a === "check") await post("hub/" + a, { id });
      if (["remove", "restore", "approve", "undo", "freeze"].includes(a)) {
        if (!confirm("Confirm " + a + "?")) return;
        await post("hub/manage", { action: a, id, date: v("Freeze") });
      }
      if (a === "proof") {
        const r = await get("hub/proof/" + id);
        const i = document.createElement("img");
        i.src = r.proof;
        i.style.maxWidth = "100%";
        b.replaceWith(i);
        return;
      }
      if (a === "logout") {
        if (confirm("Sign out on every device?")) {
          await post("hub/logout", {});
          location.reload();
        }
        return;
      }
      if (a === "gpa") {
        const pairs = v("Grades")
            .split("\n")
            .map((r) => r.split(",").map(Number)),
          p = +v("Prior"),
          g = +v("Cg");
        if (
          !(p >= 0 && g >= 0 && g <= 4) ||
          pairs.some(([w, z]) => !(w > 0 && z >= 0 && z <= 4))
        )
          return toast("Check your grade points and credits");
        const n = pairs.reduce((s, r) => s + r[0], 0),
          sum = pairs.reduce((s, r) => s + r[0] * r[1], 0);
        $("mhGrade").textContent =
          "GPA " +
          (sum / n).toFixed(2) +
          " · CGPA " +
          ((sum + p * g) / (n + p)).toFixed(2);
        return;
      }
      if (a === "target") {
        const n = Math.max(0, +v("Target") - v("Earn"));
        $("mhResult").textContent =
          n > +v("Max")
            ? "Above the available marks"
            : n + " / " + v("Max") + " needed";
        return;
      }
      if (a === "draft" || a === "urdu") {
        $("mhDraft").textContent =
          a === "urdu"
            ? "محترم طلبہ،\n" + v("Note") + "\nشکریہ، کلاس نمائندہ"
            : "Dear classmates,\n" +
              v("Note") +
              "\nRegards,\nClass Representative · BS IT 5M";
        return;
      }
      if (a === "share" || a === "send") {
        window.open(
          "https://wa.me/?text=" +
            encodeURIComponent(
              x
                ? x.title + "\n" + x.body
                : $("mhDraft").textContent || v("Note"),
            ),
          "_blank",
          "noopener",
        );
        return;
      }
      if (a === "ask") {
        const task = v("Task"),
          portal = /portal|plan|insights|briefing|report/i.test(task);
        const input =
          v("Ask") +
          (portal
            ? "\n" +
              brief +
              "\n" +
              JSON.stringify(ctx.pending.map((x) => [x.title, x.due])) +
              "\n" +
              JSON.stringify(
                D.marks
                  .filter((x) => x.date >= shiftDay(D.today, -6))
                  .map((x) => [x.date, x.subject, x.status]),
              )
            : "");
        const f = $("mhScan").files[0],
          pdf = f?.type === "application/pdf";
        const { answer } = await post("hub/ai", {
          task,
          input: pdf ? input + "\n" + (await pdfText(f)) : input,
          image: pdf ? "" : await photo($("mhScan")),
        });
        $("mhAnswer").innerHTML = ["Exams", "Timetable"].includes(task)
          ? area(
              "Import",
              "Review and edit JSON before publishing",
              answer.replace(/```json|```/gi, ""),
            ) + btn("import", "Confirm import", task)
          : "<p>" + esc(answer) + "</p>";
        return;
      }
      if (a === "import") {
        const arr = JSON.parse(v("Import"));
        if (!Array.isArray(arr) || !confirm("Publish " + arr.length + " rows?"))
          return;
        while (arr.length) {
          await post(id.toLowerCase(), arr[0]);
          arr.shift();
          $("mhImport").value = JSON.stringify(arr);
        }
        toast("Published");
        return;
      }
      await render(false);
    }, b);
  });
  setInterval(async () => {
    if (
      !me ||
      document.hidden ||
      tab !== "Hub" ||
      !["Today", "Attendance", "Services", "Study", "Voice", "Funds"].includes(
        page,
      ) ||
      !$("mhFeed") ||
      $("mhCompose")?.open ||
      document.activeElement?.matches("input,textarea,select")
    )
      return;
    const owner = me.id,
      section = page;
    try {
      const d = await get("hub");
      if (
        tab === "Hub" &&
        me?.id === owner &&
        page === section &&
        $("mhFeed") &&
        !$("mhCompose")?.open
      ) {
        D = d;
        if (section === "Funds") $("mhBoard").innerHTML = funds();
        if (
          section === "Attendance" &&
          (!$("mhFreeze") || v("Freeze") === D.lock)
        )
          $("mhBoard").innerHTML = attendance();
        const h = list();
        if ($("mhFeed").innerHTML !== h) $("mhFeed").innerHTML = h;
      }
    } catch (e) {
      if (e.status === 401 || e.status === 503) fail(e);
    }
  }, 15000);
  return { view, login, photo };
})();
