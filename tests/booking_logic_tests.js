/* Tests the same validation function called by the actual booking form. No browser required. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const context = {window:{}, document:{addEventListener(){}}};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root,"js/script.js"),"utf8"),context);
const validate = context.window.ServoraBookingValidate;
const services = JSON.parse(fs.readFileSync(path.join(root,"data/task2-original/mock-input.json")));
const dataContext = {window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,"data/services.js"),"utf8"), dataContext);
const service = services[0];
const today = new Date("2026-12-31T12:00:00+05:30");
const valid = {"b-service":service.service_id,"b-date":"2027-01-07","b-slot":service.available_slot,"b-name":"Alex Sample","b-email":"alex@example.com"};
const rows = [];
function check(fields, chosen=service){
  return Object.fromEntries(Object.entries(fields).map(([id,val])=>[id,validate(id,val,chosen,fields["b-date"],today,false)]).filter(([id,msg])=>msg));
}
function record(id,test_case,expected,observed,pass){
  rows.push({test_id:id,test_case,expected,observed:typeof observed==="string"?observed:JSON.stringify(observed),pass_fail:pass?"PASS":"FAIL",evidence:"logic-test-log.txt"});
}
let err=check(valid);record("T01","Normal input","No validation errors",err,Object.keys(err).length===0);
err=check(Object.fromEntries(Object.keys(valid).map(id=>[id,""])),null);record("T02","Missing or empty input","Five actionable field errors",err,Object.keys(err).length===5);
err=check({...valid,"b-date":"2026-12-30"});record("T03","Constraint violation: past date","Date rejected",err,!!err["b-date"]&&Object.keys(err).length===1);
err=check({...valid,"b-email":"bad-email"});record("T04","Invalid email","Email rejected",err,!!err["b-email"]&&Object.keys(err).length===1);
err=check({...valid,"b-slot":"15:30"});record("T05","Unavailable slot","Slot rejected; expected 11:00",err,err["b-slot"]?.includes("11:00"));
err=check({...valid,"b-date":"2026-12-31"});record("T06","Elapsed same-day slot","Slot rejected",err,err["b-slot"]?.includes("passed"));
err=check({...valid,"b-date":"2027-02-30"});record("T07","Invalid calendar date","Invalid date rejected",err,!!err["b-date"]);
err=check({...valid,"b-service":"UNKNOWN"},null);record("T08","Unknown service ID","Unrecognized service rejected",err,!!err["b-service"]);
err=check({...valid,"b-name":" "});record("T09","Whitespace-only name","Name rejected",err,!!err["b-name"]);
const matched=JSON.stringify(services)===JSON.stringify(dataContext.window.SERVORA_DATA);
record("T10","Working data matches supplied JSON","24 identical records",String(dataContext.window.SERVORA_DATA.length)+" records; exact equality: "+matched,matched&&services.length===24);
let fail=[];for(const s of services){if(Object.keys(check({...valid,"b-service":s.service_id,"b-slot":s.available_slot},s)).length)fail.push(s.service_id);}
record("T11","Each supplied service's valid slot","All 24 accepted",String(services.length-fail.length)+"/24 accepted",fail.length===0);
const dir=path.join(root,"validation/task4/logic");fs.mkdirSync(dir,{recursive:true});
const csv=(v)=>'"'+String(v).replace(/"/g,'""')+'"';
const keys=["test_id","test_case","expected","observed","pass_fail","evidence"];
fs.writeFileSync(path.join(dir,"validation-results.csv"),keys.join(",")+"\n"+rows.map(r=>keys.map(k=>csv(r[k])).join(",")).join("\n")+"\n");
const lines=rows.map(r=>r.test_id+" "+r.pass_fail+" | "+r.test_case+" | Expected: "+r.expected+" | Observed: "+r.observed);
const passed=rows.filter(r=>r.pass_fail==="PASS").length;
const report=["Task 4 regression: actual booking validation function (Node.js VM, not browser UI)","Fixed test date: 2026-12-31, 12:00 IST; all input is fictional.",...lines,passed+"/"+rows.length+" passed"].join("\n");
fs.writeFileSync(path.join(dir,"logic-test-log.txt"),report+"\n");
console.log(report);
process.exitCode=passed===rows.length?0:1;
