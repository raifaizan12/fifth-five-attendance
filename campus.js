"use strict";
const SCHEMA=`
CREATE TABLE IF NOT EXISTS campus(
 id SERIAL PRIMARY KEY,kind TEXT NOT NULL,owner INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',extra TEXT NOT NULL DEFAULT '',day TEXT NOT NULL DEFAULT '',
 until_ms DOUBLE PRECISION NOT NULL DEFAULT 0,created DOUBLE PRECISION NOT NULL,hidden BOOLEAN NOT NULL DEFAULT false,
 removed DOUBLE PRECISION,asset TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS campus_kind ON campus(kind,id DESC);
CREATE TABLE IF NOT EXISTS campus_actions(
 item INT REFERENCES campus(id) ON DELETE CASCADE,uid INT REFERENCES users(id) ON DELETE CASCADE,
 choice TEXT NOT NULL,created DOUBLE PRECISION NOT NULL,PRIMARY KEY(item,uid));
CREATE TABLE IF NOT EXISTS campus_trash(id SERIAL PRIMARY KEY,kind TEXT NOT NULL,payload JSONB NOT NULL,created DOUBLE PRECISION NOT NULL);
`;
const types="alert notice archive lock delegate partner question locker skill internship portfolio scholarship stroke mentor capsule appreciation award challenge memory event birthday superlative farewell graduation signature".split(" ");
const admin="alert notice archive lock delegate scholarship award challenge event superlative graduation signature".split(" ");
const single="partner mentor birthday graduation signature".split(" ");
const votable=["award","superlative"];
const privateTypes=["locker","internship","birthday"];
const prompts=[
"Summarize the supplied lecture in short sections with key concepts and examples.",
"Act as a university viva examiner. Ask one question at a time. If an answer is provided, give concise feedback and ask the next question.",
"Write a practice exam aligned to this syllabus. Provide mark allocations, then a separate answer key.",
"Give formative feedback on this submission against the provided requirements. Identify strengths, gaps and concrete revisions. Do not assign an official grade.",
"Create a realistic study plan with dates, priorities, revision blocks and self-tests based on the given constraints.",
"Make concise flashcards based on the supplied notes. Output only a JSON array of objects with string fields front and back.",
"Identify recurring topics in the supplied past papers. Give counts and evidence, and distinguish revision priorities from predictions.",
"Draft the requested formal English class communication for BS IT 5M, The Islamia University of Bahawalpur. Do not invent dates or names."
];
function register({app,q,one,A,need,needCR,today,clean,intId,validDate,notify,throttled}){
 const err=(res,error,status=400)=>res.status(status).json({error});
 const cr=r=>r.user.role==="cr";
 const canHost=async r=>cr(r)||!!await one("SELECT 1 FROM campus WHERE kind='delegate' AND removed IS NULL AND extra=$1 AND until_ms>$2",[String(r.user.id),Date.now()]);
 const locks=["community","quiz","battle","classroom","resources","lists","campus"];
 app.use("/api",A(async(r,res,next)=>{
  if(!r.user||cr(r))return next();
  const path=r.path.split("/")[1].toLowerCase();
  const group=({confessions:"community",market:"community",lostfound:"community",qotd:"quiz",battles:"battle"})[path]||path;
  if(locks.includes(group)&&!/^\/campus\/(state|ack\/\d+)$/.test(r.path)&&await one("SELECT 1 FROM campus WHERE kind='lock' AND removed IS NULL AND extra=$1 AND CASE WHEN kind='lock' THEN day::float8 END<=$2 AND until_ms>$2",[group,Date.now()]))return err(res,"Your CR has temporarily locked this section.",403);
  next();
 }));
 app.get("/api/campus/trash",needCR,A(async(r,res)=>res.json(await q("SELECT id,kind,payload->>'title' AS title,created FROM campus_trash ORDER BY id DESC LIMIT 100"))));
 app.post("/api/campus/restore/:id",needCR,A(async(r,res)=>{
  const id=intId(r.params.id),row=await one("SELECT kind FROM campus_trash WHERE id=$1",[id]);
  if(row?.kind==="pin"){
   const x=await one(`WITH changed AS (UPDATE announcements a SET pinned=NOT a.pinned FROM campus_trash t
    WHERE t.id=$1 AND a.id=(t.payload->>'id')::int AND a.pinned=(t.payload->>'pinned')::boolean AND NOT EXISTS
    (SELECT 1 FROM campus_trash newer WHERE newer.kind='pin' AND newer.id>t.id AND newer.payload->>'id'=t.payload->>'id') RETURNING a.id)
    DELETE FROM campus_trash WHERE id=$1 AND EXISTS(SELECT 1 FROM changed) RETURNING id`,[id]);
   return x?res.json(x):err(res,"Restore the announcement or undo the latest change first.",409);
  }
  if(!row||!["announcements","resources"].includes(row.kind))return err(res,"Already restored",409);
  const table=row.kind;
  const restored=await one(`WITH old AS (DELETE FROM campus_trash WHERE id=$1 RETURNING payload) INSERT INTO ${table} SELECT (jsonb_populate_record(NULL::${table},payload)).* FROM old RETURNING id`,[id]);
  restored?res.json(restored):err(res,"Already restored",409);
 }));
 app.get("/api/campus/state",need,A(async(r,res)=>{
  const alerts=await q(`SELECT c.id,c.title,c.body FROM campus c WHERE kind='alert' AND removed IS NULL AND until_ms>$1 AND NOT EXISTS(SELECT 1 FROM campus_actions WHERE item=c.id AND uid=$2) ORDER BY id DESC`,[Date.now(),r.user.id]);
  const birthdays=await q("SELECT u.name FROM campus c JOIN users u ON u.id=c.owner WHERE c.kind='birthday' AND c.removed IS NULL AND c.day=$1",[today().slice(5)]);
  res.json({alerts,birthdays,host:await canHost(r),ai:!!(process.env.STUDY_AI_URL&&process.env.STUDY_AI_KEY&&process.env.STUDY_AI_MODEL),today:today()});
 }));
 app.get("/api/campus/roster",needCR,A(async(r,res)=>res.json(await q("SELECT id,name,roll FROM users WHERE role='student' ORDER BY roll,name"))));
 app.get("/api/campus/items/:kind",need,A(async(r,res)=>{
  const k=r.params.kind,uid=r.user.id;
  if(!types.includes(k))return err(res,"Unknown section");
  if(["archive","lock","delegate","signature"].includes(k)&&!cr(r))return err(res,"CR access required",403);
  const rows=await q(`SELECT c.id,c.title,c.body,c.day,c.extra,c.until_ms,c.created,c.hidden,c.owner=$2 AS mine,
    CASE WHEN c.kind IN ('question','appreciation') THEN '' ELSE u.name END AS author,
    CASE WHEN c.kind='stroke' THEN c.asset ELSE '' END AS drawing,c.asset<>'' AS attachment,
    (SELECT choice FROM campus_actions WHERE item=c.id AND uid=$2) AS response
    FROM campus c JOIN users u ON u.id=c.owner WHERE c.kind=$1 AND c.removed IS NULL
    AND (NOT c.hidden OR $3 OR c.owner=$2) AND ($4=false OR c.owner=$2)
    AND (c.kind<>'capsule' OR c.day<=$5) ORDER BY c.id DESC LIMIT 250`,[k,uid,cr(r),privateTypes.includes(k),today()]);
  if(k==="capsule")for(const x of await q("SELECT id,day,true AS mine,'Sealed message' AS title FROM campus WHERE kind='capsule' AND owner=$1 AND removed IS NULL AND day>$2",[uid,today()]))rows.unshift(x);
  if(votable.includes(k)||["event","challenge","notice","alert"].includes(k)){
   const ids=rows.map(x=>x.id);
   const counts=await q("SELECT item,choice,count(*)::int AS n FROM campus_actions WHERE item=ANY($1::int[]) GROUP BY item,choice",[ids]);
   const names=cr(r)&&!votable.includes(k)?await q("SELECT item,choice,a.uid,u.name,u.roll FROM campus_actions a JOIN users u ON u.id=a.uid WHERE item=ANY($1::int[])",[ids]):[];
   for(const x of rows){x.counts=counts.filter(t=>t.item===x.id);x.people=names.filter(t=>t.item===x.id);if(k==="challenge"){x.extra=x.response||cr(r)?x.extra:"";if(!cr(r))x.counts=[]}}
  }
  res.json(rows);
 }));
 app.get("/api/campus/file/:id",need,A(async(r,res)=>{
  const x=await one("SELECT asset,kind,owner FROM campus WHERE id=$1 AND removed IS NULL",[intId(r.params.id)]);
  if(!x||!x.asset||!["memory","locker","signature"].includes(x.kind)||(x.kind==="locker"&&x.owner!==r.user.id)||(x.kind==="signature"&&!cr(r)))return err(res,"File unavailable",404);
  const [head,data]=x.asset.split(",");
  res.set({"Cache-Control":"private, no-store","Content-Type":head.slice(5,-7),"Content-Disposition":head.includes("pdf")?"attachment; filename=document.pdf":"inline"}).send(Buffer.from(data,"base64"));
 }));
 app.post("/api/campus/items/:kind",need,A(async(r,res)=>{
  const k=r.params.kind,b=r.body,now=Date.now(),uid=r.user.id;
  if(!types.includes(k))return err(res,"Unknown section");
  if(admin.includes(k)&&!cr(r)&&!(["event","notice"].includes(k)&&await canHost(r)))return err(res,"CR access required",403);
  let title=clean(b.title,140),body=clean(b.body,3500),extra=clean(b.extra,1000),day=clean(b.day,20),end=Number(b.end)||0,asset="";
  
  if(!title)return err(res,"Please enter a title.");
  if(["capsule","memory","event","graduation","scholarship"].includes(k)&&(!validDate(day)||new Date(day+"T00:00:00Z").toISOString().slice(0,10)!==day))return err(res,"Choose a valid date.");
  if(k==="capsule"&&day<=today())return err(res,"Choose a future unlock date.");
  if(k==="birthday"){if(!/^\d\d-\d\d$/.test(day)||!validDate("2000-"+day)||new Date("2000-"+day).toISOString().slice(5,10)!==day)return err(res,"Enter your birthday as MM-DD.");title="Birthday";body=extra=""}
  if(["alert","delegate","lock"].includes(k)&&(!Number.isFinite(end)||end<=now))return err(res,"Choose a future end time.");
  if(k==="lock"&&(!locks.includes(extra)||!/^\d{13}$/.test(day)||Number(day)>=end))return err(res,"Choose a section and valid lock period.");
  if(k==="delegate"){
   const u=await one("SELECT name FROM users WHERE role='student' AND id=$1",[intId(extra)]);
   if(!u||end>now+7*86400000)return err(res,"Select a student and a period of up to seven days.");title=u.name;extra=String(intId(extra));
  }
  if(votable.includes(k)){const opts=[...new Set(extra.split("\n").map(x=>x.trim()).filter(Boolean))];if(opts.length<2||opts.length>30)return err(res,"Enter 2–30 distinct nominees.");extra=opts.join("\n")}
  if(k==="challenge"&&!extra)return err(res,"Enter a correct answer.");
  if(k==="stroke"){
   if(!Array.isArray(b.points)||!b.points.length||b.points.length>450||!b.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return err(res,"Invalid stroke");
   asset=JSON.stringify(b.points);extra=["#11435a","#098678","#c44557","#ffffff"].includes(extra)?extra:"#11435a";
  }
  if(["memory","locker","signature"].includes(k)&&b.asset){
   asset=String(b.asset);if(asset.length>290000||!/^data:(image\/jpeg|image\/png|application\/pdf);base64,[A-Za-z0-9+/]+=*$/.test(asset)||(k!=="locker"&&asset.startsWith("data:application")))return err(res,"Choose a small image or locker PDF.");
  }
  if(["locker","signature"].includes(k)&&!asset)return err(res,"Please choose a file.");
  if(k==="archive"){
   const snapshot=await q(`SELECT a.date,s.name AS subject,u.name,u.roll,a.status FROM attendance a JOIN subjects s ON s.id=a.subject_id JOIN users u ON u.id=a.user_id WHERE a.date BETWEEN $1 AND $2 ORDER BY a.date,s.name,u.roll`,[day,extra]);
   if(!validDate(day)||!validDate(extra)||extra<day||!snapshot.length)return err(res,"Select a period containing attendance.");
   asset=JSON.stringify(snapshot);body=snapshot.length+" attendance records";
  }
  const x=await one(`WITH old AS (UPDATE campus SET removed=$10 WHERE kind=$1 AND removed IS NULL AND $11 AND (owner=$2 OR kind IN ('signature','graduation')))
   INSERT INTO campus(kind,owner,title,body,extra,day,until_ms,asset,hidden,created) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,[k,uid,title,body,extra,day,end,asset,k==="appreciation"&&!cr(r),now,single.includes(k)]);
  if(["notice","alert","event"].includes(k))await notify({kind:"important",title,body,tab:"Campus",important:k==="alert",by:uid,key:"campus|"+x.id});
  res.json(x);
 }));
 app.get("/api/campus/archive/:id",needCR,A(async(r,res)=>{
  const o=await one("SELECT asset FROM campus WHERE kind='archive' AND id=$1 AND removed IS NULL",[intId(r.params.id)]);
  if(!o)return err(res,"Archive unavailable",404);
  res.attachment("semester-attendance.json").type("application/json").send(o.asset);
 }));
 app.post("/api/campus/ack/:id",need,A(async(r,res)=>{
  const id=intId(r.params.id),x=await one("SELECT kind,extra FROM campus WHERE id=$1 AND removed IS NULL",[id]);
  if(!x||!["alert","notice","event","challenge",...votable].includes(x.kind))return err(res,"Item unavailable");
  let c=clean(r.body.choice,200);
  if(votable.includes(x.kind)&&!x.extra.split("\n").includes(c))return err(res,"Choose a listed nominee");
  if(x.kind==="event"&&!["Going","Maybe","Declined"].includes(c))return err(res,"Select a response");
  if(x.kind==="challenge")c=c.toLowerCase()===x.extra.toLowerCase()?"Solved":"Attempted";
  if(["notice","alert"].includes(x.kind))c="Acknowledged";
  const row=await one(`INSERT INTO campus_actions(item,uid,choice,created) VALUES($1,$2,$3,$4) ON CONFLICT(item,uid) DO UPDATE SET choice=excluded.choice WHERE $5 RETURNING choice`,[id,r.user.id,c,Date.now(),x.kind==="event"]);
  if(!row)return err(res,"Already submitted",409);res.json(row);
 }));
 app.put("/api/campus/stage/:id",need,A(async(r,res)=>{
   if(!["Interested","Applied","Interview","Offer","Closed"].includes(r.body.stage))return err(res,"Unknown stage");
   const x=await one("UPDATE campus SET extra=$1 WHERE id=$2 AND owner=$3 AND kind='internship' RETURNING id",[r.body.stage,intId(r.params.id),r.user.id]);x?res.json(x):err(res,"Not found",404);
 }));
 app.put("/api/campus/approve/:id",needCR,A(async(r,res)=>{await q("UPDATE campus SET hidden=false WHERE kind='appreciation' AND id=$1",[intId(r.params.id)]);res.json({ok:true})}));
 app.delete("/api/campus/item/:id",need,A(async(r,res)=>{
  const id=intId(r.params.id);
  const result=await one(`DELETE FROM campus WHERE id=$1 AND (owner=$2 OR ($3 AND kind NOT IN ('locker','internship'))) RETURNING id`,[id,r.user.id,cr(r)]);
  result?res.json(result):err(res,"Unavailable",404);
 }));
 app.get("/api/campus/pet",need,A(async(r,res)=>{
  const v=await one(`SELECT (SELECT COUNT(*) FROM completions)::int AS tasks,(SELECT COUNT(*) FROM qotd_answers WHERE correct)::int AS quizzes,(SELECT COUNT(*) FROM campus_actions a JOIN campus c ON a.item=c.id WHERE c.kind='challenge' AND choice='Solved')::int AS solved`);
  res.json(v);
 }));
 app.post("/api/campus/ai",need,A(async(r,res)=>{
  const n=r.body.tool,input=clean(r.body.input,24000);
  if(!Number.isInteger(n)||!prompts[n]||!input||n===7&&!cr(r))return err(res,"Choose a permitted tool and supply material.");
  const {STUDY_AI_URL:url,STUDY_AI_KEY:key,STUDY_AI_MODEL:model}=process.env;
  if(!key||!model||!url?.startsWith("https://"))return err(res,"AI provider is not configured.",503);
  if(await throttled("campusai|"+r.user.id))return err(res,"Try again in 15 minutes.",429);
  try{
   const response=await fetch(url,{method:"POST",redirect:"error",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model,messages:[{role:"system",content:prompts[n]},{role:"user",content:input}],max_tokens:1500}),signal:AbortSignal.timeout(21000)});
   if(!response.ok)throw Error();const result=(await response.json()).choices[0].message.content;
   if(!result)throw Error();res.json({result});
  }catch{err(res,"AI provider unavailable. Check deployment configuration or retry.",502)}
 }));
}
module.exports={SCHEMA,register};

