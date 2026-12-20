"use strict";
const campusGroups=["Study studio","Class management","Student life","Class of 2028"];
const catalog=[
["ai0","Lecture summaries","Extract key ideas from lecture notes or a text PDF."],
["ai1","Viva simulator","Practise one oral exam question at a time."],
["ai2","Practice paper","Create a mock exam from your syllabus."],
["ai3","Assignment feedback","Check your draft against the rubric."],
["ai4","Study roadmap","Plan revision around deadlines and available hours."],
["ai5","Flashcards","Turn your notes into interactive study cards."],
["ai6","Past paper analysis","Find topics that recur across past papers."],
["ai7","CR writing assistant","Draft notices, messages and reports.",1],
["alert","Urgent alerts","Send a full-screen message to signed-in members."],
["notice","Acknowledgements","Publish a notice and track confirmations."],
["picker","Random picker","Draw students without repeating a name.",1],
["seats","Seating plan","Shuffle the roster into printable rows.",1],
["signature","Report signature","Save a signature image for selected PDF exports.",1],
["archive","Semester archive","Save a dated snapshot of the attendance register.",1],
["trash","Recycle bin","Restore deleted announcements and resources.",1],
["undo","Undo history","Reverse a pin change or restore a deleted item.",1],
["lock","Scheduled locks","Restrict student access during a time window.",1],
["delegate","Temporary CR access","Delegate notices and events for up to seven days.",1],
["partner","Study partners","Find classmates working on the same subject."],
["question","Anonymous questions","Ask a question without displaying your name."],
["locker","Private locker","Store a small PDF or image in your account."],
["skill","Skill exchange","Offer a skill or find someone who can help."],
["internship","Internship tracker","Keep a private record of applications and stages."],
["portfolio","Project portfolio","Show your work to the class."],
["scholarship","Scholarship hub","Browse opportunities posted by the CR."],
["stroke","Shared whiteboard","Draw together on a shared class canvas."],
["code","Coding playground","Practise JavaScript in a local interpreter."],
["mentor","Peer mentors","Find a volunteer mentor or offer guidance."],
["capsule","Time capsule","Seal a class message until a future date."],
["yearbook","Digital yearbook","Print a collection of memories and farewells."],
["appreciation","Appreciation wall","Share anonymous thanks after CR approval."],
["award","Class awards","Vote once for a classmate in each category."],
["challenge","Mystery challenges","Solve a surprise question and earn class points."],
["graduation","Graduation countdown","Follow the countdown to the class milestone."],
["pet","Class pet","Grow a class companion by learning together."],
["memory","Memory timeline","Collect photos, stories and semester milestones."],
["event","Class events","Plan gatherings and track attendance plans."],
["birthday","Birthday surprises","Opt in to a birthday celebration on Home."],
["superlative","Class superlatives","Vote on positive titles such as Most Helpful."],
["farewell","Farewell book","Leave a message for the class of 2028."]
].map(([key,name,desc,admin],i)=>({key,name,desc,admin,g:i<8?0:i<18?1:i<28?2:3}));
const C={page:"home",group:0,state:{},rows:[],roster:[],deck:[],log:"",history:[],draw:false};
const cGet=p=>api("GET","/campus/"+p),cPost=(p,b)=>api("POST","/campus/"+p,b);
const cBtn=(a,text,v="",style="ghost sm")=>`<button type="button" class="btn ${style}" data-campus="${a}" data-value="${esc(v)}">${esc(text)}</button>`;
const cDate=t=>new Date(t).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"});
function campusReset(){Object.assign(C,{page:"home",group:0,state:{},rows:[],roster:[],deck:[],log:"",history:[],draw:false,uid:null});$("campusEmergency")?.remove()}
function campusBanner(){return `<section class="campus-news"><div><small>PORTAL UPDATE · V11</small><h3>Welcome to Campus</h3><p>Explore study tools, class events and our 2024–28 timeline. Attendance stays code-only.</p></div><div>${cBtn("open","Open Campus","home","")} ${cBtn("open","What’s new","news")}</div></section><div id="campusBirth"></div>`}
async function campusCheck(){
 if(!me||document.hidden)return;
 const uid=me.id;
 try{
  const st=await cGet("state");if(!me||me.id!==uid)return;C.state=st;
  if($("campusBirth"))$("campusBirth").innerHTML=st.birthdays.length?`<div class="card birthday">🎉 Happy birthday, ${st.birthdays.map(x=>esc(x.name)).join(", ")}!</div>`:"";
  const x=st.alerts[0];if(!x){$("campusEmergency")?.remove();return}
  if($("campusEmergency")?.dataset.id==x.id)return;
  $("campusEmergency")?.remove();const n=document.createElement("div");n.id="campusEmergency";n.dataset.id=x.id;n.className="campus-alert";n.innerHTML=`<div class="card" role="alertdialog" aria-modal="true"><strong>URGENT CLASS ALERT</strong><h2>${esc(x.title)}</h2><p>${esc(x.body)}</p>${cBtn("ack","I acknowledge",x.id,"")}</div>`;document.body.append(n);n.querySelector("button").focus()
 }catch{}
}
setInterval(campusCheck,30000);
const cFields={
 alert:"Title|Message|||Show until",notice:"Notice title|Instructions",archive:"Semester label|||From|",lock:"Lock reason||Section|Start|End",delegate:"||Student||Expires",
 partner:"Subject|What do you want to study? |Availability",question:"Question|Additional context",locker:"Document name|Private note",skill:"Skill|Details|Mode",internship:"Company and role|Notes|Stage|Deadline",portfolio:"Project name|Description|Project URL",scholarship:"Scholarship|Eligibility|Official URL|Deadline",mentor:"Subject|Details|Role",capsule:"Title|Message||Unlock date",appreciation:"To|Your message",award:"Award title|Criteria|Nominees, one per line",challenge:"Challenge title|Question|Correct answer",memory:"Milestone|Story||Date",event:"Event name|Time and details|Venue|Event date",birthday:"|||Birthday (MM-DD)",superlative:"Positive title|Description|Nominees, one per line",farewell:"To|Message",graduation:"Milestone|||Graduation date",signature:""
};
const cOptions={lock:["community","quiz","battle","classroom","resources","lists","campus"],skill:["Offering","Looking for"],internship:["Interested","Applied","Interview","Offer","Closed"],mentor:["Volunteer mentor","Seeking mentor"]};
const cAdmins=["alert","notice","archive","lock","delegate","scholarship","award","challenge","event","superlative","graduation","signature"];
function campusForm(k){
 if(!Object.hasOwn(cFields,k)||cAdmins.includes(k)&&me.role!=="cr"&&!(C.state.host&&["event","notice"].includes(k)))return "";
 const names=cFields[k].split("|"),opts=cOptions[k];
 const input=(id,l,type="text")=>`<label class="lbl" for="c-${id}">${esc(l)}</label><input class="field" id="c-${id}" type="${type}" maxlength="${id==="title"?140:200}">`;
 let s=names[0]?input("title",names[0]):"";
 if(names[1])s+=`<label class="lbl" for="c-body">${esc(names[1])}</label><textarea class="field" id="c-body" maxlength="3500" rows="3"></textarea>`;
 if(names[2])s+=opts||k==="delegate"?`<label class="lbl" for="c-extra">${names[2]}</label><select class="field" id="c-extra">${(opts||C.roster).map(o=>`<option value="${esc(o.id||o)}">${esc(o.name?o.name+" · "+o.roll:o)}</option>`).join("")}</select>`:["award","superlative"].includes(k)?`<label class="lbl" for="c-extra">${names[2]}</label><textarea class="field" id="c-extra" rows="4" maxlength="1000"></textarea>`:input("extra",names[2]);
 if(names[3])s+=input("day",names[3],k==="birthday"?"text":k==="lock"?"datetime-local":"date");
 if(k==="archive")s+=input("extra","To","date");
 if(names[4])s+=input("end",names[4],"datetime-local");
 if(["locker","memory","signature"].includes(k))s+=`<label class="lbl" for="c-file">${k==="locker"?"PDF up to 200 KB or image":k==="memory"?"Optional photo":"Signature image"}</label><input class="field" id="c-file" type="file" accept="image/png,image/jpeg,image/webp${k==="locker"?",application/pdf":""}">`;
 const tip={birthday:"Your name appears on Home on your birthday. Delete this entry to opt out.",locker:"Only your account can access these files via the portal. Avoid sensitive identity documents.",partner:"Your name and availability will be visible to classmates.",mentor:"Your name and subject will be visible to classmates.",capsule:"The class can read this message after the unlock date.",question:"Your name is hidden from readers. The database retains your account ID.",appreciation:"Your name is hidden from readers. The CR reviews your message before publication.",signature:"Use only your own authorized signature. This is a printed image, not a cryptographic signature.",memory:"Only post photographs with permission.",delegate:"Delegates can post notices and events only. Delete the grant to revoke it early."}[k];
 return `<details class="card noprint c-form" ${!C.rows.length?"open":""}><summary>${k==="birthday"?"Birthday opt-in":k==="signature"?"Save signature":"New entry"}</summary>${tip?`<p class="meta">${tip}</p>`:""}${s}${cBtn("create",k==="alert"?"Send urgent alert":"Save",k,"")}</details>`
}
function campusItem(x,k){
 const cr=me.role==="cr",counts=x.counts||[],people=x.people||[],votes=["award","superlative"].includes(k);
 let actions="",more="",day=x.day||"";
 if(k==="lock")day=cDate(+day);
 if(x.until_ms)day+=(day?" – ":"Until ")+cDate(x.until_ms);
 if(k==="memory"&&x.attachment)more+=`<img class="c-photo" src="/api/campus/file/${x.id}" alt="${esc(x.title)}" loading="lazy">`;
 if(k==="internship")actions+='<select class="field" aria-label="Application stage" id="stage'+x.id+'">'+cOptions.internship.map(v=>'<option '+(v===x.extra?'selected':'')+'>'+v+'</option>').join("")+'</select>'+cBtn("stage","Update stage",x.id);
 if(k==="locker")actions+=`<a class="btn ghost sm" href="/api/campus/file/${x.id}" download>Download</a>`;
 if(k==="archive")actions+=`<a class="btn ghost sm" href="/api/campus/archive/${x.id}">Download snapshot</a>`;
 if(x.hidden)actions+=cr?cBtn("approve","Approve",x.id):"Pending approval";
 if(votes||k==="event"){
  const opts=votes?x.extra.split("\n"):["Going","Maybe","Declined"],total=counts.reduce((s,c)=>s+c.n,0);
  more+=opts.map((v,i)=>{const n=counts.find(z=>z.choice===v)?.n||0;return `<div class="c-vote"><div class="row"><span>${esc(v)} · ${n} ${x.response===v?"✓":""}</span>${!votes||!x.response?cBtn("vote",votes?"Vote":"Select",x.id+"-"+i):""}</div>${bar(total?100*n/total:0)}</div>`}).join("")
 }else if(k==="challenge"){
  more+=x.response||cr?`<p>${esc(x.response||"Answer")} · ${esc(x.extra)}</p>`:`<input class="field" aria-label="Answer" id="answer${x.id}" placeholder="Your answer">${cBtn("answer","Check answer",x.id)}`
 }else if(x.extra&&k!=="delegate")more+=/^https:\/\/\S+$/.test(x.extra)?`<a href="${esc(x.extra)}" target="_blank" rel="noopener noreferrer">Open link</a>`:`<span class="tag brand">${esc(x.extra)}</span>`;
 if(["notice","alert"].includes(k)){
  if(!cr)actions+=x.response?"Acknowledged":cBtn("ack","Acknowledge",x.id,"");
  else{const missing=C.roster.filter(u=>!people.some(p=>p.uid===u.id));more+=`<details><summary>${C.roster.length-missing.length} of ${C.roster.length} students confirmed</summary>Pending · ${esc(missing.map(u=>u.name+" "+u.roll).join(", ")||"None")}</details>`}
 }
 if(cr&&people.length)more+=`<details><summary>Responses</summary>${people.map(p=>`<p>${esc(p.name+" · "+p.roll+" · "+p.choice)}</p>`).join("")}</details>`;
 if(x.mine||cr)actions+=cBtn("delete",k==="delegate"?"Revoke":"Remove",x.id,"ghost danger sm");
 return `<article class="card c-item"><div class="row"><h3>${esc(x.title)}</h3><span class="meta">${esc(day)}</span></div><p class="meta">${esc(x.author||"")}${x.created?" · "+cDate(x.created):""}</p><p class="c-body">${esc(x.body)}</p>${more}<div class="fl noprint">${actions}</div></article>`
}
function campusAi(n){
 const hint=["Paste notes or load a lecture PDF","Type the subject and level","Paste syllabus and exam format","Paste requirements and your draft","Enter subjects, available hours and exam dates","Paste your study notes","Separate each past paper with its year","Describe your class announcement or report"][n];
 return `<div class="card"><p class="meta">${C.state.ai?"Submitted material goes to the configured AI provider. Remove personal information first. Check generated answers.":"AI setup required. The portal owner must configure STUDY_AI_URL, STUDY_AI_MODEL and STUDY_AI_KEY. PDF text extraction works locally."}</p><label class="lbl" for="ai-file">Text PDF (optional)</label><input class="field" id="ai-file" type="file" accept="application/pdf"><label class="lbl" for="ai-input">${hint}</label><textarea class="field" id="ai-input" rows="8" maxlength="24000"></textarea>${C.state.ai?cBtn("ai",n===1?"Start viva":"Generate",n,""):""}<div id="ai-output" aria-live="polite"></div></div>`
}
async function campusView(){
 if(C.uid!==me.id){campusReset();C.uid=me.id}
 const k=C.page,cr=me.role==="cr";C.state=await cGet("state");
 const nav=`<div class="fl noprint">${cBtn("open","All tools","home")}${cBtn("open","What’s new","news")}</div>`;
 if(k==="news")return nav+`<article class="card c-news"><small>VERSION 11 · BS IT 5M</small><h2>What’s new in your class portal</h2><p>Attendance still uses the four-digit code. You won’t be asked to share your location.</p><p>Open Campus to find study tools, join events, send anonymous questions and build our class yearbook. Check urgent notices and acknowledge them when you’ve read them.</p><p>AI features require provider setup. Your locker and internship tracker are private to your account. Birthdays are opt-in.</p>${campusGroups.map((g,i)=>`<h3>${g}</h3><ul>${catalog.filter(x=>x.g===i).map(x=>`<li><b>${x.name}${x.admin?" (CR)":""}</b> · ${x.desc}</li>`).join("")}</ul>`).join("")}</article>`;
 if(k==="home")return `<div class="campus-news"><div><small>BS IT 5M / 2024–28</small><h2>Your campus workspace</h2><p>${C.state.host&&!cr?"Temporary access enabled for notices and events.":"Choose a section to explore its tools."}</p></div>${cBtn("open","What’s new in v11","news")}</div><div class="pills">${campusGroups.map((g,i)=>`<button class="pill ${C.group===i?"on":""}" data-campus="group" data-value="${i}">${g}</button>`).join("")}</div><div class="feature-grid">${catalog.filter(x=>x.g===C.group&&(cr||!x.admin)).map(x=>`<button class="feature-card" data-campus="open" data-value="${x.key}"><span class="feature-icon">${ic(({ai0:"book",ai1:"help",ai2:"edit",ai3:"check",ai4:"cal",ai5:"copy",ai6:"chart",ai7:"mega",alert:"alert",notice:"check",picker:"users",seats:"list",signature:"edit",archive:"book",trash:"trash",undo:"chevl",lock:"clock",delegate:"userplus",partner:"users",question:"help",locker:"idcard",skill:"tool",internship:"tasks",portfolio:"link",scholarship:"cap",stroke:"edit",code:"zap",mentor:"userplus",capsule:"clock",yearbook:"book",appreciation:"heart",award:"award",challenge:"zap",graduation:"cap",pet:"flame",memory:"camera",event:"cal",birthday:"sparkle",superlative:"trophy",farewell:"send"})[x.key],22)}</span><span><b>${x.name}</b><small>${x.key.startsWith("ai")&&!C.state.ai?"AI setup required · ":""}${x.desc}</small></span>${ic("chevr",16)}</button>`).join("")}</div>`;
 const item=catalog.find(x=>x.key===k);if(!item||item.admin&&!cr)return nav;
 let h=nav+`<div class="c-title"><h2>${item.name}</h2><p class="meta">${item.desc}</p></div>`;
 if(k.startsWith("ai"))return h+campusAi(+k.slice(2));
 if(["picker","seats","delegate","alert","notice"].includes(k)&&cr)C.roster=await cGet("roster");
 if(["picker","seats"].includes(k)){
  C.deck=C.roster.slice();return h+`<div class="card"><div class="fl noprint">${k==="picker"?cBtn("pick","Draw a student","","")+cBtn("reset","Reset draws"):`<label>Seats per row <input type="number" id="seat-columns" value="4" min="1" max="6" class="field"></label>${cBtn("seat","Shuffle seats","","")}${cBtn("print","Print") }`}</div><div id="draw-output">${C.deck.length} students</div></div>`
 }
 if(["trash","undo"].includes(k)){const deleted=(await cGet("trash")).filter(x=>k==="undo"||x.kind!=="pin");return h+`<div class="card"><p class="meta">Announcements and resource links deleted since version 11. Restoring a resource requires its original subject.</p>${deleted.map(x=>`<div class="receipt-row"><div class="grow"><b>${esc(x.title)}</b><p class="meta">${x.kind} · ${cDate(x.created)}</p></div>${cBtn("restore",k==="undo"?"Undo":"Restore",x.id)}</div>`).join("")||"No recent deletions."}</div>`}
 if(k==="code")return h+`<div class="card"><label for="c-code">JavaScript (ES5) · use print() for output</label><textarea class="field" rows="9" id="c-code">for (var i = 1; i &lt;= 5; i++) {
  print(i * i);
}</textarea>${cBtn("run","Run code","","")}<pre id="code-result" aria-live="polite"></pre></div>`;
 if(k==="pet"){const p=await cGet("pet"),xp=p.tasks+2*p.quizzes+5*p.solved;return h+`<div class="card c-pet"><div>${xp<20?"🥚":xp<100?"🐣":xp<250?"🐥":"🐦"}</div><h2>Pixel · Level ${1+Math.floor(xp/25)}</h2><p>${xp} class points · ${25-xp%25} to next level</p>${bar(xp%25*4)}<p>${p.tasks} completed assignments × 1 · ${p.quizzes} correct quiz answers × 2 · ${p.solved} challenges solved × 5</p></div>`}
 if(k==="yearbook"){const [m,f]=await Promise.all(["memory","farewell"].map(t=>cGet("items/"+t)));return h+cBtn("print","Print / Save PDF","","noprint")+lhead("Class of 2028","Our journey · 2024–28")+`<div class="c-year">${m.sort((a,b)=>a.day.localeCompare(b.day)).map(x=>campusItem(x,"memory")).join("")+f.map(x=>campusItem(x,"farewell")).join("")||"Add timeline entries and farewell messages to build your book."}</div>`}
 C.rows=await cGet("items/"+k);
 if(k==="stroke"){setTimeout(boardInit,50);return h+`<div class="card"><div class="fl">${["Navy","Teal","Red","Eraser"].map((l,i)=>cBtn("ink",l,i)).join("")}${cBtn("strokeundo","Undo my last stroke")}</div><canvas width="1100" height="620" id="shared-board"></canvas><p class="meta" id="board-status">Navy · Shared with the class. Latest 250 strokes, refreshed every 4 seconds.</p></div>`}
 if(k==="graduation"&&C.rows.length){const d=C.rows[0].day,n=Math.round((Date.parse(d)-Date.parse(C.state.today))/86400000);h+=`<div class="hero"><h2>${n>0?n+" days to go":n===0?"Graduation day!":"Graduated"} · ${esc(d)}</h2></div>`}
 if(k==="memory")C.rows.sort((a,b)=>b.day.localeCompare(a.day));
 if(k==="challenge"&&C.rows.length)h+=cBtn("surprise","Surprise me","","");
 if(["mentor","partner","skill"].includes(k))h+=`<input class="field" id="c-filter" placeholder="Match by topic or skill" aria-label="Search by topic">`;
 if(k==="partner"||k==="mentor"){const mine=C.rows.find(x=>x.mine);if(mine){const matches=C.rows.filter(x=>!x.mine&&x.title.toLowerCase()===mine.title.toLowerCase()&&(k==="partner"||x.extra!==mine.extra));h+=`<div class="card"><b>Matches for ${esc(mine.title)}</b><p>${esc(matches.map(x=>x.author).join(", ")||"No matching classmates yet")}</p></div>`}}
 if(k==="birthday")C.rows=C.rows.filter(x=>x.mine);
 return h+campusForm(k)+`<div id="c-entries">${C.rows.map(x=>campusItem(x,k)).join("")||'<div class="card meta">No entries yet.</div>'}</div>`
}


async function campusUpload(file){
 if(!file)return "";
 if(file.type==="application/pdf"){
  if(file.size>204800)throw Error("Locker PDFs must be 200 KB or smaller.");
  return new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(Error("Could not read PDF"));r.readAsDataURL(file)})
 }
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>10000000)throw Error("Select a PNG, JPEG or WebP below 10 MB.");
 const image=await createImageBitmap(file),c=document.createElement("canvas"),ctx=c.getContext("2d");
 for(const size of [1100,800,500,300]){
  let ratio=Math.min(1,size/Math.max(image.width,image.height));c.width=Math.max(1,Math.round(image.width*ratio));c.height=Math.max(1,Math.round(image.height*ratio));ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);
  const out=c.toDataURL("image/jpeg",.8);if(out.length<290000){image.close();return out}
 }
 image.close();throw Error("Please use a smaller image.")
}
function cShuffle(a){for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[j],a[i]]=[a[i],a[j]]}return a}
async function campusAction(a,v){
 const k=C.page;
 if(a==="open"||a==="group"){if(C.uid!==me.id){campusReset();C.uid=me.id}if(a==="group")C.group=+v;C.page=a==="group"?"home":v;C.history=[];C.log="";tab="Campus";sheetOpen=false;window.scrollTo(0,0);return render(true)}
 if(a==="print")return window.print();
 if(a==="ack"){await cPost("ack/"+v,{});$("campusEmergency")?.remove();campusCheck();if(tab!=="Campus"||!["alert","notice"].includes(k))return}
 if(a==="create"){
  const day=val("c-day"),asset=await campusUpload($("c-file")?.files[0]);
  const data={title:val("c-title")||(["signature","birthday","delegate"].includes(k)?k:""),body:val("c-body"),extra:val("c-extra"),day:k==="lock"?String(new Date(day).getTime()):day,end:Date.parse(val("c-end"))||0,asset};
  if(k==="alert"&&!await dialog({title:"Send a full-screen alert to the class?",ok:"Send alert"}))return;
  await cPost("items/"+k,data);toast("Saved")
 }
 if(a==="delete"){if(!await confirmD("Remove this entry?","This action cannot be undone.","Remove"))return;await api("DELETE","/campus/item/"+v)}
 if(a==="approve")await api("PUT","/campus/approve/"+v,{});
 if(a==="restore")await cPost("restore/"+v,{});
 if(a==="stage")await api("PUT","/campus/stage/"+v,{stage:val("stage"+v)});
 if(a==="vote"){const [id,i]=v.split("-"),x=C.rows.find(y=>y.id===+id);const choice=(k==="event"?["Going","Maybe","Declined"]:x.extra.split("\n"))[+i];if(k!=="event"&&!await dialog({title:"Vote for "+choice+"?",text:"One vote per category.",ok:"Vote"}))return;await cPost("ack/"+id,{choice})}
 if(a==="answer"){const choice=val("answer"+v);if(!choice)return toast("Enter your answer");const r=await cPost("ack/"+v,{choice});toast(r.choice==="Solved"?"Correct! +5 class points":"Attempt recorded")}
 if(a==="surprise"){const items=C.rows.filter(x=>!x.response);if(!items.length)return toast("You’ve tried every challenge.");$("c-entries").innerHTML=campusItem(cShuffle(items)[0],k);return}
 if(a==="reset"){C.deck=C.roster.slice();$("draw-output").textContent=C.deck.length+" students";return}
 if(a==="pick"){const x=cShuffle(C.deck).pop();if(!x)return toast("All names drawn. Reset to begin again.");$("draw-output").insertAdjacentHTML("afterbegin",`<div class="receipt-row"><b>${esc(x.name)}</b>${esc(x.roll)} · ${C.deck.length} left</div>`);return}
 if(a==="seat"){const cols=Math.max(1,Math.min(6,parseInt(val("seat-columns"))||4));$("draw-output").innerHTML=`<h3>Front of classroom</h3><div class="c-seats" style="grid-template-columns:repeat(${cols},minmax(90px,1fr))">${cShuffle(C.roster.slice()).map((x,i)=>`<div><small>Seat ${i+1}</small><b>${esc(x.name)}</b>${esc(x.roll)}</div>`).join("")}</div>`;return}
 if(a==="run"){
  const w=new Worker("/practice-worker.js"),out=$("code-result");out.textContent="Running…";
  const stop=t=>{clearTimeout(timer);w.terminate();out.textContent=t};const timer=setTimeout(()=>stop("Execution stopped after two seconds."),2000);
  w.onmessage=e=>stop(e.data);w.onerror=()=>stop("Interpreter unavailable.");w.postMessage(val("c-code").slice(0,10000));return
 }
 if(a==="ink"){C.ink=+v;$("board-status").textContent=["Navy","Teal","Red","Eraser"][C.ink]+" selected";return}
 if(a==="strokeundo"){const x=C.rows.find(x=>x.mine);if(!x)return toast("No strokes to undo");await api("DELETE","/campus/item/"+x.id)}
 if(a==="ai"){
  const out=$("ai-output"),input=val("ai-input");if(!input)return toast("Enter your material first");
  out.textContent="Preparing response…";const n=+v;
  const source=n===1?C.history.concat("Student: "+input).join("\n").slice(-24000):input;
  try{const {result}=await cPost("ai",{tool:n,input:source});
   if(n===1){C.history.push("Student: "+input,"Examiner: "+result);out.textContent=C.history.join("\n\n");$("ai-input").value="";document.querySelector('[data-campus="ai"]').textContent="Submit answer"}
   else if(n===5){try{C.cards=JSON.parse(result.slice(result.indexOf("["),result.lastIndexOf("]")+1)).filter(x=>x.front&&x.back);if(!C.cards.length)throw Error();C.index=0;C.back=false;flashView()}catch{out.textContent=result}}
   else out.textContent=result;
  }catch(e){out.textContent=e.message}return
 }
 if(a==="flip"||a==="next"){if(a==="next"){C.index=(C.index+1)%C.cards.length;C.back=false}else C.back=!C.back;flashView();return}
 return render()
}
function flashView(){const x=C.cards[C.index];$("ai-output").innerHTML=`<div class="card"><small>${C.index+1} / ${C.cards.length}</small><h3>${esc(C.back?x.back:x.front)}</h3><div class="fl">${cBtn("flip","Flip card")}${cBtn("next","Next card")}</div></div>`}
document.addEventListener("click",e=>{const b=e.target.closest("[data-campus]");if(b){e.preventDefault();act(()=>campusAction(b.dataset.campus,b.dataset.value),b)}});
document.addEventListener("input",e=>{if(e.target.id==="c-filter")document.querySelectorAll(".c-item").forEach(x=>x.hidden=!x.textContent.toLowerCase().includes(e.target.value.toLowerCase()))});
document.addEventListener("change",async e=>{
 if(e.target.id!=="ai-file"||!e.target.files[0])return;
 const input=$("ai-input"),file=e.target.files[0];if(file.size>12e6)return toast("Select a PDF below 12 MB.");
 try{input.value="Reading PDF…";const pdf=await import("/vendor/pdf.min.mjs");pdf.GlobalWorkerOptions.workerSrc="/vendor/pdf.worker.min.mjs";
 const doc=await pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
 let t="";for(let i=1;i<=doc.numPages&&t.length<24000;i++){const page=await doc.getPage(i);t+=(await page.getTextContent()).items.map(x=>x.str).join(" ")+"\n"}
 await doc.destroy();input.value=t.trim().slice(0,24000);if(!input.value)toast("No readable text. Paste notes instead.");else if(t.length>=24000)toast("Loaded the first 24,000 characters.")
 }catch{input.value="";toast("Unable to extract PDF text. Paste notes instead.")}
});
function drawLine(c,points,color){
 const g=c.getContext("2d");g.strokeStyle=color;g.lineWidth=color==="#ffffff"?22:4;g.lineJoin=g.lineCap="round";g.beginPath();points.forEach(([x,y],i)=>g[i?"lineTo":"moveTo"](x*c.width,y*c.height));if(points.length===1)g.lineTo(points[0][0]*c.width+1,points[0][1]*c.height);g.stroke()
}
function boardInit(){
 const c=$("shared-board");if(!c||c.dataset.ready)return;c.dataset.ready=1;
 const colors=["#11435a","#098678","#c44557","#ffffff"];let points=[],saving=false;
 const paint=()=>{c.getContext("2d").clearRect(0,0,c.width,c.height);C.rows.slice().reverse().forEach(x=>drawLine(c,JSON.parse(x.drawing),x.extra))};paint();
 const xy=e=>{let r=c.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(v=>Math.min(1,Math.max(0,v)))};
 c.onpointerdown=e=>{if(saving||points.length)return;c.setPointerCapture(e.pointerId);points=[xy(e)]};
 c.onpointermove=e=>{if(!points.length||points.length>=450)return;points.push(xy(e));drawLine(c,points.slice(-2),colors[C.ink||0])};
 c.onpointerup=async()=>{if(!points.length)return;saving=true;try{const extra=colors[C.ink||0],x=await cPost("items/stroke",{title:"Stroke",extra,points});if(c.isConnected){C.rows.unshift({id:x.id,drawing:JSON.stringify(points),extra,mine:true});paint()}}catch(e){toast(e.message)}finally{points=[];saving=false}};
 c.onpointercancel=()=>{points=[];paint()};
 const timer=setInterval(async()=>{if(!c.isConnected)return clearInterval(timer);if(saving||points.length||document.hidden)return;try{const rows=await cGet("items/stroke");if(!saving&&!points.length&&c.isConnected&&C.page==="stroke"){C.rows=rows;paint()}}catch{}},4000)
}

