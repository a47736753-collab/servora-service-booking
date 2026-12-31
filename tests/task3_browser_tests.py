#!/usr/bin/env python3
"""Optional actual browser validation. Start npm start in a separate terminal first.
Install Playwright and Chromium if needed. Writes distinct browser evidence, never
overwrites the observed HTTP / DOM-harness results.
"""
import csv
import os
import sys
from datetime import date, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "validation/task3"
EVID = OUT / "browser-evidence"
EVID.mkdir(parents=True, exist_ok=True)
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000/").rstrip("/") + "/"
FUTURE = (date.today() + timedelta(days=7)).isoformat()
PAST = (date.today() - timedelta(days=1)).isoformat()
rows = []

with sync_playwright() as pw:
    chrome_path = os.environ.get("CHROME_PATH")
    browser = pw.chromium.launch(**({"executable_path": chrome_path} if chrome_path else {}))
    context = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    p = context.new_page()
    p.set_default_timeout(10000)
    js_errors = []
    p.on("pageerror", lambda error: js_errors.append(str(error)))

    def visit(route, ready=True):
        p.goto(BASE + route, wait_until="domcontentloaded")
        if ready:
            expect(p.locator("html")).to_have_attribute("data-ready", "true")

    def fill():
        p.locator("#b-service").select_option("SERVICE-0001")
        p.locator("#b-date").fill(FUTURE)
        p.locator("#b-slot").select_option("11:00")
        p.locator("#b-name").fill("Alex Sample")
        p.locator("#b-email").fill("alex@example.com")

    def run(id, name, expected, action):
        try:
            observed = action()
            result = "PASS"
        except Exception as error:
            observed = str(error)
            result = "FAIL"
        file = EVID / (id + ".png")
        try:
            p.screenshot(path=str(file), full_page=True, animations="disabled")
            evidence = "browser-evidence/" + file.name
        except Exception as error:
            evidence = "browser-test-log.txt"
            observed += " | screenshot unavailable: " + str(error)
        rows.append(dict(test_id=id,test_case=name,expected=expected,observed=observed,pass_fail=result,evidence=evidence))
        print(result, id, name, observed, flush=True)

    def services_loading():
        visit("services.html?api=slow",False)
        expect(p.locator("#main")).to_have_attribute("data-api-state","loading")
        expect(p.get_by_text("Loading services from the mock API…")).to_be_visible()
        expect(p.locator("#catalog")).to_be_hidden()
        p.screenshot(path=str(EVID / "B01-pending.png"),full_page=True,animations="disabled")
        expect(p.locator("#result-count")).to_have_text("Showing 24 of 24 services")
        expect(p.locator("#results .card")).to_have_count(24)
        return "Loading visible before response; 24 cards after response; pending screenshot B01-pending.png"

    def empty_or_failed():
        visit("services.html?dataset=empty")
        expect(p.get_by_text("No services are available yet")).to_be_visible()
        expect(p.locator("#catalog")).to_be_hidden()
        p.screenshot(path=str(EVID/"B02-empty.png"),full_page=True,animations="disabled")
        visit("services.html?api=error")
        expect(p.get_by_text("Service data could not be loaded")).to_be_visible()
        expect(p.get_by_role("button",name="Retry",exact=True)).to_be_visible()
        return "Empty and 503 messages visible; catalog hidden"

    def booking_success():
        visit("booking.html?id=SERVICE-0001&booking=slow")
        fill()
        p.locator(".booking-submit").click()
        expect(p.locator(".booking-submit")).to_be_disabled()
        expect(p.get_by_text("Submitting booking to the mock API…")).to_be_visible()
        p.screenshot(path=str(EVID/"B03-pending.png"),full_page=True,animations="disabled")
        expect(p.locator("#booking-success")).to_be_visible()
        assert p.locator("#booking-reference").inner_text().startswith("DEMO-")
        p.locator("#receipt-check").click()
        expect(p.locator("#receipt-status")).to_contain_text("Receipt verified by the API")
        return "Booking loading visible, submit disabled, API confirmation and receipt verified"

    def booking_error():
        visit("booking.html?booking=error")
        fill()
        p.locator(".booking-submit").click()
        expect(p.locator("#booking-api-error")).to_be_visible()
        expect(p.locator("#booking-success")).to_be_hidden()
        expect(p.locator(".booking-submit")).to_be_enabled()
        expect(p.locator("#b-email")).to_have_value("alex@example.com")
        return "503 displayed, form retained, no false confirmation, submit re-enabled"

    def invalid_input():
        visit("booking.html")
        p.locator(".booking-submit").click()
        expect(p.locator("#booking-errors")).to_contain_text("Please fix 5 problems")
        fill()
        p.locator("#b-date").fill(PAST)
        p.locator(".booking-submit").click()
        expect(p.locator("#b-date-err")).to_contain_text("future date")
        expect(p.locator("#booking-success")).to_be_hidden()
        return "Empty form and past date blocked before POST"

    def responsive():
        info=[]
        for width in (320,375,768,1280):
            p.set_viewport_size({"width":width,"height":850})
            visit("booking.html")
            measures=p.evaluate("({width:innerWidth,content:document.documentElement.scrollWidth})")
            info.append(measures); assert measures["content"]<=measures["width"], str(measures)
        p.set_viewport_size({"width":375,"height":850})
        visit("booking.html")
        return str(info)

    run("B01","Service loading and data","Loading visible then 24 cards",services_loading)
    run("B02","Empty and error state","Actionable notices, no misleading results",empty_or_failed)
    run("B03","Booking loading and confirmation","Disabled button, receipt visible and retrievable",booking_success)
    run("B04","Booking API failure","No false success; form retry enabled",booking_error)
    run("B05","Form validation","Missing fields and past date blocked",invalid_input)
    run("B06","Responsive booking","No horizontal overflow at tested widths",responsive)
    def no_js_errors():
        assert not js_errors, str(js_errors)
        return "No uncaught page errors"
    run("B07","Runtime errors","No uncaught JS exceptions",no_js_errors)
    browser.close()

with (OUT/"browser-validation-results.csv").open("w",newline="",encoding="utf-8") as file:
    writer=csv.DictWriter(file,fieldnames=["test_id","test_case","expected","observed","pass_fail","evidence"])
    writer.writeheader();writer.writerows(rows)
passed=sum(r["pass_fail"]=="PASS" for r in rows)
(OUT/"browser-test-log.txt").write_text("\n".join(r["test_id"]+" "+r["pass_fail"]+" | "+r["observed"] for r in rows)+f"\n{passed}/{len(rows)} passed\n",encoding="utf-8")
print(f"{passed}/{len(rows)} passed")
sys.exit(0 if passed==len(rows) else 1)
