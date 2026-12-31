/* Task 4 regression validation: real localhost HTTP requests plus actual frontend JS in a DOM contract harness.
 * No browser layout or screenshots are claimed by this test suite. No real personal inputs.
 */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {createServer} = require("../server");
const API = require("../js/api");
const {mount} = require("./dom_harness");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT,"validation/task4");
fs.mkdirSync(OUT,{recursive:true});
const csv = fs.readFileSync(path.join(ROOT,"data/task3-original/practice-data.csv"),"utf8").trim().split(/\r?\n/);
const supplied = csv.slice(1).map(line=>{
  const [service_id,name,duration_min,price,available_slot] = line.split(",");
  return {service_id,name,duration_min:Number(duration_min),price:Number(price),available_slot};
});
const good = {service_id:"SERVICE-0001",booking_date:"2027-01-07",available_slot:"11:00"};
const results = [];
let observations = [];
async function test(id, test_case, expected, fn) {
  observations=[];
  let passed = true;
  try { await fn(); }
  catch(error) { passed=false; observations.push(error.message); }
  const observed = observations.join(" | ") || "(no observation)";
  const row={test_id:id,test_case,expected,observed,pass_fail:passed?"PASS":"FAIL",evidence:"test-log.txt"};
  results.push(row);
  console.log("["+row.pass_fail+"] "+id+" "+test_case+" — "+observed);
}
const observe=x=>observations.push(typeof x==="string"?x:JSON.stringify(x));
const wait=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const server=createServer({delayMs:45,slowMs:250,now:()=>new Date("2026-12-31T12:00:00+05:30")});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+server.address().port+"/";
  const client=API.createClient({baseUrl:base+"api/"});
  async function http(route, init={}) {
    const response=await fetch(base+route,init);
    const data=await response.json();
    return {status:response.status,data,location:response.headers.get("location")};
  }
  const post=(body, suffix="")=>http("api/bookings"+suffix,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  let saved;
  try {
    await test("T01","Normal input: service list and valid booking","GET 200 exact 24 CSV records; POST 201 correct mock receipt",async()=>{
      const r=await http("api/services");observe({status:r.status,count:r.data.count,exactMatch:JSON.stringify(r.data.services)===JSON.stringify(supplied)});
      assert.equal(r.status,200);assert.equal(r.data.synthetic,true);assert.deepEqual(r.data.services,supplied);
      const b=await post(good);saved=b.data.booking;
      observe({status:b.status,service:saved.service_id,price:saved.price,duration:saved.duration_min,slot:saved.available_slot,reference:saved.booking_id});
      assert.equal(b.status,201);assert.equal(b.data.synthetic,true);assert.equal(saved.status,"confirmed");assert.equal(saved.price,306);assert.equal(saved.duration_min,84);assert.equal(saved.booking_date,good.booking_date);assert.equal(saved.available_slot,good.available_slot);assert.equal(b.location,"/api/bookings/"+saved.booking_id);
    });
    await test("T02","Missing or empty input","POST {} returns 400 with three required-field messages",async()=>{
      const r=await post({});observe(r);assert.equal(r.status,400);assert.equal(r.data.error.code,"MISSING_FIELDS");assert.deepEqual(Object.keys(r.data.error.fields),["service_id","booking_date","available_slot"]);
    });
    await test("T03","Constraint violation: unsupported slot","POST mismatched slot returns 422 with corrective message",async()=>{
      const r=await post({...good,available_slot:"15:30"});observe(r);assert.equal(r.status,422);assert.match(r.data.error.fields.available_slot,/11:00/);
    });
    await test("T04","Service detail","GET SERVICE-0013 returns exact matching record",async()=>{
      const r=await http("api/services/SERVICE-0013");observe(r);assert.equal(r.status,200);assert.deepEqual(r.data.service,supplied[12]);
    });
    await test("T05","Unknown service","GET and POST unknown service return 404",async()=>{
      const d=await http("api/services/SERVICE-9999"), b=await post({...good,service_id:"SERVICE-9999"});
      observe({get:d.status,post:b.status,code:b.data.error.code});assert.equal(d.status,404);assert.equal(b.status,404);
    });
    await test("T06","Empty service dataset","GET 200 with zero records",async()=>{
      const r=await http("api/services?dataset=empty");observe(r);assert.equal(r.status,200);assert.deepEqual(r.data.services,[]);assert.equal(r.data.count,0);
    });
    await test("T07","Missing service dataset","GET 503 with data unavailable error",async()=>{
      const r=await http("api/services?dataset=missing");observe(r);assert.equal(r.status,503);assert.equal(r.data.error.code,"DATA_UNAVAILABLE");
    });
    await test("T08","Invalid input records","API exposes intentionally invalid records unchanged, no silent replacements",async()=>{
      const r=await http("api/services?dataset=invalid");observe({status:r.status,count:r.data.count,invalidRows:r.data.services.slice(3)});assert.equal(r.status,200);assert.equal(r.data.count,8);assert.equal(r.data.services[3].duration_min,-15);assert.equal(r.data.services[4].price,"abc");assert.equal(r.data.services[6].name,"");
    });
    await test("T09","Past booking and elapsed slot","Past date and elapsed same-day slot are both rejected",async()=>{
      const p=await post({...good,booking_date:"2026-12-30"}), e=await post({...good,booking_date:"2026-12-31"});
      observe({past:p.data.error,elapsed:e.data.error});assert.equal(p.status,422);assert.match(p.data.error.fields.booking_date,/future/);assert.equal(e.status,422);assert.match(e.data.error.fields.available_slot,/passed/);
    });
    await test("T10","Invalid calendar date","Nonexistent calendar date rejected",async()=>{
      const r=await post({...good,booking_date:"2027-02-30"});observe(r);assert.equal(r.status,422);assert.match(r.data.error.fields.booking_date,/valid calendar date/);
    });
    await test("T11","Malformatted JSON","POST malformed JSON returns 400, no server crash",async()=>{
      const r=await http("api/bookings",{method:"POST",headers:{"Content-Type":"application/json"},body:"{"});observe(r);assert.equal(r.status,400);assert.equal(r.data.error.code,"INVALID_JSON");
    });
    await test("T12","Unexpected personal fields prohibited","Server refuses extra name/email fields",async()=>{
      const r=await post({...good,email:"alex@example.com"});observe({status:r.status,code:r.data.error.code});assert.equal(r.status,400);assert.equal(r.data.error.code,"UNEXPECTED_FIELDS");
    });
    await test("T13","Booking receipt lookup","GET previously created receipt; unknown receipt returns 404",async()=>{
      const found=await http("api/bookings/"+saved.booking_id), bad=await http("api/bookings/DEMO-UNKNOWN");observe({retrieval:found.status,reference:found.data.booking.booking_id,unknown:bad.status});assert.equal(found.status,200);assert.deepEqual(found.data.booking,saved);assert.equal(bad.status,404);
    });
    await test("T14","HTTP method and body constraints","GET /api/bookings 405; wrong content type 415",async()=>{
      const m=await http("api/bookings"), b=await http("api/bookings",{method:"POST",body:"test"});observe({method:m.status,contentType:b.status});assert.equal(m.status,405);assert.equal(b.status,415);
    });
    await test("T15","Service and booking API failure","Both deliberate outages produce 503",async()=>{
      const g=await http("api/services?simulate=error"), b=await post(good,"?simulate=error"); observe({service:g.status,booking:b.status,code:b.data.error.code});assert.equal(g.status,503);assert.equal(b.status,503);
    });
    await test("T16","Frontend client async loading state","Actual HTTP list request remains pending; phases loading → success",async()=>{
      const phases=[];const task=API.withState(()=>client.listServices({simulate:"slow"}),p=>phases.push(p));
      await wait(30);observe({pending:phases.slice()});assert.deepEqual(phases,["loading"]);
      const records=await task;observe({completed:phases,count:records.length});assert.deepEqual(phases,["loading","success"]);assert.equal(records.length,24);
    });
    await test("T17","Client failure and timeout","HTTP failure emits loading → error; actual slow request times out",async()=>{
      const phases=[];let error;
      try{await API.withState(()=>client.createBooking(good,{simulate:"error"}),p=>phases.push(p));}catch(e){error=e;}
      observe({phases,status:error.status,code:error.code});assert.deepEqual(phases,["loading","error"]);assert.equal(error.status,503);
      const quick=API.createClient({baseUrl:base+"api/",timeoutMs:20});
      await assert.rejects(()=>quick.listServices({simulate:"slow"}),e=>{observe({timeout:e.code,message:e.message});return e.code==="TIMEOUT";});
    });
    await test("T18","Static frontend and API script","Same-origin pages, API client, stylesheet served; private input and server source not served",async()=>{
      const names=["index.html","services.html","service-details.html","booking.html","about.html","contact.html","js/api.js","css/api.css"];
      for(const file of names){
        const r=await fetch(base+file);assert.equal(r.status,200);const text=await r.text();
        if(file.endsWith(".html")){assert.ok(text.includes('src="js/api.js"'));assert.ok(!text.includes('src="data/services.js"'));}
      }
      const p=await fetch(base+"server.js"), d=await fetch(base+"data/task3-original/practice-data.csv");
      observe({pagesAndAssets:names.length,serverSource:p.status,originalInput:d.status});assert.equal(p.status,404);assert.equal(d.status,404);
    });
    await test("T19","Frontend service list integration (DOM harness)","Actual page script shows pending state, then renders 24 results from GET",async()=>{
      const ui=mount(base,"services.html?api=slow");observe({initial:ui.el("main").getAttribute("data-api-state"),catalogHidden:ui.el("catalog").hidden,loadingMarkup:ui.el("data-status").innerHTML.includes("Loading services")});
      assert.equal(ui.el("main").getAttribute("data-api-state"),"loading");assert.equal(ui.el("catalog").hidden,true);
      assert.match(ui.el("data-status").innerHTML,/Loading services/);
      await ui.ready();observe({final:ui.el("main").getAttribute("data-api-state"),count:ui.el("result-count").textContent,requests:ui.requests.map(r=>r.route+r.query)});
      assert.equal(ui.el("catalog").hidden,false);assert.match(ui.el("result-count").textContent,/Showing 24 of 24/);assert.equal((ui.el("results").innerHTML.match(/class="card"/g)||[]).length,24);assert.equal(ui.requests[0].route,"/api/services");
    });
    await test("T20","Frontend empty, API failure and invalid records (DOM harness)","Empty and failed catalog hidden with messages; invalid rows excluded with notice",async()=>{
      for(const [route,status,words] of [["services.html?dataset=empty","empty","No services are available yet"],["services.html?api=error","missing","Service data could not be loaded"],["services.html?dataset=invalid","ok","5 records were skipped"]]){
        const ui=mount(base,route);await ui.ready();observe({route,status:ui.window.SERVORA_STATE.status,valid:ui.window.SERVORA_STATE.valid,catalogHidden:ui.el("catalog").hidden,notice:ui.el("data-status").innerHTML.replace(/<[^>]+>/g," ").trim().slice(0,150)});
        assert.equal(ui.window.SERVORA_STATE.status,status);assert.ok(ui.el("data-status").innerHTML.includes(words));
        if(status==="ok"){assert.equal(ui.window.SERVORA_STATE.valid,3);assert.equal(ui.el("catalog").hidden,false);}
        else assert.equal(ui.el("catalog").hidden,true);
      }
    });
    await test("T21","Frontend detail endpoint (DOM harness)","Page gets list and detail; selected service displayed",async()=>{
      const ui=mount(base,"service-details.html?id=SERVICE-0013");await ui.ready();observe(ui.requests.map(x=>x.route));
      assert.deepEqual(ui.requests.map(x=>x.route),["/api/services","/api/services/SERVICE-0013"]);
      assert.ok(ui.el("detail").innerHTML.includes("SERVICE-0013"));assert.ok(ui.el("detail").innerHTML.includes("85 min"));
    });
    await test("T22","Frontend booking pending, duplicate click and privacy (DOM harness)","POST pending disables inputs; repeated click sends one POST; receipt shown; name/email never sent",async()=>{
      const ui=mount(base,"booking.html?id=SERVICE-0001&booking=slow");await ui.ready();
      assert.equal(ui.el("b-service").value,"SERVICE-0001");
      await ui.fillBooking();
      const first=ui.el("booking-form").emit("submit");const second=ui.el("booking-form").emit("submit");
      observe({pending:ui.el("booking-form").getAttribute("data-booking-state"),disabled:ui.doc.submit.disabled,visibleStatus:!ui.el("booking-api-status").hidden});
      assert.equal(ui.doc.submit.disabled,true);assert.equal(ui.el("b-date").disabled,true);assert.equal(ui.el("booking-api-status").hidden,false);assert.match(ui.el("booking-api-status").innerHTML,/Submitting booking/);
      await Promise.all([first,second]);
      const posts=ui.requests.filter(x=>x.method==="POST");
      observe({posts:posts.length,payloadKeys:Object.keys(posts[0].body),status:ui.el("booking-form").getAttribute("data-booking-state"),reference:ui.el("booking-reference").textContent,successVisible:!ui.el("booking-success").hidden});
      assert.equal(posts.length,1);assert.deepEqual(posts[0].body,good);assert.equal(ui.el("booking-success").hidden,false);assert.match(ui.el("booking-reference").textContent,/^DEMO-/);assert.equal(ui.el("booking-form").hidden,true);assert.equal(ui.el("b-email").value,"");assert.equal(ui.el("b-name").value,"");
      await ui.el("receipt-check").emit("click");observe(ui.el("receipt-status").textContent);assert.match(ui.el("receipt-status").textContent,/Receipt verified/);
      await ui.el("booking-again").emit("click");assert.equal(ui.el("booking-form").hidden,false);assert.equal(ui.el("booking-success").hidden,true);
    });
    await test("T23","Frontend missing and failed booking recovery (DOM harness)","Empty request stays local; 503 preserves form; normal retry confirms",async()=>{
      const ui=mount(base,"booking.html?booking=error");await ui.ready();await ui.el("booking-form").emit("submit");
      observe({emptyPostCount:ui.requests.filter(x=>x.method==="POST").length,validationVisible:!ui.el("booking-errors").hidden});
      assert.equal(ui.requests.filter(x=>x.method==="POST").length,0);assert.equal(ui.el("booking-errors").hidden,false);
      await ui.fillBooking();await ui.el("booking-form").emit("submit");
      observe({failedState:ui.el("booking-form").getAttribute("data-booking-state"),formVisible:!ui.el("booking-form").hidden,successVisible:!ui.el("booking-success").hidden,errorText:ui.el("booking-api-error").textContent});
      assert.equal(ui.el("booking-form").getAttribute("data-booking-state"),"error");assert.equal(ui.el("booking-form").hidden,false);assert.equal(ui.el("booking-success").hidden,true);assert.equal(ui.el("b-email").value,"alex@example.com");assert.equal(ui.doc.submit.disabled,false);
      ui.loc.searchParams.delete("booking");await ui.el("booking-form").emit("submit");
      observe({retryState:ui.el("booking-form").getAttribute("data-booking-state"),successVisible:!ui.el("booking-success").hidden});
      assert.equal(ui.el("booking-form").getAttribute("data-booking-state"),"success");assert.equal(ui.el("booking-success").hidden,false);
    });
  }finally{await new Promise(r=>server.close(r));}
  const fields=["test_id","test_case","expected","observed","pass_fail","evidence"];
  const quote=v=>'"'+String(v).replace(/"/g,'""')+'"';
  fs.writeFileSync(path.join(OUT,"validation-results.csv"),fields.join(",")+"\n"+results.map(r=>fields.map(f=>quote(r[f])).join(",")).join("\n")+"\n");
  const passed=results.filter(r=>r.pass_fail==="PASS").length;
  const log=["Task 4 — localhost HTTP and frontend DOM-contract validation","Fixed synthetic clock: 2026-12-31 12:00 IST. Shortened API delays only for tests.","No real data. DOM harness does not render a real browser or check CSS/visual appearance.","",...results.map(r=>r.test_id+" | "+r.pass_fail+" | "+r.test_case+"\nExpected: "+r.expected+"\nObserved: "+r.observed+"\n"),passed+"/"+results.length+" passed"].join("\n");
  fs.writeFileSync(path.join(OUT,"test-log.txt"),log+"\n");
  console.log(passed+"/"+results.length+" passed");
  process.exitCode=passed===results.length?0:1;
})().catch(e=>{console.error(e);process.exitCode=1;});
