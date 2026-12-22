"use strict";
const crypto=require("crypto");
exports.SCHEMA=`
CREATE TABLE IF NOT EXISTS covers(slot INT PRIMARY KEY, photo TEXT NOT NULL, version TEXT NOT NULL);
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS venue TEXT NOT NULL DEFAULT 'Classroom';
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS rotating BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS prompt TEXT NOT NULL DEFAULT '';
ALTER TABLE open_sessions ADD COLUMN IF NOT EXISTS solution TEXT NOT NULL DEFAULT '';
ALTER TABLE self_marks ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'Classroom';
ALTER TABLE self_marks ADD COLUMN IF NOT EXISTS feedback TEXT NOT NULL DEFAULT '';
ALTER TABLE self_marks ADD COLUMN IF NOT EXISTS question TEXT NOT NULL DEFAULT '';
`;
exports.code=(o,now,secret)=>{
 if(!o.rotating)return o.code;
 const step=Math.floor((now-o.opened_at)/60000);
 const value=crypto.createHmac('sha256',secret).update('attendance/'+o.id+'/'+o.code+'/'+step).digest().readUInt32BE();
 return String(value%10000).padStart(4,'0');
};
exports.register=({app,q,one,A,need,needCR,clean,intId})=>{
 app.get('/api/covers',need,A(async(req,res)=>res.json(await q('SELECT slot,version,framing FROM covers ORDER BY slot'))));
 app.get('/api/covers/:slot',need,A(async(req,res)=>{
  const img=await one('SELECT photo,version FROM covers WHERE slot=$1',[intId(req.params.slot)||0]);
  if(!img)return res.sendStatus(404);
  res.vary('Cookie').set('Cache-Control',req.query.v===img.version?'private, max-age=86400, immutable':'no-store');
  res.type('jpeg').send(Buffer.from(img.photo,'base64'));
 }));
 app.put('/api/covers/:slot',needCR,A(async(req,res)=>{
  const slot=intId(req.params.slot),photo=req.body.photo;
  if(![1,2,3].includes(slot))return res.sendStatus(400);
  if(photo===null)await q('DELETE FROM covers WHERE slot=$1',[slot]);
  else{
   if(typeof photo!=='string'||photo.length>290000||!/^\/9j\/[A-Za-z0-9+/]+=*$/.test(photo))return res.status(400).json({error:'Select a smaller JPEG image.'});
   await q('INSERT INTO covers(slot,photo,version) VALUES($1,$2,$3) ON CONFLICT(slot) DO UPDATE SET photo=excluded.photo,version=excluded.version,framing=DEFAULT',[slot,photo,crypto.randomUUID()]);
  }
  res.json({ok:true});
 }));
 app.get('/api/lesson-feedback',need,A(async(req,res)=>{
  const staff=req.user.role==='cr';
  res.json(await q(`SELECT m.session_id,m.channel,m.feedback,m.question,o.date,s.name AS subject
    ${staff?',u.name,u.roll':''} FROM self_marks m JOIN open_sessions o ON o.id=m.session_id
    JOIN subjects s ON s.id=o.subject_id JOIN users u ON u.id=m.user_id
    WHERE ${staff?'true':'m.user_id=$1'} ORDER BY m.at DESC LIMIT ${staff?500:15}`,staff?[]:[req.user.id]));
 }));
 app.put('/api/lesson-feedback/:id',need,A(async(req,res)=>{
  const feedback=req.body.feedback;
  if(req.user.role!=='student'||!['Clear','More practice','Need help'].includes(feedback))return res.sendStatus(400);
  const row=await one('UPDATE self_marks SET feedback=$1,question=$2 WHERE session_id=$3 AND user_id=$4 RETURNING session_id',
    [feedback,clean(req.body.question,300),intId(req.params.id)||0,req.user.id]);
  if(!row)return res.sendStatus(403);
  res.json({ok:true});
 }));
};
