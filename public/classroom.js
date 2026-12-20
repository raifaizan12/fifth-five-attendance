/* Advanced classroom management UI: live status, syllabus coverage, lectures + substitutes, lecture notes tracker,
   duty roster, resource booking, anonymous lecture feedback, subject comparison, class location (geofence).
   Uses the helpers of the main page (api, esc, ic, toast, dialog, tile, empty, bar ...). */
(function () {
  var cl = { tab: "status", date: "", bdate: "", lecF: "all", lecForm: false, open: "", fbRes: null, pending: {}, noteForm: false };
  var TABS = [["status", "Live status"], ["coverage", "Syllabus"], ["lectures", "Lectures"], ["notes", "Notes"], ["duties", "Duties"], ["booking", "Booking"], ["feedback", "Feedback"], ["compare", "Compare"]];
  var ST = { upcoming: ["Upcoming", ""], ongoing: ["Live now", "live"], completed: ["Completed", "done"], cancelled: ["Cancelled", "bad"], rescheduled: ["Rescheduled", "warn"] };
  var KIND = { regular: "Regular", substitute: "Substitute", extra: "Extra", guest: "Guest" };
  var isCR = function () { return me.role === "cr"; };
  var dow = function (s) { return new Date(s + "T12:00:00").getDay() || 7; };
  var DN = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var lab = function (s) { return DN[dow(s)] + " " + s.slice(8) + "/" + s.slice(5, 7); };
  var dayName = function (s) { var t = today(); return s === t ? "Today" : s === shiftDay(t, 1) ? "Tomorrow" : s === shiftDay(t, -1) ? "Yesterday" : fmtDay(s, { weekday: "long", day: "numeric", month: "short" }); };
  var pill = function () { return '<div class="pills">' + TABS.map(function (t) { return '<button class="pill' + (cl.tab === t[0] ? " on" : "") + '" data-act="clt" data-v="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>"; };
  var subjects = function () { return api("GET", "/subjects"); };

  window.getPos = function () {
    return new Promise(function (res, rej) {
      if (!navigator.geolocation) return rej(new Error("Your browser cannot share location. Use Chrome or Safari on your phone."));
      navigator.geolocation.getCurrentPosition(function (p) { res({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }); },
        function (e) { rej(new Error(e.code === 1 ? "Location is blocked. Allow location for this site in your browser settings, then try again." : e.code === 3 ? "Could not get your location in time. Move near a window and try again." : "Could not get your location. Turn on GPS and try again.")); },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
  };

  /* ---------- live status ---------- */
  function badge(c) {
    var s = ST[c.status] || ["", ""], extra = "";
    if (c.status === "rescheduled" && c.moved_to) extra = " → " + lab(c.moved_to.date) + " " + c.moved_to.start;
    return '<span class="stb ' + s[1] + '">' + (s[1] === "live" ? "<i></i>" : "") + s[0] + esc(extra) + "</span>";
  }
  function todayCards(list) {
    return list.map(function (c) {
      return '<div class="card tt" data-act="tab" data-t="Classroom" role="button" tabindex="0"><div class="tm">' + c.start + "<br>" + c.finish + '</div><div class="grow"><h3>' + esc(c.title) + '</h3><span class="meta">' +
        (c.room ? (c.room_changed ? '<b class="rchg">Room ' + esc(c.room) + "</b> (was " + esc(c.base_room || "–") + ")" : "Room " + esc(c.room)) : "") + (c.room && c.teacher ? " · " : "") + esc(c.teacher || "") + (c.moved ? " · moved from " + lab(c.moved_from) : "") + "</span></div>" + badge(c) + "</div>";
    }).join("");
  }
  function classCard(c) {
    var cr = isCR(), h = '<div class="card clscard st-' + c.status + ' fade"><div class="row nw"><div class="tm big">' + c.start + "<br>" + c.finish + '</div><div class="grow"><h3>' + esc(c.title) + "</h3>" +
      '<span class="meta">' + (c.subject && c.subject !== c.title ? esc(c.subject) + " · " : "") + (c.teacher ? esc(c.teacher) + " · " : "") + (c.room ? (c.room_changed ? '<b class="rchg">Room ' + esc(c.room) + '</b> <s>' + esc(c.base_room || "") + "</s>" : "Room " + esc(c.room)) : "No room set") + "</span>" +
      (c.note ? '<div class="meta" style="margin-top:4px">' + esc(c.note) + "</div>" : "") + (c.moved ? '<div class="meta" style="margin-top:4px">Rescheduled from ' + lab(c.moved_from) + "</div>" : "") +
      (c.moved_to ? '<div class="meta" style="margin-top:4px">New time: ' + lab(c.moved_to.date) + " " + c.moved_to.start + "-" + c.moved_to.end + (c.moved_to.room ? ", room " + esc(c.moved_to.room) : "") + "</div>" : "") + "</div>" + badge(c) + "</div>";
    if (cr && !c.moved) {
      var b = function (a, t, cls) { return '<button class="btn ghost sm ' + (cls || "") + '" data-act="clst" data-a="' + a + '" data-tt="' + c.tt_id + '" data-t="' + esc(c.title) + '">' + t + "</button>"; };
      h += '<div class="fl" style="margin-top:12px">';
      if (c.status === "upcoming") h += b("start", "Start class");
      if (c.status === "ongoing") h += b("end", "End class");
      if (c.status !== "completed" && c.status !== "cancelled" && c.status !== "rescheduled") h += b("room", "Change room") + b("reschedule", "Reschedule") + b("cancel", "Cancel class", "danger");
      if (!c.auto || c.room_changed) h += b("reset", "Undo");
      h += "</div>";
    }
    return h + "</div>";
  }
  async function vStatus() {
    var d = cl.date || today(), r = await api("GET", "/classroom/today?date=" + d), L = r.classes, h = "";
    h += '<div class="row nw" style="margin-bottom:14px"><button class="btn ghost sm" data-act="cldate" data-d="-1" aria-label="Previous day">' + ic("chevl", 16) + '</button><div style="text-align:center"><h2 style="font-size:20px;font-weight:800">' + dayName(d) + '</h2><span class="meta">' + lab(d) + (d === today() ? " · now " + r.now : "") + '</span></div><button class="btn ghost sm" data-act="cldate" data-d="1" aria-label="Next day">' + ic("chevr", 16) + "</button></div>";
    if (d !== today()) h += '<div class="fl" style="justify-content:center;margin:-4px 0 12px"><button class="btn ghost sm" data-act="cldate" data-d="0">Back to today</button></div>';
    var n = function (s) { return L.filter(function (c) { return c.status === s; }).length; };
    if (L.length) h += '<div class="tiles">' + tile("radio", "Live now", n("ongoing"), n("ongoing") ? "good" : "") + tile("check", "Completed", n("completed")) + tile("clock", "Upcoming", n("upcoming")) + tile("x", "Cancelled / moved", n("cancelled") + n("rescheduled"), n("cancelled") + n("rescheduled") ? "bad" : "") + "</div>";
    h += L.length ? L.map(classCard).join("") : empty("cal", "No classes on this day", isCR() ? "Add classes in the Timetable tab and they will show up here." : "Enjoy the free time.");
    if (isCR() && L.length) h += '<p class="meta">Status follows the clock automatically. Use the buttons to mark a class cancelled, moved or in a new room. Students are notified straight away.</p>';
    return h;
  }

  /* ---------- syllabus coverage ---------- */
  async function vCoverage() {
    var subs = await api("GET", "/classroom/coverage"), cr = isCR(), h = "";
    var all = subs.reduce(function (a, s) { a.t += s.total; a.d += s.done; return a; }, { t: 0, d: 0 });
    if (all.t) h += '<div class="tiles">' + tile("book", "Topics covered", all.d + " / " + all.t, "good") + tile("trend", "Overall progress", Math.round(all.d / all.t * 100) + "%") + tile("clock", "Remaining", all.t - all.d, all.t - all.d ? "warn" : "good") + "</div>";
    if (!subs.length) return h + empty("book", "No subjects yet", "Add subjects in the Attendance tab first.");
    subs.forEach(function (s) {
      var pct = s.total ? Math.round(s.done / s.total * 100) : 0, nxt = s.topics.filter(function (t) { return t.status !== "done"; })[0], open = cl.open === String(s.subject_id);
      h += '<div class="card fade"><div class="row nw" data-act="clopen" data-id="' + s.subject_id + '" role="button" tabindex="0" style="cursor:pointer"><div class="grow"><h3>' + esc(s.name) + '</h3><span class="meta">' + (s.total ? s.done + " of " + s.total + " topics done · " + (s.total - s.done) + " remaining" : "No topics added yet") + "</span></div>" + (s.total ? ring(pct, 52) : "") + "</div>";
      if (s.total) h += '<div style="margin-top:8px">' + bar(pct) + "</div>" + (nxt ? '<div class="meta" style="margin-top:8px"><b>Up next:</b> ' + esc(nxt.title) + "</div>" : '<div class="meta" style="margin-top:8px;color:var(--present);font-weight:700">Syllabus complete 🎉</div>');
      if (open || (!s.total && cr)) {
        h += '<div class="topics">' + s.topics.map(function (t) {
          var done = t.status === "done";
          return '<div class="trow' + (done ? " done" : "") + '">' + (cr ? '<button class="chkb' + (done ? " on" : "") + '" data-act="cltopic" data-id="' + t.id + '" data-s="' + (done ? "pending" : "done") + '" aria-pressed="' + done + '">' + ic("check", 14) + "</button>" : '<span class="dotm' + (done ? " on" : "") + '">' + (done ? ic("check", 12) : "") + "</span>") +
            '<span class="grow">' + esc(t.title) + "</span>" + (done && t.done_date ? '<span class="meta">' + fmtDay(t.done_date) + "</span>" : "") + (cr ? '<button class="btn ghost sm danger" data-act="cltdel" data-id="' + t.id + '" aria-label="Delete topic">' + ic("x", 14) + "</button>" : "") + "</div>";
        }).join("") + "</div>";
        if (cr) h += '<textarea class="field" id="ctx' + s.subject_id + '" rows="3" placeholder="Add topics, one per line (paste the whole syllabus if you like)"></textarea><button class="btn sm" data-act="cladd" data-id="' + s.subject_id + '">' + ic("plus", 16) + "Add topics</button>";
      } else if (!open && s.total) h += '<div class="meta" style="margin-top:8px">Tap to see all topics</div>';
      h += "</div>";
    });
    return h;
  }

  /* ---------- lectures: teacher visit log + substitutes ---------- */
  function lecForm(subs, pend) {
    var first = subs[0] ? subs[0].id : "";
    return '<div class="card fade"><h3 style="margin-bottom:8px">Log a lecture</h3><div class="grid2"><div><label class="lbl" for="lg_d">Date</label><input class="field" id="lg_d" type="date" value="' + today() + '" max="' + today() + '"></div><div><label class="lbl" for="lg_s">Subject</label><select class="field" id="lg_s">' + subOpts(subs, first) + "</select></div></div>" +
      '<div class="grid2"><div><label class="lbl" for="lg_t">Teacher</label><input class="field" id="lg_t" placeholder="e.g. Dr. Noor" maxlength="60"></div><div><label class="lbl" for="lg_k">Type</label><select class="field" id="lg_k"><option value="regular">Regular lecture</option><option value="substitute">Substitute (replacement)</option><option value="extra">Extra / make-up</option><option value="guest">Guest lecture</option></select></div></div>' +
      '<div class="grid2"><div><label class="lbl" for="lg_a">From</label><input class="field" id="lg_a" type="time"></div><div><label class="lbl" for="lg_b">To</label><input class="field" id="lg_b" type="time"></div></div>' +
      '<div id="lg_sub" style="display:none"><label class="lbl" for="lg_f">Instead of (original teacher)</label><input class="field" id="lg_f" maxlength="60"><label class="lbl" for="lg_r">Reason</label><input class="field" id="lg_r" maxlength="160" placeholder="e.g. Dr. Noor on leave"></div>' +
      '<label class="lbl" for="lg_p">Topic taught</label><input class="field" id="lg_p" maxlength="120" placeholder="What was covered?"><label class="lbl" for="lg_i">Tick it off the syllabus (optional)</label><select class="field" id="lg_i">' + topicOpts(pend, first) + '</select>' +
      '<label class="lbl" for="lg_m">Lecture status</label><select class="field" id="lg_m"><option value="held">Held</option><option value="missed">Teacher did not come</option></select>' +
      '<div class="fl" style="margin:6px 0 0"><button class="btn" data-act="lgsave">' + ic("plus", 18) + 'Save lecture</button><button class="btn ghost" data-act="lgform">Cancel</button></div></div>';
  }
  function topicOpts(pend, sid) { return '<option value="">— none —</option>' + (pend[sid] || []).map(function (t) { return '<option value="' + t.id + '">' + esc(t.title) + "</option>"; }).join(""); }
  async function vLectures() {
    var q = cl.lecF === "substitute" ? "?kind=substitute" : "", cr = isCR(), h = "";
    var R = await Promise.all([api("GET", "/classroom/lectures" + q), cr && cl.lecForm ? subjects() : null, cr && cl.lecForm ? api("GET", "/classroom/coverage") : null]), d = R[0];
    if (cr) {
      h += '<div class="row" style="margin-bottom:12px"><span class="meta">Keep a record of every lecture and teacher visit, including replacement lectures.</span><button class="btn" data-act="lgform">' + ic(cl.lecForm ? "x" : "plus", 18) + (cl.lecForm ? "Close" : "Log lecture") + "</button></div>";
      if (cl.lecForm) { cl.pending = {}; R[2].forEach(function (s) { cl.pending[s.subject_id] = s.topics.filter(function (t) { return t.status !== "done"; }); }); h += lecForm(R[1], cl.pending); }
    }
    h += '<div class="pills"><button class="pill' + (cl.lecF === "all" ? " on" : "") + '" data-act="lgf" data-v="all">All lectures</button><button class="pill' + (cl.lecF === "substitute" ? " on" : "") + '" data-act="lgf" data-v="substitute">Substitute lectures</button></div>';
    if (d.teachers.length && cl.lecF === "all") h += '<h2 class="h2">Teachers</h2><div class="pg">' + d.teachers.map(function (t) {
      return '<div class="card" style="margin:0"><h3>' + esc(t.teacher) + '</h3><div class="meta">' + t.held + " lecture" + (t.held === 1 ? "" : "s") + (t.minutes ? " · " + Math.round(t.minutes / 6) / 10 + " h" : "") + (t.substitute ? " · " + t.substitute + " substitute" : "") + (t.missed ? " · " + t.missed + " missed" : "") + '</div><div class="meta">Last visit ' + fmtDay(t.last_date) + "</div></div>";
    }).join("") + "</div>";
    h += '<h2 class="h2">' + (cl.lecF === "substitute" ? "Substitute lectures" : "Lecture log") + "</h2>";
    if (!d.items.length) return h + empty("users", "Nothing logged yet", cr ? "Use “Log lecture” after each lecture." : "Your CR keeps this record.");
    h += d.items.map(function (l) {
      return '<div class="card"><div class="row nw"><div class="grow"><h3>' + esc(l.subject || "General") + " · " + esc(l.teacher) + '</h3><div class="fl"><span class="tag ' + (l.kind === "substitute" ? "warn" : l.kind === "regular" ? "brand" : "leave") + '">' + KIND[l.kind] + "</span>" + (l.status === "missed" ? '<span class="tag warn">Teacher absent</span>' : "") + '<span class="meta">' + lab(l.date) + (l.t_start ? " · " + l.t_start + (l.t_end ? "-" + l.t_end : "") : "") + "</span></div></div>" + (cr ? '<button class="btn ghost sm danger" data-act="lgdel" data-id="' + l.id + '" aria-label="Delete">' + ic("trash", 15) + "</button>" : "") + "</div>" +
        (l.topic ? '<div class="meta" style="margin-top:8px"><b>Topic:</b> ' + esc(l.topic) + "</div>" : "") + (l.kind === "substitute" ? '<div class="meta" style="margin-top:4px">' + (l.substitute_for ? "Instead of " + esc(l.substitute_for) : "") + (l.reason ? " · " + esc(l.reason) : "") + "</div>" : "") + "</div>";
    }).join("");
    return h;
  }

  /* ---------- lecture notes tracker ---------- */
  async function vNotes() {
    var d = await api("GET", "/classroom/notes"), cr = isCR(), h = "";
    if (cr) {
      h += '<div class="row" style="margin-bottom:12px"><span class="meta">Every finished lecture gets a row here. Add the notes link when you upload them.</span><button class="btn ghost sm" data-act="ntform">' + ic(cl.noteForm ? "x" : "plus", 16) + (cl.noteForm ? "Close" : "Add row") + "</button></div>";
      if (cl.noteForm) { var subs = await subjects(); h += '<div class="card fade"><div class="grid2"><div><label class="lbl" for="nt_s">Subject</label><select class="field" id="nt_s">' + subOpts(subs, "") + '</select></div><div><label class="lbl" for="nt_d">Lecture date</label><input class="field" id="nt_d" type="date" value="' + today() + '" max="' + today() + '"></div></div><input class="field" id="nt_t" placeholder="Lecture title (optional)" maxlength="120"><button class="btn" data-act="ntadd">' + ic("plus", 16) + "Add</button></div>"; }
    }
    if (d.summary.length) h += '<div class="pg" style="margin-bottom:14px">' + d.summary.map(function (s) { return '<div class="card" style="margin:0"><h3>' + esc(s.subject) + '</h3><div class="fl"><span class="tag">' + s.uploaded + ' uploaded</span><span class="tag ' + (s.pending ? "warn" : "") + '">' + s.pending + " missing</span></div></div>"; }).join("") + "</div>";
    if (!d.items.length) return h + empty("link", "No lectures tracked yet", "They appear here after each class is ended or a lecture is logged.");
    h += d.items.map(function (n) {
      var up = n.status === "uploaded";
      return '<div class="card"><div class="row nw"><div class="grow"><h3>' + esc(n.subject) + (n.title && n.title !== n.subject ? " · " + esc(n.title) : "") + '</h3><span class="meta">' + lab(n.date) + "</span></div>" + (up ? '<span class="tag">Notes uploaded</span>' : '<span class="tag warn">Notes missing</span>') + "</div>" +
        '<div class="fl" style="margin-top:10px">' + (up ? '<a class="btn ghost sm" href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer">' + ic("link", 15) + "Open notes</a>" : "") +
        (cr ? '<button class="btn ghost sm" data-act="ntlink" data-id="' + n.id + '" data-t="' + esc(n.title) + '" data-u="' + esc(n.url) + '">' + (up ? "Change link" : "Add notes link") + "</button>" + (n.requests ? '<span class="tag brand">' + n.requests + " student" + (n.requests === 1 ? "" : "s") + " asked</span>" : "") + '<button class="btn ghost sm danger" data-act="ntdel" data-id="' + n.id + '" aria-label="Delete">' + ic("trash", 15) + "</button>"
          : up ? "" : '<button class="btn sm' + (n.requested ? " ghost" : "") + '" data-act="ntreq" data-id="' + n.id + '">' + (n.requested ? "Request sent (undo)" : "Ask for notes") + "</button>" + (n.requests ? '<span class="meta">' + n.requests + " asked</span>" : "")) + "</div></div>";
    }).join("");
    return h;
  }

  /* ---------- duty roster ---------- */
  async function vDuties() {
    var d = await api("GET", "/classroom/duties"), cr = isCR(), h = "";
    var tdy = d.mine.filter(function (m) { return m.today; });
    if (!cr && tdy.length) h += hint("zap", "<b>You are on duty " + (tdy.length > 1 ? "for " + tdy.length + " duties" : "") + ":</b> " + tdy.map(function (m) { return esc(m.duty); }).join(", "), true);
    if (!cr && d.mine.length) h += '<div class="card"><h3 style="margin-bottom:8px">Your upcoming duties</h3>' + d.mine.map(function (m) { return '<div class="row" style="padding:6px 0"><b>' + esc(m.duty) + '</b><span class="tag ' + (m.today ? "" : "brand") + '">' + esc(m.label) + "</span></div>"; }).join("") + "</div>";
    if (cr) h += '<div class="card"><h3 style="margin-bottom:6px">Add a duty</h3><div class="meta" style="margin-bottom:10px">Duties rotate by themselves through the whole class (by roll number), skip students on approved leave, and the person on duty gets a reminder every morning.</div><div class="grid2"><div><input class="field" id="du_n" placeholder="e.g. Board cleaning" maxlength="60"></div><div><select class="field" id="du_k"><option value="daily">Every day</option><option value="weekly">Every week</option></select></div></div><div class="fl" style="margin:0"><button class="btn" data-act="duadd">' + ic("plus", 16) + 'Add duty</button>' +
      (d.duties.length ? "" : ["Board cleaning", "Projector in-charge", "Attendance sheet", "Lights and fans off"].map(function (n) { return '<button class="btn ghost sm" data-act="duadd" data-q="' + n + '">' + n + "</button>"; }).join("")) + "</div></div>";
    if (!d.duties.length) return h + empty("users", "No duties yet", cr ? "Add the first duty above." : "Your CR has not set up duties yet.");
    d.duties.forEach(function (du) {
      h += '<div class="card"><div class="row nw"><div class="grow"><h3>' + esc(du.name) + '</h3><span class="meta">' + (du.kind === "weekly" ? "Rotates every week" : "Rotates every class day") + "</span></div>" + (cr ? '<button class="btn ghost sm danger" data-act="dudel" data-id="' + du.id + '" data-n="' + esc(du.name) + '" aria-label="Delete duty">' + ic("trash", 15) + "</button>" : "") + '</div><div class="roster">' +
        du.slots.map(function (s) {
          return '<' + (cr ? 'button' : 'div') + ' class="rslot' + (s.today ? " today" : "") + (s.mine ? " mine" : "") + '"' + (cr ? ' data-act="duswap" data-id="' + du.id + '" data-p="' + s.period + '" data-l="' + esc(s.label) + '" data-n="' + esc(du.name) + '"' : "") + '><small>' + esc(s.label) + "</small><b>" + (s.user ? esc(s.user.name) : "No duty") + "</b>" + (s.swapped ? '<em>swapped</em>' : "") + "</" + (cr ? "button" : "div") + ">";
        }).join("") + "</div></div>";
    });
    return h + (cr ? '<p class="meta">Tap a name to swap it with another student.</p>' : "");
  }

  /* ---------- resource booking ---------- */
  async function vBooking() {
    var date = cl.bdate || today(), cr = isCR(), R = await Promise.all([api("GET", "/classroom/bookables?date=" + date), api("GET", "/classroom/bookings")]), d = R[0], bks = R[1], h = "";
    var pendingAll = bks.filter(function (b) { return b.status === "pending"; });
    if (cr && pendingAll.length) h += '<div class="card"><h3 style="margin-bottom:8px">Waiting for your approval (' + pendingAll.length + ")</h3>" + pendingAll.map(function (b) {
      return '<div class="row nw" style="padding:8px 0;border-top:1px solid var(--line)"><div class="grow"><b>' + esc(b.resource) + '</b><div class="meta">' + esc(b.who) + " · " + lab(b.date) + " " + b.start + "-" + b.end + " · " + esc(b.purpose) + '</div></div><div class="fl" style="margin:0;flex-wrap:nowrap"><button class="btn sm" data-act="bkset" data-id="' + b.id + '" data-s="approved">Approve</button><button class="btn ghost sm danger" data-act="bkset" data-id="' + b.id + '" data-s="rejected">Reject</button></div></div>';
    }).join("") + "</div>";
    h += '<div class="row nw" style="margin-bottom:12px"><button class="btn ghost sm" data-act="bkdate" data-d="-1" aria-label="Previous day">' + ic("chevl", 16) + '</button><div style="text-align:center"><b style="font-size:17px">' + dayName(date) + '</b><div class="meta">' + lab(date) + '</div></div><button class="btn ghost sm" data-act="bkdate" data-d="1" aria-label="Next day">' + ic("chevr", 16) + "</button></div>";
    if (!d.items.length) h += empty("tool", "Nothing to book yet", cr ? "Add labs, projectors and rooms below." : "Your CR has not added any shared resources yet.");
    d.items.forEach(function (it) {
      h += '<div class="card"><div class="row nw"><div class="grow"><h3>' + esc(it.name) + '</h3><span class="meta">' + esc(it.kind) + (it.note ? " · " + esc(it.note) : "") + "</span></div><button class=\"btn sm\" data-act=\"bkbook\" data-id=\"" + it.id + '" data-n="' + esc(it.name) + '">' + (cr ? "Book" : "Request") + "</button>" + (cr ? '<button class="btn ghost sm danger" data-act="bkrm" data-id="' + it.id + '" data-n="' + esc(it.name) + '" aria-label="Remove">' + ic("trash", 15) + "</button>" : "") + "</div>" +
        (it.bookings.length ? '<div class="slots">' + it.bookings.map(function (b) { return '<span class="slot ' + b.status + '">' + b.start + "-" + b.end + " · " + esc(b.who) + (b.status === "pending" ? " (waiting)" : "") + (b.purpose ? " · " + esc(b.purpose) : "") + "</span>"; }).join("") + "</div>" : '<div class="meta" style="margin-top:8px;color:var(--present);font-weight:600">Free all day</div>') + "</div>";
    });
    var mine = bks.filter(function (b) { return b.mine && b.status !== "cancelled"; });
    if (mine.length) h += '<h2 class="h2">My bookings</h2>' + mine.map(function (b) { return '<div class="card row nw"><div class="grow"><b>' + esc(b.resource) + '</b><div class="meta">' + lab(b.date) + " " + b.start + "-" + b.end + " · " + esc(b.purpose) + '</div></div><span class="tag ' + (b.status === "approved" ? "" : b.status === "rejected" ? "warn" : "late") + '">' + b.status + '</span><button class="btn ghost sm danger" data-act="bkset" data-id="' + b.id + '" data-s="cancelled" aria-label="Cancel booking">' + ic("x", 14) + "</button></div>"; }).join("");
    if (cr) h += '<h2 class="h2">Shared resources</h2><div class="card"><div class="grid2"><div><input class="field" id="bk_n" placeholder="e.g. Computer Lab 1" maxlength="60"></div><div><select class="field" id="bk_k"><option>Lab</option><option>Projector</option><option>Room</option><option>Equipment</option><option>Other</option></select></div></div><div class="fl" style="margin:0"><button class="btn" data-act="bkadd">' + ic("plus", 16) + "Add</button>" + ["Computer Lab", "Projector", "Seminar Room", "Smart Board"].map(function (n) { return '<button class="btn ghost sm" data-act="bkadd" data-q="' + n + '">' + n + "</button>"; }).join("") + "</div></div>";
    return h;
  }

  /* ---------- lecture feedback ---------- */
  var DIMS = [["clarity", "The explanation was clear"], ["pace", "The pace was comfortable"], ["engagement", "The class was engaging"], ["materials", "Notes and examples were useful"], ["overall", "Overall, a good lecture"]];
  function rateRow(id, k, label) { return '<div class="rtrow"><span>' + label + '</span><div class="rt" data-form="' + id + '" data-k="' + k + '" data-val="0">' + [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" class="rtb" data-act="clrate" data-v="' + n + '" aria-label="' + n + ' out of 5">' + n + "</button>"; }).join("") + "</div></div>"; }
  async function vFeedback() {
    var cr = isCR(), d = await api("GET", "/classroom/feedback"), h = "";
    if (cr) {
      var subs = await subjects();
      h += '<div class="card"><h3 style="margin-bottom:4px">Ask for feedback on a lecture</h3><div class="meta" style="margin-bottom:10px">Students get a notification and rate it in 30 seconds. You see only averages and comments, never names.</div><div class="grid2"><div><label class="lbl" for="fb_s">Subject</label><select class="field" id="fb_s">' + subOpts(subs, "") + '</select></div><div><label class="lbl" for="fb_d">Lecture date</label><input class="field" id="fb_d" type="date" value="' + today() + '" max="' + today() + '"></div></div><div class="grid2"><div><input class="field" id="fb_t" placeholder="Teacher (optional)" maxlength="60"></div><div><input class="field" id="fb_p" placeholder="Topic (optional)" maxlength="120"></div></div><button class="btn" data-act="fbnew">' + ic("send", 16) + "Send feedback request</button></div>";
      if (!d.forms.length) return h + empty("chat", "No feedback requests yet");
      if (cl.fbRes) h += await fbResults(cl.fbRes);
      h += '<h2 class="h2">Requests</h2>' + d.forms.map(function (f) {
        return '<div class="card row nw"><div class="grow"><h3>' + esc(f.subject || "Lecture") + (f.teacher ? " · " + esc(f.teacher) : "") + '</h3><span class="meta">' + lab(f.date) + (f.topic ? " · " + esc(f.topic) : "") + " · " + f.responses + " response" + (f.responses === 1 ? "" : "s") + (f.avg_overall ? " · avg " + f.avg_overall + "/5" : "") + '</span></div><div class="fl" style="margin:0;flex-wrap:nowrap"><button class="btn sm ghost" data-act="fbres" data-id="' + f.id + '">Results</button><button class="btn sm ghost" data-act="fbopen" data-id="' + f.id + '" data-o="' + (f.open ? 0 : 1) + '">' + (f.open ? "Close" : "Reopen") + '</button><button class="btn ghost sm danger" data-act="fbdel" data-id="' + f.id + '" aria-label="Delete">' + ic("trash", 14) + "</button></div></div>";
      }).join("");
      return h;
    }
    if (!d.forms.length) return empty("star", "No feedback requested right now", "When your CR asks for feedback on a lecture, it appears here. Your answers are anonymous.");
    return '<div class="meta" style="margin-bottom:12px">Your answers are anonymous. The CR only sees averages and comments, never names.</div>' + d.forms.map(function (f) {
      if (f.done || !f.open) return '<div class="card row"><div><h3>' + esc(f.subject || "Lecture") + '</h3><span class="meta">' + lab(f.date) + '</span></div><span class="tag">' + (f.done ? "Thanks, sent" : "Closed") + "</span></div>";
      return '<div class="card fade fbform" data-form="' + f.id + '"><h3>' + esc(f.subject || "Lecture") + (f.teacher ? " · " + esc(f.teacher) : "") + '</h3><span class="meta">' + lab(f.date) + (f.topic ? " · " + esc(f.topic) : "") + '</span><div class="meta" style="margin:8px 0">1 = strongly disagree, 5 = strongly agree</div>' +
        DIMS.map(function (x) { return rateRow(f.id, x[0], x[1]); }).join("") + '<textarea class="field" id="fbc' + f.id + '" rows="2" maxlength="400" placeholder="Anything to add? (optional, anonymous)"></textarea><button class="btn" data-act="fbsend" data-id="' + f.id + '">' + ic("send", 16) + "Send feedback</button></div>";
    }).join("");
  }
  async function fbResults(id) {
    var r = await api("GET", "/classroom/feedback/" + id + "/results"), f = r.form;
    var h = '<div class="card fade"><div class="row"><h3>' + esc(f.subject || "Lecture") + (f.teacher ? " · " + esc(f.teacher) : "") + " · " + lab(f.date) + '</h3><button class="btn ghost sm" data-act="fbres" data-id="0" aria-label="Close results">' + ic("x", 14) + "</button></div>";
    if (!r.avg) return h + '<div class="meta">No responses yet (0 of ' + r.students + " students).</div></div>";
    h += '<div class="meta" style="margin-bottom:8px">' + r.responses + " of " + r.students + " students responded</div>" + DIMS.map(function (x) { return '<div class="mrow"><span class="nm" style="width:190px;white-space:normal">' + x[1] + "</span>" + bar(Math.round(r.avg[x[0]] / 5 * 100)) + '<span class="pc">' + r.avg[x[0]] + "</span></div>"; }).join("");
    h += '<div class="meta" style="margin-top:10px"><b>Overall ratings:</b> ' + r.distribution.map(function (n, i) { return (i + 1) + "★ " + n; }).join(" · ") + "</div>";
    if (r.comments.length) h += '<h3 style="margin:14px 0 6px">Comments</h3>' + r.comments.map(function (c) { return '<div class="cmt">' + esc(c.text) + "</div>"; }).join("");
    return h + "</div>";
  }

  /* ---------- subject comparison ---------- */
  async function vCompare() {
    var d = await api("GET", "/classroom/compare"), cr = isCR(), h = "", min = d.min_pct;
    if (!d.subjects.length || d.subjects.every(function (s) { return s.avg === null; })) return empty("chart", "No attendance data yet", "Once attendance is marked, subjects are compared here.");
    if (d.best) h += '<div class="tiles">' + tile("trophy", "Best attended", esc(d.best), "good") + tile("alert", "Needs attention", esc(d.weakest), "warn") + "</div>";
    h += '<div class="card"><h3 style="margin-bottom:12px">' + (cr ? "Class average by subject" : "You vs the class") + '</h3>' + d.subjects.slice().sort(function (a, b) { return (b.avg === null ? -1 : b.avg) - (a.avg === null ? -1 : a.avg); }).map(function (s) {
      return '<div class="cmpr"><div class="row nw"><b>' + esc(s.name) + '</b><span class="meta">' + s.classes + " class" + (s.classes === 1 ? "" : "es") + (cr ? " · " + s.below + " below " + min + "%" : s.rank ? " · rank " + s.rank : "") + "</span></div>" +
        '<div class="mrow"><span class="nm">Class</span>' + bar(s.avg) + '<span class="pc">' + (s.avg === null ? "–" : s.avg + "%") + "</span></div>" +
        (cr ? "" : '<div class="mrow"><span class="nm">You</span>' + bar(s.mine) + '<span class="pc">' + (s.mine === null || s.mine === undefined ? "–" : s.mine + "%") + "</span></div>") + "</div>";
    }).join("") + "</div>";
    if (cr && d.heat) {
      var cls = function (v) { return v === null ? "n" : v >= min ? "g" : v >= min - 15 ? "a" : "r"; };
      h += '<h2 class="h2">Student × subject heatmap</h2><div class="card scroll"><table class="heat"><thead><tr><th>Roll</th><th>Name</th>' + d.subjects.map(function (s) { return "<th>" + esc(s.name) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        d.heat.map(function (r) { return "<tr><td>" + esc(r.roll || "–") + "</td><td style=\"white-space:nowrap\">" + esc(r.name) + "</td>" + r.cells.map(function (v) { return '<td><span class="hc ' + cls(v) + '">' + (v === null ? "·" : v + "%") + "</span></td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>" +
        '<div class="legend"><span><i style="background:var(--present)"></i>' + min + "% or more</span><span><i style=\"background:var(--late)\"></i>Within 15 points</span><span><i style=\"background:var(--absent)\"></i>Low</span></div>";
    }
    return h;
  }

  /* ---------- class location card (Account, CR) ---------- */
  function geoCard(g) {
    g = g || { set: false };
    var h = '<div class="card"><h3>' + ic("pin", 18) + " Class location</h3><div class=\"meta\" style=\"margin:4px 0 10px\">Stand in the classroom and save its location. Then you can let students mark attendance <b>only when they are inside this area</b> (choose “Code + location” or “Location only” when you open attendance).</div>";
    if (g.set) h += '<div class="hint">' + ic("check", 20) + "<div><b>" + (g.label ? esc(g.label) : "Location saved") + "</b><br>Students must be within <b>" + g.radius + ' m</b>. <a href="https://www.google.com/maps?q=' + g.lat + "," + g.lng + '" target="_blank" rel="noopener noreferrer">View on map</a></div></div>';
    h += '<div class="grid2" style="margin-top:10px"><div><label class="lbl" for="geo_l">Place name</label><input class="field" id="geo_l" maxlength="60" placeholder="e.g. CS Block, Room 12" value="' + esc(g.label || "") + '"></div><div><label class="lbl" for="geo_r">Allowed distance</label><select class="field" id="geo_r">' +
      [50, 100, 150, 200, 300, 500].map(function (n) { return '<option value="' + n + '"' + (n === (g.radius || 100) ? " selected" : "") + ">" + n + " m</option>"; }).join("") + '</select></div></div><div class="fl" style="margin:0"><button class="btn" data-act="geoset">' + ic("pin", 16) + (g.set ? "Update to my current location" : "Use my current location") + "</button>" + (g.set ? '<button class="btn ghost danger" data-act="geoclear">Remove</button>' : "") + '</div><div class="meta" style="margin-top:10px">Phone GPS can be off by 10–30 m indoors, so keep the distance at 100 m or more. Location is checked when a student taps the button and is never tracked afterwards.</div></div>';
    return h;
  }

  /* ---------- router ---------- */
  var VIEW = { status: vStatus, coverage: vCoverage, lectures: vLectures, notes: vNotes, duties: vDuties, booking: vBooking, feedback: vFeedback, compare: vCompare };
  async function view() { return pill() + '<div class="fade">' + (await VIEW[cl.tab]()) + "</div>"; }

  /* ---------- actions ---------- */
  function act(a, b, id) {
    switch (a) {
      case "clt": cl.tab = b.dataset.v; cl.fbRes = null; return render();
      case "cldate": cl.date = b.dataset.d === "0" ? "" : shiftDay(cl.date || today(), +b.dataset.d); return render();
      case "clst": return (async function () {
        var tt = +b.dataset.tt, ac = b.dataset.a, date = cl.date || today(), body = { tt_id: tt, date: date, action: ac }, f;
        if (ac === "cancel") { f = await dialog({ title: "Cancel “" + b.dataset.t + "”?", text: "Students get an important alert right away.", fields: [{ label: "Reason (shown to students)", placeholder: "e.g. Sir is unwell" }], ok: "Cancel class", danger: true }); if (!f) return; body.note = f[0]; }
        if (ac === "reschedule") { f = await dialog({ title: "Reschedule “" + b.dataset.t + "”", fields: [{ label: "New date", type: "date", value: date }, { label: "Start time (optional)", type: "time" }, { label: "End time (optional)", type: "time" }, { label: "New room (optional)" }, { label: "Reason (optional)" }], ok: "Reschedule" }); if (!f) return; body.new_date = f[0]; body.new_start = f[1]; body.new_end = f[2]; body.new_room = f[3]; body.note = f[4]; }
        if (ac === "room") { f = await dialog({ title: "Change classroom", text: "Everyone gets a room-change alert.", fields: [{ label: "New room", placeholder: "e.g. Lab 2" }, { label: "Applies to", type: "select", options: [{ v: "today", t: "This day only" }, { v: "permanent", t: "From now on (update timetable)" }], value: "today" }], ok: "Change room" }); if (!f || !f[0]) return; body.new_room = f[0]; body.scope = f[1]; }
        await api("POST", "/classroom/status", body); toast(ac === "reset" ? "Back to automatic" : "Updated"); return render();
      })();
      case "clopen": cl.open = cl.open === id ? "" : id; return render();
      case "cltopic": return api("PUT", "/classroom/topics/" + id, { status: b.dataset.s }).then(function () { return render(); });
      case "cltdel": return api("DELETE", "/classroom/topics/" + id).then(function () { return render(); });
      case "cladd": return api("POST", "/classroom/topics", { subject_id: id, text: val("ctx" + id) }).then(function (r) { toast(r.added + " topic" + (r.added === 1 ? "" : "s") + " added"); cl.open = String(id); return render(); });
      case "lgf": cl.lecF = b.dataset.v; return render();
      case "lgform": cl.lecForm = !cl.lecForm; return render();
      case "lgsave": return api("POST", "/classroom/lectures", { date: val("lg_d"), subject_id: val("lg_s"), teacher: val("lg_t"), kind: val("lg_k"), t_start: val("lg_a"), t_end: val("lg_b"), substitute_for: val("lg_f"), reason: val("lg_r"), topic: val("lg_p"), topic_id: val("lg_i"), status: val("lg_m") })
        .then(function () { toast("Lecture saved"); cl.lecForm = false; return render(); });
      case "lgdel": return (async function () { if (!(await confirmD("Delete this entry?", ""))) return; await api("DELETE", "/classroom/lectures/" + id); return render(); })();
      case "ntform": cl.noteForm = !cl.noteForm; return render();
      case "ntadd": return api("POST", "/classroom/notes", { subject_id: val("nt_s"), date: val("nt_d"), title: val("nt_t") }).then(function () { cl.noteForm = false; return render(); });
      case "ntlink": return (async function () { var f = await dialog({ title: "Notes link", text: "Paste the Google Drive, OneDrive or any link to the notes.", fields: [{ label: "Link", value: b.dataset.u, placeholder: "https://…" }, { label: "Title (optional)", value: b.dataset.t }], ok: "Save" }); if (!f) return; await api("PUT", "/classroom/notes/" + id, { url: f[0], title: f[1] }); toast(f[0] ? "Saved. Students were notified." : "Link removed"); return render(); })();
      case "ntreq": return api("POST", "/classroom/notes/" + id + "/request", {}).then(function (r) { toast(r.requested ? "Request sent to your CR" : "Request withdrawn"); return render(); });
      case "ntdel": return (async function () { if (!(await confirmD("Delete this row?", ""))) return; await api("DELETE", "/classroom/notes/" + id); return render(); })();
      case "duadd": return api("POST", "/classroom/duties", { name: b.dataset.q || val("du_n"), kind: b.dataset.q ? "daily" : val("du_k") }).then(function () { toast("Duty added"); return render(); });
      case "dudel": return (async function () { if (!(await confirmD("Delete “" + b.dataset.n + "”?", "The rotation for this duty will be removed."))) return; await api("DELETE", "/classroom/duties/" + id); return render(); })();
      case "duswap": return (async function () {
        var st = await api("GET", "/students"), opts = [{ v: "", t: "Automatic rotation" }].concat(st.items.map(function (s) { return { v: s.id, t: (s.roll ? s.roll + " · " : "") + s.name }; }));
        var f = await dialog({ title: b.dataset.n + " · " + b.dataset.l, text: "Swap who is on duty for this slot.", fields: [{ label: "Student", type: "select", options: opts, value: "" }], ok: "Save" }); if (!f) return;
        await api("POST", "/classroom/duties/" + id + "/swap", { period: b.dataset.p, user_id: f[0] || null }); toast("Updated"); return render();
      })();
      case "bkdate": cl.bdate = shiftDay(cl.bdate || today(), +b.dataset.d); if (cl.bdate < today()) cl.bdate = today(); return render();
      case "bkadd": return api("POST", "/classroom/bookables", { name: b.dataset.q || val("bk_n"), kind: b.dataset.q ? (/lab/i.test(b.dataset.q) ? "Lab" : /project/i.test(b.dataset.q) ? "Projector" : /room/i.test(b.dataset.q) ? "Room" : "Equipment") : val("bk_k") }).then(function () { toast("Added"); return render(); });
      case "bkrm": return (async function () { if (!(await confirmD("Remove “" + b.dataset.n + "”?", "Its bookings will be deleted too."))) return; await api("DELETE", "/classroom/bookables/" + id); return render(); })();
      case "bkbook": return (async function () {
        var f = await dialog({ title: (isCR() ? "Book " : "Request ") + b.dataset.n, text: isCR() ? "" : "The CR will approve your request.", fields: [{ label: "Date", type: "date", value: cl.bdate || today() }, { label: "From", type: "time" }, { label: "To", type: "time" }, { label: "What is it for?", placeholder: "e.g. Project presentation practice" }], ok: isCR() ? "Book" : "Send request" }); if (!f) return;
        var r = await api("POST", "/classroom/bookings", { bookable_id: id, date: f[0], start: f[1], end: f[2], purpose: f[3] }); toast(r.status === "approved" ? "Booked" : "Request sent. You will be notified."); cl.bdate = f[0]; return render();
      })();
      case "bkset": return api("PUT", "/classroom/bookings/" + id, { status: b.dataset.s }).then(function () { toast("Done"); return render(); });
      case "fbnew": return api("POST", "/classroom/feedback/forms", { subject_id: val("fb_s"), date: val("fb_d"), teacher: val("fb_t"), topic: val("fb_p") }).then(function (r) { toast(r.existing ? "That request already exists (reopened)" : "Students have been notified"); return render(); });
      case "fbres": cl.fbRes = id === "0" ? null : id; return render();
      case "fbopen": return api("PUT", "/classroom/feedback/" + id, { open: b.dataset.o === "1" }).then(function () { return render(); });
      case "fbdel": return (async function () { if (!(await confirmD("Delete this request?", "All its responses will be deleted."))) return; await api("DELETE", "/classroom/feedback/" + id); cl.fbRes = null; return render(); })();
      case "clrate": { var g = b.parentNode, v = +b.dataset.v; g.dataset.val = v; Array.prototype.forEach.call(g.children, function (x) { x.classList.toggle("on", +x.dataset.v <= v); }); return Promise.resolve(); }
      case "fbsend": return (function () {
        var box = b.closest(".fbform"), body = { comment: val("fbc" + id) }, miss = false;
        DIMS.forEach(function (x) { var el = box.querySelector('.rt[data-k="' + x[0] + '"]'); body[x[0]] = +el.dataset.val; if (!body[x[0]]) miss = true; });
        if (miss) return Promise.resolve(toast("Please rate every line from 1 to 5"));
        return api("POST", "/classroom/feedback/" + id + "/submit", body).then(function () { toast("Thank you! Your feedback is anonymous."); return render(); });
      })();
      case "geoset": return (async function () {
        var p = await getPos();
        if (p.accuracy > 100 && !(await dialog({ title: "GPS is not accurate", text: "Your location is only accurate to about " + Math.round(p.accuracy) + " m. Go near a window or outside for a better reading, or save anyway.", ok: "Save anyway" }))) return;
        await api("PUT", "/classroom/geo", { lat: p.latitude, lng: p.longitude, radius: val("geo_r"), label: val("geo_l") });
        cfg = await api("GET", "/settings"); toast("Class location saved (GPS ±" + Math.round(p.accuracy) + " m)"); return render();
      })();
      case "geoclear": return (async function () { if (!(await confirmD("Remove class location?", "Location-based attendance will stop working until you save it again.", "Remove"))) return; await api("PUT", "/classroom/geo", { clear: true }); cfg = await api("GET", "/settings"); return render(); })();
    }
  }
  function change(t) {
    if (t.id === "lg_s") { var sel = $("lg_i"); if (sel) sel.innerHTML = topicOpts(cl.pending, t.value); return true; }
    if (t.id === "lg_k") { var sb = $("lg_sub"); if (sb) sb.style.display = t.value === "substitute" ? "block" : "none"; return true; }
    return false;
  }
  window.CLASSROOM = { view: view, act: act, change: change, geoCard: geoCard, todayCards: todayCards };
})();
