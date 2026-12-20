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
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto(base);await page.locator("#un").fill("cr");await page.locator("#pw").fill("TestPortal123");await page.locator('[data-act="login"]').click();await page.locator('[data-act="tab"][data-t="Attendance"]').first().waitFor();await page.locator('[data-act="tab"][data-t="Attendance"]').first().click();await page.locator("#ns").fill("Operating Systems");await page.locator('[data-act="addsub"]').click();await page.locator("#om").waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-attendance-desktop.png"),fullPage:false});await page.locator('[data-act="startopen"]').click();await page.locator(".codebig").first().waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-session-desktop.png"),fullPage:false});await page.locator('[data-act="tab"][data-t="Plus"]').first().click();await page.getByText("Class operations").waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-plus-desktop.png"),fullPage:false});await page.locator('[data-act="plus-tab"][data-v="planner"]').first().click();await page.locator("#task-title").fill("Study operating systems");await page.locator('[data-act="plus-task-add"]').click();await page.getByText("Study operating systems",{exact:true}).waitFor();await page.locator('[data-act="plus-tab"][data-v="polls"]').first().click();await page.locator("#poll-q").fill("Best revision time?");await page.locator("#poll-opts").fill("Morning\nEvening");await page.locator('[data-act="plus-poll-create"]').click();await page.getByText("Best revision time?",{exact:true}).waitFor();await page.locator('[data-act="tab"][data-t="Account"]').first().click();await page.locator("#portal-logo-file").setInputFiles("public/icon-192.png");await page.locator('[data-act="plus-logo"]').click();await page.locator(".portal-logo-image").first().waitFor();
 await page.locator('[data-campus="open"][data-value="news"]').first().waitFor({state:"attached",timeout:3000}).catch(()=>{});
 await page.locator('[data-act="tab"][data-t="Campus"]').first().click();
 await page.locator('[data-campus="open"][data-value="news"]').first().click();
 await page.locator(".c-news").waitFor({timeout:5000});
 assert.equal(await page.locator(".c-news li").count(),40);
 await page.locator('[data-campus="open"][data-value="home"]').first().click();
 await page.locator('[data-campus="group"][data-value="2"]').click();
 await page.locator('[data-campus="open"][data-value="code"]').click();
 await page.locator('[data-campus="run"]').click();
 await page.waitForTimeout(1200);
 assert.match(await page.locator("#code-result").innerText(),/25/);
 await page.evaluate(async()=>{C.page="ai0";await render()});
 await page.locator("#ai-file").setInputFiles(require("node:path").join(require("node:os").tmpdir(),"portal-test-report.pdf"));
 await page.waitForFunction(()=>document.getElementById("ai-input").value.includes("Attendance"),null,{timeout:6000});
 await page.evaluate(async()=>{for(const x of catalog){C.page=x.key;const h=await campusView();if(!h.includes(x.name))throw Error("Missing "+x.key)}});
 await page.evaluate(async()=>{C.page="memory";await render()});
 await page.fill("#c-title","Our first semester");
 await page.fill("#c-day","2024-10-01");
 await page.locator('[data-campus="create"]').click();
 await page.getByText("Our first semester",{exact:true}).waitFor({timeout:4000});
 await page.evaluate(async()=>{C.page="home";C.group=3;await render()});
 await page.screenshot({path:"/tmp/campus11.png"});
 console.log("PASS: Campus catalog, updates, PDF extraction, JS interpreter and timeline");
 const student=await browser.newContext({permissions:[],viewport:{width:390,height:844}});
 const join=await student.request.post(base+"/api/register",{headers:{"X-Requested-With":"portal"},data:{username:"student-test".replace("-",""),name:"Test Student",roll:"123",password:"Secret123",code:"test-class"}});
 assert.equal(join.status(),200);
 const phone=await student.newPage();phone.on("pageerror",e=>errors.push(e.message));
 await phone.goto(base);await phone.locator("input.code").first().fill((await page.evaluate(()=>fetch("/api/attendance/open").then(r=>r.json()))).items[0].code);
 await phone.locator('[data-act="selfmark"]').first().click();
 await phone.getByText("Your attendance is marked").first().waitFor({timeout:7000});
 await student.close();
 await page.setViewportSize({width:390,height:844});await page.locator('[data-act="tab"][data-t="Attendance"]').filter({visible:true}).first().click();await page.locator(".codebig").first().waitFor();await page.waitForTimeout(350);await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"portal-session-mobile.png"),fullPage:false});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Mobile horizontal overflow");
 assert.deepEqual(errors,[]);console.log("PASS: desktop/mobile UI navigation, code attendance, new planner/poll, logo upload, no browser JS errors");
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
