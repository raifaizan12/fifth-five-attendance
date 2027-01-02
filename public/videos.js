async function videoPage(selected) {
  const { students, tasks, sets } = await api("videos");
  if (!tasks.length) {
    main.innerHTML =
      "<h2>Submission downloads</h2><p>No saved assignments found.</p>";
    return;
  }
  main.innerHTML =
    '<h2>Submission downloads</h2><div class="bar"><label>Assignment<select id="task"><option value="">All assignments</option>' +
    options(
      tasks.map((t) => ({
        ...t,
        name: [t.subject, t.title, t.due, "#" + t.id]
          .filter(Boolean)
          .join(" · "),
      })),
    ) +
    '</select></label><label>Include<select id="scope"><option value="all">All submitted files</option><option value="video">Videos only</option></select></label><button class="primary" id="bundle">Download ZIP + list</button><button id="csv">List only</button></div><p>The ZIP includes an Excel-compatible CSV. Files are sorted by roll number. Keep this tab open until verification finishes. Original uploads stay in the portal.</p><div id="progress" role="status"></div><div id="preview"></div>';
  const safe = (s) =>
    String(s)
      .replace(/[^A-Za-z0-9_-]/g, "_")
      .slice(0, 55) || "student";
  const download = (blob, name) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const progress = $("#progress"),
    btn = $("#bundle"),
    select = $("#task");
  if (selected) select.value = selected;
  function render() {
    progress.textContent = "";
    const chosen = tasks.filter((t) => !select.value || t.id === +select.value),
      rows = [],
      files = [],
      seen = new Set();
    for (const [index, u] of students.entries()) {
      for (const t of chosen) {
        const batch = sets.find((s) => s.uid === u.id && s.aid === t.id);
        const names = [];
        batch?.files.forEach((f, i) => {
          const ext = f.name.match(
            /\.(mp4|mov|m4v|webm|avi|wmv|mkv|3gp|3g2|flv|mpeg|mpg|mts|m2ts|ts|ogv|vob|asf|mxf|hevc|qt|f4v|divx)$/i,
          )?.[1];
          if (!ext && val("scope") === "video") return;
          const suffix =
            ext || f.name.match(/\.([a-zA-Z0-9]{1,12})$/)?.[1] || "";

          const name =
            (ext ? "Videos/" : "Other/") +
            String(index + 1).padStart(3, "0") +
            "_" +
            safe(u.roll) +
            "_" +
            safe(u.name) +
            "/A" +
            t.id +
            "_" +
            (i + 1) +
            "_" +
            safe(suffix ? f.name.slice(0, -suffix.length - 1) : f.name) +
            (suffix ? "." + suffix.toLowerCase() : "");
          files.push({ name, size: f.size, id: batch.id, i, roll: u.roll });
          names.push(name);
          seen.add(u.id);
        });
        rows.push([
          u.roll,
          u.name,
          t.subject,
          t.title,
          t.id,
          names.length
            ? "Submitted"
            : batch
              ? "Other files only"
              : "No submission",
          names.length,
          names.join(" | "),
          batch?.stamp || "",
        ]);
      }
    }
    const bytes = files.reduce((n, f) => n + f.size, 0),
      size = (bytes / 1048576).toFixed(1);
    $("#preview").innerHTML =
      stats({
        Students: students.length,
        "With files": seen.size,
        Files: files.length,
        "Size (MB)": size,
      }) +
      table(
        ["Roll number", "Student", "Assignment", "Status", "Files"],
        rows.map((r) => [r[0], r[1], r[3] + " #" + r[4], r[5], r[6]].map(esc)),
      );
    const csv =
      "\uFEFF" +
      [
        [
          "Roll number",
          "Student",
          "Subject",
          "Assignment",
          "ID",
          "Status",
          "Files",
          "File paths",
          "Submitted UTC",
        ],
        ...rows,
      ]
        .map((r) =>
          r
            .map(
              (v) =>
                '"' +
                String(v ?? "")
                  .replace(/^\s*[=+\-@]/, "'$&")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(","),
        )
        .join("\r\n");
    const base = "DIT-Videos-" + (select.value || "All");
    on("csv", () =>
      download(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
        base + ".csv",
      ),
    );
    btn.disabled = !files.length;
    if (!files.length)
      progress.textContent =
        "No matching submitted files. Check the filter or ask students to finish uploading. You can still download the list.";
    on("bundle", async () => {
      let sink, root, tmp;
      btn.disabled = select.disabled = $("#scope").disabled = true;
      progress.textContent = "Preparing the ZIP…";
      const old = window.onbeforeunload;
      window.onbeforeunload = (e) => {
        e.preventDefault();
        e.returnValue = true;
      };
      try {
        if (bytes > 400 * 1024 ** 2) {
          if (!navigator.storage?.getDirectory)
            throw Error(
              "Large downloads require recent Chrome or Edge. Try one assignment at a time.",
            );
          root = await navigator.storage.getDirectory();
          tmp = "dit-" + crypto.randomUUID() + ".zip";
          sink = await (
            await root.getFileHandle(tmp, { create: true })
          ).createWritable();
        }
        const writer = new zip.ZipWriter(
          sink || new zip.BlobWriter("application/zip"),
          { level: 0, useWebWorkers: false, zip64: bytes > 3900000000 },
        );
        await writer.add("Roll-list.csv", new zip.TextReader(csv));
        let completed = 0;
        for (const [k, f] of files.entries()) {
          if (!Number.isSafeInteger(f.size) || f.size < 1)
            throw Error("Invalid file size for " + f.roll);
          let offset = 0;
          const stream = new ReadableStream({
            async pull(controller) {
              if (offset === f.size) {
                controller.close();
                return;
              }
              if (!progress.isConnected)
                throw Error("Export interrupted. Reopen Video ZIP.");
              const part = offset / 2097152;
              let buf;
              for (let attempt = 0; attempt < 3; attempt++) {
                try {
                  const r = await fetch(
                    "/api/videos/" + f.id + "/" + f.i + "/" + part,
                    { cache: "no-store", signal: AbortSignal.timeout(60000) },
                  );
                  if (
                    !r.ok ||
                    !r.headers
                      .get("content-type")
                      ?.includes("application/octet-stream")
                  )
                    throw Error(
                      "Cannot read file for " +
                        f.roll +
                        ". Refresh the page and retry.",
                    );
                  buf = new Uint8Array(await r.arrayBuffer());
                  if (buf.length !== Math.min(2097152, f.size - offset))
                    throw Error(
                      "Incomplete file for " + f.roll + ". Try again.",
                    );
                  break;
                } catch (e) {
                  if (attempt === 2) throw e;
                  await new Promise((resolve) =>
                    setTimeout(resolve, 400 * (attempt + 1)),
                  );
                }
              }
              offset += buf.length;
              completed += buf.length;
              progress.textContent =
                "File " +
                (k + 1) +
                " of " +
                files.length +
                " · " +
                f.roll +
                " · " +
                Math.floor((100 * completed) / bytes) +
                "%";
              controller.enqueue(buf);
            },
          });
          await writer.add(f.name, stream, { level: 0 });
          if (offset !== f.size) throw Error("Incomplete file for " + f.roll);
        }
        const result = await writer.close();
        const output = sink
          ? await (await root.getFileHandle(tmp)).getFile()
          : result;
        if (!output?.size || output.size <= bytes)
          throw Error("No complete archive was produced.");
        progress.textContent = "Checking archive contents…";
        const reader = new zip.ZipReader(new zip.BlobReader(output), {
          useWebWorkers: false,
        });
        const entries = await reader.getEntries();
        if (
          entries.length !== files.length + 1 ||
          entries[0].filename !== "Roll-list.csv" ||
          !entries[0].uncompressedSize
        )
          throw Error("Missing list or submissions.");
        for (const [i, f] of files.entries()) {
          const entry = entries[i + 1];
          if (entry.filename !== f.name || entry.uncompressedSize !== f.size)
            throw Error("Incomplete ZIP entry for " + f.roll);
          progress.textContent =
            "Checking file " + (i + 1) + " of " + files.length;
          await entry.getData(new WritableStream({ write() {} }), {
            checkSignature: true,
            useWebWorkers: false,
          });
        }
        await reader.close();
        download(output, base + ".zip");
        if (root && tmp) {
          const name = tmp;
          tmp = null;
          setTimeout(() => root.removeEntry(name).catch(() => {}), 3600000);
        }
        progress.textContent =
          "ZIP ready · " + files.length + " files and Roll-list.csv";
      } catch (e) {
        if (sink) await sink.abort().catch(() => {});
        progress.textContent =
          e.name === "AbortError"
            ? "Export cancelled."
            : "Export failed. " + e.message;
      } finally {
        window.onbeforeunload = old;
        btn.disabled = select.disabled = $("#scope").disabled = false;
        if (root && tmp) await root.removeEntry(tmp).catch(() => {});
      }
    });
  }
  on("task", render, "onchange");
  on("scope", render, "onchange");
  render();
}
