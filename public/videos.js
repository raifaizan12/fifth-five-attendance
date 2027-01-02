async function videoPage() {
  const { students, tasks, sets } = await api("videos");
  if (!tasks.length) {
    main.innerHTML = "<h2>Video ZIP</h2><p>No saved assignments found.</p>";
    return;
  }
  main.innerHTML =
    '<h2>Video ZIP</h2><div class="bar"><label>Assignment<select id="task"><option value="">All assignments</option>' +
    options(
      tasks.map((t) => ({
        ...t,
        name: [t.subject, t.title, t.due, "#" + t.id]
          .filter(Boolean)
          .join(" · "),
      })),
    ) +
    '</select></label><button class="primary" id="bundle">Download videos + list</button><button id="csv">List only</button></div><p>Includes submitted video files and an Excel-compatible CSV. Original uploads stay in the portal.</p><div id="progress" role="status"></div><div id="preview"></div>';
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
          if (!ext) return;
          const name =
            "Videos/" +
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
            safe(f.name.slice(0, -ext.length - 1)) +
            "." +
            ext.toLowerCase();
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
            ? "Video submitted"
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
        "With video": seen.size,
        Videos: files.length,
        "Size (MB)": size,
      }) +
      table(
        ["Roll number", "Student", "Assignment", "Status", "Videos"],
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
          "Videos",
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
        "No submitted video files found. You can still download the list.";
    on("bundle", async () => {
      let sink;
      btn.disabled = select.disabled = true;
      const old = window.onbeforeunload;
      window.onbeforeunload = (e) => {
        e.preventDefault();
        e.returnValue = true;
      };
      try {
        if (window.showSaveFilePicker) {
          const handle = await showSaveFilePicker({
            suggestedName: base + ".zip",
            types: [
              {
                description: "ZIP archive",
                accept: { "application/zip": [".zip"] },
              },
            ],
          });
          sink = await handle.createWritable();
        } else if (bytes > 1024 ** 3)
          throw Error(
            "For an archive over 1 GB, use desktop Chrome or Edge to stream it to disk.",
          );
        const writer = new zip.ZipWriter(
          sink || new zip.BlobWriter("application/zip"),
          { level: 0, useWebWorkers: false, zip64: bytes > 3900000000 },
        );
        await writer.add("Roll-list.csv", new zip.TextReader(csv));
        let completed = 0;
        for (const [k, f] of files.entries()) {
          if (!Number.isSafeInteger(f.size) || f.size < 1)
            throw Error("Invalid video size for " + f.roll);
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
                      "Cannot read video for " +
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
                "Video " +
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
          if (offset !== f.size) throw Error("Incomplete video for " + f.roll);
        }
        const result = await writer.close();
        if (!sink) download(result, base + ".zip");
        progress.textContent =
          "ZIP ready · " + files.length + " videos and Roll-list.csv";
      } catch (e) {
        if (sink) await sink.abort().catch(() => {});
        progress.textContent =
          e.name === "AbortError"
            ? "Export cancelled."
            : "Export failed. " + e.message;
      } finally {
        window.onbeforeunload = old;
        btn.disabled = select.disabled = false;
      }
    });
  }
  on("task", render, "onchange");
  render();
}
