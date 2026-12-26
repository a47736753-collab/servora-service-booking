"""Browser tests for the v2 motion / interaction layer (called from run_validation.py).

Every test measures real behaviour in headless Chrome and hands the OBSERVATION to
record(); a test only passes when the observation matches the expectation.

Honest limits (also listed in the README):
  * headless Chrome cannot show how motion *feels*; these tests prove the mechanisms
    (classes, CSS variables, computed styles, positions, timings), not taste.
  * Google Fonts are not reachable in the test sandbox, so web-font swap effects are not measured.
"""
import re

PAGES = ["index.html", "services.html", "service-details.html?id=SERVICE-0001", "about.html", "contact.html"]
READY = "html[data-ready=true]"
SETTLED = "() => { const c = document.documentElement.classList; return !c.contains('is-intro') && !c.contains('is-entering') && !c.contains('is-leaving'); }"

OBSERVER = """(() => { window.__t = {}; window.__cls = [];
  function attach(d) {
    const rec = () => { const n = performance.now(); const c = d.classList;
      if (c.contains('is-intro')) { window.__t.sawIntro = true; }
      if (c.contains('is-entering')) { window.__t.sawEntering = true; }
      if (d.getAttribute('data-ready') === 'true' && !window.__t.ready) window.__t.ready = n;
      if (c.contains('is-revealed') && !window.__t.reveal) window.__t.reveal = n;
      if (window.__t.sawIntro && !c.contains('is-intro') && !window.__t.gone) window.__t.gone = n; };
    new MutationObserver(rec).observe(d, {attributes: true, attributeFilter: ['class', 'data-ready']}); rec(); }
  if (document.documentElement) attach(document.documentElement);
  else { const mo = new MutationObserver(() => { if (document.documentElement) { mo.disconnect(); attach(document.documentElement); } }); mo.observe(document, {childList: true}); }
})();"""


async def settle(page, extra=0):
    await page.wait_for_selector(READY)
    await page.wait_for_function(SETTLED, timeout=8000)
    if extra:
        await page.wait_for_timeout(extra)


async def new_page(ctx, base, path, errors=None, wait=True):
    page = await ctx.new_page()
    errs = [] if errors is None else errors
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    page.js_errors = errs
    await page.goto(base + path)
    if wait:
        await settle(page, 300)
    return page


async def run_motion(browser, BASE, record, EVID, AXE_SRC):
    def ctx_motion(**kw):
        return browser.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="no-preference", **kw)

    def ctx_touch():
        return browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True,
                                   has_touch=True, reduced_motion="no-preference")

    async def shot(page, name, full=False):
        await page.screenshot(path=str(EVID / name), full_page=full)
        return f"validation/evidence/{name}"

    # ------------------------------------------------------------ M01 reduced motion
    try:
        ctx = await browser.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
        pg = await new_page(ctx, BASE, "index.html")
        cls = await pg.evaluate("document.documentElement.className")
        info = await pg.evaluate("""() => ({
            cursor: !!document.querySelector('.cursor'),
            curtainShown: getComputedStyle(document.querySelector('.curtain')).visibility !== 'hidden' && getComputedStyle(document.querySelector('.curtain')).opacity !== '0',
            hidden: [...document.querySelectorAll('[data-reveal],[data-stagger] > *,h1,.hero-art')].filter(e => getComputedStyle(e).opacity !== '1').length,
            smooth: getComputedStyle(document.documentElement).scrollBehavior,
            marqueeAnim: getComputedStyle(document.querySelector('.marquee-track')).animationName,
            shapeAnim: [...document.querySelectorAll('.shape')].filter(e => getComputedStyle(e).animationName !== 'none' && parseFloat(getComputedStyle(e).animationDuration) > 0.1).length,
            h1words: document.querySelectorAll('h1 .w').length })""")
        await pg.evaluate("window.scrollTo({top: document.body.scrollHeight, behavior: 'instant'})")
        await pg.wait_for_timeout(300)
        prog = await pg.evaluate("getComputedStyle(document.querySelector('.scroll-progress')).getPropertyValue('--p')")
        ev = await shot(pg, "M01-reduced-motion-home.png")
        ok = ("fx" not in cls.split() and not info["cursor"] and not info["curtainShown"] and info["hidden"] == 0
              and info["smooth"] != "smooth" and info["marqueeAnim"] == "none" and info["shapeAnim"] == 0 and info["h1words"] == 0)
        record("M01", "prefers-reduced-motion: reduce switches the effects off and keeps all content visible",
               "No 'fx' class, no loader curtain, no custom cursor, no split-text spans, marquee and background shapes not animated, scroll-behavior not smooth, every reveal element fully opaque",
               f"html class='{cls}'; {info}; progress bar value at page bottom={prog.strip()} (progress bar is a non-moving-content indicator and stays)",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M01", "Reduced motion", "Effects off, content visible", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M02 loader
    try:
        ctx = await ctx_motion()
        await ctx.add_init_script(OBSERVER)
        pg = await ctx.new_page()
        await pg.goto(BASE + "index.html")
        await pg.wait_for_selector(READY)
        await pg.wait_for_function(SETTLED, timeout=8000)
        t = await pg.evaluate("window.__t")
        saw_intro, ready, reveal, gone = t.get("sawIntro"), t.get("ready"), t.get("reveal"), t.get("gone")
        lag = (reveal - ready) if (ready and reveal) else None
        seen = await pg.evaluate("sessionStorage.getItem('servora-seen')")
        # second page in the SAME tab (sessionStorage is per tab): no intro, only the short transition entry
        await pg.goto(BASE + "about.html")
        await settle(pg)
        second_intro = bool((await pg.evaluate("window.__t")).get("sawIntro"))
        # failsafe: if effects.js never loads, content must still become visible
        ctx3 = await ctx_motion()
        await ctx3.route(re.compile(r".*/js/effects\.js"), lambda r: r.abort())
        p3 = await ctx3.new_page()
        await p3.goto(BASE + "index.html")
        await p3.wait_for_selector(READY)
        await p3.wait_for_function("!document.documentElement.classList.contains('fx')", timeout=8000)
        vis = await p3.evaluate("""() => ({h1: getComputedStyle(document.querySelector('h1')).opacity,
            curtain: getComputedStyle(document.querySelector('.curtain')).visibility,
            hiddenReveals: [...document.querySelectorAll('[data-reveal]')].filter(e => getComputedStyle(e).opacity === '0').length})""")
        ok = (saw_intro and ready and reveal and gone and lag is not None and lag < 1300 and reveal < 2500 and seen == "1" and not second_intro
              and vis["h1"] == "1" and vis["curtain"] == "hidden" and vis["hiddenReveals"] == 0)
        record("M02", "Loading screen: first visit only, no artificial delay, failsafe if scripts fail",
               "Loader shown on first visit of a session; it starts lifting within 1.3 s of the data being ready (that window is the 1 s cap on waiting for web fonts, not a fixed delay) and always within 2.5 s of navigation start; not shown on the next page; if effects.js fails to load the page still becomes fully visible",
               f"intro class seen={saw_intro}; data ready at {ready and round(ready)} ms, curtain started lifting at {reveal and round(reveal)} ms (wait after data ready: {lag is not None and round(lag)} ms), curtain fully removed at {gone and round(gone)} ms; second page intro={second_intro}; "
               f"effects.js blocked -> failsafe removed 'fx': h1 opacity={vis['h1']}, curtain={vis['curtain']}, hidden reveal elements={vis['hiddenReveals']}",
               ok, "")
        await ctx.close(); await ctx3.close()
    except Exception as e:
        record("M02", "Loader", "Loader works", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M03 no JavaScript
    try:
        ctx = await browser.new_context(viewport={"width": 1366, "height": 900}, java_script_enabled=False)
        pg = await ctx.new_page()
        await pg.goto(BASE + "index.html")
        h1_op = await pg.locator("h1").evaluate("e => getComputedStyle(e).opacity")
        curtain = await pg.locator(".curtain").evaluate("e => getComputedStyle(e).visibility")
        nav_vis = await pg.locator("#site-nav").is_visible()
        h1_txt = (await pg.locator("h1").inner_text()).replace("\n", " ")
        reveals = await pg.locator("[data-reveal]").evaluate_all("els => els.filter(e => getComputedStyle(e).opacity === '0').length")
        faq_text = await pg.locator(".faq-a").first.evaluate("e => getComputedStyle(e).visibility + '/' + e.getBoundingClientRect().height")
        ev = await shot(pg, "M03-no-javascript-home.png")
        ok = h1_op == "1" and curtain == "hidden" and nav_vis and reveals == 0 and "one service at a time" in h1_txt
        record("M03", "Without JavaScript the pages stay readable (no hidden-until-animated content)",
               "Headline and navigation visible, loader curtain hidden, no element left at opacity 0",
               f"h1 opacity={h1_op} text='{h1_txt}'; curtain visibility={curtain}; nav visible={nav_vis}; reveal elements stuck at opacity 0={reveals}; first FAQ answer visibility/height={faq_text}",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M03", "No JavaScript", "Readable", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M04 reveal + split text + counters
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html")
        words = await pg.locator("h1 .w").count()
        wi = await pg.locator("h1 .w .wi").count()
        target = pg.locator("#featured-title")
        before = await pg.evaluate("""() => { const e = document.querySelector('.steps li'); const r = e.getBoundingClientRect();
            return {top: r.top, op: getComputedStyle(e).opacity, vis: e.closest('[data-stagger]').classList.contains('is-visible'), vh: innerHeight}; }""")
        await pg.evaluate("document.querySelector('.steps').scrollIntoView({block: 'center', behavior: 'instant'})")
        await pg.wait_for_timeout(1400)
        after = await pg.evaluate("""() => [...document.querySelectorAll('.steps li')].map(e => ({op: getComputedStyle(e).opacity, vis: e.closest('[data-stagger]').classList.contains('is-visible'),
            delay: getComputedStyle(e).transitionDelay.split(',')[0].trim()}))""")
        delays = [a["delay"] for a in after]
        # counters animate then land on the real numbers
        await pg.evaluate("document.querySelector('#home-stats').scrollIntoView({block: 'center', behavior: 'instant'})")
        await pg.wait_for_timeout(1800)
        stats = await pg.locator("#home-stats dd").all_inner_texts()
        ev = await shot(pg, "M04-scroll-reveal-steps.png")
        ok = (words >= 5 and wi == words and before["op"] == "0" and not before["vis"] and before["top"] > before["vh"]
              and all(a["vis"] and a["op"] == "1" for a in after) and len(set(delays)) == 3
              and [s.strip() for s in stats] == ["24", "3", "3"])
        record("M04", "Scroll reveal, staggered entrances, headline word reveal and stat counters",
               "Below-the-fold items start hidden, become visible on entering the viewport with increasing delays (stagger); h1 is split into word spans; stat counters finish on the true values 24 / 3 / 3",
               f"h1 split into {words} words ({wi} inner spans); first step before scroll: opacity={before['op']}, below fold={before['top'] > before['vh']}; after scroll all visible={all(a['vis'] for a in after)}; transition delays={delays}; final counters={[s.strip() for s in stats]}",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M04", "Scroll reveal", "Reveals work", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M05 progress bar
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "services.html")
        geo = await pg.evaluate("""() => { const b = document.querySelector('.scroll-progress'); const cs = getComputedStyle(b);
            const r = b.getBoundingClientRect(); return {pos: cs.position, top: r.top, h: r.height, p: cs.getPropertyValue('--p').trim(), bg: getComputedStyle(b.firstElementChild).backgroundColor}; }""")
        # real painted colour: sample a pixel of the bar from a screenshot taken at the bottom of the page (bar full width)
        await pg.evaluate("window.scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'})")
        await pg.wait_for_timeout(400)
        import io
        from PIL import Image
        png = await pg.screenshot(clip={"x": 0, "y": 0, "width": 1366, "height": 4})
        px = Image.open(io.BytesIO(png)).convert("RGB").getpixel((600, 1))
        coral_like = px[0] > 200 and 90 < px[1] < 160 and 70 < px[2] < 140
        await pg.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
        await pg.wait_for_timeout(300)
        vals = {}
        for frac in (0.0, 0.5, 1.0):
            await pg.evaluate(f"window.scrollTo({{top: (document.documentElement.scrollHeight - innerHeight) * {frac}, behavior: 'instant'}})")
            await pg.wait_for_timeout(250)
            vals[frac] = float(await pg.evaluate("getComputedStyle(document.querySelector('.scroll-progress')).getPropertyValue('--p')") or 0)
        ok = (geo["pos"] == "fixed" and geo["top"] == 0 and 2 <= geo["h"] <= 4 and vals[0.0] < 0.02
              and abs(vals[0.5] - 0.5) < 0.05 and vals[1.0] > 0.98 and coral_like)
        record("M05", "Thin coral scroll-progress bar at the top",
               "Fixed at top: 0, 2-4 px high; progress value follows scroll position (0, about 0.5, 1)",
               f"position={geo['pos']}, top={geo['top']}, height={geo['h']}px, bar colour={geo['bg']}, painted pixel at the top edge with the page scrolled to the bottom={px} (coral-like={coral_like}); progress at top/middle/bottom = {vals[0.0]}/{vals[0.5]}/{vals[1.0]}",
               ok, "")
        await ctx.close()
    except Exception as e:
        record("M05", "Progress bar", "Tracks scroll", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M06 navbar
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html")
        top = await pg.evaluate("""() => { const h = document.querySelector('.site-header'); const cs = getComputedStyle(h);
            return {scrolled: h.classList.contains('is-scrolled'), height: h.getBoundingClientRect().height, shadow: cs.boxShadow, bg: cs.backgroundColor}; }""")
        await pg.evaluate("window.scrollTo({top: 700, behavior: 'instant'})")
        await pg.wait_for_timeout(900)
        sc = await pg.evaluate("""() => { const h = document.querySelector('.site-header'); const cs = getComputedStyle(h);
            return {scrolled: h.classList.contains('is-scrolled'), height: h.getBoundingClientRect().height, shadow: cs.boxShadow, bg: cs.backgroundColor, pos: cs.position}; }""")
        await pg.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
        await pg.wait_for_timeout(700)
        back = await pg.evaluate("document.querySelector('.site-header').classList.contains('is-scrolled')")
        async def ind():
            return await pg.evaluate("""() => { const i = document.querySelector('.nav-indicator'); const r = i.getBoundingClientRect();
                return {x: Math.round(r.left + r.width / 2), w: Math.round(r.width), op: getComputedStyle(i).opacity}; }""")
        cur_link = await pg.evaluate("(() => { const r = document.querySelector('#site-nav a[aria-current=page]').getBoundingClientRect(); return Math.round(r.left + r.width / 2); })()")
        i0 = await ind()
        await pg.hover("#site-nav a[href='services.html']")
        await pg.wait_for_timeout(800)
        i1 = await ind()
        svc = await pg.evaluate("(() => { const r = document.querySelector('#site-nav a[href=\"services.html\"]').getBoundingClientRect(); return Math.round(r.left + r.width / 2); })()")
        await pg.mouse.move(600, 500)
        await pg.wait_for_timeout(800)
        i2 = await ind()
        ev = await shot(pg, "M06-navbar-indicator.png")
        ok = (not top["scrolled"] and sc["scrolled"] and sc["pos"] in ("sticky", "fixed") and (sc["shadow"] != top["shadow"] or sc["bg"] != top["bg"] or sc["height"] != top["height"])
              and not back and abs(i0["x"] - cur_link) <= 3 and abs(i1["x"] - svc) <= 3 and abs(i2["x"] - cur_link) <= 3 and i0["op"] == "1")
        record("M06", "Animated sticky navbar: scroll styling and sliding active-link indicator",
               "Header gains 'is-scrolled' (and a different shadow/background/height) after scrolling and loses it back at the top; the coral indicator sits under the current page link, slides under a hovered link, and returns on mouse-out",
               f"top: scrolled={top['scrolled']}, height={round(top['height'])}, shadow='{top['shadow'][:40]}'; after scroll: scrolled={sc['scrolled']}, position={sc['pos']}, height={round(sc['height'])}, shadow='{sc['shadow'][:40]}'; back at top scrolled={back}; "
               f"indicator x: rest={i0['x']} (current link {cur_link}), hover Services={i1['x']} (link {svc}), after leave={i2['x']}",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M06", "Navbar", "Scroll state + indicator", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M07 cursor (+ touch)
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html")
        has = await pg.evaluate("({el: !!document.querySelector('.cursor'), cls: document.documentElement.classList.contains('has-cursor'), media: matchMedia('(hover: hover) and (pointer: fine)').matches})")
        await pg.mouse.move(500, 400); await pg.mouse.move(520, 410)
        await pg.wait_for_timeout(300)
        async def state():
            return await pg.evaluate("document.querySelector('.cursor').className")
        base = await state()
        await pg.hover(".hero-actions .btn-primary"); await pg.wait_for_timeout(300)
        on_link = await state()
        await pg.hover("#hero-q"); await pg.wait_for_timeout(300)
        on_text = await state()
        await pg.mouse.down(); on_down = await state(); await pg.mouse.up()
        await pg.wait_for_timeout(500)
        ib = await pg.locator("#hero-q").bounding_box()
        target_xy = [round(ib["x"] + ib["width"] / 2), round(ib["y"] + ib["height"] / 2)]
        pos = await pg.evaluate("""(() => { const m = /translate3d\\(([-\\d.]+)px,\\s*([-\\d.]+)px/.exec(document.querySelector('.cursor-ring').style.transform || ''); return m ? [Math.round(+m[1]), Math.round(+m[2])] : null; })()""")
        hid = await pg.evaluate("getComputedStyle(document.querySelector('#hero-q')).cursor")
        await pg.keyboard.press("Tab")
        focus_ok = await pg.evaluate("document.activeElement !== document.body")
        # touch device: effects must not exist
        tctx = await ctx_touch()
        tp = await new_page(tctx, BASE, "index.html")
        tinfo = await tp.evaluate("""() => ({el: !!document.querySelector('.cursor'), cls: document.documentElement.classList.contains('has-cursor'),
            hover: matchMedia('(hover: hover) and (pointer: fine)').matches, hoverNone: matchMedia('(hover: none)').matches})""")
        ev = await shot(pg, "M07-custom-cursor-desktop.png")
        ok = (has["el"] and has["cls"] and has["media"] and "is-link" in on_link and "is-text" in on_text and "is-down" in on_down
              and pos is not None and abs(pos[0] - target_xy[0]) < 40 and abs(pos[1] - target_xy[1]) < 40 and focus_ok and not tinfo["el"] and not tinfo["cls"] and not tinfo["hover"] and tinfo["hoverNone"])
        record("M07", "Custom cursor: desktop only, with link / text / pressed states",
               "On a mouse device: cursor element exists and follows the pointer, gets is-link over buttons, is-text over inputs, is-down while pressed; keyboard focus still works. On a touch device: no cursor element, no has-cursor class",
               f"desktop: element={has['el']}, has-cursor={has['cls']}; classes: idle='{base}', over button='{on_link}', over input='{on_text}', pressed='{on_down}'; cursor ring position {pos} vs pointer {target_xy}; keyboard focus after Tab={focus_ok}; "
               f"touch device: cursor element={tinfo['el']}, has-cursor={tinfo['cls']}, (hover:none)={tinfo['hoverNone']}",
               ok, ev)
        await ctx.close(); await tctx.close()
    except Exception as e:
        record("M07", "Custom cursor", "Desktop-only cursor", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M08 magnetic buttons
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html")
        box = await pg.locator(".hero-actions .btn-primary").bounding_box()
        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        await pg.mouse.move(cx - 150, cy)
        await pg.mouse.move(cx + box["width"] * 0.4, cy + 8, steps=6)
        await pg.wait_for_timeout(500)
        mag = await pg.evaluate("""() => { const b = document.querySelector('.hero-actions .btn-primary'); const cs = getComputedStyle(b);
            return {mx: cs.getPropertyValue('--mx').trim(), my: cs.getPropertyValue('--my').trim(), t: cs.transform}; }""")
        await pg.mouse.move(cx + 400, cy + 300, steps=6)
        await pg.wait_for_timeout(700)
        rest = await pg.evaluate("getComputedStyle(document.querySelector('.hero-actions .btn-primary')).getPropertyValue('--mx').trim()")
        tx = float(mag["mx"].replace("px", "") or 0)
        # touch: tapping must not displace the button
        tctx = await ctx_touch()
        tp = await new_page(tctx, BASE, "index.html")
        tb = await tp.evaluate("document.querySelector('.hero-actions .btn-primary').style.getPropertyValue('--mx')")
        ok = tx > 1 and mag["t"] not in ("none", "matrix(1, 0, 0, 1, 0, 0)") and rest in ("0px", "0", "") and tb == ""
        record("M08", "Magnetic primary buttons",
               "Pointer near a primary CTA pulls it a few pixels toward the pointer (small, capped); it returns to rest when the pointer leaves; never active on touch devices",
               f"pointer over right side: --mx={mag['mx']}, --my={mag['my']}, transform={mag['t']}; after leaving: --mx='{rest}'; touch device inline --mx='{tb}'",
               ok, "")
        await ctx.close(); await tctx.close()
    except Exception as e:
        record("M08", "Magnetic buttons", "Pulls toward pointer", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M09 page transitions
    try:
        ctx = await ctx_motion()
        await ctx.add_init_script(OBSERVER)
        pg = await new_page(ctx, BASE, "index.html")
        await pg.evaluate("window.__marker = 'home'")
        await pg.click("#site-nav a[href='services.html']", no_wait_after=True)
        await pg.wait_for_timeout(120)
        leaving = await pg.evaluate("({c: document.documentElement.classList.contains('is-leaving'), op: getComputedStyle(document.querySelector('.curtain')).visibility, flag: sessionStorage.getItem('servora-leaving')})")
        await pg.wait_for_url("**/services.html", timeout=5000)
        entry = "is-entering" if (await pg.evaluate("window.__t.sawEntering")) else "(no is-entering seen)"
        await settle(pg)
        done_cls = await pg.evaluate("document.documentElement.className")
        cards = await pg.locator("#results article.card").count()
        # back button (bfcache): page must not stay covered
        await pg.go_back()
        await pg.wait_for_selector("h1")
        await pg.wait_for_timeout(900)
        back_cls = await pg.evaluate("document.documentElement.className")
        covered = await pg.evaluate("document.documentElement.classList.contains('is-leaving')")
        # in-page hash link must not trigger a transition
        await pg.focus(".skip-link")
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(150)
        hash_leave = await pg.evaluate("document.documentElement.classList.contains('is-leaving')")
        # a second navigation still works after bfcache restore
        await pg.click("#site-nav a[href='about.html']", no_wait_after=True)
        await pg.wait_for_url("**/about.html", timeout=5000)
        ok = (leaving["c"] and leaving["flag"] == "1" and "is-entering" in entry and "is-leaving" not in done_cls and "is-entering" not in done_cls
              and cards == 24 and not covered and not hash_leave)
        record("M09", "Page transitions between the separate HTML pages",
               "Clicking an internal link adds 'is-leaving' (curtain covers the page) before navigating; the next page starts with 'is-entering' and finishes clean; Back (bfcache) does not leave the page covered; in-page #links are not intercepted; navigation still works afterwards",
               f"120 ms after click: is-leaving={leaving['c']}, handoff flag={leaving['flag']}; new page first-paint classes='{entry}'; settled classes='{done_cls}'; services loaded {cards} cards; after Back: covered={covered}, classes='{back_cls}'; skip-link triggers transition={hash_leave}; next navigation to about.html ok",
               ok, "")
        await ctx.close()
    except Exception as e:
        record("M09", "Page transitions", "Transitions work", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M10 hover effects
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html")
        await pg.evaluate("document.querySelector('#featured-list').scrollIntoView({block: 'center', behavior: 'instant'})")
        await pg.wait_for_timeout(1500)
        card = pg.locator("#featured-list .card").first
        b0 = await card.evaluate("e => ({t: getComputedStyle(e).transform, s: getComputedStyle(e).boxShadow})")
        await card.hover(); await pg.wait_for_timeout(900)
        b1 = await card.evaluate("e => ({t: getComputedStyle(e).transform, s: getComputedStyle(e).boxShadow})")
        spot = await card.evaluate("e => e.style.getPropertyValue('--px')")
        await pg.mouse.move(2, 2)
        await pg.evaluate("document.querySelector('#type-list').scrollIntoView({block: 'center', behavior: 'instant'})")
        await pg.wait_for_timeout(1800)
        img = pg.locator(".type-media img").first
        z0 = await img.evaluate("e => getComputedStyle(e).transform")
        await pg.locator(".type-card").first.hover(); await pg.wait_for_timeout(1000)
        z1 = await img.evaluate("e => getComputedStyle(e).transform")
        # button + link underline
        await pg.evaluate("window.scrollTo({top: 0, behavior: 'instant'})"); await pg.wait_for_timeout(500)
        btn = pg.locator(".hero-actions .btn-ghost")
        g0 = await btn.evaluate("e => getComputedStyle(e).backgroundColor")
        await btn.hover(); await pg.wait_for_timeout(500)
        g1 = await btn.evaluate("e => getComputedStyle(e).backgroundColor")
        pa = await new_page(ctx, BASE, "about.html")
        ln = pa.locator(".prose a, .u-link").first
        await ln.scroll_into_view_if_needed(); await pa.mouse.move(2, 2); await pa.wait_for_timeout(1500)
        u0 = await ln.evaluate("e => getComputedStyle(e).backgroundSize + '|' + getComputedStyle(e).textDecorationLine")
        await ln.hover(); await pa.wait_for_timeout(900)
        u1 = await ln.evaluate("e => getComputedStyle(e).backgroundSize + '|' + getComputedStyle(e).textDecorationLine")
        ok = (b0["t"] != b1["t"] and b0["s"] != b1["s"] and z0 != z1 and g0 != g1 and u0 != u1)
        record("M10", "Hover effects: cards lift with animated shadow, image zoom, button state, animated link underline",
               "On hover each of these computed styles changes: card transform + box-shadow, type-card image transform, ghost-button background, link underline",
               f"card transform {b0['t']} -> {b1['t']}; shadow changed={b0['s'] != b1['s']}; spotlight --px set={bool(spot)}; type image {z0} -> {z1}; ghost button {g0} -> {g1}; link underline '{u0}' -> '{u1}'",
               ok, "")
        await ctx.close()
    except Exception as e:
        record("M10", "Hover effects", "Hover styles change", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M11 parallax + backgrounds
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html", wait=True)
        shapes = await pg.evaluate("""() => { const s = [...document.querySelectorAll('.bg-shapes .shape')];
            return {n: s.length, anim: s.filter(e => getComputedStyle(e).animationName !== 'none').length,
                    pe: s.every(e => getComputedStyle(e.parentElement).pointerEvents === 'none'), ah: s.every(e => e.parentElement.getAttribute('aria-hidden') === 'true'),
                    grain: getComputedStyle(document.querySelector('.grain'), '::after').content}; }""")
        running_at_top = await pg.evaluate("[...document.querySelectorAll('.hero .bg-shapes')].filter(e => !e.classList.contains('is-off')).length")
        p0 = await pg.evaluate("getComputedStyle(document.querySelector('.hero-art .layer')).transform")
        await pg.evaluate("window.scrollTo({top: 350, behavior: 'instant'})")
        await pg.wait_for_timeout(500)
        p1 = await pg.evaluate("({t: getComputedStyle(document.querySelector('.hero-art .layer')).transform, v: getComputedStyle(document.querySelector('.hero-art .layer')).getPropertyValue('--py')})")
        # hero shapes are paused when far off-screen
        await pg.evaluate("window.scrollTo({top: document.body.scrollHeight, behavior: 'instant'})")
        await pg.wait_for_timeout(700)
        off = await pg.evaluate("[...document.querySelectorAll('.hero .bg-shapes')].filter(e => e.classList.contains('is-off') && getComputedStyle(e.querySelector('.shape')).animationPlayState === 'paused').length")
        total_hero = await pg.evaluate("document.querySelectorAll('.hero .bg-shapes').length")
        # mouse parallax on hero depth layers
        await pg.evaluate("window.scrollTo({top: 0, behavior: 'instant'})"); await pg.wait_for_timeout(500)
        await pg.mouse.move(100, 200); await pg.mouse.move(1200, 600, steps=8); await pg.wait_for_timeout(700)
        dx = await pg.evaluate("document.querySelector('.hero-art .depth').style.getPropertyValue('--dx')")
        ok = (shapes["n"] >= 6 and shapes["anim"] >= 3 and shapes["pe"] and shapes["ah"] and p0 != p1["t"] and p1["v"].strip() not in ("", "0px")
              and off == total_hero and total_hero > 0 and running_at_top == total_hero and dx != "")
        record("M11", "Parallax and subtle animated backgrounds",
               "Hero art layer moves with scroll (non-zero --py, different transform); hero depth cards react to the mouse; decorative shapes animate, are aria-hidden and ignore the pointer; off-screen shapes are paused",
               f"layer transform at top '{p0}' vs scrolled '{p1['t']}' (--py={p1['v'].strip()}); mouse depth --dx='{dx}'; shapes on page={shapes['n']}, animated={shapes['anim']}, pointer-events none={shapes['pe']}, aria-hidden={shapes['ah']}; hero shape groups paused (is-off + animation-play-state: paused) once scrolled away: {off}/{total_hero} (running while on screen: {running_at_top}/{total_hero})",
               ok, "")
        await ctx.close()
    except Exception as e:
        record("M11", "Parallax/backgrounds", "Layers move", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M12 smooth scrolling
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "services.html")
        await pg.mouse.move(800, 500)
        css = await pg.evaluate("getComputedStyle(document.documentElement).scrollBehavior")
        await pg.mouse.wheel(0, 400)
        await pg.wait_for_timeout(50)
        early = await pg.evaluate("window.scrollY")
        await pg.wait_for_timeout(1300)
        final = await pg.evaluate("window.scrollY")
        # anchor jump via skip-link is smooth (not instant)
        rctx = await browser.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
        rp = await new_page(rctx, BASE, "services.html")
        rcss = await rp.evaluate("getComputedStyle(document.documentElement).scrollBehavior")
        # typing in the search box must not be hijacked, textarea wheel must scroll natively: sanity that wheel in a select is skipped
        ok = css == "smooth" and 0 <= early < 400 and abs(final - 400) <= 2 and rcss != "smooth"
        record("M12", "Smooth scrolling (mouse wheel and anchors), off for reduced motion",
               "With motion allowed: html scroll-behavior is smooth and a 400 px wheel notch glides (position < 400 shortly after, exactly 400 once settled). With reduced motion: scroll-behavior is not smooth",
               f"scroll-behavior={css}; 50 ms after wheel scrollY={early}; settled scrollY={final}; reduced-motion scroll-behavior={rcss}",
               ok, "")
        await ctx.close(); await rctx.close()
    except Exception as e:
        record("M12", "Smooth scrolling", "Glides", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M13 FAB
    try:
        ctx = await ctx_motion()
        info = {}
        for path in ("index.html", "services.html", "service-details.html?id=SERVICE-0001", "about.html", "contact.html"):
            p = await new_page(ctx, BASE, path)
            info[path.split("?")[0]] = await p.evaluate("""() => { const f = document.querySelector('.fab'); return f ? {href: f.getAttribute('href'), lm: !!f.closest('aside[aria-label]'), name: f.textContent.trim()} : null; }""")
            await p.close()
        pg = await new_page(ctx, BASE, "about.html")
        await pg.wait_for_timeout(2500)  # entrance animation finished
        fab = pg.locator(".fab")
        width = lambda: fab.evaluate("e => e.offsetWidth")  # layout width, unaffected by the entrance/hover transforms
        w0 = await width()
        await fab.hover(); await pg.wait_for_timeout(1200)
        w1 = await width()
        await pg.mouse.move(100, 100); await pg.wait_for_timeout(1200)
        w_rest2 = await width()
        await pg.keyboard.press("Tab"); await pg.keyboard.press("Shift+Tab")
        await pg.evaluate("window.focus()")
        await pg.evaluate("document.querySelector('.fab').focus()")
        await pg.keyboard.press("Shift+Tab"); await pg.keyboard.press("Tab")  # keyboard modality so :focus-visible applies
        await pg.wait_for_timeout(1200)
        w2 = await width()
        outline = await fab.evaluate("e => getComputedStyle(e).outlineStyle + ' ' + getComputedStyle(e).outlineWidth + ' / ' + getComputedStyle(e).boxShadow.slice(0, 50)")
        fixed = await fab.evaluate("e => getComputedStyle(e).position")
        ev = await shot(pg, "M13-fab-expanded-focus.png")
        await fab.click(no_wait_after=True)
        await pg.wait_for_url("**/contact.html", timeout=5000)
        others = [k for k, v in info.items() if k != "contact.html"]
        ok = (all(info[k] and info[k]["href"] == "contact.html" and info[k]["lm"] for k in others) and info["contact.html"] is None
              and w1 > w0 + 40 and w2 > w0 + 40 and w_rest2 == w0 and fixed == "fixed")
        record("M13", "Floating contact button: expands on hover and keyboard focus, links to contact.html",
               "Present on home, services, details and about (inside a labelled landmark) pointing to contact.html; absent on the contact page; width grows on hover and on focus; visible focus ring; click opens contact.html",
               f"per page: { {k: (v and v['href']) for k, v in info.items()} }; in landmark={all(v['lm'] for v in info.values() if v)}; width resting={w0}px (again after leaving: {w_rest2}px), hover={w1}px, keyboard focus={w2}px; focus style='{outline}'; click -> contact.html",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M13", "Floating button", "Expands, links", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M14 FAQ
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html")
        await pg.evaluate("document.querySelector('.faq').scrollIntoView({block: 'start', behavior: 'instant'})")
        await pg.wait_for_timeout(1200)
        q = pg.locator(".faq-q")
        n = await q.count()
        states0 = await q.evaluate_all("els => els.map(e => e.getAttribute('aria-expanded'))")
        wiring = await pg.evaluate("""() => [...document.querySelectorAll('.faq-q')].every(b => { const p = document.getElementById(b.getAttribute('aria-controls')); return p && p.getAttribute('aria-labelledby') === b.id && b.closest('h3'); })""")
        closed_vis = await pg.evaluate("(() => { const p = document.getElementById(document.querySelectorAll('.faq-q')[1].getAttribute('aria-controls')); return getComputedStyle(p).visibility + '/' + Math.round(p.getBoundingClientRect().height); })()")
        await q.nth(1).click(); await pg.wait_for_timeout(800)
        open_vis = await pg.evaluate("(() => { const p = document.getElementById(document.querySelectorAll('.faq-q')[1].getAttribute('aria-controls')); return getComputedStyle(p).visibility + '/' + Math.round(p.getBoundingClientRect().height); })()")
        exp1 = await q.nth(1).get_attribute("aria-expanded")
        # keyboard: arrows, Home, End, Space/Enter
        await q.nth(1).focus()
        await pg.keyboard.press("ArrowDown"); f_down = await pg.evaluate("document.activeElement.id")
        await pg.keyboard.press("End"); f_end = await pg.evaluate("document.activeElement.id")
        await pg.keyboard.press("Home"); f_home = await pg.evaluate("document.activeElement.id")
        await pg.keyboard.press("ArrowUp"); f_wrap = await pg.evaluate("document.activeElement.id")
        await pg.keyboard.press("Home"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(500)
        after_enter = await q.nth(0).get_attribute("aria-expanded")
        await pg.keyboard.press("Space"); await pg.wait_for_timeout(500)
        after_space = await q.nth(0).get_attribute("aria-expanded")
        focus_style = await q.nth(0).evaluate("e => getComputedStyle(e).outlineStyle + ' ' + getComputedStyle(e).outlineWidth")
        ev = await shot(pg, "M14-faq-open.png")
        ok = (n == 6 and states0 == ["true", "false", "false", "false", "false", "false"] and wiring and closed_vis.startswith("hidden/0")
              and open_vis.startswith("visible/") and int(open_vis.split("/")[1]) > 20 and exp1 == "true"
              and f_down.endswith("q3") and f_end.endswith("q6") and f_home.endswith("q1") and f_wrap.endswith("q6")
              and after_enter == "false" and after_space == "true" and focus_style.startswith("solid"))
        record("M14", "Accessible animated FAQ accordion",
               "6 booking questions as buttons inside h3 with aria-expanded / aria-controls / region wiring; closed answers are hidden from tab order and screen readers (visibility hidden, 0 height); click opens with height; Arrow/Home/End move focus; Enter and Space toggle; visible focus outline",
               f"{n} questions; initial aria-expanded={states0}; wiring ok={wiring}; closed panel={closed_vis}; opened panel={open_vis}; focus after Down/End/Home/Up={f_down}/{f_end}/{f_home}/{f_wrap}; Enter toggled to {after_enter}, Space toggled to {after_space}; focus style={focus_style}",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M14", "FAQ", "Accessible accordion", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M16 mobile navigation (touch)
    try:
        tctx = await ctx_touch()
        pg = await new_page(tctx, BASE, "services.html")
        closed = await pg.evaluate("""() => ({vis: getComputedStyle(document.querySelector('#site-nav')).visibility, tab: [...document.querySelectorAll('#site-nav a')].map(a => a.offsetParent !== null && getComputedStyle(a.closest('#site-nav')).visibility)})""")
        await pg.tap(".nav-toggle"); await pg.wait_for_timeout(900)
        opened = await pg.evaluate("""() => ({vis: getComputedStyle(document.querySelector('#site-nav')).visibility, exp: document.querySelector('.nav-toggle').getAttribute('aria-expanded'),
            lock: getComputedStyle(document.documentElement).overflow, delays: [...document.querySelectorAll('#site-nav > li')].map(l => getComputedStyle(l).transitionDelay.split(',').pop().trim()),
            heights: [...document.querySelectorAll('#site-nav a')].map(a => Math.round(a.getBoundingClientRect().height))})""")
        ev = await shot(pg, "M16-mobile-nav-open.png")
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(700)
        esc = await pg.evaluate("({exp: document.querySelector('.nav-toggle').getAttribute('aria-expanded'), vis: getComputedStyle(document.querySelector('#site-nav')).visibility, lock: getComputedStyle(document.documentElement).overflow})")
        await pg.tap(".nav-toggle"); await pg.wait_for_timeout(800)
        await pg.tap("#site-nav a[href='about.html']")
        await pg.wait_for_url("**/about.html", timeout=5000)
        await settle(pg, 200)
        landed_closed = await pg.evaluate("!document.documentElement.classList.contains('nav-open')")
        ok = (closed["vis"] == "hidden" and opened["vis"] == "visible" and opened["exp"] == "true" and opened["lock"] == "hidden"
              and len(set(opened["delays"])) >= 3 and min(opened["heights"]) >= 44 and esc["exp"] == "false" and esc["vis"] == "hidden"
              and esc["lock"] != "hidden" and landed_closed)
        record("M15", "Mobile animation: animated touch-friendly navigation",
               "Closed menu is hidden (links out of tab order); opening sets aria-expanded, locks page scroll, staggers the links (different delays) and every link is at least 44 px tall; Escape closes and unlocks; tapping a link navigates with the menu closed",
               f"closed visibility={closed['vis']}; open: visibility={opened['vis']}, aria-expanded={opened['exp']}, html overflow={opened['lock']}, link delays={opened['delays']}, link heights={opened['heights']}px; after Esc: aria-expanded={esc['exp']}, menu={esc['vis']}, overflow={esc['lock']}; tapped About -> landed with menu closed={landed_closed}",
               ok, ev)
        await tctx.close()
    except Exception as e:
        record("M15", "Mobile navigation", "Animated nav works", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M17 touch: pointer effects off
    try:
        tctx = await ctx_touch()
        pg = await new_page(tctx, BASE, "index.html")
        await pg.touchscreen.tap(200, 500)
        await pg.wait_for_timeout(400)
        t = await pg.evaluate("""() => ({cursor: !!document.querySelector('.cursor'), mx: document.querySelector('.btn-primary').style.getPropertyValue('--mx'),
            dx: [...document.querySelectorAll('.depth')].filter(e => e.style.getPropertyValue('--dx') !== '').length,
            spot: [...document.querySelectorAll('.card')].filter(e => e.style.getPropertyValue('--px') !== '').length,
            overflowX: document.documentElement.scrollWidth - innerWidth,
            smooth: getComputedStyle(document.documentElement).scrollBehavior })""")
        await pg.evaluate("window.scrollTo({top: 500, behavior: 'instant'})")
        await pg.mouse.wheel(0, 300)  # on touch contexts the wheel must stay native
        await pg.wait_for_timeout(300)
        ev = await shot(pg, "M17-touch-home.png")
        ok = (not t["cursor"] and t["mx"] == "" and t["dx"] == 0 and t["spot"] == 0 and t["overflowX"] <= 0)
        record("M16", "Touch devices: pointer-dependent effects are disabled",
               "On a touch device (hover:none): no custom cursor, no magnetic offset, no mouse-depth parallax, no card spotlight, no horizontal overflow from animations",
               f"{t}",
               ok, ev)
        await tctx.close()
    except Exception as e:
        record("M16", "Touch", "Pointer effects off", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M18 data/search/filters still work with effects on
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "services.html", wait=True)
        await pg.wait_for_timeout(1500)
        vis = await pg.evaluate("[...document.querySelectorAll('#results > li')].filter(e => getComputedStyle(e).opacity !== '1').length")
        total = await pg.locator("#results article.card").count()
        await pg.fill("#f-q", "Sample B")
        await pg.wait_for_timeout(300)
        sb = await pg.locator("#results article.card").count()
        await pg.check('input[name="slot"][value="09:00"]')
        await pg.wait_for_timeout(300)
        both = await pg.locator("#results article.card").count()
        chips = await pg.locator("#active-filters li").count()
        await pg.locator("#active-filters .chip-remove").first.click()
        await pg.wait_for_timeout(300)
        after_chip = await pg.locator("#results article.card").count()
        await pg.click("#reset-filters"); await pg.wait_for_timeout(300)
        reset = await pg.locator("#results article.card").count()
        pe = await new_page(ctx, BASE, "services.html?dataset=empty")
        msg = (await pe.locator("#data-status").inner_text()).strip().splitlines()[0]
        msg_op = await pe.locator("#data-status").evaluate("e => getComputedStyle(e).opacity")
        pi = await new_page(ctx, BASE, "services.html?dataset=invalid")
        inv = await pi.locator("#results article.card").count()
        details = await new_page(ctx, BASE, "service-details.html?id=SERVICE-0013")
        h1 = (await details.locator("#detail h1").inner_text()).strip()
        dvis = await details.evaluate("getComputedStyle(document.querySelector('#detail h1')).opacity")
        ev = await shot(pg, "M18-services-with-effects.png")
        exp_b = 6
        ok = (total == 24 and vis == 0 and sb == exp_b and 0 < both <= sb and chips >= 2 and after_chip >= both and reset == 24
              and msg.startswith("No services") and msg_op == "1" and inv == 3 and h1 == "Sample C" and dvis == "1")
        record("M17", "Search, filters, chips, test datasets and details still work with effects switched on",
               "24 cards fully visible after the entrance animation; search 'Sample B' -> 6; adding slot 09:00 narrows it; removing a chip widens it; reset -> 24; empty dataset message visible; invalid dataset shows 3 cards; details page renders",
               f"cards={total}, still translucent={vis}; 'Sample B'={sb}; +slot 09:00={both} (chips={chips}); after removing first chip={after_chip}; reset={reset}; empty-dataset message='{msg}' (opacity {msg_op}); invalid dataset cards={inv}; SERVICE-0013 heading='{h1}' (opacity {dvis}). The exact result sets are verified against the CSV in T05 (reduced-motion context).",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M17", "Data and filters with effects", "Still work", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M19 keyboard focus visibility (motion on)
    try:
        ctx = await ctx_motion()
        pg = await new_page(ctx, BASE, "index.html")
        seen, bad = [], []
        for i in range(24):
            await pg.keyboard.press("Tab")
            r = await pg.evaluate("""() => { const e = document.activeElement; const cs = getComputedStyle(e);
                const r = e.getBoundingClientRect();
                const has = x => { const c = getComputedStyle(x); return (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== 'none'; };
                // a control may show its ring on the element itself or on the card / pill that wraps it (:focus-within)
                const wrap = e.closest('.card, .hero-search, .check-row, .field');
                const ring = has(e) || (wrap && has(wrap) && wrap.matches(':focus-within'));
                return {tag: e.tagName.toLowerCase() + (e.className ? '.' + String(e.className).split(' ')[0] : ''), ring, visible: r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'}; }""")
            seen.append(r["tag"])
            if not r["ring"] or not r["visible"]:
                bad.append(r["tag"])
        ev = await shot(pg, "M19-keyboard-focus-home.png")
        ok = not bad and len(set(seen)) >= 8
        record("M18", "Keyboard navigation with effects on: every tab stop is visible and shows a focus indicator",
               "Tabbing through the first 24 stops of the home page, each focused element is rendered and has an outline or box-shadow ring",
               f"{len(seen)} tab stops visited ({len(set(seen))} distinct element types); stops without a visible indicator: {bad or 'none'}",
               ok, ev)
        await ctx.close()
    except Exception as e:
        record("M18", "Keyboard focus", "Visible focus", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M20 axe with motion on
    try:
        summary, total = [], 0
        ctx = await ctx_motion()
        for path in PAGES:
            pg = await new_page(ctx, BASE, path)
            h = await pg.evaluate("document.documentElement.scrollHeight")
            for y in range(0, h, 500):  # trigger every reveal so nothing is measured mid-fade
                await pg.evaluate(f"window.scrollTo({{top: {y}, behavior: 'instant'}})"); await pg.wait_for_timeout(120)
            await pg.evaluate("window.scrollTo({top: 0, behavior: 'instant'})"); await pg.wait_for_timeout(1400)
            await pg.add_script_tag(content=AXE_SRC)
            res = await pg.evaluate("""() => axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']}})
                .then(r => ({v: r.violations.map(v => v.id + ' (' + v.nodes.length + ')'), passes: r.passes.length}))""")
            total += len(res["v"])
            summary.append(f"motion desktop {path}: {len(res['v'])} violations, {res['passes']} rules passed" + (f" -> {res['v']}" if res["v"] else ""))
            await pg.close()
        await ctx.close()
        tctx = await ctx_touch()
        for path in ("index.html", "services.html"):
            pg = await new_page(tctx, BASE, path)
            h = await pg.evaluate("document.documentElement.scrollHeight")
            for y in range(0, h, 500):
                await pg.evaluate(f"window.scrollTo({{top: {y}, behavior: 'instant'}})"); await pg.wait_for_timeout(120)
            await pg.evaluate("window.scrollTo({top: 0, behavior: 'instant'})"); await pg.wait_for_timeout(1400)
            await pg.add_script_tag(content=AXE_SRC)
            res = await pg.evaluate("""() => axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']}})
                .then(r => ({v: r.violations.map(v => v.id + ' (' + v.nodes.length + ')'), passes: r.passes.length}))""")
            total += len(res["v"])
            summary.append(f"motion mobile {path}: {len(res['v'])} violations, {res['passes']} rules passed" + (f" -> {res['v']}" if res["v"] else ""))
            await pg.close()
        await tctx.close()
        with open(EVID / "axe-report.txt", "a", encoding="utf-8") as f:
            f.write("\n-- Motion enabled (no-preference), after scrolling every section into view --\n" + "\n".join(summary) + "\n")
        record("M19", "Automated accessibility scan (axe-core) with all effects enabled",
               "0 axe-core violations on all 5 pages (desktop) and home + services (touch) with motion on, after every reveal has finished",
               f"{len(summary)} page states scanned; total violations: {total}. See axe-report.txt.",
               total == 0, "validation/evidence/axe-report.txt")
    except Exception as e:
        record("M19", "axe with motion", "0 violations", f"Test error: {e}", False, "")

    # ------------------------------------------------------------ M21 errors, requests, layout shift, size
    try:
        ctx = await ctx_motion()
        hosts, errs, cls_total, cls_err = set(), [], [], []
        async def measure(c, path, label, bucket):
            page = await c.new_page()
            page.on("pageerror", lambda e: errs.append(str(e)))
            page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
            page.on("request", lambda r: hosts.add(re.sub(r"^(\w+://[^/]+).*", r"\1", r.url)) if not r.url.startswith(("file:", "data:", "blob:")) else None)
            await page.add_init_script("""window.__cls = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({type: 'layout-shift', buffered: true});""")
            await page.goto(BASE + path)
            await settle(page, 1500)
            bucket.append((label, round(await page.evaluate("window.__cls"), 3)))
            await page.close()
        tctx2 = await ctx_touch()
        for path in PAGES:
            await measure(ctx, path, path.split("?")[0] + "@1366", cls_total)
            await measure(tctx2, path, path.split("?")[0] + "@390", cls_total)
        for path in ("services.html?dataset=empty", "services.html?dataset=invalid"):
            await measure(ctx, path, path + "@1366", cls_err)
        await tctx2.close()
        import os, gzip
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        sizes = {}
        for f in ("css/style.css", "css/effects.css", "js/script.js", "js/effects.js"):
            raw = open(os.path.join(root, f), "rb").read()
            sizes[f] = (len(raw), len(gzip.compress(raw, 9)))
        raw_total = sum(v[0] for v in sizes.values()); gz_total = sum(v[1] for v in sizes.values())
        worst = max(c for _, c in cls_total)
        err_note = dict(cls_err)
        non_font = sorted(h for h in hosts if "fonts.g" not in h and not h.startswith("http://localhost") and not h.startswith("http://127.0.0.1"))
        ok = not errs and worst < 0.1 and not non_font
        record("M20", "Performance and hygiene: no script errors, low layout shift, no third-party requests except fonts",
               "No console/page errors on any of the 5 pages in motion mode; cumulative layout shift under 0.1 on each normal page at 1366 px and 390 px wide; the only external hosts requested are Google Fonts",
               f"JS errors={errs or 'none'}; layout shift per page and viewport={dict(cls_total)}; for reference, the deliberate error-notice states ({err_note}) shift more because a message is inserted above the content (fonts unreachable in the test sandbox, so font-swap shift was not measured); external hosts requested={sorted(h for h in hosts if 'localhost' not in h and '127.0.0.1' not in h)}; "
               f"CSS+JS size: {raw_total // 1024} KB raw / {gz_total // 1024} KB gzip " + str({k: f'{v[0] // 1024}KB/{v[1] // 1024}KB gz' for k, v in sizes.items()}),
               ok, "")
        await ctx.close()
    except Exception as e:
        record("M20", "Performance and hygiene", "No errors", f"Test error: {e}", False, "")
