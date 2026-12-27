var Submissions = (() => {
  let records = [],
    users = [],
    groups = {};
  const size = (n) =>
    n < 1024
      ? n + " B"
      : n < 1048576
        ? (n / 1024).toFixed(1) + " KB"
        : (n / 1048576).toFixed(2) + " MB";
  const safe = (n) =>
    String(n)
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/^\.+/, "_")
      .replace(/[. ]+$/, "_") || "file";
  const label = (u) => u.roll + " · " + u.name;
  const button = (action, id, t, i = 0) =>
    `<button type="button" class="btn ghost sm" data-upload="${action}" data-key="${id}" data-index="${i}">${esc(t)}</button>`;
  function entry(s) {
    const student = users.find((u) => u.id === s.uid);
    return `<div class="subentry"><strong>${student ? esc(label(student)) : `✓ Submitted · Receipt #${s.id}`}</strong><div class="meta">${new Date(s.stamp).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT</div>${s.files.map((f, i) => `<div class="row"><div class="grow">${esc(f.name)} <small>${size(f.size)}</small></div>${button("download", s.id, "Save", i)}</div>`).join("")}</div>`;
  }
  async function view() {
    const [r, info] = await Promise.all([
      api("GET", "/assignments"),
      api("GET", "/submissions"),
    ]);
    records = info.data;
    users = info.users;
    groups = {};
    const cr = me.role === "cr";
    if (!cr) {
      const rank = a => a.due && a.due < info.today ? 2 : records.some(s=>s.aid===a.id) ? 1 : 0;
      r.items.sort((a,b)=>rank(a)-rank(b));
    }
    let h = cr
      ? `<div class="card"><h3>New assignment</h3><label class="lbl">Title<input class="field" id="gt" maxlength="120"></label><label class="lbl">Subject<input class="field" id="gs"></label><label class="lbl">Due by end of day in Pakistan<input type="date" class="field" id="gd" min="${info.today}"></label><button class="btn" data-act="postasg">Add assignment</button></div>`
      : "";
    if (!cr) h += `<div class="card subhelp"><h3>Upload Assignment</h3><p>Choose the task below, select your files and tap <b>Submit Assignment</b>. Wait for your receipt before closing this page.</p><small>Any format · Up to 10 files · 100 MB total</small></div>`;
    else h += `<div class="card subhelp"><h3>All file formats accepted</h3><p>MP3, MP4, PDF, Word, ZIP, source code and more. Choose up to 10 files, 100 MB total.</p><small>Only the submitter and CR accounts can download files. Scan files before opening.</small></div>`;
    if (!r.items.length)
      h += empty("tasks", "No assignments yet", "The CR must post an assignment before you can upload files.");
    for (const a of r.items) {
      const id = a.id,
        sub = records.filter((s) => s.aid === id),
        closed = a.due && a.due < info.today;
      h += `<section class="card subcard" data-assignment="${id}"><span class="tag brand">${esc(a.subject || "General")}</span><h3>${esc(a.title)}</h3><div class="meta">${closed ? "Closed" : a.due ? "Due" : "No deadline"} ${esc(a.due)}${a.due ? " · 11:59 PM PKT" : ""}</div>`;
      if (cr) {
        const pending = users.filter((u) => !sub.some((s) => s.uid === u.id));
        const packs = [];
        let bytes = 0;
        for (const s of sub) {
          const n = s.files.reduce((k, f) => k + f.size, 0);
          if (!packs.length || bytes + n > 150 * 1048576) {
            packs.push([]);
            bytes = 0;
          }
          packs.at(-1).push(s);
          bytes += n;
        }
        groups[id] = packs;
        h += `<h3>${sub.length} of ${users.length} uploaded</h3><progress max="${users.length || 1}" value="${sub.length}"></progress>
     ${!a.files_required ? `<p>Legacy checklist · ${a.done_count} marked complete. Only actual uploads appear below.</p>` : ""}
     <div class="fl">${packs.map((p, i) => button("zip", id, packs.length === 1 ? "Download all · ZIP" : "ZIP " + (i + 1) + " of " + packs.length, i)).join("")}${!closed && pending.length ? button("remind", id, "Remind pending") : ""}</div>
     <details><summary>Missing files (${pending.length})</summary>${pending.map((u) => esc(label(u))).join("<br>")}</details>
     <details><summary>View submissions (${sub.length})</summary>${sub.map(entry).join("")}</details>
     <button class="btn ghost sm danger" data-act="delasg" data-id="${id}">Delete assignment</button>`;
      } else {
        if (sub.length) h += entry(sub[0]);
        else if (closed) h += '<p>Deadline passed. Uploads are closed.</p>';
        else if (!a.files_required)
          h += `<p>Legacy checklist · ${a.done ? "Marked complete" : "Pending"} · no files uploaded</p>`;
        if (!closed)
          h += `<label class="lbl">${sub.length ? "Replace all submitted files" : "Choose files from your phone or computer"}<input id="pick${id}" class="field" type="file" multiple></label><div class="meta" id="chosen${id}"></div><button class="btn" data-upload="submit" data-key="${id}">${sub.length ? "Replace submission" : "Submit Assignment"}</button>`;
      }
      h += '<div role="status" class="substatus"></div></section>';
    }
    return h;
  }
  async function read(s, i, report) {
    const f = s.files[i],
      parts = [];
    let total = 0;
    while (total < f.size) {
      const r = await fetch(
        "/api/submissions/" + s.id + "/" + i + "/" + parts.length,
        { cache: "no-store" },
      );
      if (!r.ok) throw Error("File unavailable. Refresh and try again.");
      const data = await r.arrayBuffer();
      if (data.byteLength !== Math.min(2097152, f.size - total))
        throw Error("Incomplete download");
      parts.push(data);
      total += data.byteLength;
      report(f.name + " · " + Math.round((total / f.size) * 100) + "%");
    }
    return new Blob(parts, { type: "application/octet-stream" });
  }
  function save(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = safe(name);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  document.addEventListener("change", (e) => {
    if (!e.target.matches(".subcard input[type=file]")) return;
    const fs = [...e.target.files];
    $("chosen" + e.target.id.slice(4)).textContent =
      fs.map((f) => f.name).join(", ") +
      " · " +
      size(fs.reduce((n, f) => n + f.size, 0));
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-upload]");
    if (!b || b.disabled) return;
    const a = b.dataset.upload,
      id = +b.dataset.key,
      i = +b.dataset.index,
      card = b.closest(".subcard"),
      out = card.querySelector(".substatus"),
      report = (t) => (out.textContent = t);
    b.disabled = true;
    try {
      if (a === "submit") {
        const files = [...$("pick" + id).files],
          total = files.reduce((s, f) => s + f.size, 0);
        if (
          !files.length ||
          files.length > 10 ||
          total > 104857600 ||
          files.some((f) => !f.size)
        )
          throw Error("Choose 1–10 non-empty files totalling 100 MB or less.");
        if (
          records.some((s) => s.aid === id) &&
          !confirm("Replace all previous files with this selection?")
        )
          return;
        report("Starting upload… Keep this page open.");
        const draft = await api("POST", "/submissions/start/" + id, {
          files: files.map((f) => ({ name: f.name, size: f.size })),
        });
        let sent = 0;
        for (const [index, f] of files.entries())
          for (let pos = 0; pos < f.size; pos += draft.chunk) {
            const part = f.slice(pos, pos + draft.chunk);
            for (let attempt = 1; attempt <= 3; attempt++) {
              let r;
              try {
                r = await fetch(
                  "/api/submissions/" +
                    draft.id +
                    "/" +
                    index +
                    "/" +
                    pos / draft.chunk,
                  {
                    method: "PUT",
                    headers: {
                      "Content-Type": "application/octet-stream",
                      "X-Requested-With": "portal",
                    },
                    body: part,
                  },
                );
              } catch (e) {
                if (attempt === 3) throw e;
                continue;
              }
              if (r.ok) break;
              if (r.status < 500 || attempt === 3)
                throw Error(
                  (await r.json().catch(() => ({}))).error ||
                    "Upload failed. Try again.",
                );
            }
            sent += part.size;
            report(
              "Uploading · " +
                Math.floor((sent / total) * 100) +
                "% · " +
                size(sent) +
                " of " +
                size(total),
            );
          }
        await api("POST", "/submissions/" + draft.id + "/finish", {});
        toast("Files submitted");
        if (tab === "Assignments" && card.isConnected) {
          await render(false);
          document.querySelector(`[data-assignment="${id}"] .subentry`)?.scrollIntoView({block:"center"});
        }
        return;
      }
      if (a === "remind") {
        if (!confirm("Remind students who have not uploaded?")) return;
        const r = await api("POST", "/submissions/remind/" + id, {});
        return report(r.count + " reminders sent. Once per day.");
      }
      if (a === "download") {
        const s = records.find((x) => x.id === id);
        save(await read(s, i, report), s.files[i].name);
      }
      if (a === "zip") {
        const zip = new JSZip();
        for (const s of groups[id][i]) {
          const u = users.find((x) => x.id === s.uid);
          for (const [j, f] of s.files.entries()) {
            const buf = await read(s, j, report);
            zip.file(
              safe(u.roll || "student") +
                "_" +
                u.id +
                "_" +
                (j + 1) +
                "_" +
                safe(f.name),
              await buf.arrayBuffer(),
            );
          }
        }
        save(
          await zip.generateAsync({ type: "blob", compression: "STORE" }, (m) =>
            report("Packing ZIP · " + Math.round(m.percent) + "%"),
          ),
          "Assignment-" + id + "-" + (i + 1) + ".zip",
        );
      }
      report("Download prepared.");
    } catch (err) {
      report(err.message || "Please retry.");
    } finally {
      b.disabled = false;
    }
  });
  return { view };
})();
