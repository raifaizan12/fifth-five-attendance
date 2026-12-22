"use strict";
process.env.PGLITE="1";process.env.ADMIN_PASSWORD="TestPortal123";process.env.CLASS_CODE="test-class";
const assert=require("node:assert/strict"), app=require("../app");
const {chromium}=require("playwright");
(async()=>{
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.on("listening",r));
 const base="http://127.0.0.1:"+server.address().port;
 let browser;try{browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]});}catch(e){server.close();throw e}
 try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},permissions:[],colorScheme:"light"});
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await ctx.route("https://**",r=>r.abort());page.setDefaultTimeout(20000);await page.goto(base,{waitUntil:'domcontentloaded'});await page.locator("#un").fill("cr");await page.locator("#pw").fill("TestPortal123");await page.locator('[data-act="login"]').click();await page.locator('[data-act="tab"][data-t="Attendance"]').first().waitFor();await page.locator('[data-act="tab"][data-t="Attendance"]').first().click();await page.locator("#ns").fill("Operating Systems");await page.locator('[data-act="addsub"]').click();await page.locator("#om").waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-attendance-desktop.png"),fullPage:false});await page.locator('[data-act="startopen"]').click();await page.locator(".codebig").first().waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-session-desktop.png"),fullPage:false});await page.locator('[data-act="tab"][data-t="Plus"]').first().click();await page.getByText("Class operations").waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-plus-desktop.png"),fullPage:false});await page.locator('[data-act="plus-tab"][data-v="planner"]').first().click();await page.locator("#task-title").fill("Study operating systems");await page.locator('[data-act="plus-task-add"]').click();await page.getByText("Study operating systems",{exact:true}).waitFor();await page.locator('[data-act="plus-tab"][data-v="polls"]').first().click();await page.locator("#poll-q").fill("Best revision time?");await page.locator("#poll-opts").fill("Morning\nEvening");await page.locator('[data-act="plus-poll-create"]').click();await page.getByText("Best revision time?",{exact:true}).waitFor();await page.locator('[data-act="tab"][data-t="Account"]').first().click();await page.locator("#portal-logo-file").setInputFiles("public/icon-192.png");await page.locator('[data-act="plus-logo"]').click();await page.locator(".portal-logo-image").first().waitFor();
 await page.locator(".logo-preview .portal-logo-image").waitFor();
 await page.locator("#pic1").setInputFiles("public/icon-512.png");
 await page.locator(".photos img").first().waitFor();
 await page.locator('[data-act="tab"][data-t="Home"]').first().click();
 await page.locator(".cover").first().waitFor();
 await page.screenshot({path:"/tmp/home.png"});
 const student=await browser.newContext({permissions:[],viewport:{width:390,height:844}});
 const join=await student.request.post(base+"/api/register",{headers:{"X-Requested-With":"portal"},data:{username:"student-test".replace("-",""),name:"Test Student",roll:"123",password:"Secret123",code:"test-class"}});
 assert.equal(join.status(),200);
 const phone=await student.newPage();phone.on("pageerror",e=>errors.push(e.message));
 await student.route("https://**",r=>r.abort());phone.setDefaultTimeout(20000);await phone.goto(base,{waitUntil:'domcontentloaded'});await phone.locator('input.code').first().waitFor();await phone.screenshot({path:'/tmp/phone.png'});await phone.locator("input.code").first().fill((await page.evaluate(()=>fetch("/api/attendance/open").then(r=>r.json()))).items[0].code);
 await phone.locator('[data-act="selfmark"]').first().click();
 await phone.getByText("Your attendance is marked").first().waitFor({timeout:7000});
 await phone.locator('.shortcut [data-t="Lessons"]').click();
 await phone.locator('textarea').first().fill('More examples please');
 await phone.locator('[data-act="sendlesson"]').first().click();
 await phone.getByText('Update feedback').first().waitFor();
 await student.close();
 await page.setViewportSize({width:390,height:844});await page.locator('[data-act="tab"][data-t="Attendance"]').filter({visible:true}).first().click();await page.locator(".codebig").first().waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-session-mobile.png"),fullPage:false});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Mobile horizontal overflow");
 assert.deepEqual(errors,[]);console.log("PASS: desktop/mobile UI navigation, code attendance, new planner/poll, logo upload, no browser JS errors");
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
