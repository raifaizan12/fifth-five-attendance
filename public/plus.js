/* Portal Plus: role-specific tools, workspaces and attendance analytics. */
var plusTab="overview",plusSession=null, focusEnd=0, focusRemaining=25*60, focusRunning=false;
function portalLogo(size){
  return cfg.logo?'<img class="portal-logo-image" src="/api/portal-logo?v='+esc(cfg.logo_version)+'" alt="Class logo">':ic("cap",size||22);
}
function logoCard(){
  return `<div class="card"><div class="row nw"><span class="logo logo-preview">${portalLogo(30)}</span><div class="grow"><h3>Portal branding</h3><p class="meta">Upload your university or class logo. It appears on login, navigation, and PDF / Excel reports.</p></div></div>
  <label class="lbl" for="portal-logo-file">Logo image</label><input type="file" class="field" id="portal-logo-file" accept="image/png,image/jpeg,image/webp"><div class="fl"><button class="btn" data-act="plus-logo">Upload logo</button>${cfg.logo?'<button class="btn ghost danger" data-act="plus-logo-remove">Remove logo</button>':""}</div><div class="meta">A transparent PNG is recommended. The image is resized automatically.</div></div>`;
}
function resizeLogo(file){
  return new Promise((resolve,reject)=>{
    if(!file||!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>10*1024*1024)return reject(new Error("Choose a PNG, JPEG or WebP image under 10 MB."));
    const reader=new FileReader();reader.onerror=()=>reject(new Error("Could not read image."));
    reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error("Could not load image."));img.onload=()=>{const c=document.createElement("canvas"),scale=Math.min(1,300/Math.max(img.width,img.height));c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));c.getContext("2d").drawImage(img,0,0,c.width,c.height);let data=c.toDataURL("image/png");if(data.length>300000){const sm=document.createElement("canvas");sm.width=Math.max(1,Math.round(c.width*.6));sm.height=Math.max(1,Math.round(c.height*.6));sm.getContext("2d").drawImage(c,0,0,sm.width,sm.height);data=sm.toDataURL("image/png")}resolve(data)};img.src=reader.result};reader.readAsDataURL(file);
  });
}
function timeLeft(t){const sec=Math.max(0,Math.ceil((t-Date.now())/1000));return pad(Math.floor(sec/60))+":"+pad(sec%60)}
function statusMix(t){
  const all=t.p+t.l+t.a+t.e, pct=x=>all?100*x/all:0;
  const colors=["var(--present)","var(--late)","var(--absent)","var(--leave)"],vals=[t.p,t.l,t.a,t.e],labels=["Present","Late","Absent","On leave"];
  let n=0;const seg=vals.map((v,i)=>{const a=n;n+=pct(v);return colors[i]+" "+a+"% "+n+"%"});
  return `<div class="card mix-card"><h3>Attendance breakdown</h3><div class="mix-body"><div class="mix-donut" style="background:${all?"conic-gradient("+seg.join(",")+")":"var(--line)"}"><div><b>${num(all)}</b><span>Recorded marks</span></div></div><div class="mix-legend">${labels.map((l,i)=>`<div><i style="background:${colors[i]}"></i><span>${l}</span><b>${num(vals[i])}</b></div>`).join("")}</div></div><p class="meta">Late counts towards attendance; approved leave is excluded from the attendance percentage.</p></div>`;
}
function trendChart(days,min){
  const ds=days.filter(d=>d.p+d.l+d.a>0),maxCols=28;
  // For long reports aggregate into consecutive buckets; numerator and denominator are summed.
  const group=Math.max(1,Math.ceil(ds.length/maxCols)),buckets=[];
  for(let i=0;i<ds.length;i+=group){let x=ds.slice(i,i+group),t=x.reduce((a,d)=>({att:a.att+d.p+d.l,total:a.total+d.p+d.l+d.a}),{att:0,total:0});buckets.push({date:x[0].date,end:x[x.length-1].date,pct:Math.round(100*t.att/t.total)})}
  return `<div class="card trend-card"><div class="row"><div><h3>Attendance over time</h3><p class="meta">${group>1?"Grouped consecutive recorded days":"Recorded class days"} · present + late, excluding leave</p></div><span class="tag brand">Target ${min}%</span></div>${!buckets.length?'<div class="meta" style="padding:20px 0">No attendance records in this period.</div>':`<div class="trend-chart"><div class="trend-grid"><span>100%</span><span>50%</span><span>0%</span></div><div class="trend-plot"><div class="trend-target" style="bottom:${min}%"></div>${buckets.map(d=>`<div class="trend-col" title="${esc(d.date+(d.end!==d.date?" – "+d.end:""))}: ${d.pct}%"><div class="trend-stem" style="height:${Math.max(1,d.pct)}%;background:${d.pct<min?"var(--absent)":"var(--present)"}"></div></div>`).join("")}</div></div><div class="trend-axis"><span>${esc(buckets[0].date)}</span><span>${esc(buckets[buckets.length-1].end)}</span></div><div class="meta">Green at or above target · red below target · dashed target line</div>`}</div>`;
}
function receiptRows(rows){
  return rows.length?rows.map(r=>`<div class="receipt-row"><div class="receipt-icon">${ic("check",20)}</div><div class="grow"><b>${esc(r.name? r.name+" · "+r.subject:r.subject)}</b><p class="meta">${esc(r.date)} · ${hhmm(r.at)} · ${esc(r.geo_label||"Classroom")}</p><span class="meta">GPS distance ${r.distance==null?"—":r.distance+" m"} · accuracy ${r.accuracy==null?"—":"±"+r.accuracy+" m"} · receipt #${r.session_id}</span></div>${r.status?sTag(r.status):'<span class="tag warn">Edited</span>'}</div>`).join(""):'<p class="meta" style="padding:12px 0">No verified attendance receipts yet.</p>';
}
function plusNav(cr){
  const opts=[["overview","Overview"],["reviews",cr?"Correction inbox":"Corrections"],["planner","My planner"],["polls","Class polls"],["receipts",cr?"Verification log":"My receipts"],["focus","Focus timer"]];
  return '<div class="pills plus-nav">'+opts.map(o=>`<button class="pill${plusTab===o[0]?" on":""}" data-act="plus-tab" data-v="${o[0]}">${o[1]}</button>`).join("")+'</div>';
}
async function plusView(){
  const cr=me.role==="cr";let h=plusNav(cr);
  if(plusTab==="overview"){
    const r=await api("GET","/plus/trends"),t=r.days.reduce((a,d)=>({p:a.p+d.p,l:a.l+d.l,a:a.a+d.a,e:a.e+d.e}),{p:0,l:0,a:0,e:0});
    return h+`<div class="hero plus-hero"><div><h2>${cr?"Class operations":"Your study workspace"}</h2><p>Attendance insights, decisions and daily planning.</p></div><div class="plus-hero-mark">${ic("sparkle",42)}</div></div><div class="gg">${statusMix(t)}${trendChart(r.days,r.min)}</div><div class="feature-grid">${[["reviews","edit",cr?"Review attendance corrections":"Request an attendance correction","Track every decision"],["planner","tasks","Personal planner","Private deadlines and priorities"],["polls","chart","Class polls","Vote and see the class decision"],["receipts","check",cr?"GPS verification log":"Attendance receipts","Review successful location checks"],["focus","clock","Focus timer","Run a focused study block"],["attendance","pin",cr?"Secure attendance":"Mark attendance",cr?"Open a GPS-locked session":"Enter your code and verify location"]].map(x=>`<button class="feature-card" data-act="${x[0]==='attendance'?'tab':'plus-tab'}" data-t="Attendance" data-v="${x[0]}"><span class="feature-icon">${ic(x[1],22)}</span><span><b>${x[2]}</b><small>${x[3]}</small></span>${ic("chevr",18)}</button>`).join("")}</div>`;
  }
  if(plusTab==="reviews"){
    const rows=await api("GET","/plus/reviews"),subs=cr?[]:await api("GET","/subjects");
    if(!cr)h+=`<div class="card"><h3>Request an attendance correction</h3><div class="grid2"><div><label class="lbl" for="rv-sub">Subject</label><select class="field" id="rv-sub">${subs.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div><div><label class="lbl" for="rv-date">Class date</label><input type="date" class="field" id="rv-date" value="${today()}" max="${today()}"></div></div><label class="lbl" for="rv-mark">Requested status</label><select class="field" id="rv-mark"><option value="P">Present</option><option value="L">Late</option><option value="A">Absent</option><option value="E">On leave</option></select><label class="lbl" for="rv-reason">Reason</label><textarea class="field" id="rv-reason" maxlength="500" rows="3" placeholder="Explain why the register needs correction"></textarea><button class="btn" data-act="plus-review-new">Submit to CR</button></div>`;
    return h+'<h2 class="h2">'+(cr?"Review inbox":"My requests")+'</h2>'+(!rows.length?empty("check","No correction requests"):rows.map(r=>`<div class="card"><div class="row"><div><h3>${esc(r.subject)} · ${esc(r.date)}</h3><p class="meta">${cr?esc(r.name+" · "+r.roll):""}</p></div><span class="tag ${r.status==="pending"?"warn":r.status==="rejected"?"bad":"brand"}">${esc(r.status)}</span></div><div class="fl"><span>Original: ${r.original?sTag(r.original):"Not marked"}</span><span>Requested: ${sTag(r.requested)}</span></div><p>${esc(r.reason)}</p>${r.note?'<p class="meta">CR note: '+esc(r.note)+'</p>':""}${cr&&r.status==="pending"?`<div class="fl"><button class="btn sm" data-act="plus-review-decide" data-id="${r.id}" data-v="approved">Approve & update record</button><button class="btn ghost danger sm" data-act="plus-review-decide" data-id="${r.id}" data-v="rejected">Reject</button></div>`:""}</div>`).join(""));
  }
  if(plusTab==="planner"){
    const rows=await api("GET","/plus/tasks"),done=rows.filter(r=>r.done).length;
    h+=`<div class="card"><div class="row"><h3>Private study planner</h3><span class="tag brand">${done} of ${rows.length} done</span></div>${bar(rows.length?Math.round(done/rows.length*100):0)}<label class="lbl" for="task-title">New task</label><input class="field" id="task-title" maxlength="140" placeholder="e.g. Revise operating systems"><div class="grid2"><div><label class="lbl" for="task-due">Deadline (optional)</label><input class="field" type="date" id="task-due"></div><div><label class="lbl" for="task-priority">Priority</label><select class="field" id="task-priority"><option value="normal">Normal</option><option value="high">High</option></select></div></div><button class="btn" data-act="plus-task-add">Add task</button></div>`;
    return h+(rows.length?rows.map(r=>`<div class="card row nw"><button class="btn ghost sm" data-act="plus-task-toggle" data-id="${r.id}" data-v="${!r.done}" aria-label="${r.done?"Mark incomplete":"Complete"}">${ic(r.done?"check":"radio",20)}</button><div class="grow"><b class="${r.done?"task-done":""}">${esc(r.title)}</b><p class="meta">${r.due?esc(r.due):"No deadline"}${!r.done&&r.due&&r.due<today()?" · Overdue":""} · ${r.priority==="high"?"High":"Normal"} priority</p></div><button class="btn ghost danger sm" data-act="plus-task-remove" data-id="${r.id}" aria-label="Remove task">${ic("trash",18)}</button></div>`).join(""):empty("tasks","Your planner is empty"));
  }
  if(plusTab==="polls"){
    const rows=await api("GET","/plus/polls");
    if(cr)h+=`<div class="card"><h3>Create a class poll</h3><label class="lbl" for="poll-q">Question</label><input class="field" id="poll-q" maxlength="160" placeholder="Which date works best for our presentation?"><label class="lbl" for="poll-opts">2–5 choices, one per line</label><textarea class="field" id="poll-opts" rows="4" placeholder="Monday&#10;Tuesday&#10;Wednesday"></textarea><button class="btn" data-act="plus-poll-create">Publish poll</button></div>`;
    return h+(rows.length?rows.map(p=>{const n=p.counts.reduce((a,b)=>a+b,0);return `<div class="card"><div class="row"><h3>${esc(p.question)}</h3><span class="tag ${p.closed?"":"brand"}">${p.closed?"Closed":"Open"} · ${n} votes</span></div><div class="poll-options">${p.options.map((o,i)=>{let pc=n?Math.round(p.counts[i]*100/n):0;return `<div class="poll-option"><div class="row"><b>${esc(o)}${p.mine===i?" · Your vote":""}</b><span class="meta">${p.counts[i]} · ${pc}%</span></div><div class="bar"><i style="width:${pc}%;background:var(--brand)"></i></div>${!cr&&!p.closed&&p.mine===null?`<button class="btn ghost sm" data-act="plus-poll-vote" data-id="${p.id}" data-v="${i}">Vote</button>`:""}</div>`}).join("")}</div>${cr&&!p.closed?`<button class="btn ghost" data-act="plus-poll-close" data-id="${p.id}">Close poll</button>`:""}</div>`}).join(""):empty("chart","No class polls yet"));
  }
  if(plusTab==="receipts"){
    if(cr){const items=await api("GET","/plus/sessions"),selected=plusSession?await api("GET","/plus/receipts?session_id="+plusSession):null;return h+`<div class="card"><h3>Recent verified sessions</h3><p class="meta">Select a session to see successful GPS checks. Student coordinates are not stored.</p>${items.length?items.map(o=>`<div class="receipt-row"><div class="grow"><b>${esc(o.subject)}</b><p class="meta">${esc(o.date)} · ${o.verified} verified · ${esc(o.geo_label||"Legacy session")}</p></div><button class="btn ghost sm" data-act="plus-roster" data-id="${o.id}">View log</button></div>`).join(""):"<p class='meta'>No verified sessions yet.</p>"}</div><div id="receipt-list">${selected?'<div class="card"><h3>Verified roster</h3>'+receiptRows(selected)+'</div>':""}</div>`}
    return h+`<div class="card"><h3>Your GPS attendance receipts</h3><p class="meta">Receipts confirm successful GPS check-ins. The status shown reflects the current attendance register.</p>${receiptRows(await api("GET","/plus/receipts"))}</div>`;
  }
  return h+`<div class="card focus-card"><span class="feature-icon">${ic("clock",28)}</span><h2>Focus session</h2><p class="meta">Set a study interval and take a break when it ends.</p><div id="focus-display" class="focus-display">${pad(Math.floor(focusRemaining/60))}:${pad(focusRemaining%60)}</div><div class="pills">${[15,25,45].map(n=>`<button class="pill" data-act="plus-focus-set" data-v="${n}">${n} minutes</button>`).join("")}</div><div class="fl"><button class="btn" data-act="plus-focus-play">${focusRunning?"Pause":"Start"}</button><button class="btn ghost" data-act="plus-focus-reset">Reset</button></div><p class="meta">The timer runs in this open portal tab.</p></div>`;
}
function plusAct(a,b,id){
 if(!a.startsWith("plus-"))return;
 return (async()=>{
  if(a==="plus-tab"){plusTab=b.dataset.v;return render()}
  if(a==="plus-logo"){cfg=await api("PUT","/portal-logo",{image:await resizeLogo($("portal-logo-file").files[0])});shellKey="";toast("Logo saved");return render()}
  if(a==="plus-logo-remove"){if(!await confirmD("Remove custom logo?","The default portal icon will return.","Remove"))return;cfg=await api("PUT","/portal-logo",{clear:true});shellKey="";return render()}
  if(a==="plus-rotate"||a==="plus-extend"){if(a==="plus-rotate"&&!await confirmD("Rotate attendance code?","The previous code will stop working immediately.","Rotate"))return;const r=await api("POST","/attendance/open/"+id+"/control",{action:a==="plus-rotate"?"rotate":"extend"});toast(a==="plus-rotate"?"New code: "+r.code:"Session closes at "+hhmm(r.closes_at));return render()}
  if(a==="plus-roster"){plusSession=id;plusTab="receipts";if(tab!=="Plus"){tab="Plus";sheetOpen=false;window.scrollTo(0,0)}await render();const el=$("receipt-list");if(el)el.scrollIntoView({behavior:"smooth",block:"start"});return}
  if(a==="plus-review-new"){await api("POST","/plus/reviews",{subject_id:val("rv-sub"),date:val("rv-date"),requested:val("rv-mark"),reason:val("rv-reason")});toast("Correction request sent")}
  if(a==="plus-review-decide"){const n=await dialog({title:b.dataset.v==="approved"?"Approve correction?":"Reject correction?",text:"Approval changes the student's recorded attendance.",fields:[{label:"Decision note (optional)",value:""}],ok:"Confirm"});if(!n)return;await api("PUT","/plus/reviews/"+id,{status:b.dataset.v,note:n[0]});toast("Decision saved")}
  if(a==="plus-task-add"){await api("POST","/plus/tasks",{title:val("task-title"),due:val("task-due"),priority:val("task-priority")})}
  if(a==="plus-task-toggle"){await api("PUT","/plus/tasks/"+id,{done:b.dataset.v==="true"})}
  if(a==="plus-task-remove"){await api("DELETE","/plus/tasks/"+id)}
  if(a==="plus-poll-create"){await api("POST","/plus/polls",{question:val("poll-q"),options:val("poll-opts").split("\n").map(x=>x.trim()).filter(Boolean)})}
  if(a==="plus-poll-vote"){if(!await dialog({title:"Submit this vote?",text:"You can vote once per poll.",ok:"Vote"}))return;await api("POST","/plus/polls/"+id+"/vote",{choice:+b.dataset.v})}
  if(a==="plus-poll-close"){await api("PUT","/plus/polls/"+id+"/close",{})}
  if(a==="plus-focus-set"){focusRunning=false;focusRemaining=+b.dataset.v*60}
  if(a==="plus-focus-reset"){focusRunning=false;focusRemaining=25*60}
  if(a==="plus-focus-play"){if(focusRunning){focusRemaining=Math.max(0,Math.ceil((focusEnd-Date.now())/1000));focusRunning=false}else{if(!focusRemaining)focusRemaining=25*60;focusEnd=Date.now()+focusRemaining*1000;focusRunning=true}}
  return render();
 })();
}
setInterval(()=>{
 document.querySelectorAll("[data-att-end]").forEach(el=>{el.textContent=timeLeft(+el.dataset.attEnd)});
 if(focusRunning){focusRemaining=Math.max(0,Math.ceil((focusEnd-Date.now())/1000));if(!focusRemaining){focusRunning=false;toast("Focus session complete. Take a break!");if(me&&tab==="Plus"&&plusTab==="focus")render()}}
 const el=document.getElementById("focus-display");if(el)el.textContent=pad(Math.floor(focusRemaining/60))+":"+pad(focusRemaining%60);
},1000);
