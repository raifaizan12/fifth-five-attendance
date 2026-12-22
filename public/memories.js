const defaultFrame=()=>[50,50,100];
function cropStyle(frame){
 return ['desktop','phone'].map((mode,i)=>{
  const [x,y,z]=frame?.[mode]||defaultFrame();
  return `--x${i}:${x}%;--y${i}:${y}%;--z${i}:${z/100}`;
 }).join(';');
}
async function frameEditor(slot){
 const row=(await api("GET","/covers")).find(c=>c.slot===Number(slot));
 if(!row||!me||me.role!=="cr")return;
 const draft={desktop:defaultFrame(),phone:defaultFrame(),...row.framing};
 const dlg=document.createElement('dialog');
 dlg.className="frameEditor";
 dlg.innerHTML=`<div class="row"><h2>Adjust header photo</h2><button class="btn ghost sm" id="cancelFrame">Cancel</button></div>
 <p class="meta">Drag the photo or use the sliders. Each screen size has its own crop.</p>
 <div class="fl"><button class="btn sm" id="desktopFrame">Desktop</button><button id="phoneFrame" class="btn sm ghost">Phone</button></div>
 <div class="cropBox"><img alt="Header preview" draggable="false" src="${coverUrl(row)}"><span>BS IT 5M</span></div>
 ${["Horizontal position","Vertical position","Zoom"].map((name,i)=>`<label class="cropRange">${name}<output></output><input aria-label="${name}" type="range" min="${i===2?100:0}" max="${i===2?300:100}"></label>`).join("")}
 <div class="row"><button class="btn sm ghost" id="resetFrame">Reset crop</button><button class="btn" id="saveFrame">Save both layouts</button></div><p role="alert"></p>`;
 document.body.append(dlg);
 const box=dlg.querySelector('.cropBox'),pic=box.querySelector('img'),sliders=[...dlg.querySelectorAll('input')];
 let mode="desktop",drag;
 function paint(){
  const [x,y,z]=draft[mode];
  pic.style.objectPosition=pic.style.transformOrigin=x+'% '+y+'%';
  pic.style.transform='scale('+z/100+')';
  sliders.forEach((s,i)=>{s.value=draft[mode][i];s.previousElementSibling.textContent=s.value+'%'});
  box.classList.toggle('small',mode==='phone');
  for(const key of ['desktop','phone'])dlg.querySelector('#'+key+'Frame').classList.toggle('ghost',mode!==key);
 }
 sliders.forEach((s,i)=>s.oninput=()=>{draft[mode][i]=Number(s.value);paint()});
 for(const key of ['desktop','phone'])dlg.querySelector('#'+key+'Frame').onclick=()=>{mode=key;paint()};
 box.onpointerdown=e=>{
  if(!pic.naturalWidth)return;
  box.setPointerCapture(e.pointerId);
  const scale=Math.max(box.clientWidth/pic.naturalWidth,box.clientHeight/pic.naturalHeight)*draft[mode][2]/100;
  drag={x:e.clientX,y:e.clientY,origin:[...draft[mode]],w:pic.naturalWidth*scale-box.clientWidth,h:pic.naturalHeight*scale-box.clientHeight};
 };
 box.onlostpointercapture=()=>drag=null;
 box.onpointermove=e=>{
  if(!drag)return;
  const clamp=n=>Math.max(0,Math.min(100,Math.round(n)));
  if(drag.w>1)draft[mode][0]=clamp(drag.origin[0]-(e.clientX-drag.x)*100/drag.w);
  if(drag.h>1)draft[mode][1]=clamp(drag.origin[1]-(e.clientY-drag.y)*100/drag.h);
  paint();
 };
 dlg.querySelector('#cancelFrame').onclick=()=>dlg.close();
 dlg.querySelector('#resetFrame').onclick=()=>{draft[mode]=defaultFrame();paint()};
 dlg.querySelector('#saveFrame').onclick=async function(){
  this.disabled=true;
  try{await api('PUT','/covers/'+slot+'/frame',{...draft,version:row.version});initialCovers=null;dlg.close();toast("Photo adjusted");await render()}
  catch(err){dlg.querySelector('[role=alert]').textContent=err.message;this.disabled=false}
 };
 dlg.onclose=()=>dlg.remove();paint();dlg.showModal();
}

const Memories=(()=>{
 let skew=0,last=0,loading=false;
 function cards(data){
  skew=data.now-Date.now();last=Date.now();
  const waiting=data.items.filter(x=>x.opens>data.now).reverse(),open=data.items.filter(x=>x.opens<=data.now);
  return [...waiting,...open].map(x=>{
   const locked=x.opens>data.now;
   const date=new Date(x.opens).toLocaleString("en-PK",{timeZone:"Asia/Karachi",dateStyle:"medium",timeStyle:"short"});
   return `<article class="card memoryCard ${locked?'sealed':''}">
   ${locked?`<div class="ribbon">SURPRISE · OPENS IN</div><strong data-reveal="${x.opens}"></strong>`:x.pictured?`<button class="memoryPic" data-act="memory" data-op="view"><img alt="${esc(x.title)}" loading="lazy" decoding="async" src="/api/memories/${x.id}/photo"></button>`:''}
   <h3>${esc(x.title)}</h3><small>${date} PKT</small>
   ${locked?'':`<p>${esc(x.caption)}</p>`}
   <div class="row">${locked?'':`<button data-act="memory" data-op="like" data-id="${x.id}" aria-pressed="${x.liked}" class="heart" aria-label="Love this memory">${x.liked?'♥':'♡'} ${x.hearts}</button>`}
   ${me.role==='cr'?`<button class="btn sm ghost" data-act="memory" data-op="remove" data-id="${x.id}">${locked?'Cancel surprise':'Remove'}</button>`:''}</div></article>`
  }).join('')||`<div class="card"><h3>Our first memory</h3><p class="meta">Photos and messages shared by the CR will appear here.</p></div>`
 }
 async function view(){
  const data=await api("GET","/memories");
  return (me?.role==="cr"?`<details class="card memoryCompose"><summary>＋ Share a memory or schedule a surprise</summary>
   <label class="lbl" for="memTitle">Title · visible immediately</label><input class="field" id="memTitle" maxlength="80" placeholder="Halfway to graduation">
   <label class="lbl" for="memText">Message</label><textarea class="field" maxlength="700" id="memText" placeholder="Write a message for the class"></textarea>
   <div class="grid2"><div><label class="lbl" for="memFile">Photo (optional)</label><input class="field" type="file" id="memFile" accept="image/png,image/jpeg,image/webp"></div>
   <div><label class="lbl" for="memTime">Reveal time in Pakistan</label><input id="memTime" type="datetime-local" class="field"></div></div>
   <p class="meta">Leave the time blank to share now. Use photos you have permission to share with everyone signed in.</p>
   <button class="btn" data-act="memory" data-op="publish">Share with class</button></details>`:'')+
   `<div id="memWall">${cards(data)}</div>`;
 }
 async function refresh(force=false){
  const el=$("memWall");
  if(!el||tab!=="Memories"||!me||(!force&&loading))return;
  loading=true;
  try{
   const data=await api("GET","/memories");
   if(!el.isConnected||tab!=="Memories"||!me||data.now<(el._stamp||0))return;
   el._stamp=data.now;
   const hash=JSON.stringify(data.items);
   if(el._hash!==hash){el._hash=hash;el.innerHTML=cards(data)}else last=Date.now();
  }catch(e){last=Date.now();if(force)fail(e)}
  finally{loading=false}
 }
 function tick(){
  if(!me||tab!=="Memories"||document.hidden||!$("memWall"))return;
  let due=false;
  document.querySelectorAll("[data-reveal]").forEach(el=>{
   const left=Math.ceil((+el.dataset.reveal-Date.now()-skew)/1000);
   if(left<=0){el.textContent='Opening…';due=true;return}
   el.textContent=(left>=86400?Math.floor(left/86400)+'d ':'')+[Math.floor(left/3600)%24,Math.floor(left/60)%60,left%60].map(n=>String(n).padStart(2,'0')).join(':');
  });
  if(Date.now()-last>(due?1200:10000))refresh();
 }
 async function action(b){
  const {op,id}=b.dataset;
  if(op==='view'){
   const d=document.createElement('dialog');d.className='memoryFull';d.append(b.querySelector('img').cloneNode(true));d.firstChild.loading='eager';
   const close=document.createElement('button');close.textContent='Close';close.className='btn';d.append(close);d.onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal();return
  }
  if(op==='publish'){
   const title=val("memTitle"),caption=val("memText"),file=$("memFile").files[0],time=val("memTime");
   const opens=time?Date.parse(time+'+05:00'):0;
   if(time&&(!opens||opens<=Date.now()+skew))return toast("Choose a future time or clear the time field.");
   if(!title||(!caption&&!file))return toast("Enter a title and a message or photo.");
   if(file&&file.size>15*1024*1024)return toast("Please select an image under 15 MB.");
   let photo=file?await readPhoto(file,1280,false):'';
   if(photo.length>280000)photo=await readPhoto(file,800,false);
   await api('POST','/memories',{title,caption,photo,opens});
   toast(time?'Surprise scheduled':'Shared with class');return render()
  }
  if(op==='remove'){
   if(!await confirmD('Remove this memory?','The post and its reactions will be deleted.','Remove'))return;
   await api('DELETE','/memories/'+id,{});
  }else if(op==='like')await api('PUT','/memories/'+id+'/heart',{liked:b.getAttribute('aria-pressed')!=='true'});
  await refresh(true);tick();
 }
 setInterval(tick,1000);
 return {view,tick,action};
})();
