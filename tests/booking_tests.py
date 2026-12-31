#!/usr/bin/env python3
"""Task 2 browser checks. Uses Chromium and synthetic data only."""
import csv, os, sys
from datetime import date, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
BASE=sys.argv[1] if len(sys.argv)>1 else ROOT.as_uri()+"/"
OUT=ROOT/"validation/task2"
EVID=OUT/"evidence"
EVID.mkdir(parents=True,exist_ok=True)
records=list(csv.DictReader(open(ROOT/"data/task2-original/practice-data.csv")))
rows=[]
future=(date.today()+timedelta(days=7)).isoformat()
past=(date.today()-timedelta(days=1)).isoformat()
def log(id,case,expected,observed,ok,p):
    name=id+".png"
    p.screenshot(path=str(EVID/name),full_page=True,animations="disabled")
    rows.append(dict(test_id=id,test_case=case,expected=expected,observed=observed,pass_fail="PASS" if ok else "FAIL",evidence="evidence/"+name))
    print(rows[-1],flush=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None,args=["--no-sandbox"])
    ctx=browser.new_context(viewport={"width":1280,"height":900},reduced_motion="reduce")
    ctx.route("https://fonts.googleapis.com/**",lambda r:r.abort())
    ctx.route("https://fonts.gstatic.com/**",lambda r:r.abort())
    p=ctx.new_page()
    errors=[];p.on("pageerror",lambda e:errors.append(str(e)))
    def go(path="booking.html"):
        p.goto(BASE+path);p.wait_for_selector("html[data-ready=true]")
    def valid():
        p.locator("#b-service").select_option(records[0]["service_id"])
        p.locator("#b-date").fill(future)
        p.locator("#b-slot").select_option(records[0]["available_slot"])
        p.locator("#b-name").fill("Alex Sample")
        p.locator("#b-email").fill("alex@example.com")
    def submit():p.locator(".booking-submit").click()
    go();valid();submit()
    confirmation=p.locator("#booking-confirmation").inner_text()
    log("T01","Normal input","Confirmation includes supplied ID, duration, price and time",confirmation,
        p.locator("#booking-success").is_visible() and all(x in confirmation for x in [records[0]["service_id"],records[0]["duration_min"]+" min","price "+records[0]["price"],records[0]["available_slot"],future]) and p.locator("#b-email").input_value()=="",p)
    go();submit(); msg=p.locator("#booking-errors").inner_text()
    log("T02","Missing or empty input","Five actionable field errors; no confirmation",msg,p.locator("[aria-invalid=true]").count()==5 and not p.locator("#booking-success").is_visible(),p)
    go();valid();p.locator("#b-date").fill(past);submit();msg=p.locator("#b-date-err").inner_text()
    log("T03","Constraint violation: past date","Past date error; no confirmation",msg,"future date" in msg and not p.locator("#booking-success").is_visible(),p)
    go();valid();p.locator("#b-email").fill("not-an-email");submit();msg=p.locator("#b-email-err").inner_text()
    log("T04","Invalid email","Actionable email error",msg,"valid fictional email" in msg and not p.locator("#booking-success").is_visible(),p)
    go();valid();p.locator("#b-slot").evaluate("(el)=>{el.add(new Option('23:59','23:59'));el.value='23:59'}");submit();msg=p.locator("#b-slot-err").inner_text()
    log("T05","Unavailable slot (simulated invalid input)","Slot outside supplied data rejected",msg,"11:00" in msg and not p.locator("#booking-success").is_visible(),p)
    go("booking.html?id=SERVICE-0013")
    s=next(x for x in records if x["service_id"]=="SERVICE-0013")
    observation=(p.locator("#b-service").input_value(),p.locator("#booking-duration").inner_text(),p.locator("#booking-price").inner_text(),p.locator("#booking-slot").inner_text(),p.locator("#b-service option").count()-1)
    log("T06","Service pre-selection and supplied data","Selected ID, exact duration/price/slot; 24 options",str(observation),observation==(s["service_id"],s["duration_min"]+" min",s["price"],s["available_slot"],len(records)),p)
    go(); mismatches=[]
    for s in records:
        p.locator("#b-service").select_option(s["service_id"])
        actual=[p.locator("#booking-duration").inner_text(),p.locator("#booking-price").inner_text(),p.locator("#booking-slot").inner_text(),p.locator("#b-slot option").nth(1).get_attribute("value")]
        if actual!=[s["duration_min"]+" min",s["price"],s["available_slot"],s["available_slot"]]:mismatches.append(s["service_id"])
    log("T07","All supplied records","All 24 selections match CSV",f"{len(records)-len(mismatches)}/{len(records)} correct; mismatches: {mismatches}",not mismatches,p)
    go("booking.html?dataset=empty")
    log("T08","Empty service dataset","Form unavailable; visible explanation",p.locator("#booking-data-status").inner_text(),not p.locator("#booking-form").is_visible() and "No services" in p.locator("#booking-data-status").inner_text(),p)
    go("booking.html?id=UNKNOWN")
    log("T09","Unknown service deep link","Informative warning; user can choose a valid service",p.locator("#booking-data-status").inner_text(),p.locator("#booking-form").is_visible() and "unavailable" in p.locator("#booking-data-status").inner_text(),p)
    go();valid();submit();p.locator("#booking-again").click()
    log("T10","Start a new booking","Form reset and focused, confirmation hidden",f"service={p.locator('#b-service').input_value()!r}; focus={p.evaluate('document.activeElement.id')}",p.locator("#b-service").input_value()=="" and p.evaluate("document.activeElement.id")=="b-service" and not p.locator("#booking-success").is_visible(),p)
    go("services.html");p.locator(".card-book").first.click();p.wait_for_selector("html[data-ready=true]")
    log("T11","Book Now navigation","Card links to preselected booking",p.url+"; "+p.locator("#b-service").input_value(),"booking.html?id=" in p.url and bool(p.locator("#b-service").input_value()),p)
    go("service-details.html?id=SERVICE-0003");p.get_by_role("link",name="Book this service").click();p.wait_for_selector("html[data-ready=true]")
    log("T12","Details page booking link","SERVICE-0003 selected",p.locator("#b-service").input_value(),p.locator("#b-service").input_value()=="SERVICE-0003",p)
    widths=[]
    for width in [320,375,768,1280]:
        p.set_viewport_size({"width":width,"height":850});go()
        width_info=p.evaluate("({viewport:innerWidth,document:document.documentElement.scrollWidth})")
        widths.append(width_info)
    p.set_viewport_size({"width":375,"height":850});go()
    log("T13","Responsive booking layouts","No horizontal overflow at 320,375,768,1280px",str(widths),all(x["document"]<=x["viewport"] for x in widths),p)
    p.set_viewport_size({"width":1280,"height":900});go();p.add_script_tag(path=str(ROOT/"tests/vendor/axe.min.js"))
    result=p.evaluate("async()=>await axe.run()")
    violations=[v["id"] for v in result["violations"]]
    log("T14","Accessibility and script errors","No axe violations or uncaught JS errors",str({"axe":violations,"js_errors":errors}),not violations and not errors,p)
    browser.close()
with open(OUT/"browser-validation-results.csv","w",newline="",encoding="utf-8") as f:
    w=csv.DictWriter(f,fieldnames=["test_id","test_case","expected","observed","pass_fail","evidence"]);w.writeheader();w.writerows(rows)
passed=sum(r["pass_fail"]=="PASS" for r in rows)
(OUT/"browser-test-log.txt").write_text("\n".join(f"{r['test_id']} {r['pass_fail']}: {r['observed']}" for r in rows)+f"\n{passed}/{len(rows)} passed\n",encoding="utf-8")
print(f"{passed}/{len(rows)} passed")
sys.exit(0 if passed==len(rows) else 1)
