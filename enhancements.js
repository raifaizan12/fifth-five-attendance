"use strict";
const SCHEMA = `
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS geo_lat DOUBLE PRECISION;
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS geo_lng DOUBLE PRECISION;
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS geo_radius INT;
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS geo_label TEXT NOT NULL DEFAULT '';
UPDATE open_sessions SET closed=true WHERE NOT closed AND (geo_lat IS NULL OR geo_lng IS NULL OR geo_radius IS NULL OR mode <> 'both');
CREATE TABLE IF NOT EXISTS attendance_reviews (
 id SERIAL PRIMARY KEY,user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
 date TEXT NOT NULL,reason TEXT NOT NULL,requested TEXT NOT NULL CHECK(requested IN ('P','L','A','E')),
 original TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),note TEXT NOT NULL DEFAULT '',
 created_at DOUBLE PRECISION NOT NULL, resolved_at DOUBLE PRECISION, resolved_by INT REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS attendance_review_pending ON attendance_reviews(user_id,subject_id,date) WHERE status='pending';
CREATE TABLE IF NOT EXISTS personal_tasks (
 id SERIAL PRIMARY KEY,user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,title TEXT NOT NULL,due TEXT NOT NULL DEFAULT '',
 priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal','high')),done BOOLEAN NOT NULL DEFAULT false,created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS class_polls (
 id SERIAL PRIMARY KEY,question TEXT NOT NULL,options TEXT NOT NULL,closed BOOLEAN NOT NULL DEFAULT false,created_at DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS class_poll_votes (
 poll_id INT NOT NULL REFERENCES class_polls(id) ON DELETE CASCADE,user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,choice INT NOT NULL,PRIMARY KEY(poll_id,user_id)
);
CREATE INDEX IF NOT EXISTS self_marks_user_idx ON self_marks(user_id,at DESC);
`;
module.exports = function(d) {
 const {app,q,one,need,needCR,A,intId,today,validDate,clean,settings,notify} = d;
 const fail = (res,message,status=400)=>res.status(status).json({error:message});
 app.get("/api/portal-logo", A(async(req,res)=>{
   const r=await one("SELECT value FROM settings WHERE key='portal_logo'");
   if(!r) return res.status(404).end();
   res.set({"Content-Type":"image/png","Cache-Control":"no-store"});res.send(Buffer.from(r.value,"base64"));
 }));
 app.put("/api/portal-logo", needCR, A(async(req,res)=>{
   if(req.body.clear===true) { await q("DELETE FROM settings WHERE key='portal_logo'");return res.json(await settings()); }
   const data=String(req.body.image||"");
   if(!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length>300000) return fail(res,"Upload a PNG logo under 220 KB after resizing.");
   const b=Buffer.from(data.split(",")[1],"base64");
   if(b.length<33||!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.toString("ascii",12,16)!=="IHDR"||b.readUInt32BE(16)<1||b.readUInt32BE(20)<1||b.readUInt32BE(16)>384||b.readUInt32BE(20)>384) return fail(res,"Invalid logo. Choose a smaller PNG image.");
   await q("INSERT INTO settings(key,value) VALUES('portal_logo',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[data.split(",")[1]]);
   res.json(await settings());
 }));
 app.get("/api/plus/sessions",needCR,A(async(req,res)=>{
   res.json(await q(`SELECT o.id,o.date,s.name AS subject,o.geo_label,o.geo_radius,o.opened_at,o.closes_at,o.closed,
     (SELECT COUNT(*)::int FROM self_marks m WHERE m.session_id=o.id) AS verified
     FROM open_sessions o JOIN subjects s ON s.id=o.subject_id WHERE o.geo_radius IS NOT NULL ORDER BY o.opened_at DESC LIMIT 60`));
 }));
 app.get("/api/plus/receipts",need,A(async(req,res)=>{
   const cr=req.user.role==="cr",sid=intId(req.query.session_id);
   if(cr&&!sid) return fail(res,"Choose an attendance session.");
   const rows=await q(`SELECT m.session_id,m.at,ROUND(m.distance::numeric)::int AS distance,ROUND(m.accuracy::numeric)::int AS accuracy,
     o.date,s.name AS subject,o.geo_label,o.geo_radius,u.name,u.roll,a.status
     FROM self_marks m JOIN open_sessions o ON o.id=m.session_id JOIN subjects s ON s.id=o.subject_id JOIN users u ON u.id=m.user_id
     LEFT JOIN attendance a ON a.user_id=m.user_id AND a.date=o.date AND a.subject_id=o.subject_id
     WHERE ${cr?"m.session_id=$1":"m.user_id=$1"} ORDER BY m.at DESC LIMIT 300`,[cr?sid:req.user.id]);
   res.json(rows);
 }));
 app.get("/api/plus/reviews",need,A(async(req,res)=>{
   res.json(await q(`SELECT r.*,s.name AS subject,u.name,u.roll FROM attendance_reviews r JOIN subjects s ON s.id=r.subject_id JOIN users u ON u.id=r.user_id
      WHERE ${req.user.role==="cr"?"TRUE":"r.user_id=$1"} ORDER BY (r.status='pending') DESC,r.created_at DESC LIMIT 200`,req.user.role==="cr"?[]:[req.user.id]));
 }));
 app.post("/api/plus/reviews",need,A(async(req,res)=>{
   if(req.user.role!=="student") return fail(res,"Only students can request a correction.",403);
   const sid=intId(req.body.subject_id),date=clean(req.body.date,10),reason=clean(req.body.reason,500),requested=req.body.requested;
   if(!sid||!validDate(date)||date>today()||reason.length<5||!["P","L","A","E"].includes(requested)) return fail(res,"Choose a subject, date, requested mark and a reason (5+ characters).");
   const existing=await one("SELECT status FROM attendance WHERE date=$1 AND subject_id=$2 AND user_id=$3",[date,sid,req.user.id]);
   if(!await one("SELECT 1 FROM attendance WHERE subject_id=$1 AND date=$2 LIMIT 1",[sid,date])) return fail(res,"No attendance register exists for that subject and date.");
   if(existing&&existing.status===requested) return fail(res,"Your attendance already has that status.");
   const row=await one(`INSERT INTO attendance_reviews(user_id,subject_id,date,reason,requested,original,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,[req.user.id,sid,date,reason,requested,existing?.status||"",Date.now()]);
   if(!row) return fail(res,"You already have a pending request for this class.",409);
   res.json(row);
 }));
 app.put("/api/plus/reviews/:id",needCR,A(async(req,res)=>{
   const id=intId(req.params.id),status=req.body.status,note=clean(req.body.note,250);
   if(!id||!["approved","rejected"].includes(status)) return fail(res,"Invalid decision.");
   // Claim the request once and update the register within the same SQL statement. Do not overwrite newer manual changes.
   const result=await one(`WITH decided AS (
       UPDATE attendance_reviews r SET status=$2,note=$3,resolved_at=$4,resolved_by=$5
       WHERE r.id=$1 AND r.status='pending' AND ($2='rejected' OR COALESCE((SELECT a.status FROM attendance a WHERE a.date=r.date AND a.subject_id=r.subject_id AND a.user_id=r.user_id),'')=r.original)
       RETURNING *
     ), applied AS (
       INSERT INTO attendance(date,subject_id,user_id,status) SELECT date,subject_id,user_id,requested FROM decided WHERE status='approved'
       ON CONFLICT(date,subject_id,user_id) DO UPDATE SET status=excluded.status RETURNING user_id
     ) SELECT * FROM decided`,[id,status,note,Date.now(),req.user.id]);
   if(!result) return fail(res,"Request is already resolved or attendance changed. Review the register before deciding.",409);
   await notify({kind:"attendance",title:"Attendance correction "+status,body:result.date+(note?" · "+note:""),tab:"Plus",target:result.user_id,key:"review|"+id,by:req.user.id});
   res.json({ok:true});
 }));
 app.get("/api/plus/tasks",need,A(async(req,res)=>res.json(await q("SELECT id,title,due,priority,done FROM personal_tasks WHERE user_id=$1 ORDER BY done,priority DESC,NULLIF(due,''),id DESC LIMIT 200",[req.user.id]))));
 app.post("/api/plus/tasks",need,A(async(req,res)=>{
   const title=clean(req.body.title,140),due=clean(req.body.due,10);
   if(!title||(due&&!validDate(due))) return fail(res,"Enter a title and a valid optional deadline.");
   if((await one("SELECT COUNT(*)::int AS n FROM personal_tasks WHERE user_id=$1",[req.user.id])).n>=200) return fail(res,"Delete old tasks before adding more.");
   res.json(await one("INSERT INTO personal_tasks(user_id,title,due,priority,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id",[req.user.id,title,due,req.body.priority==="high"?"high":"normal",Date.now()]));
 }));
 app.put("/api/plus/tasks/:id",need,A(async(req,res)=>{const r=await one("UPDATE personal_tasks SET done=$1 WHERE id=$2 AND user_id=$3 RETURNING id",[req.body.done===true,intId(req.params.id),req.user.id]);r?res.json(r):fail(res,"Task not found",404)}));
 app.delete("/api/plus/tasks/:id",need,A(async(req,res)=>{await q("DELETE FROM personal_tasks WHERE id=$1 AND user_id=$2",[intId(req.params.id),req.user.id]);res.json({ok:true})}));
 app.get("/api/plus/polls",need,A(async(req,res)=>{
   const polls=await q("SELECT id,question,options,closed FROM class_polls ORDER BY closed,id DESC LIMIT 40");
   const votes=await q("SELECT poll_id,choice,COUNT(*)::int AS count FROM class_poll_votes GROUP BY poll_id,choice");
   const mine=await q("SELECT poll_id,choice FROM class_poll_votes WHERE user_id=$1",[req.user.id]);
   res.json(polls.map(p=>{const opts=JSON.parse(p.options),v=mine.find(m=>m.poll_id===p.id);return {...p,options:opts,mine:v?v.choice:null,counts:opts.map((_,i)=>votes.find(x=>x.poll_id===p.id&&x.choice===i)?.count||0)}}));
 }));
 app.post("/api/plus/polls",needCR,A(async(req,res)=>{
   const question=clean(req.body.question,160),opts=Array.isArray(req.body.options)?req.body.options.map(x=>clean(x,80)).filter(Boolean):[];
   if(!question||opts.length<2||opts.length>5||new Set(opts.map(x=>x.toLowerCase())).size!==opts.length) return fail(res,"Enter a question and 2–5 distinct choices.");
   res.json(await one("INSERT INTO class_polls(question,options,created_at) VALUES($1,$2,$3) RETURNING id",[question,JSON.stringify(opts),Date.now()]));
 }));
 app.post("/api/plus/polls/:id/vote",need,A(async(req,res)=>{
   if(req.user.role!=="student")return fail(res,"Only students may vote.",403);
   const id=intId(req.params.id),choice=req.body.choice;
   const p=await one("SELECT * FROM class_polls WHERE id=$1",[id]);
   if(!p||p.closed||!Number.isInteger(choice)||choice<0||choice>=JSON.parse(p.options).length) return fail(res,"This poll or option is unavailable.");
   const r=await one(`INSERT INTO class_poll_votes(poll_id,user_id,choice) SELECT id,$2,$3 FROM class_polls WHERE id=$1 AND NOT closed ON CONFLICT DO NOTHING RETURNING poll_id`,[id,req.user.id,choice]);
   r?res.json({ok:true}):fail(res,"Vote already submitted or poll closed.",409);
 }));
 app.put("/api/plus/polls/:id/close",needCR,A(async(req,res)=>{await q("UPDATE class_polls SET closed=true WHERE id=$1",[intId(req.params.id)]);res.json({ok:true})}));
 app.get("/api/plus/trends",need,A(async(req,res)=>{
   const to=validDate(req.query.to)?req.query.to:today(),from=validDate(req.query.from)?req.query.from:new Date(Date.parse(to+"T12:00:00Z")-27*86400000).toISOString().slice(0,10);
   if(from>to) return fail(res,"Start date must be before end date.");
   const cr=req.user.role==="cr",sid=intId(req.query.subject_id),params=[from,to];
   let where="date BETWEEN $1 AND $2";
   if(!cr){params.push(req.user.id);where+=" AND user_id=$"+params.length}
   if(sid){params.push(sid);where+=" AND subject_id=$"+params.length}
   const rows=await q(`SELECT date,COUNT(*) FILTER(WHERE status='P')::int AS p,COUNT(*) FILTER(WHERE status='L')::int AS l,COUNT(*) FILTER(WHERE status='A')::int AS a,COUNT(*) FILTER(WHERE status='E')::int AS e FROM attendance WHERE ${where} GROUP BY date ORDER BY date`,params);
   res.json({from,to,days:rows,min:(await settings()).min_pct});
 }));
};
module.exports.SCHEMA=SCHEMA;
