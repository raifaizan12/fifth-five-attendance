"use strict";
// University-branded PDF and Excel reports. Every report is built once as a plain "doc" and rendered to either format.
// Loaded on first use so a problem in these libraries can never stop the portal (login etc.) from starting.
const lazy = (name) => { let m; return () => (m = m || require(name)); };
const getPdfkit = lazy("pdfkit"), getExcel = lazy("exceljs");

const UNI = "The Islamia University of Bahawalpur", DEPT = "Department of Information Technology", PORTAL = "BS IT 5M (2024-28)";
const BRAND = "#087f87", INK = "#18394c", RED = "#b93851";

module.exports = function (d) {
  const { q, one, today, intId, validDate, byRoll, settings, A, need } = d;
  const pct = (a, b) => (b ? Math.round(a / b * 100) : null);
  const lastDay = (m) => { const [y, mo] = m.split("-").map(Number); return m + "-" + String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0"); };
  const needMore = (att, total, min) => { if(min===100)return att===total?0:"Not attainable"; const n = Math.ceil((min * total / 100 - att) / (1 - min / 100)); return n > 0 ? n : 0; };
  const studentsList = async () => (await q("SELECT id,name,roll FROM users WHERE role='student'")).sort(byRoll);
  const stamp = () => `generated ${today()}`;

  async function attAgg(from, to, sid) {
    const rows = await q(`SELECT user_id,subject_id,COUNT(*) FILTER (WHERE status='P')::int AS p,COUNT(*) FILTER (WHERE status='L')::int AS l,COUNT(*) FILTER (WHERE status='A')::int AS a,COUNT(*) FILTER (WHERE status='E')::int AS e
      FROM attendance WHERE date>=$1 AND date<=$2 ${sid ? "AND subject_id=$3" : ""} GROUP BY user_id,subject_id`, sid ? [from, to, sid] : [from, to]);
    const held = await q(`SELECT subject_id,COUNT(DISTINCT date)::int AS n FROM attendance WHERE date>=$1 AND date<=$2 ${sid ? "AND subject_id=$3" : ""} GROUP BY subject_id`, sid ? [from, to, sid] : [from, to]);
    const subs = await q("SELECT id,name FROM subjects ORDER BY lower(name)");
    const by = new Map();
    rows.forEach((r) => { if (!by.has(r.user_id)) by.set(r.user_id, new Map()); by.get(r.user_id).set(r.subject_id, r); });
    return { by, held: new Map(held.map((h) => [h.subject_id, h.n])), subs: sid ? subs.filter((s) => s.id === sid) : subs.filter((s) => held.some((h) => h.subject_id === s.id)) };
  }
  const tot = (m, subs) => { const t = { p: 0, l: 0, a: 0, e: 0 }; (m ? subs : []).forEach((s) => { const r = m.get(s.id); if (r) { t.p += r.p; t.l += r.l; t.a += r.a; t.e += r.e; } }); t.pct = pct(t.p + t.l, t.p + t.l + t.a); return t; };

  const builders = {
    // ---- attendance summary / subject-wise / custom date range ----
    async attendance(p) {
      const min = (await settings()).min_pct, to = p.to, from = p.from, sid = p.subject_id;
      const sub = sid ? await one("SELECT name FROM subjects WHERE id=$1", [sid]) : null;
      const [st, ag] = [await studentsList(), await attAgg(from, to, sid)];
      const sections = [];
      const per = st.map((s) => ({ s, t: tot(ag.by.get(s.id), ag.subs), m: ag.by.get(s.id) }));
      if (!sid && ag.subs.length) {
        const rows = ag.subs.map((x) => { const ps = per.map((r) => { const y = r.m && r.m.get(x.id); return y ? pct(y.p + y.l, y.p + y.l + y.a) : null; }).filter((v) => v !== null); return [x.name, ag.held.get(x.id) || 0, ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : null, ps.filter((v) => v < min).length]; });
        sections.push({ heading: "Subject summary", table: { head: ["Subject", "Classes held", "Class average %", "Students below " + min + "%"], rows, pct: [2], min } });
        sections.push({ chart: { title: "Class average attendance by subject", items: rows.filter((r) => r[2] !== null).map((r) => ({ label: r[0], value: r[2] })), unit: "%", min } });
      }
      const one1 = !!sid;
      const head = one1 ? ["Roll", "Name", "Present", "Late", "Absent", "Leave", "Attendance %"] : ["Roll", "Name"].concat(ag.subs.map((x) => x.name + " %"), ["Leave", "Overall %"]);
      const rows = per.map(({ s, t, m }) => one1 ? [s.roll || "", s.name, t.p, t.l, t.a, t.e, t.pct] : [s.roll || "", s.name].concat(ag.subs.map((x) => { const y = m && m.get(x.id); return y ? pct(y.p + y.l, y.p + y.l + y.a) : null; }), [t.e, t.pct]));
      const pc = one1 ? [6] : ag.subs.map((_, i) => 2 + i).concat([2 + ag.subs.length + 1]);
      sections.push({ heading: sid ? "Attendance by student" : "Attendance by student (percentage per subject)", table: { head, rows, pct: pc, min } });
      const low = per.filter((r) => r.t.pct !== null && r.t.pct < min).sort((a, b) => a.t.pct - b.t.pct);
      sections.push({ heading: `Students below ${min}%`, note: low.length ? "" : "Nobody is below the minimum. Well done!", table: low.length ? { head: ["Roll", "Name", "Overall %", "Absences", "Classes to attend to reach " + min + "%"], rows: low.map((r) => [r.s.roll || "", r.s.name, r.t.pct, r.t.a, needMore(r.t.p + r.t.l, r.t.p + r.t.l + r.t.a, min)]), pct: [2], min } : null });
      const all = per.reduce((a, r) => ({ p: a.p + r.t.p, l: a.l + r.t.l, a: a.a + r.t.a, e:a.e+r.t.e }), { p: 0, l: 0, a: 0,e:0 });
      const daily=await q(`SELECT date,COUNT(*) FILTER (WHERE status IN ('P','L'))::int AS attended,COUNT(*) FILTER (WHERE status<>'E')::int AS eligible FROM attendance WHERE date BETWEEN $1 AND $2 ${sid?"AND subject_id=$3":""} GROUP BY date ORDER BY date`,sid?[from,to,sid]:[from,to]);
      const chunk=Math.max(1,Math.ceil(daily.length/14)),trend=[];
      for(let i=0;i<daily.length;i+=chunk){const xs=daily.slice(i,i+chunk),a=xs.reduce((z,r)=>z+r.attended,0),b=xs.reduce((z,r)=>z+r.eligible,0);if(b)trend.push({label:xs[0].date+(xs.length>1?" to "+xs.at(-1).date:""),value:pct(a,b)});}
      sections.unshift({heading:"Attendance at a glance",metrics:[{label:"Present",value:all.p,color:"#168b65"},{label:"Late",value:all.l,color:"#ad760b"},{label:"Absent",value:all.a,color:RED},{label:"On leave",value:all.e,color:"#3679b4"}],note:"Present and late count toward attendance. Approved leave is excluded from the percentage."});
      if(trend.length)sections.splice(1,0,{chart:{title:"Attendance over time (recorded dates)",items:trend,unit:"%",min}});
      return { title: sid ? `Subject-wise Attendance Report: ${sub ? sub.name : ""}` : "Attendance Report", subtitle: `${from} to ${to} · minimum ${min}% · class average ${pct(all.p + all.l, all.p + all.l + all.a) ?? "–"}% · ${stamp()}`, file: "attendance", sections };
    },

    // ---- monthly attendance register ----
    async monthly(p) {
      const min = (await settings()).min_pct, m = p.month, from = m + "-01", to = lastDay(m), sid = p.subject_id;
      const st = await studentsList(), subs = (await q("SELECT id,name FROM subjects ORDER BY lower(name)")).filter((s) => !sid || s.id === sid);
      const sections = [];
      for (const s of subs) {
        const rows = await q("SELECT date,user_id,status FROM attendance WHERE subject_id=$1 AND date>=$2 AND date<=$3", [s.id, from, to]);
        const dates = [...new Set(rows.map((r) => r.date))].sort();
        if (!dates.length) continue;
        const cell = new Map(rows.map((r) => [r.user_id + "|" + r.date, r.status]));
        const L = { P: "P", L: "L", A: "A", E: "Lv" };
        const body = st.map((u) => { let a = 0, att = 0; const cs = dates.map((dt) => { const v = cell.get(u.id + "|" + dt); if (v === "A") a++; if (v === "P" || v === "L") att++; return v ? L[v] : ""; }); return [u.roll || "", u.name].concat(cs, [att, a, pct(att, att + a)]); });
        sections.push({ heading: `${s.name} · ${dates.length} class${dates.length === 1 ? "" : "es"} in ${m}`, table: { head: ["Roll", "Name"].concat(dates.map((x) => x.slice(8) + "/" + x.slice(5, 7)), ["Present", "Absent", "%"]), rows: body, pct: [dates.length + 4], min, mark: dates.length ? [2, 1 + dates.length] : [] } });
      }
      if (!sections.length) sections.push({ heading: "No attendance", note: "No attendance was recorded in this month." });
      return { title: "Monthly Attendance Report", subtitle: `${new Date(from + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })} · P = present, L = late, A = absent, Lv = on leave · ${stamp()}`, file: "monthly-attendance-" + m, sections, landscape: true };
    },

    // ---- individual student ----
    async student(p) {
      const u = await one("SELECT id,name,roll FROM users WHERE id=$1 AND role='student'", [p.student_id]);
      if (!u) throw Object.assign(new Error("Student not found"), { status: 404 });
      const min = (await settings()).min_pct, from = p.from, to = p.to;
      const ag = await attAgg(from, to, 0), m = ag.by.get(u.id), t = tot(m, ag.subs);
      const sections = [];
      sections.push({ heading: "Student", table: { head: ["Name", "Roll no.", "Overall attendance", "Present", "Late", "Absent", "On leave"], rows: [[u.name, u.roll || "–", t.pct, t.p, t.l, t.a, t.e]], pct: [2], min } });
      const sr = ag.subs.map((x) => { const y = m && m.get(x.id) || { p: 0, l: 0, a: 0, e: 0 }; return [x.name, y.p, y.l, y.a, y.e, pct(y.p + y.l, y.p + y.l + y.a)]; });
      if (sr.length) {
        sections.push({ heading: "Attendance by subject", table: { head: ["Subject", "Present", "Late", "Absent", "Leave", "Attendance %"], rows: sr, pct: [5], min } });
        sections.push({ chart: { title: "Attendance % by subject", items: sr.filter((r) => r[5] !== null).map((r) => ({ label: r[0], value: r[5] })), unit: "%", min } });
      }
      const abs = await q("SELECT a.date,s.name FROM attendance a JOIN subjects s ON s.id=a.subject_id WHERE a.user_id=$1 AND a.status='A' AND a.date>=$2 AND a.date<=$3 ORDER BY a.date DESC LIMIT 60", [u.id, from, to]);
      if (abs.length) sections.push({ heading: "Absences", table: { head: ["Date", "Subject"], rows: abs.map((r) => [r.date, r.name]) } });
      const ex = await q(`SELECT e.id,e.title,e.date,e.max_marks,COALESCE(s.name,'General') AS subject,m.score,(SELECT AVG(score) FROM marks WHERE exam_id=e.id) AS avg
        FROM marks m JOIN exams e ON e.id=m.exam_id LEFT JOIN subjects s ON s.id=e.subject_id WHERE m.user_id=$1 ORDER BY e.date`, [u.id]);
      if (ex.length) {
        sections.push({ heading: "Exam results", table: { head: ["Exam", "Subject", "Date", "Marks", "Out of", "Percentage", "Class average"], rows: ex.map((r) => [r.title, r.subject, r.date, r.score, r.max_marks, Math.round(r.score / r.max_marks * 100), r.avg === null ? "" : Math.round(r.avg * 10) / 10]), pct: [5] } });
        sections.push({ chart: { title: "Exam percentage", items: ex.map((r) => ({ label: r.title, value: Math.round(r.score / r.max_marks * 100) })), unit: "%" } });
      }
      const as = await q("SELECT a.title,a.subject,a.due,EXISTS(SELECT 1 FROM completions c WHERE c.assignment_id=a.id AND c.user_id=$1) AS done FROM assignments a ORDER BY a.due,a.id", [u.id]);
      if (as.length) sections.push({ heading: `Assignments (${as.filter((r) => r.done).length} of ${as.length} done)`, table: { head: ["Assignment", "Subject", "Due", "Status"], rows: as.map((r) => [r.title, r.subject, r.due, r.done ? "Done" : "Pending"]) } });
      const ls = await q("SELECT l.title,l.kind,l.max_marks,i.done,i.value FROM custom_list_items i JOIN custom_lists l ON l.id=i.list_id WHERE i.user_id=$1 ORDER BY l.created_at DESC", [u.id]);
      if (ls.length) sections.push({ heading: "Lists", table: { head: ["List", "Status / marks", "Note"], rows: ls.map((r) => [r.title, r.kind === "marks" ? (r.value === "" ? "Not graded" : r.value + " / " + r.max_marks) : r.done ? "Done" : "Pending", r.kind === "marks" ? "" : r.value]) } });
      return { title: `Student Report: ${u.name}`, subtitle: `Roll ${u.roll || "–"} · attendance ${from <= "2000-01-01" ? "all time" : from + " to " + to} · ${stamp()}`, file: "student-" + (u.roll || u.id), sections };
    },

    // ---- assignment completion ----
    async assignments() {
      const st = await studentsList(), n = st.length;
      const as = await q("SELECT a.id,a.title,a.subject,a.due,(SELECT COUNT(*)::int FROM completions c WHERE c.assignment_id=a.id) AS done FROM assignments a ORDER BY a.due,a.id");
      const done = await q("SELECT user_id,COUNT(*)::int AS c FROM completions GROUP BY user_id");
      const dm = new Map(done.map((r) => [r.user_id, r.c]));
      const sections = [];
      sections.push({ heading: "Completion by assignment", note: as.length ? "" : "No assignments yet.", table: as.length ? { head: ["Assignment", "Subject", "Due", "Completed", "Pending", "Completion %"], rows: as.map((a) => [a.title, a.subject, a.due, a.done, n - a.done, pct(a.done, n)]), pct: [5] } : null });
      if (as.length) sections.push({ chart: { title: "Completion % per assignment", items: as.slice(-14).map((a) => ({ label: a.title, value: pct(a.done, n) || 0 })), unit: "%" } });
      if (as.length) sections.push({ heading: "Completion by student", table: { head: ["Roll", "Name", "Completed", "Total", "Completion %"], rows: st.map((s) => [s.roll || "", s.name, dm.get(s.id) || 0, as.length, pct(dm.get(s.id) || 0, as.length)]), pct: [4] } });
      return { title: "Assignment Completion Report", subtitle: `${as.length} assignment${as.length === 1 ? "" : "s"} · ${n} students · ${stamp()}`, file: "assignment-completion", sections };
    },

    // ---- examination results ----
    async exams(p) {
      const st = await studentsList(), sections = [];
      if (p.exam_id) {
        const e = await one("SELECT e.id,e.title,e.date,e.max_marks,COALESCE(s.name,'General') AS subject FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id WHERE e.id=$1", [p.exam_id]);
        if (!e) throw Object.assign(new Error("Exam not found"), { status: 404 });
        const ms = new Map((await q("SELECT user_id,score FROM marks WHERE exam_id=$1", [e.id])).map((r) => [r.user_id, r.score]));
        const sc = [...ms.values()], avg = sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null;
        const ranked = st.filter((s) => ms.has(s.id)).sort((a, b) => ms.get(b.id) - ms.get(a.id));
        const rank = new Map(ranked.map((s, i) => [s.id, i + 1]));
        sections.push({ heading: "Summary", table: { head: ["Subject", "Date", "Out of", "Graded", "Average", "Highest", "Lowest"], rows: [[e.subject, e.date, e.max_marks, sc.length, avg === null ? "" : Math.round(avg * 10) / 10, sc.length ? Math.max(...sc) : "", sc.length ? Math.min(...sc) : ""]] } });
        sections.push({ heading: "Results", table: { head: ["Roll", "Name", "Marks", "Out of", "Percentage", "Rank"], rows: st.map((s) => [s.roll || "", s.name, ms.has(s.id) ? ms.get(s.id) : "Absent / not graded", e.max_marks, ms.has(s.id) ? Math.round(ms.get(s.id) / e.max_marks * 100) : "", rank.get(s.id) || ""]), pct: [4] } });
        const bk = [["90-100%", 90, 101], ["80-89%", 80, 90], ["70-79%", 70, 80], ["60-69%", 60, 70], ["50-59%", 50, 60], ["Below 50%", -1, 50]];
        sections.push({ chart: { title: "Marks distribution (students)", items: bk.map(([l, a, b]) => ({ label: l, value: sc.filter((x) => { const v = x / e.max_marks * 100; return v >= a && v < b; }).length })), unit: "" } });
        return { title: `Examination Result: ${e.title}`, subtitle: `${e.subject} · ${e.date} · ${stamp()}`, file: "result-" + e.title.replace(/[^\w]+/g, "-").slice(0, 30), sections };
      }
      const ex = await q(`SELECT e.id,e.title,e.date,e.max_marks,COALESCE(s.name,'General') AS subject,COUNT(m.score)::int AS n,AVG(m.score) AS avg,MAX(m.score) AS hi,MIN(m.score) AS lo
        FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id LEFT JOIN marks m ON m.exam_id=e.id GROUP BY e.id,e.title,e.date,e.max_marks,s.name ORDER BY e.date`);
      sections.push({ heading: "All examinations", note: ex.length ? "" : "No exams yet.", table: ex.length ? { head: ["Exam", "Subject", "Date", "Out of", "Graded", "Average", "Highest", "Lowest", "Average %"], rows: ex.map((e) => [e.title, e.subject, e.date, e.max_marks, e.n, e.avg === null ? "" : Math.round(e.avg * 10) / 10, e.hi ?? "", e.lo ?? "", e.avg === null ? null : Math.round(e.avg / e.max_marks * 100)]), pct: [8] } : null });
      const gr = ex.filter((e) => e.avg !== null);
      if (gr.length) sections.push({ chart: { title: "Class average % per exam", items: gr.map((e) => ({ label: e.title, value: Math.round(e.avg / e.max_marks * 100) })), unit: "%" } });
      const all = await q("SELECT m.user_id,m.score,e.max_marks FROM marks m JOIN exams e ON e.id=m.exam_id");
      const sm = new Map();
      all.forEach((r) => { const o = sm.get(r.user_id) || { n: 0, s: 0 }; o.n++; o.s += r.score / r.max_marks * 100; sm.set(r.user_id, o); });
      const rows = st.filter((s) => sm.has(s.id)).map((s) => [s.roll || "", s.name, sm.get(s.id).n, Math.round(sm.get(s.id).s / sm.get(s.id).n)]).sort((a, b) => b[3] - a[3]).map((r, i) => r.concat([i + 1]));
      if (rows.length) sections.push({ heading: "Overall exam average by student", table: { head: ["Roll", "Name", "Exams taken", "Average %", "Rank"], rows, pct: [3] } });
      return { title: "Examination Results Report", subtitle: stamp(), file: "exam-results", sections };
    },

    // ---- class performance charts ----
    async performance(p) {
      const min = (await settings()).min_pct, from = p.from, to = p.to, st = await studentsList(), ag = await attAgg(from, to, 0);
      const per = st.map((s) => ({ s, t: tot(ag.by.get(s.id), ag.subs) })).filter((r) => r.t.pct !== null);
      const sections = [];
      const avgOf = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
      sections.push({ heading: "Class at a glance", table: { head: ["Students", "Class attendance average", "Below " + min + "%", "Classes held", "Assignments", "Exams"], rows: [[st.length, avgOf(per.map((r) => r.t.pct)), per.filter((r) => r.t.pct < min).length, [...ag.held.values()].reduce((a, b) => a + b, 0), (await one("SELECT COUNT(*)::int AS n FROM assignments")).n, (await one("SELECT COUNT(*)::int AS n FROM exams")).n]], pct: [1] } });
      const sub = ag.subs.map((x) => ({ label: x.name, value: avgOf(per.map((r) => { const y = ag.by.get(r.s.id) && ag.by.get(r.s.id).get(x.id); return y ? pct(y.p + y.l, y.p + y.l + y.a) : null; }).filter((v) => v !== null)) })).filter((x) => x.value !== null);
      if (sub.length) sections.push({ chart: { title: "Attendance average by subject", items: sub, unit: "%", min } });
      const bk = [["95-100%", 95, 101], ["85-94%", 85, 95], ["75-84%", 75, 85], ["65-74%", 65, 75], ["50-64%", 50, 65], ["Below 50%", -1, 50]];
      sections.push({ chart: { title: "How students are distributed by attendance", items: bk.map(([l, a, b]) => ({ label: l, value: per.filter((r) => r.t.pct >= a && r.t.pct < b).length })), unit: "" } });
      const ex = await q("SELECT e.title,AVG(m.score/e.max_marks*100) AS avg FROM exams e JOIN marks m ON m.exam_id=e.id GROUP BY e.id,e.title,e.date ORDER BY e.date");
      if (ex.length) sections.push({ chart: { title: "Exam average % per exam", items: ex.map((e) => ({ label: e.title, value: Math.round(e.avg) })), unit: "%" } });
      const as = await q("SELECT a.title,(SELECT COUNT(*)::int FROM completions c WHERE c.assignment_id=a.id) AS n FROM assignments a ORDER BY a.due,a.id");
      if (as.length && st.length) sections.push({ chart: { title: "Assignment completion %", items: as.slice(-12).map((a) => ({ label: a.title, value: pct(a.n, st.length) || 0 })), unit: "%" } });
      const sorted = per.slice().sort((a, b) => b.t.pct - a.t.pct);
      if (sorted.length) {
        sections.push({ heading: "Top 5 by attendance", table: { head: ["Roll", "Name", "Attendance %"], rows: sorted.slice(0, 5).map((r) => [r.s.roll || "", r.s.name, r.t.pct]), pct: [2], min } });
        sections.push({ heading: "Needs attention (lowest 5)", table: { head: ["Roll", "Name", "Attendance %"], rows: sorted.slice(-5).reverse().map((r) => [r.s.roll || "", r.s.name, r.t.pct]), pct: [2], min } });
      }
      return { title: "Class Performance Report", subtitle: `Attendance ${from <= "2000-01-01" ? "all time" : from + " to " + to} · ${stamp()}`, file: "class-performance", sections };
    },

    // ---- custom list ----
    async list(p) {
      const l = await one("SELECT * FROM custom_lists WHERE id=$1", [p.list_id]);
      if (!l) throw Object.assign(new Error("List not found"), { status: 404 });
      const rows = (await q("SELECT u.id,u.name,u.roll,i.done,i.value FROM custom_list_items i JOIN users u ON u.id=i.user_id WHERE i.list_id=$1", [l.id])).sort(byRoll);
      const isM = l.kind === "marks", done = rows.filter((r) => (isM ? r.value !== "" : r.done)).length;
      const sections = [{ heading: "Summary", table: { head: ["Students on list", isM ? "Graded" : "Done", "Pending", isM ? "Average" : "Completion %"], rows: [[rows.length, done, rows.length - done, isM ? (done ? Math.round(rows.filter((r) => r.value !== "").reduce((a, r) => a + Number(r.value), 0) / done * 10) / 10 : "") : pct(done, rows.length)]], pct: isM ? [] : [3] } }];
      sections.push({ heading: "Details", table: { head: ["Roll", "Name", isM ? "Marks (out of " + l.max_marks + ")" : "Status", isM ? "" : "Note"].filter((h, i) => i < 3 || !isM), rows: rows.map((r) => isM ? [r.roll || "", r.name, r.value === "" ? "Not graded" : Number(r.value)] : [r.roll || "", r.name, r.done ? "Done" : "Pending", r.value]) } });
      if (!isM) sections.push({ chart: { title: "Done vs pending", items: [{ label: "Done", value: done }, { label: "Pending", value: rows.length - done }], unit: "" } });
      return { title: `List Report: ${l.title}`, subtitle: `${l.description ? l.description + " · " : ""}${l.due ? "due " + l.due + " · " : ""}${stamp()}`, file: "list-" + l.title.replace(/[^\w]+/g, "-").slice(0, 30), sections };
    }
  };

  // ---------- rendering ----------
  const S = (v) => String(v == null ? "" : v).replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022]/g, "?");
  const isNum = (v) => typeof v === "number" || (typeof v === "string" && /^[\d.,%\s\/-]+$/.test(v) && v.trim() !== "");
  const fmtCell = (t, ci, v) => (v === null || v === undefined || v === "" ? (t.pct && t.pct.includes(ci) ? "–" : "") : t.pct && t.pct.includes(ci) && typeof v === "number" ? v + "%" : v);

  async function renderPdf(doc) {
    const landscape = doc.landscape || doc.sections.some((s) => s.table && s.table.head.length > 9);
    const pd = new (getPdfkit())({ size: "A4", layout: landscape ? "landscape" : "portrait", margin: 36, bufferPages: true, info: { Title: S(doc.title), Author: PORTAL, Subject: UNI } });
    const chunks = [];
    pd.on("data", (c) => chunks.push(c));
    const done = new Promise((r) => pd.on("end", r));
    const W = pd.page.width - 72, X = 36, bottom = () => pd.page.height - 52;
    const ensure = (h) => { if (pd.y + h > bottom()) { pd.addPage(); pd.y = 36; return true; } return false; };

    // Institution-first letterhead, logo slot, and a distinct report title.
    pd.roundedRect(X,32,W,88,9).fill("#eef5f7");
    pd.rect(X,32,5,88).fill(BRAND);
    if(doc.logo)try{pd.image(doc.logo,X+12,46,{fit:[59,59],align:"center",valign:"center"});}catch(e){}
    const hx=doc.logo?X+82:X+14,hw=doc.logo?W-96:W-28;
    pd.font("Helvetica-Bold").fontSize(15).fillColor(INK).text(S(UNI),hx,43,{width:hw,align:"center"});
    pd.font("Helvetica").fontSize(10.5).fillColor("#405765").text(S(DEPT),hx,pd.y+4,{width:hw,align:"center"});
    pd.font("Helvetica-Bold").fontSize(10.5).fillColor(BRAND).text(S(PORTAL),hx,pd.y+4,{width:hw,align:"center"});
    pd.font("Helvetica-Bold").fontSize(17).fillColor(INK).text(S(doc.title),X,135,{width:W});
    pd.font("Helvetica").fontSize(9).fillColor("#536b7a").text(S(doc.subtitle),X,pd.y+4,{width:W});
    pd.y+=14;
    const drawMetrics = ms => {
      ensure(72);const y=pd.y,gap=8,w=(W-(ms.length-1)*gap)/ms.length;
      ms.forEach((m,i)=>{const x=X+i*(w+gap);pd.roundedRect(x,y,w,58,7).fill("#f0f5f7");pd.rect(x,y,4,58).fill(m.color||BRAND);pd.font("Helvetica").fontSize(9).fillColor("#405765").text(S(m.label),x+11,y+9,{width:w-18});pd.font("Helvetica-Bold").fontSize(23).fillColor(m.color||INK).text(S(m.value),x+11,y+24,{width:w-18});});
      pd.y=y+66;
    };
    const drawTable = (t, section) => {
      const nc = t.head.length;
      const w = t.head.map((h, ci) => { const len = Math.max(String(h).length * 0.7, ...t.rows.slice(0, 60).map((r) => String(r[ci] == null ? "" : r[ci]).length)); return Math.min(Math.max(len, 4), 30); });
      const dateCols = t.mark ? Array.from({ length: Math.max(0, t.mark[1] - t.mark[0] + 1) }, (_, i) => t.mark[0] + i) : [];
      dateCols.forEach((ci) => { w[ci] = 4.4; });
      const sum = w.reduce((a, b) => a + b, 0), cw = w.map((x) => x / sum * W);
      const fs = nc > 14 ? 6.5 : nc > 9 ? 7.5 : 8.5, pad = 3;
      const al = t.head.map((h, ci) => (t.rows.length && t.rows.every((r) => r[ci] === "" || r[ci] == null || isNum(r[ci]) || (dateCols.includes(ci) && String(r[ci]).length <= 2)) ? "center" : "left"));
      const header = () => {
        pd.font("Helvetica-Bold").fontSize(fs);
        const hh = Math.max(...t.head.map((h, ci) => pd.heightOfString(S(h), { width: cw[ci] - pad * 2 }))) + 8;
        if (pd.y + hh + 20 > bottom()) { pd.addPage(); pd.y = 36; }
        const y = pd.y; pd.rect(X, y, W, hh).fill(INK);
        let x = X; t.head.forEach((h, ci) => { pd.fillColor("#fff").text(S(h), x + pad, y + 4, { width: cw[ci] - pad * 2, align: al[ci] }); x += cw[ci]; });
        pd.y = y + hh;
      };
      header();
      t.rows.forEach((r, ri) => {
        pd.font("Helvetica").fontSize(fs);
        const cells = r.map((v, ci) => S(fmtCell(t, ci, v)));
        const rh = Math.max(...cells.map((c, ci) => pd.heightOfString(c, { width: cw[ci] - pad * 2 }))) + 6;
        if (pd.y + rh > bottom()) { pd.addPage(); pd.y = 36; header(); pd.font("Helvetica").fontSize(fs); }
        const y = pd.y; if (ri % 2) pd.rect(X, y, W, rh).fill("#f2f7f8");
        let x = X;
        cells.forEach((c, ci) => {
          const raw = r[ci], isP = t.pct && t.pct.includes(ci) && typeof raw === "number", low = isP && t.min && raw < t.min;
          const att = dateCols.includes(ci);
          let col = low ? RED : "#222", font = low ? "Helvetica-Bold" : "Helvetica";
          if (att) { if (c === "A") { col = RED; font = "Helvetica-Bold"; } else if (c === "L") col = "#b7791f"; else if (c === "Lv") col = "#2b6cb0"; }
          pd.font(font).fillColor(col).text(c, x + pad, y + 3, { width: cw[ci] - pad * 2, align: al[ci] });
          x += cw[ci];
        });
        pd.moveTo(X, y + rh).lineTo(X + W, y + rh).lineWidth(0.3).strokeColor("#d5e2e7").stroke();
        pd.y = y + rh;
      });
    };

    const drawChart = (c) => {
      if (!c.items.length) return;
      const max = Math.max(c.unit === "%" ? 100 : 0, ...c.items.map((i) => i.value), 1), lw = Math.min(170, W * 0.32), bw = W - lw - 60;
      ensure(30 + c.items.length * 18);
      pd.font("Helvetica-Bold").fontSize(10).fillColor(INK).text(S(c.title), X, pd.y + 6, { width: W });
      pd.y += 6;
      c.items.forEach((it) => {
        ensure(18);
        const y = pd.y;
        pd.font("Helvetica").fontSize(8.5).fillColor("#333").text(S(it.label), X, y + 2, { width: lw - 8, height: 12, ellipsis: true, lineBreak: false });
        pd.roundedRect(X + lw, y + 1, bw, 11,4).fill("#e5eef1");
        const w = Math.max(0, it.value / max * bw);
        if(w>0)pd.rect(X + lw, y + 1, w, 11).fill(c.min && it.value < c.min ? RED : BRAND);
        if(c.min && c.unit==="%"){const tx=X+lw+bw*c.min/100;pd.moveTo(tx,y).lineTo(tx,y+13).lineWidth(.8).strokeColor(INK).stroke();}
        pd.font("Helvetica-Bold").fontSize(8.5).fillColor("#222").text(it.value + (c.unit || ""), X + lw + bw + 6, y + 2, { width: 50, lineBreak: false });
        pd.y = y + 17;
      });
      pd.y += 6;
    };

    for (const s of doc.sections) {
      if (s.heading) { ensure(46); pd.font("Helvetica-Bold").fontSize(11).fillColor(BRAND).text(S(s.heading), X, pd.y + 8, { width: W }); pd.y += 4; }
      if(s.metrics)drawMetrics(s.metrics);
      if (s.note) { pd.font("Helvetica").fontSize(9).fillColor("#666").text(S(s.note), X, pd.y + 2, { width: W }); }
      if (s.table) { pd.y += 3; drawTable(s.table, s); }
      if (s.chart) drawChart(s.chart);
    }
    if(doc.signature){
      ensure(80);const y=pd.y+8;
      pd.image(doc.signature,X+W-145,y,{fit:[140,42],align:"center",valign:"center"});
      pd.font("Helvetica").fontSize(9).fillColor(INK).text("Class Representative",X+W-145,y+46,{width:140,align:"center"});
    }
    const range = pd.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      pd.switchToPage(range.start + i);
      pd.page.margins.bottom = 0;
      pd.moveTo(X, pd.page.height - 38).lineTo(X + W, pd.page.height - 38).lineWidth(0.5).strokeColor("#c9cbe0").stroke();
      pd.font("Helvetica").fontSize(7.5).fillColor("#777").text(S(`${UNI} · ${DEPT} · ${PORTAL}`), X, pd.page.height - 32, { width: W * 0.8, lineBreak: false });
      pd.text(`Page ${i + 1} of ${range.count}`, X + W - 80, pd.page.height - 32, { width: 80, align: "right", lineBreak: false });
    }
    pd.end();
    await done;
    return Buffer.concat(chunks);
  }

  async function renderXlsx(doc) {
    const wb = new (getExcel().Workbook)();
    wb.creator = PORTAL; wb.created = new Date();
    const used = new Set(), sheets = [];
    const logoId=doc.logo?wb.addImage({buffer:doc.logo,extension:"png"}):null;
    let n = 0;
    doc.sections.forEach((s) => {
      const t = s.table || (s.metrics ? {head:["Metric","Count"],rows:s.metrics.map(x=>[x.label,x.value])} : null) || (s.chart ? { head: [s.chart.title, "Value"], rows: s.chart.items.map((i) => [i.label, i.value]), pct: s.chart.unit === "%" ? [1] : [], min: s.chart.min } : null);
      if (!t) return;
      let name = String(s.heading || (s.chart && s.chart.title) || "Sheet" + (++n)).replace(/[\\\/\?\*\[\]:]/g, " ").slice(0, 28).trim() || "Sheet";
      let k = 2, base = name; while (used.has(name.toLowerCase())) name = base.slice(0, 25) + " " + k++;
      used.add(name.toLowerCase());
      sheets.push({ name, t, chart:s.chart, heading: s.heading || (s.chart && s.chart.title) });
    });
    if (!sheets.length) sheets.push({ name: "Report", t: { head: ["Note"], rows: [["No data"]] }, heading: "" });
    sheets.forEach(({ name, t, heading, chart }) => {
      const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 7 }], pageSetup: { orientation: t.head.length > 7 ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
      const nc = Math.max(t.head.length, 4);
      const band = (r, text, size, bold, color) => { const start=logoId!==null&&r<=3?2:1;ws.mergeCells(r,start,r,nc); const c = ws.getCell(r,start); c.value=text;c.font={size,bold,color:{argb:color}};c.alignment={horizontal:"center",vertical:"middle",wrapText:true};c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFEAF3F5"}};ws.getRow(r).height=r===4||r===5?32:size+10; };
      band(1, UNI, 16, true, "FF18394C"); band(2, DEPT, 12, false, "FF405765"); band(3, PORTAL, 12, true, "FF087F87");
      if(logoId!==null)ws.addImage(logoId,{tl:{col:0.12,row:0.25},ext:{width:48,height:48}}); band(4, doc.title, 14, true, "FF000000"); band(5, doc.subtitle, 9, false, "FF666666");
      if (heading) { ws.mergeCells(6, 1, 6, nc); const c = ws.getCell(6, 1); c.value = heading; c.font = { bold: true, size: 11, color: { argb: "FF087F87" } }; }
      const hr = ws.getRow(7);
      t.head.forEach((h, i) => { const c = hr.getCell(i + 1); c.value = String(h); c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF087F87" } }; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; c.border = { bottom: { style: "thin" } }; });
      hr.height = 30;
      t.rows.forEach((r, ri) => {
        const row = ws.getRow(8 + ri);
        r.forEach((v, ci) => {
          const c = row.getCell(ci + 1), isP = t.pct && t.pct.includes(ci) && typeof v === "number";
          c.value = v === null || v === undefined ? "" : v;
          if(ri%2)c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFF1F7F7"}};
          if (isP) { c.numFmt = '0"%"'; c.alignment = { horizontal: "center" }; if (t.min && v < t.min) { c.font = { bold: true, color: { argb: "FFC0392B" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDECEA" } }; } }
          else if (typeof v === "number") c.alignment = { horizontal: "center" };
          else if (v === "A") { c.font = { bold: true, color: { argb: "FFC0392B" } }; c.alignment = { horizontal: "center" }; }
          c.border = { bottom: { style: "hair", color: { argb: "FFCCCCCC" } } };
        });
      });
      t.head.forEach((h, i) => { const len = Math.max(String(h).length * 0.9, ...t.rows.slice(0, 200).map((r) => String(r[i] == null ? "" : r[i]).length)); ws.getColumn(i + 1).width = Math.min(Math.max(len + 2, 8), 42); });
      if(t.rows.length){
        ws.autoFilter={from:{row:7,column:1},to:{row:7,column:t.head.length}};
        if(chart&&chart.items.length)ws.addConditionalFormatting({ref:"B8:B"+(7+t.rows.length),rules:[{type:"dataBar",cfvo:[{type:"num",value:0},{type:"num",value:chart.unit==="%"?100:Math.max(1,...chart.items.map(i=>i.value))}],color:"FF087F87",gradient:false}]});
      }
      ws.getCell(`A${8 + t.rows.length + 1}`).value = `${UNI} · ${PORTAL}`;
      ws.getCell(`A${8 + t.rows.length + 1}`).font = { italic: true, size: 8, color: { argb: "FF888888" } };
    });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  const TYPES = { attendance: 1, subject: 1, monthly: 1, student: 1, assignments: 1, exams: 1, performance: 1, list: 1 };
  function register(app) {
    app.get("/api/reports/export", need, A(async (req, res) => {
      const cr = req.user.role === "cr", type = String(req.query.type || "attendance"), fmt = req.query.format === "xlsx" ? "xlsx" : "pdf";
      if (!TYPES[type]) return res.status(400).json({ error: "Unknown report type" });
      if (!cr && type !== "student") return res.status(403).json({ error: "Only the CR can download this report" });
      const to = validDate(req.query.to) ? req.query.to : today();
      const from = validDate(req.query.from) ? req.query.from : (type === "attendance" || type === "subject" ? to.slice(0, 8) + "01" : "2000-01-01");
      if (from > to) return res.status(400).json({ error: "The start date must be before the end date" });
      const p = { from, to, subject_id: intId(req.query.subject_id), month: /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || "") ? req.query.month : today().slice(0, 7), student_id: cr ? intId(req.query.student_id) : req.user.id, exam_id: intId(req.query.exam_id), list_id: intId(req.query.list_id) };
      if (type === "subject" && !p.subject_id) return res.status(400).json({ error: "Choose a subject" });
      if (type === "student" && !p.student_id) return res.status(400).json({ error: "Choose a student" });
      if (type === "list" && !p.list_id) return res.status(400).json({ error: "Choose a list" });
      let doc;
      try { doc = await builders[type === "subject" ? "attendance" : type](p); }
      catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
      const logo=await one("SELECT value FROM settings WHERE key='portal_logo'");
      if(logo)doc.logo=Buffer.from(logo.value,"base64");
      if(cr&&fmt==="pdf"&&req.query.signed==="1"){
       const sign=await one("SELECT asset FROM campus WHERE kind='signature' AND removed IS NULL AND owner=$1 ORDER BY id DESC LIMIT 1",[req.user.id]);
       if(!sign)return res.status(400).json({error:"Save your signature in Campus first."});
       doc.signature=Buffer.from(sign.asset.split(",")[1],"base64");
      }
      const buf = fmt === "pdf" ? await renderPdf(doc) : await renderXlsx(doc);
      const name = `BSIT5M-${doc.file}-${today()}.${fmt}`.replace(/[^\w.\-]+/g, "_");
      res.set({ "Content-Type": fmt === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" });
      res.send(buf);
    }));
  }
  return { register, builders, renderPdf, renderXlsx };
};
