// Class management. Permissions are checked again by each route.
function field(label, name, type = "text", value = "", required = true) {
  return `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${required ? "required" : ""}></label>`;
}
const choice = (label, key, html) =>
  `<label>${esc(label)}<select name="${key}">${html}</select></label>`;
const button = (id, text) =>
  `<button type="button" id="${id}">${esc(text)}</button>`;
function formBox(title, html, save, open = false) {
  return `<details class="screen" ${open ? "open" : ""}><summary>${title}</summary><form class="editor" id="editor">${html}<button class="primary">${save}</button></form></details>`;
}
function submitEditor(fn) {
  on(
    "editor",
    async (e) => {
      const f = e.target,
        b = f.querySelector("button.primary");
      b.disabled = true;
      try {
        await fn(Object.fromEntries(new FormData(f)));
      } finally {
        b.disabled = false;
      }
    },
    "onsubmit",
  );
}
function erase(id, path, message, refresh) {
  on(id, async () => {
    if (confirm(message)) {
      await api(path, {}, "DELETE");
      await refresh();
    }
  });
}
async function studentsPage(edit) {
  const { items } = await api("students");
  main.innerHTML =
    "<h2>Students · " +
    items.length +
    "</h2>" +
    formBox(
      edit ? "Edit student" : "Add student",
      field("Full name", "name", "text", edit?.name) +
        field("Roll number", "roll", "text", edit?.roll) +
        (edit
          ? button("cancel", "Cancel")
          : field("Username", "username") +
            field("Initial password", "password", "password")),
      "Save student",
      !!edit,
    ) +
    '<details class="screen"><summary>Import students from Excel</summary><p>Paste four columns without a header. Use roll number, full name, username and temporary password, separated by tabs. Existing rolls are skipped.</p><textarea id="paste" rows="5" placeholder="Paste Excel rows here"></textarea>' +
    button("bulk", "Import rows") +
    '<p id="outcome"></p></details>' +
    '<div class="bar">' +
    find +
    button("roster", "Print roster") +
    "</div>" +
    table(
      ["Roll number", "Name", "Username", "Attendance", "Actions"],
      items.map((x) => [
        esc(x.roll),
        esc(x.name),
        esc(x.username),
        x.pct == null ? "—" : x.pct + "%",
        button("e" + x.id, "Edit") +
          button("p" + x.id, "Reset password") +
          button("r" + x.id, "Report") +
          button("d" + x.id, "Delete"),
      ]),
    );
  search();
  on("roster", () => print());
  if (edit) on("cancel", () => studentsPage());
  submitEditor(async (data) => {
    await api(
      edit ? "students/" + edit.id : "students",
      data,
      edit ? "PUT" : "POST",
    );
    await studentsPage();
  });
  on("bulk", async () => {
    const lines = val("paste")
      .trim()
      .split(/\r?\n/)
      .map((l) => l.split("\t").map((s) => s.trim()));
    if (
      lines.some((r) => r.length !== 4 || r.some((c) => !c) || r[3].length < 6)
    )
      throw Error("Use four columns and passwords of at least 6 characters.");
    const errors = [];
    $("#bulk").disabled = true;
    for (const [i, [roll, name, username, password]] of lines.entries()) {
      try {
        await api("students", { roll, name, username, password });
      } catch (e) {
        errors.push("Row " + (i + 1) + " · " + e.message);
      }
      $("#outcome").textContent = i + 1 + " / " + lines.length;
    }
    await studentsPage();
    msg.textContent =
      lines.length - errors.length + " students added.\n" + errors.join("\n");
  });
  for (const x of items) {
    on("e" + x.id, () => studentsPage(x));
    on("r" + x.id, async () => {
      const r = await api(
        "reports/export?type=student&student_id=" + x.id + "&format=pdf",
      );
      saveBlob(await r.blob(), "Student-" + x.id + ".pdf");
    });
    on("p" + x.id, () => {
      main.innerHTML =
        "<h2>Reset password · " +
        esc(x.name) +
        "</h2>" +
        formBox(
          "New credentials",
          field("New password", "password", "password") +
            button("cancel", "Cancel"),
          "Reset password",
          true,
        );
      on("cancel", () => studentsPage());
      submitEditor(async (d) => {
        await api("students/" + x.id + "/password", d);
        await studentsPage();
        msg.textContent = "Password updated.";
      });
    });
    erase(
      "d" + x.id,
      "students/" + x.id,
      "Permanently delete " +
        x.name +
        " (" +
        x.roll +
        ") and all linked attendance, marks and uploads?",
      () => studentsPage(),
    );
  }
}
async function subjectsPage(edit) {
  const subs = await api("subjects");
  main.innerHTML =
    "<h2>Subjects</h2>" +
    formBox(
      edit ? "Rename subject" : "Add subject",
      field("Subject name", "name", "text", edit?.name) +
        (edit ? button("cancel", "Cancel") : ""),
      "Save subject",
      true,
    ) +
    table(
      ["Subject", "Actions"],
      subs.map((x) => [
        esc(x.name),
        button("edit" + x.id, "Rename") + button("delete" + x.id, "Delete"),
      ]),
    );
  if (edit) on("cancel", () => subjectsPage());
  submitEditor(async (d) => {
    await api(
      edit ? "subjects/" + edit.id : "subjects",
      d,
      edit ? "PUT" : "POST",
    );
    await subjectsPage();
  });
  for (const x of subs) {
    on("edit" + x.id, () => subjectsPage(x));
    erase(
      "delete" + x.id,
      "subjects/" + x.id,
      "Delete " + x.name + " and all its attendance history?",
      () => subjectsPage(),
    );
  }
}
async function historyPage() {
  const data = await api("attendance/sessions");
  main.innerHTML =
    "<h2>Recent registers</h2>" +
    table(
      ["Date", "Subject", "Present", "Late", "Absent", "Actions"],
      data.map((x, i) => [
        esc(x.date),
        esc(x.subject),
        x.present,
        x.late,
        x.absent,
        button("open" + i, "Edit") + button("remove" + i, "Delete"),
      ]),
    );
  data.forEach((x, i) => {
    on("open" + i, () => attendance(x.date, x.subject_id));
    erase(
      "remove" + i,
      "attendance?" + params({ date: x.date, subject_id: x.subject_id }),
      "Remove all marks for " + x.subject + " on " + x.date + "?",
      historyPage,
    );
  });
}
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 120000);
}
async function assignmentsPage(edit) {
  const [{ items }, uploads] = await Promise.all([
    api("assignments"),
    api("submissions"),
  ]);
  const data = uploads.data;
  main.innerHTML =
    "<h2>Assignments</h2>" +
    (cr
      ? formBox(
          edit ? "Edit assignment" : "Add assignment",
          field("Title", "title", "text", edit?.title) +
            field("Subject", "subject", "text", edit?.subject, false) +
            field("Deadline (Pakistan time)", "due", "date", edit?.due, false) +
            (edit ? button("cancel", "Cancel") : ""),
          "Save assignment",
          !!edit,
        ) + button("zipall", "All submissions · ZIP + list")
      : "<p>Upload up to 10 files, 100 MB total per assignment. Uploading again replaces the previous submission after completion.</p>") +
    table(
      ["Assignment", "Due", "Submissions", "Actions"],
      items.map((t) => {
        const found = data.filter((x) => x.aid === t.id);
        return [
          esc(t.subject) + "<strong>" + esc(t.title) + "</strong>",
          esc(t.due || "Open"),
          cr
            ? found.length + " / " + uploads.users.length
            : found.length
              ? found[0].files.map((f) => esc(f.name)).join("<br>")
              : t.done
                ? "Marked done"
                : "Pending",
          cr
            ? button("zip" + t.id, "ZIP + list") +
              button("edit" + t.id, "Edit") +
              button("del" + t.id, "Delete")
            : t.due && t.due < uploads.today
              ? "Closed"
              : `<input type="file" multiple id="files${t.id}">` +
                button("upload" + t.id, found.length ? "Replace" : "Upload") +
                `<p id="status${t.id}"></p>`,
        ];
      }),
    );
  if (cr) {
    on("zipall", () => videoPage());
    if (edit) on("cancel", () => assignmentsPage());
    submitEditor(async (d) => {
      await api(
        edit ? "assignments/" + edit.id : "assignments",
        d,
        edit ? "PUT" : "POST",
      );
      await assignmentsPage();
    });
  }
  for (const t of items) {
    if (cr) {
      on("zip" + t.id, () => videoPage(t.id));
      on("edit" + t.id, () => assignmentsPage(t));
      erase(
        "del" + t.id,
        "assignments/" + t.id,
        "Permanently delete " +
          t.title +
          " and all its uploaded files? Save and check the ZIP first.",
        () => assignmentsPage(),
      );
    } else if ($("#upload" + t.id))
      on("upload" + t.id, async () => {
        const files = [...$("#files" + t.id).files],
          b = $("#upload" + t.id),
          s = $("#status" + t.id);
        if (!files.length) throw Error("Choose files first.");
        if (
          data.some((x) => x.aid === t.id) &&
          !confirm("Replace your previous files for this assignment?")
        )
          return;
        b.disabled = true;
        dirty = true;
        try {
          const batch = await api("submissions/start/" + t.id, {
            files: files.map(({ name, size }) => ({ name, size })),
          });
          for (const [i, f] of files.entries())
            for (let j = 0; j * batch.chunk < f.size; j++) {
              s.textContent =
                "Uploading " +
                (i + 1) +
                " / " +
                files.length +
                " · " +
                Math.floor((j * batch.chunk * 100) / f.size) +
                "%";
              const response = await fetch(
                "/api/submissions/" + batch.id + "/" + i + "/" + j,
                {
                  method: "PUT",
                  headers: {
                    "Content-Type": "application/octet-stream",
                    "X-Requested-With": "portal",
                  },
                  body: f.slice(j * batch.chunk, (j + 1) * batch.chunk),
                },
              );
              if (!response.ok)
                throw Error("Upload interrupted. Please retry.");
            }
          await api("submissions/" + batch.id + "/finish", {});
          await assignmentsPage();
          msg.textContent = "Submission received.";
        } catch (e) {
          s.textContent = "Upload incomplete.";
          throw e;
        } finally {
          dirty = false;
          b.disabled = false;
        }
      });
  }
}

async function classPage(page = "announcements") {
  const labels = {
    announcements: "Notices",
    timetable: "Timetable",
    resources: "Resources",
    exams: "Exams",
    leaves: "Leave requests",
    password: "Password",
  };
  const bar =
    '<div class="bar">' +
    Object.entries(labels)
      .map(
        ([id, title]) =>
          `<button id="go${id}" class="${id === page ? "active" : ""}">${title}</button>`,
      )
      .join("") +
    "</div>";
  const refresh = () => classPage(page);
  if (page === "password") {
    main.innerHTML =
      bar +
      formBox(
        "Change password",
        field("Current password", "current", "password") +
          field("New password", "password", "password"),
        "Change password",
        true,
      );
    submitEditor(async (d) => {
      await api("me/password", d);
      await refresh();
      msg.textContent = "Password changed.";
    });
  } else {
    const [data, subs] = await Promise.all([api(page), api("subjects")]);
    const subject = choice(
        "Subject",
        "subject_id",
        '<option value="">General</option>' + options(subs),
      ),
      title = field("Title", "title"),
      days = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ];
    const config = {
      announcements: [
        title +
          '<label>Message<textarea name="body" rows="3"></textarea></label>',
        ["Notice", "Message"],
        (x) => [(x.pinned ? "★ " : "") + esc(x.title), esc(x.body)],
      ],
      timetable: [
        subject +
          field("Optional title", "title", "text", "", false) +
          choice(
            "Day",
            "day",
            options(days.map((name, i) => ({ id: i + 1, name }))),
          ) +
          field("Start", "start", "time") +
          field("End", "finish", "time") +
          field("Room", "room", "text", "", false) +
          field("Teacher", "teacher", "text", "", false),
        ["Day", "Class", "Time", "Room", "Teacher"],
        (x) => [
          days[x.day - 1],
          esc(x.title),
          esc(x.start + " – " + x.finish),
          esc(x.room),
          esc(x.teacher),
        ],
      ],
      resources: [
        subject + title + field("Link", "url", "url"),
        ["Subject", "Resource"],
        (x) => [
          esc(x.subject),
          /^https?:\/\//i.test(x.url)
            ? `<a target="_blank" rel="noopener noreferrer" href="${esc(x.url)}">${esc(x.title)}</a>`
            : esc(x.title),
        ],
      ],
      exams: [
        subject +
          title +
          field("Date", "date", "date", today) +
          field("Total marks", "max_marks", "number", 100),
        ["Exam", "Subject", "Date", cr ? "Graded" : "My marks"],
        (x) => [
          esc(x.title),
          esc(x.subject),
          esc(x.date),
          cr ? x.graded : esc(x.score ?? "—") + " / " + x.max_marks,
        ],
      ],
      leaves: [
        field("From", "from_date", "date", today) +
          field("Through", "to_date", "date", today) +
          field("Reason", "reason"),
        ["Student", "Dates", "Reason", "Status"],
        (x) => [
          esc(x.name) + " " + esc(x.roll),
          esc(x.from_date + " – " + x.to_date),
          esc(x.reason),
          esc(x.status),
        ],
      ],
    };
    const [inputs, head, row] = config[page],
      create = page === "leaves" ? !cr : cr;
    main.innerHTML =
      bar +
      "<h2>" +
      labels[page] +
      "</h2>" +
      (create
        ? formBox(
            page === "leaves" ? "Request leave" : "Add entry",
            inputs,
            "Save",
          )
        : "") +
      table(
        [...head, "Actions"],
        data.map((x) => [
          ...row(x),
          cr
            ? page === "leaves"
              ? choice(
                  "Decision",
                  "s" + x.id,
                  ["pending", "approved", "rejected"]
                    .map(
                      (v) =>
                        `<option ${v === x.status ? "selected" : ""}>${v}</option>`,
                    )
                    .join(""),
                ) + button("decision" + x.id, "Save")
              : (page === "exams"
                  ? button("marks" + x.id, "Marks")
                  : page === "announcements"
                    ? button("pin" + x.id, x.pinned ? "Unpin" : "Pin")
                    : "") + button("remove" + x.id, "Delete")
            : page === "leaves" && x.status === "pending"
              ? button("remove" + x.id, "Withdraw")
              : "",
        ]),
      ) +
      "<section></section>";
    if (create)
      submitEditor(async (d) => {
        await api(page, d);
        await refresh();
      });
    for (const x of data) {
      const path = page + "/" + x.id;
      if ($("#remove" + x.id))
        erase(
          "remove" + x.id,
          path,
          page === "exams"
            ? "Delete this exam and all its marks?"
            : "Remove this entry?",
          refresh,
        );
      if (!cr) continue;
      if (page === "announcements")
        on("pin" + x.id, async () => {
          await api(path + "/pin", { pinned: !x.pinned }, "PUT");
          await refresh();
        });
      if (page === "leaves")
        on("decision" + x.id, async () => {
          await api(
            path,
            { status: $("[name=s" + x.id + "]").value, note: x.note },
            "PUT",
          );
          await refresh();
        });
      if (page === "exams")
        on("marks" + x.id, async () => {
          if (!leave()) return;
          dirty = false;
          const { students } = await api(path + "/marks");
          $("section").innerHTML =
            "<h3>" +
            esc(x.title) +
            "</h3>" +
            table(
              ["Roll number", "Student", "Score / " + x.max_marks],
              students.map((u) => [
                esc(u.roll),
                esc(u.name),
                `<input type="number" id="score${u.id}" value="${u.score ?? ""}" min="0" max="${x.max_marks}">`,
              ]),
            ) +
            button("savemarks", "Save marks");
          $("section").oninput = () => (dirty = true);
          on("savemarks", async () => {
            await api(
              path + "/marks",
              {
                scores: Object.fromEntries(
                  students.map((u) => [u.id, val("score" + u.id)]),
                ),
              },
              "PUT",
            );
            dirty = false;
            await refresh();
          });
        });
    }
  }
  for (const id of Object.keys(labels))
    on("go" + id, () => {
      if (leave()) {
        dirty = false;
        return classPage(id);
      }
    });
}
