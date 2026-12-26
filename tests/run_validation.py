#!/usr/bin/env python3
"""Automated validation for the Servora website.

Runs real browser tests (headless Chrome via Playwright), records the OBSERVED result
of each case, and writes validation/validation-results.csv plus screenshots in
validation/evidence/. Nothing is marked PASS unless the observation matches the
expectation written below.

Usage
  pip install playwright            # uses your installed Chrome/Chromium
  python3 tests/run_validation.py                       # tests the local files (file://)
  python3 tests/run_validation.py http://localhost:8000/ # tests a served copy

Optional env: CHROME_PATH=/path/to/chrome   (otherwise Playwright's channel "chrome" is tried)
"""
import asyncio
import csv
import json
import os
import re
import sys
from pathlib import Path

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from motion_tests import run_motion  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BASE = sys.argv[1] if len(sys.argv) > 1 else ROOT.as_uri() + "/"
EVID = ROOT / "validation" / "evidence"
EVID.mkdir(parents=True, exist_ok=True)
OUT_CSV = ROOT / "validation" / "validation-results.csv"
LOG = EVID / "test-log.txt"
AXE = ROOT / "tests" / "vendor" / "axe.min.js"

SOURCE = list(csv.DictReader(open(ROOT / "data" / "practice-data.csv", newline="", encoding="utf-8")))
PAGES = ["index.html", "services.html", "service-details.html?id=SERVICE-0001", "about.html", "contact.html"]

results, log_lines = [], []


def log(msg):
    log_lines.append(msg)
    print(msg)


def record(test_id, case, expected, observed, ok, evidence):
    results.append({
        "test_id": test_id, "test_case": case, "expected": expected,
        "observed": observed, "pass_fail": "PASS" if ok else "FAIL", "evidence": evidence,
    })
    log(f"[{'PASS' if ok else 'FAIL'}] {test_id} {case}\n      observed: {observed}")


async def open_page(ctx, path):
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    await page.goto(BASE + path)
    await page.wait_for_selector("html[data-ready=true]")
    page.js_errors = errors
    return page


async def shot(page, name, full=True):
    await page.screenshot(path=str(EVID / name), full_page=full)
    return f"validation/evidence/{name}"


async def texts(page, sel):
    return [t.strip() for t in await page.locator(sel).all_inner_texts()]


async def main():
    async with async_playwright() as p:
        exe = os.environ.get("CHROME_PATH")
        launch = {"executable_path": exe} if exe else {"channel": "chrome"}
        browser = await p.chromium.launch(args=["--no-sandbox"], **launch)
        desktop = await browser.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
        mobile = await browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                                           is_mobile=True, has_touch=True, reduced_motion="reduce")

        # ---------------------------------------------------------------- T01
        try:
            pg = await open_page(desktop, "services.html")
            cards = pg.locator("#results article.card")
            n = await cards.count()
            got = []
            for i in range(n):
                c = cards.nth(i)
                sid = (await c.locator(".card-id").inner_text()).strip()
                name = (await c.locator("h3").inner_text()).strip()
                dur = (await c.locator(".card-facts dd").nth(0).inner_text()).strip()
                price = (await c.locator(".card-facts dd").nth(1).inner_text()).strip()
                slot = (await c.locator(".chip-slot").inner_text()).replace("Available slot", "").strip()
                got.append((sid, name, dur, price, slot))
            want = [(r["service_id"], r["name"], f'{r["duration_min"]} min', r["price"], r["available_slot"]) for r in SOURCE]
            mism = [(a, b) for a, b in zip(got, want) if a != b]
            count_txt = (await pg.locator("#result-count").inner_text()).strip()
            ev = await shot(pg, "T01-services-desktop.png")
            ok = n == 24 and got == want and not pg.js_errors and "24 of 24" in count_txt
            record("T01", "Normal input - all 24 supplied services display correctly",
                   "24 cards appear; each shows the exact service_id, name, duration, price and slot from practice-data.csv; counter says 24 of 24; no console errors",
                   f"{n} cards; {len(mism)} mismatches against the CSV; counter: '{count_txt}'; console errors: {len(pg.js_errors)}",
                   ok, ev)
            home = await open_page(desktop, "index.html")
            stats = await texts(home, "#home-stats .stat")
            ev2 = await shot(home, "T01-home-desktop.png")
            record("T01b", "Normal input - home page statistics and featured cards computed from data",
                   "Stats show 24 services, 3 types, 3 slots; 3 featured cards (SERVICE-0001..0003); 3 type cards with counts 6, 6, 12",
                   f"stats={[s.replace(chr(10), ' ') for s in stats]}; featured={await texts(home, '#featured-list .card-id')}; type counts={await texts(home, '#type-list .count')}",
                   [s.replace("\n", " ") for s in stats] == ["SERVICES 24", "SERVICE TYPES 3", "DAILY TIME SLOTS 3"]
                   and await texts(home, "#featured-list .card-id") == ["SERVICE-0001", "SERVICE-0002", "SERVICE-0003"]
                   and await texts(home, "#type-list .count") == ["6", "6", "12"], ev2)
        except Exception as e:
            record("T01", "Normal input", "24 services display", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T02
        try:
            pe = await open_page(desktop, "services.html?dataset=empty")
            empty_msg = (await pe.locator("#data-status").inner_text()).strip().replace("\n", " ")
            empty_cards = await pe.locator("article.card").count()
            e1 = await shot(pe, "T02-empty-dataset.png", full=False)
            pm = await open_page(desktop, "services.html?dataset=missing")
            miss_msg = (await pm.locator("#data-status").inner_text()).strip().replace("\n", " ")
            miss_cards = await pm.locator("article.card").count()
            e2 = await shot(pm, "T02-missing-dataset.png", full=False)
            ph = await open_page(desktop, "index.html?dataset=empty")
            home_msg = (await ph.locator("#home-status").inner_text()).strip().replace("\n", " ")
            ok = ("No services are available yet" in empty_msg and empty_cards == 0
                  and "could not be loaded" in miss_msg and miss_cards == 0
                  and "No services are available yet" in home_msg and not pe.js_errors and not ph.js_errors)
            record("T02", "Missing or empty input - empty array and missing data file",
                   "Empty data: message 'No services are available yet', zero cards, no crash. Missing data file: message 'Service data could not be loaded', zero cards, no crash. Home page also shows the empty message.",
                   f"empty -> '{empty_msg}' ({empty_cards} cards); missing -> '{miss_msg}' ({miss_cards} cards); home(empty) -> '{home_msg}'; JS errors: {len(pe.js_errors) + len(ph.js_errors)}",
                   ok, f"{e1}; {e2}")
        except Exception as e:
            record("T02", "Missing or empty input", "Clear message shown", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T03
        try:
            pi = await open_page(desktop, "services.html?dataset=invalid")
            ids = await texts(pi, "#results .card-id")
            notice = (await pi.locator("#data-status .notice h2").inner_text()).strip()
            await pi.locator("#data-status summary").click()
            detail = (await pi.locator("#data-status ul").inner_text())
            ev = await shot(pi, "T03-invalid-records.png")
            checks = {
                "SERVICE-9001": "duration_min", "SERVICE-9002": "price", "SERVICE-9003": "duration_min",
                "SERVICE-9004": "name is missing", "SERVICE-9005": "available_slot",
            }
            all_flagged = all(k in detail and v in detail for k, v in checks.items())
            pd = await open_page(desktop, "service-details.html?id=SERVICE-9001&dataset=invalid")
            bad_detail = (await pd.locator("#detail h1").inner_text()).strip()
            ev2 = await shot(pd, "T03-invalid-detail-page.png", full=False)
            ok = (ids == ["SERVICE-0001", "SERVICE-0002", "SERVICE-0003"] and "5 records were skipped" in notice
                  and all_flagged and "can" in bad_detail.lower() and "shown" in bad_detail and not pi.js_errors)
            record("T03", "Constraint violation - invalid duration, price, name and slot values",
                   "Only the 3 valid records are listed; a notice says 5 records were skipped and names each bad record and the broken field; opening an invalid record's detail page shows a clear 'can't be shown' message; no crash",
                   f"cards={ids}; notice='{notice}'; every invalid record + field named: {all_flagged}; invalid detail heading='{bad_detail}'; JS errors: {len(pi.js_errors)}",
                   ok, f"{ev}; {ev2}")
        except Exception as e:
            record("T03", "Constraint violation", "Invalid records handled", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T04
        try:
            widths = [320, 375, 768, 1366]
            overflow = []
            for w in widths:
                ctx = await browser.new_context(viewport={"width": w, "height": 800}, reduced_motion="reduce")
                for path in PAGES:
                    pg = await open_page(ctx, path)
                    sw = await pg.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
                    if sw[0] > sw[1]:
                        overflow.append(f"{path}@{w}px scrollWidth {sw[0]}")
                    await pg.close()
                await ctx.close()
            pm = await open_page(mobile, "index.html")
            toggle_visible = await pm.locator(".nav-toggle").is_visible()
            nav_hidden = not await pm.locator("#site-nav").is_visible()
            await pm.locator(".nav-toggle").click()
            nav_open = await pm.locator("#site-nav").is_visible()
            expanded = await pm.locator(".nav-toggle").get_attribute("aria-expanded")
            e_menu = await shot(pm, "T04-mobile-menu-open.png", full=False)
            await pm.keyboard.press("Escape")
            closed_again = not await pm.locator("#site-nav").is_visible()
            e_home = await shot(pm, "T04-mobile-home.png")
            ps = await open_page(mobile, "services.html")
            filters_collapsed = not await ps.locator("#filter-body").is_visible()
            await ps.locator("#filter-toggle").click()
            await ps.locator("#filter-body").wait_for(state="visible")
            await ps.wait_for_timeout(700)  # let the panel finish opening
            filters_open = await ps.locator("#filter-body").is_visible()
            e_f = await shot(ps, "T04-mobile-services-filters-open.png", full=False)
            # tap targets: only controls a visitor can actually reach (not display:none / visibility:hidden),
            # measured with the filter panel open; a custom checkbox is tapped via its label row.
            tap = await ps.evaluate("""() => {
                const els=[...document.querySelectorAll('a.btn,button,.nav-toggle,.card-link,input[type=checkbox],select')]
                  .filter(e=>e.offsetParent!==null && getComputedStyle(e).visibility!=='hidden');
                return els.filter(e=>{const t=(e.type==='checkbox'&&document.querySelector('label[for=\"'+e.id+'\"]'))||e; const r=t.getBoundingClientRect(); return r.height<24 && r.width<24}).length }""")
            await ps.locator("#filter-toggle").click()
            await ps.wait_for_timeout(700)
            e_s = await shot(ps, "T04-mobile-services.png")
            ok = (not overflow and toggle_visible and nav_hidden and nav_open and expanded == "true" and closed_again
                  and filters_collapsed and filters_open and tap == 0)
            record("T04", "Mobile screen - responsive layout (320, 375, 768, 1366 px)",
                   "No horizontal scrolling on any of the 5 pages at 320/375/768/1366 px; at 375 px the menu is behind a toggle (aria-expanded updates, Esc closes) and filters collapse into a toggle panel",
                   f"overflowing pages: {overflow or 'none'}; menu toggle visible={toggle_visible}, hidden by default={nav_hidden}, opens={nav_open} (aria-expanded={expanded}), Esc closes={closed_again}; filters collapsed={filters_collapsed}, open on tap={filters_open}; tiny tap targets (<24px): {tap}",
                   ok, f"{e_home}; {e_menu}; {e_s}; {e_f}")
        except Exception as e:
            record("T04", "Mobile screen", "Responsive layout", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T05
        try:
            obs, ok = [], True
            pg = await open_page(desktop, "services.html")
            count = lambda: pg.locator("#results article.card").count()

            await pg.fill("#f-q", "Sample B")
            exp = [r for r in SOURCE if "sample b" in (r["service_id"] + r["name"] + r["available_slot"] + r["duration_min"] + r["price"]).lower()]
            got = await count(); ok &= got == len(exp); obs.append(f"search 'Sample B' -> {got} (expected {len(exp)})")

            await pg.fill("#f-q", "0012")
            got_ids = await texts(pg, "#results .card-id")
            ok &= got_ids == ["SERVICE-0012"]; obs.append(f"search '0012' -> {got_ids}")

            await pg.click("#reset-filters")
            await pg.check('input[name="type"][value="Sample A"]')
            await pg.check('input[name="slot"][value="15:30"]')
            exp = [r["service_id"] for r in SOURCE if r["name"] == "Sample A" and r["available_slot"] == "15:30"]
            got_ids = await texts(pg, "#results .card-id"); ok &= got_ids == exp
            obs.append(f"type=Sample A + slot=15:30 -> {len(got_ids)} (expected {len(exp)})")
            e1 = await shot(pg, "T05-filter-type-and-slot.png", full=False)

            await pg.click("#reset-filters")
            await pg.check('input[name="dur"][value="quick"]')
            exp = [r["service_id"] for r in SOURCE if int(r["duration_min"]) < 30]
            got_ids = await texts(pg, "#results .card-id"); ok &= got_ids == exp
            obs.append(f"duration quick (<30) -> {len(got_ids)} (expected {len(exp)})")

            await pg.click("#reset-filters")
            await pg.evaluate("() => { const r=document.getElementById('f-price'); r.value=150; r.dispatchEvent(new Event('input',{bubbles:true})); }")
            exp = [r["service_id"] for r in SOURCE if int(r["price"]) <= 150]
            got_ids = await texts(pg, "#results .card-id"); ok &= got_ids == exp
            obs.append(f"max price 150 -> {len(got_ids)} (expected {len(exp)})")

            await pg.click("#reset-filters")
            await pg.select_option("#f-sort", "price-asc")
            first_price = (await texts(pg, "#results .card-facts .price"))[0]
            ok &= first_price == str(min(int(r["price"]) for r in SOURCE))
            obs.append(f"sort price low->high first price {first_price} (expected {min(int(r['price']) for r in SOURCE)})")
            await pg.select_option("#f-sort", "duration-desc")
            first_dur = (await texts(pg, "#results .card-facts dd:nth-child(1)"))
            first_dur = (await pg.locator("#results article.card").first.locator(".card-facts dd").first.inner_text()).strip()
            ok &= first_dur == f"{max(int(r['duration_min']) for r in SOURCE)} min"
            obs.append(f"sort duration longest first -> {first_dur}")

            await pg.click("#reset-filters")
            await pg.fill("#f-q", "zzzz-no-match")
            empty_vis = await pg.locator("#empty").is_visible()
            status_txt = (await pg.locator("#result-count").inner_text()).strip()
            e2 = await shot(pg, "T05-no-results-empty-state.png", full=False)
            await pg.click("#empty-reset")
            back = await count()
            ok &= empty_vis and back == 24 and "0 of 24" in status_txt
            obs.append(f"no-match search -> empty state visible={empty_vis}, status '{status_txt}'; 'Clear all filters' restores {back} cards")

            pu = await open_page(desktop, "services.html?type=Sample%20C&slot=09:00")
            got_ids = await texts(pu, "#results .card-id")
            exp = [r["service_id"] for r in SOURCE if r["name"] == "Sample C" and r["available_slot"] == "09:00"]
            ok &= got_ids == exp
            obs.append(f"URL ?type=Sample C&slot=09:00 pre-applies filters -> {len(got_ids)} (expected {len(exp)})")
            record("T05", "Search, filter and sort return the correct services",
                   "Every search/filter/sort result set equals the set computed independently from practice-data.csv; no-match shows an empty state with a working 'Clear all filters'; filters can be pre-set from the URL",
                   "; ".join(obs), ok, f"{e1}; {e2}")
        except Exception as e:
            record("T05", "Search and filter", "Correct matching services", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T06
        try:
            bad, shown = [], 0
            for r in SOURCE:
                pg = await open_page(desktop, f"service-details.html?id={r['service_id']}")
                h1 = (await pg.locator("#detail h1").inner_text()).strip()
                body = await pg.locator("#detail").inner_text()
                good = (h1 == r["name"] and r["service_id"] in body and f'{r["duration_min"]} min' in body
                        and r["price"] in body and r["available_slot"] in body and not pg.js_errors)
                shown += good
                if not good:
                    bad.append(r["service_id"])
                if r["service_id"] == "SERVICE-0013":
                    ev = await shot(pg, "T06-service-details-0013.png")
                await pg.close()
            pn = await open_page(desktop, "service-details.html?id=SERVICE-9999")
            nf = (await pn.locator("#detail h1").inner_text()).strip()
            pz = await open_page(desktop, "service-details.html")
            nz = (await pz.locator("#detail h1").inner_text()).strip()
            ev2 = await shot(pn, "T06-service-not-found.png", full=False)
            ok = shown == 24 and not bad and nf == "Service not found" and nz == "No service selected"
            record("T06", "Service details page shows the right data for every service",
                   "All 24 detail URLs show the matching name, ID, duration, price and slot; unknown id -> 'Service not found'; no id -> 'No service selected'",
                   f"{shown}/24 detail pages correct (failures: {bad or 'none'}); unknown id heading='{nf}'; no id heading='{nz}'",
                   ok, f"{ev}; {ev2}")
        except Exception as e:
            record("T06", "Service details", "Correct data", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T07
        try:
            pc = await open_page(desktop, "contact.html?service=SERVICE-0007")
            pre = await pc.locator("#c-service").input_value()
            await pc.click("button[type=submit]")
            summary = (await pc.locator("#error-summary").inner_text()).replace("\n", " | ")
            focused = await pc.evaluate("document.activeElement.id")
            invalid_n = await pc.locator("[aria-invalid=true]").count()
            e1 = await shot(pc, "T07-contact-errors.png", full=False)
            await pc.fill("#c-name", "Test User")
            await pc.fill("#c-email", "not-an-email")
            await pc.fill("#c-message", "Hello there, this is a test.")
            await pc.click("button[type=submit]")
            bad_email = (await pc.locator("#c-email-err").inner_text()).strip()
            await pc.fill("#c-email", "test.user@example.com")
            await pc.click("button[type=submit]")
            success = await pc.locator("#form-success").is_visible()
            e2 = await shot(pc, "T07-contact-success.png", full=False)
            ok = (pre == "SERVICE-0007" and "3 problems" in summary and focused == "error-summary" and invalid_n == 3
                  and "valid email" in bad_email and success)
            record("T07", "Contact demo form validation",
                   "Service pre-selected from ?service=; empty submit -> error summary listing 3 problems, focus moves to it, 3 fields flagged aria-invalid; bad email rejected; valid entries -> success message (nothing is sent)",
                   f"preselected={pre}; summary='{summary}'; focus on #{focused}; aria-invalid fields={invalid_n}; bad email message='{bad_email}'; success shown={success}",
                   ok, f"{e1}; {e2}")
        except Exception as e:
            record("T07", "Contact form", "Validation works", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T08
        try:
            pg = await open_page(desktop, "services.html")
            await pg.keyboard.press("Tab")
            first = await pg.evaluate("document.activeElement.className + ' | ' + document.activeElement.textContent.trim()")
            await pg.keyboard.press("Enter")
            target = await pg.evaluate("location.hash")
            focus_in_main = await pg.evaluate("!!document.activeElement.closest('main') || document.activeElement.id==='main'")
            # keyboard-only: from the search box, Tab to the first "Service type" checkbox and tick it with Space
            await pg.focus("#f-q")
            await pg.keyboard.press("Tab")
            nxt = await pg.evaluate("document.activeElement.name + '=' + document.activeElement.value")
            await pg.keyboard.press("Space")
            n_checked = await pg.locator("#results article.card").count()
            outline = await pg.evaluate("""() => { const a=document.querySelector('#results .card-link'); a.focus(); const cs=getComputedStyle(a.closest('.card')); return cs.outlineStyle + ' ' + cs.outlineWidth }""")
            e1 = await shot(pg, "T08-keyboard-focus.png", full=False)
            names = await pg.evaluate("""() => [...document.querySelectorAll('#results .card-link')].slice(0,3).map(a=>a.textContent.replace(/\\s+/g,' ').trim())""")
            unique_names = len(set(names)) == len(names) and all("for Sample" in n for n in names)
            ok = ("skip-link" in first and target == "#main" and nxt == "type=Sample A" and n_checked == 6
                  and outline.startswith("solid") and unique_names)
            record("T08", "Keyboard access - skip link, form controls, visible focus, descriptive link names",
                   "First Tab stop is 'Skip to main content' and Enter jumps to #main; filter checkboxes are operable by keyboard; focused card shows a solid outline; each 'View details' link has a unique accessible name",
                   f"first tab stop='{first}'; hash after Enter={target}; Tab from search field -> {nxt}; Space ticked it and the list narrowed to {n_checked} cards; focused card outline='{outline}'; link names={names}",
                   ok, e1)
        except Exception as e:
            record("T08", "Keyboard access", "Operable by keyboard", f"Test error: {e}", False, "")

        # ---------------------------------------------------------------- T09
        try:
            if not AXE.exists():
                raise RuntimeError("tests/vendor/axe.min.js missing")
            axe_src = AXE.read_text()
            summary, total = [], 0
            targets = PAGES + ["services.html?dataset=invalid", "services.html?dataset=empty", "service-details.html?id=SERVICE-9999"]
            for ctx_name, ctx in (("desktop", desktop), ("mobile", mobile)):
                for path in targets:
                    pg = await open_page(ctx, path)
                    await pg.add_script_tag(content=axe_src)
                    res = await pg.evaluate("""() => axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}})
                        .then(r => ({v: r.violations.map(v => v.id + ' (' + v.nodes.length + ')'), passes: r.passes.length}))""")
                    total += len(res["v"])
                    summary.append(f"{ctx_name} {path}: {len(res['v'])} violations, {res['passes']} rules passed" + (f" -> {res['v']}" if res["v"] else ""))
                    await pg.close()
            (EVID / "axe-report.txt").write_text("axe-core automated scan (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice)\n\n" + "\n".join(summary) + "\n")
            record("T09", "Automated accessibility scan (axe-core) on every page, desktop and mobile",
                   "0 axe-core violations for WCAG 2.x A/AA and best-practice rules on all 5 pages plus the error/empty/not-found states, at desktop and mobile sizes",
                   f"{len(targets) * 2} page states scanned; total violations: {total}. See axe-report.txt. (Automated tools find only part of the issues; manual keyboard checks are in T08.)",
                   total == 0, "validation/evidence/axe-report.txt")
        except Exception as e:
            record("T09", "Automated accessibility scan", "0 violations", f"Test error: {e}", False, "")

        # ------------------------------------------------ M01-M20: motion / interaction layer (v2)
        await run_motion(browser, BASE, record, EVID, AXE.read_text())

        await browser.close()

    with OUT_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["test_id", "test_case", "expected", "observed", "pass_fail", "evidence"])
        w.writeheader()
        w.writerows(results)
    LOG.write_text(f"Base URL: {BASE}\n\n" + "\n".join(log_lines) + "\n", encoding="utf-8")
    failed = [r["test_id"] for r in results if r["pass_fail"] != "PASS"]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed" + (f"; FAILED: {failed}" if failed else ""))
    return 1 if failed else 0


raise SystemExit(asyncio.run(main()))
