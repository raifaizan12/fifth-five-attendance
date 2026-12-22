"use strict";

exports.schema=`
ALTER TABLE covers ADD COLUMN IF NOT EXISTS framing JSONB NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS memories(id SERIAL PRIMARY KEY,title TEXT NOT NULL,caption TEXT NOT NULL,photo TEXT NOT NULL,opens DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS memory_hearts(mid INT REFERENCES memories(id) ON DELETE CASCADE,uid INT REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(mid,uid));
`;
exports.register=({app,q,need,needCR,A,one,clean,intId})=>{
 app.put('/api/covers/:slot/frame',needCR,A(async(req,res)=>{
  const {desktop,phone,version}=req.body;
  const valid=a=>Array.isArray(a)&&a.length===3&&a.every((n,i)=>Number.isInteger(n)&&n>=(i===2?100:0)&&n<=(i===2?300:100));
  if(!valid(desktop)||!valid(phone))return res.status(400).json({error:'Invalid crop settings.'});
  const row=await one('UPDATE covers SET framing=$1::jsonb WHERE slot=$2 AND version=$3 RETURNING slot',
   [JSON.stringify({desktop,phone}),intId(req.params.slot)||0,clean(version,50)]);
  if(!row)return res.status(409).json({error:'This picture has changed. Reload the editor.'});
  res.json({ok:true});
 }));
 app.get('/api/memories',need,A(async(req,res)=>{
  const now=Date.now();
  const items=await q(`SELECT m.id,m.title,m.opens,
   CASE WHEN m.opens<=$1 THEN m.caption ELSE '' END AS caption,
   (m.opens<=$1 AND m.photo<>'') AS pictured,
   (SELECT COUNT(*)::int FROM memory_hearts h WHERE h.mid=m.id) AS hearts,
   EXISTS(SELECT 1 FROM memory_hearts h WHERE h.mid=m.id AND h.uid=$2) AS liked
   FROM memories m ORDER BY m.opens DESC,m.id DESC`,[now,req.user.id]);
  res.set("Cache-Control","no-store").json({now,items});
 }));
 app.post('/api/memories',needCR,A(async(req,res)=>{
  const title=clean(req.body.title,80),caption=clean(req.body.caption,700),photo=req.body.photo||'',opens=req.body.opens||Date.now();
  if(!title||(!caption&&!photo)||!Number.isSafeInteger(opens)||opens<0||opens>8640000000000000)return res.status(400).json({error:'Enter a title, a photo or message and a valid time.'});
  if(photo&&(typeof photo!=='string'||photo.length>280000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(photo)))return res.status(400).json({error:'Choose a smaller picture.'});
  res.json(await one('INSERT INTO memories(title,caption,photo,opens) VALUES($1,$2,$3,$4) RETURNING id',[title,caption,photo,opens]));
 }));
 app.get('/api/memories/:id/photo',need,A(async(req,res)=>{
  const m=await one("SELECT photo FROM memories WHERE id=$1 AND opens<=$2",[intId(req.params.id)||0,Date.now()]);
  if(!m?.photo)return res.sendStatus(404);
  res.set('Cache-Control','private, no-store').type('jpeg').send(Buffer.from(m.photo.split(',')[1],"base64"));
 }));
 app.put('/api/memories/:id/heart',need,A(async(req,res)=>{
  const id=intId(req.params.id)||0,uid=req.user.id;
  if(!await one("SELECT id FROM memories WHERE id=$1 AND opens<=$2",[id,Date.now()]))return res.sendStatus(404);
  if(req.body.liked===true)await q('INSERT INTO memory_hearts(mid,uid) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,uid]);
  else await q('DELETE FROM memory_hearts WHERE mid=$1 AND uid=$2',[id,uid]);
  res.json({ok:true});
 }));
 app.delete('/api/memories/:id',needCR,A(async(req,res)=>{
  await q('DELETE FROM memories WHERE id=$1',[intId(req.params.id)||0]);
  res.json({ok:true});
 }));
};
