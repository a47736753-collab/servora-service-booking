"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const ROOT = path.join(__dirname,"..");
const OUT = path.join(ROOT,"validation/task4");
const rows=[];
async function test(id,name,expected,fn){
  let observed,pass_fail;
  try {observed=await fn();pass_fail="PASS";}
  catch(error){observed=String(error.stack||error);pass_fail="FAIL";}
  console.log(pass_fail,id,name,observed);
  rows.push({test_id:id,test_case:name,expected,observed,pass_fail,evidence:"deployment-test-log.txt"});
}
(async()=>{
  const entry=await import("../api/index.mjs");
  const call=(route,init)=>entry.default.fetch(new Request("https://servora.example"+route,init));
  let receipt;
  await test("D01","Static deploy build","Six pages, public assets, no original data or server source",()=>{
    execFileSync(process.execPath,["scripts/build.js"],{cwd:ROOT});
    const found=fs.readdirSync(path.join(ROOT,"dist")).sort();
    assert.deepEqual(found,["about.html","booking.html","contact.html","css","images","index.html","js","service-details.html","services.html"]);
    return found.join(", ");
  });
  await test("D02","Vercel web handler normal and rewrite URLs","GET /api/services and rewritten route each return exact 24 records",async()=>{
    const a=await call("/api/services"), b=await call("/api/index?__route=services");
    assert.equal(a.status,200);assert.equal(b.status,200);
    const expected=JSON.parse(fs.readFileSync(path.join(ROOT,"data/task4-original/mock-input.json")));
    assert.deepEqual((await a.json()).services,expected);assert.deepEqual((await b.json()).services,expected);
    return "Both URLs return HTTP 200; exact match with all 24 supplied records.";
  });
  await test("D03","Serverless booking and fresh handler receipt","201 from rewritten POST, subsequent separate handler returns matching receipt",async()=>{
    const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
    const response=await call("/api/index?__route=bookings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({service_id:"SERVICE-0001",booking_date:date,available_slot:"11:00"})});
    assert.equal(response.status,201);receipt=(await response.json()).booking;
    const fresh=await import("../api/index.mjs?fresh=1");
    const check=await fresh.default.fetch(new Request("https://servora.example/api/index?__route=bookings/"+receipt.booking_id));
    assert.equal(check.status,200);assert.deepEqual((await check.json()).booking,receipt);
    return "POST 201; fresh module instance GET 200; matching self-contained demo reference.";
  });
  await test("D04","Failure handling through hosted adapter","503 mock outage, 400 missing fields and 404 invalid receipt",async()=>{
    const a=await call("/api/index?__route=services&simulate=error");
    const b=await call("/api/bookings",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
    const c=await call("/api/bookings/DEMO-UNKNOWN");
    assert.deepEqual([a.status,b.status,c.status],[503,400,404]);
    return "HTTP "+[a.status,b.status,c.status].join(", ");
  });
  await test("D05","Unknown routes and methods","Unknown path 404; POST to services 405",async()=>{
    const a=await call("/api/index?__route=unknown");
    const b=await call("/api/services",{method:"POST"});
    assert.deepEqual([a.status,b.status],[404,405]);return "HTTP 404, 405";
  });
  await test("D06","Task 4 data provenance","Four supplied input files identical to Task 3 inputs",()=>{
    const files=["data-dictionary.csv","practice-data.csv","mock-input.json","validation-template.csv"];
    for(const f of files)assert.deepEqual(fs.readFileSync(path.join(ROOT,"data/task4-original",f)),fs.readFileSync(path.join(ROOT,"data/task3-original",f)));
    return "4/4 byte-identical.";
  });
  const keys=["test_id","test_case","expected","observed","pass_fail","evidence"];
  const csv=v=>'"'+String(v).replaceAll('"','""')+'"';
  fs.writeFileSync(path.join(OUT,"deployment-validation-results.csv"),keys.join(",")+"\n"+rows.map(r=>keys.map(k=>csv(r[k])).join(",")).join("\n")+"\n");
  const passed=rows.filter(r=>r.pass_fail==="PASS").length;
  fs.writeFileSync(path.join(OUT,"deployment-test-log.txt"),"Local Vercel web-handler and build checks (not a live Vercel deployment).\n"+rows.map(r=>r.test_id+" "+r.pass_fail+" | "+r.observed).join("\n")+"\n"+passed+"/"+rows.length+" passed\n");
  process.exitCode=passed===rows.length?0:1;
})().catch(error=>{console.error(error);process.exitCode=1;});
