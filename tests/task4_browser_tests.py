#!/usr/bin/env python3
"""Task 4 actual browser validation. Start npm start in a separate terminal first.
Install Playwright and Chromium if needed. Writes distinct browser evidence, never
overwrites the observed HTTP / DOM-harness results.
"""
import csv
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "validation/task4"
EVID = OUT / "browser-evidence"
EVID.mkdir(parents=True, exist_ok=True)
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000/").rstrip("/") + "/"
FUTURE = (datetime.now(timezone(timedelta(hours=5,minutes=30))).date() + timedelta(days=7)).isoformat()
PAST = (datetime.now(timezone(timedelta(hours=5,minutes=30))).date() - timedelta(days=1)).isoformat()
rows = []

with sync_playwright() as pw:
    chrome_path = os.environ.get("CHROME_PATH")
    browser = pw.chromium.launch(**({"executable_path": chrome_path} if chrome_path else {}))
    context = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce", timezone_id="Asia/Kolkata")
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
        routes=["index.html","services.html","service-details.html?id=SERVICE-0001","booking.html","about.html","contact.html"]
        for width in (320,375,768,1280):
            p.set_viewport_size({"width":width,"height":850})
            for route in routes:
                visit(route)
                measures=p.evaluate("({width:innerWidth,content:document.documentElement.scrollWidth})")
                info.append((width,route,measures["content"]))
                assert measures["content"]<=measures["width"], str((route,measures))
        p.set_viewport_size({"width":375,"height":850})
        visit("services.html")
        p.locator("#filter-toggle").click()
        expect(p.locator("#filter-toggle")).to_have_attribute("aria-expanded","true")
        p.locator("#f-q").fill("SERVICE-0001")
        expect(p.locator("#results .card")).to_have_count(1)
        p.locator("#reset-filters").click()
        expect(p.locator("#results .card")).to_have_count(24)
        return "24 layouts without horizontal overflow; mobile search/reset works. " + str(info)

    def keyboard():
        p.set_viewport_size({"width":375,"height":850})
        visit("index.html")
        p.keyboard.press("Tab")
        expect(p.locator(".skip-link")).to_be_focused()
        menu=p.locator(".nav-toggle")
        menu.focus()
        p.keyboard.press("Enter")
        expect(menu).to_have_attribute("aria-expanded","true")
        p.keyboard.press("Tab")
        expect(p.locator("#site-nav a").first).to_be_focused()
        p.keyboard.press("Escape")
        expect(menu).to_be_focused()
        expect(menu).to_have_attribute("aria-expanded","false")
        q1=p.locator("#faq-q1");q2=p.locator("#faq-q2")
        q1.focus()
        p.keyboard.press("ArrowDown")
        expect(q2).to_be_focused()
        p.keyboard.press("Enter")
        expect(q2).to_have_attribute("aria-expanded","true")
        visit("booking.html")
        p.locator(".booking-submit").focus()
        p.keyboard.press("Enter")
        expect(p.locator("#booking-errors")).to_be_visible()
        expect(p.locator("#booking-errors")).to_be_focused()
        return "Skip link, Enter/Tab/Escape menu, arrow/Enter FAQ and keyboard form errors work."

    def network_retry():
        p.route("**/api/services",lambda route:route.abort())
        try:
            visit("services.html")
            expect(p.get_by_text("Service data could not be loaded")).to_be_visible()
            expect(p.locator("#catalog")).to_be_hidden()
        finally:
            p.unroute("**/api/services")
        p.get_by_role("button",name="Retry",exact=True).click()
        expect(p.locator("#results .card")).to_have_count(24)
        return "Real aborted request produced error; retry after restoring network loaded 24 cards."

    def motion():
        p.set_viewport_size({"width":1280,"height":850})
        p.emulate_media(reduced_motion="no-preference")
        visit("index.html")
        assert p.evaluate("getComputedStyle(document.documentElement).scrollBehavior")=="smooth"
        p.evaluate("document.querySelector('#faq-title').scrollIntoView({behavior:'instant',block:'center'})")
        p.wait_for_timeout(600)
        assert p.evaluate("getComputedStyle(document.querySelector('#faq-title')).opacity")=="1"
        assert p.evaluate("parseFloat(getComputedStyle(document.querySelector('.scroll-progress')).getPropertyValue('--p'))")>0
        p.emulate_media(reduced_motion="reduce")
        assert p.evaluate("getComputedStyle(document.documentElement).scrollBehavior")=="auto"
        assert p.evaluate("getComputedStyle(document.querySelector('#faq-title')).animationName")=="none"
        return "Native smooth scroll and progress; reduced motion disables animation; heading visible."

    run("B01","Service loading and data","Loading visible then 24 cards",services_loading)
    run("B02","Empty and error state","Actionable notices, no misleading results",empty_or_failed)
    run("B03","Booking loading and confirmation","Disabled button, receipt visible and retrievable",booking_success)
    run("B04","Booking API failure","No false success; form retry enabled",booking_error)
    run("B05","Form validation","Missing fields and past date blocked",invalid_input)
    run("B06","Responsive six pages and mobile filters","No overflow at 320, 375, 768 and 1280 px; search/reset functions",responsive)
    run("B08","Keyboard navigation","Keyboard menu, accordion and form validation",keyboard)
    run("B09","Network failure and recovery","Aborted API request then successful retry",network_retry)
    run("B10","Motion and accessibility preference","Smooth scrolling, progress and reduced motion",motion)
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
