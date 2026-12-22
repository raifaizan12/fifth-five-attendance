let initialCovers=null;
async function selectCover(button){
 const gallery=button.closest(".welcome"), images=gallery.querySelectorAll(".cover");
 const img=images[Number(button.dataset.id)];
 gallery.dataset.selection=button.dataset.id;
 if(!img.src&&img.dataset.url)img.src=img.dataset.url;
 try{await img.decode()}catch{toast("Could not load photo. Try again.");img.dataset.url=img.src;img.removeAttribute("src");return}
 if(gallery.dataset.selection!==button.dataset.id)return;
 images.forEach(el=>el.hidden=el!==img);
 gallery.querySelectorAll(".slidebar button").forEach(el=>el.setAttribute("aria-pressed",String(el===button)));
}
function coverUrl(c){return "/api/covers/"+c.slot+"?v="+c.version}
function coverSlides(rows){
 return rows.map((c,i)=>`<img class="cover" style="${cropStyle(c.framing)}" alt="" ${i?'hidden data-url':'fetchpriority="high" src'}="${coverUrl(c)}">`).join("")+
 (rows.length>1?`<div class="slidebar">${rows.map((c,i)=>`<button aria-label="Show picture ${i+1}" aria-pressed="${i===0}" data-act="slide" data-id="${i}"></button>`).join("")}</div>`:"")
}
async function coverSettings(){
 const rows=await api("GET","/covers");
 return `<section class="card"><h3>Home header photos</h3><p class="meta">Choose up to three landscape photos. Everyone signed in can see them. Images crop to fit each screen.</p><div class="photos">${[1,2,3].map(i=>{
 const c=rows.find(r=>r.slot===i);
 return `<div>${c?`<img alt="Header ${i}" src="${coverUrl(c)}">`:'<div class="blankphoto">'+ic('plus',20)+'</div>'}
 <input type="file" hidden accept="image/jpeg,image/png,image/webp" id="pic${i}" data-photo="${i}">
 <button class="btn ghost sm" data-act="photo" data-id="${i}">${c?'Replace':'Add photo'}</button>
 ${c?`<button class="btn sm" data-act="frame" data-id="${i}">Adjust</button><button class="btn ghost sm" data-act="delphoto" data-id="${i}">Remove</button>`:''}</div>`
 }).join("")}</div></section>`
}
document.addEventListener("change",async e=>{
 const slot=e.target.dataset.photo,file=slot&&e.target.files[0];
 if(!file)return;
 try{
 if(file.size>15*1024*1024)throw Error("Choose a photo under 15 MB.");
 const img=await createImageBitmap(file),canvas=document.createElement('canvas');
 const scale=Math.min(1,1440/img.width,900/img.height);
 canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
 canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);img.close();
 let photo;
 for(let quality=.80;quality>.15;quality-=.1){
 photo=canvas.toDataURL("image/jpeg",quality).split(",")[1];if(photo.length<160000)break;
 }
 await api("PUT","/covers/"+slot,{photo});initialCovers=null;toast("Header photo saved");await render();
 }catch(err){fail(err)}finally{e.target.value=""}
});
function sessionOptions(){
 return `<label class="lbl" for="venue">Class format</label><select class="field" id="venue"><option>Classroom</option><option>Online</option><option>Hybrid</option></select>
 <label class="chk"><input id="rolling" type="checkbox"> Change code every minute</label>
 <details class="lesson"><summary>Optional lesson question</summary><p class="meta">Students enter the short answer along with the code. Capitalization is ignored.</p>
 <input class="field" id="promptLive" maxlength="140" placeholder="Question about this lesson" aria-label="Lesson question"><input class="field" id="answerLive" maxlength="60" placeholder="Expected answer" aria-label="Expected answer"></details>`
}
function checkFields(x){
 return (x.venue==="Hybrid"?`<label class="lbl" for="channel${x.id}">Joining from</label><select class="field" id="channel${x.id}"><option value="">Choose one</option><option>Classroom</option><option>Online</option></select>`:'')+
 (x.prompt?`<label class="lbl" for="answer${x.id}">${esc(x.prompt)}</label><input class="field" maxlength="60" id="answer${x.id}" placeholder="Short answer">`:'')
}
async function lessonView(){
 const rows=await api("GET","/lesson-feedback"),cr=me.role==="cr";
 if(!rows.length)return empty("cap","No check-ins yet","Lesson feedback opens after a successful code check-in.");
 if(!cr)return '<p class="card">Your name and answers are visible to the CR or teacher. You can update your feedback here.</p>'+rows.map(r=>`<section class="card"><h3>${esc(r.subject)}</h3><p class="meta">${r.date} · ${r.channel}</p><label class="lbl" for="level${r.session_id}">How did this lesson go?</label><select id="level${r.session_id}" class="field">${['Clear','More practice','Need help'].map(x=>`<option ${r.feedback===x?'selected':''}>${x}</option>`).join('')}</select><textarea class="field" maxlength="300" id="ask${r.session_id}" placeholder="What should we revisit? (optional)" aria-label="Question for teacher">${esc(r.question)}</textarea><button class="btn" data-act="sendlesson" data-id="${r.session_id}">${r.feedback?'Update feedback':'Send feedback'}</button></section>`).join('');
 return '<p class="meta">Latest 500 code check-ins, grouped by lesson. Open a lesson to see the roster and questions.</p>'+[...new Set(rows.map(r=>r.session_id))].map((id,i)=>{
 const group=rows.filter(r=>r.session_id===id),first=group[0],count=x=>group.filter(r=>r.feedback===x).length,online=group.filter(r=>r.channel==='Online').length;
 return `<details class="card lesson" ${i?'':'open'}><summary>${esc(first.subject)} · ${first.date} · #${id}</summary>
 <p>${group.length-online} in class · ${online} online</p><p class="meta">${count('Clear')} clear · ${count('More practice')} want practice · ${count('Need help')} need help</p>
 ${group.sort((a,b)=>Number(b.feedback==='Need help')-Number(a.feedback==='Need help')).map(r=>`<div class="lessonrow"><b>${esc(r.name)} · ${esc(r.roll||'')}</b> <span class="meta">${r.channel} · ${r.feedback||'Awaiting feedback'}</span><p>${esc(r.question)}</p></div>`).join('')}</details>`
 }).join('')
}
var serverClockOffset=0;
setInterval(()=>{
 const code=document.querySelector("[data-current-until]");
 if(code&&Date.now()+serverClockOffset>=Number(code.dataset.currentUntil))code.textContent="····";
},500);
