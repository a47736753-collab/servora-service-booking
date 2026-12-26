/* Servora - motion & interaction layer (vanilla JS, no dependencies).
 *
 * Loaded after script.js. Nothing here is required for the site to work: data loading,
 * search, filters, forms, the FAQ and the mobile menu live in script.js.
 *
 * Rules this file follows
 *  - prefers-reduced-motion: reduce  -> only non-motion UI is started (scroll progress,
 *    header state, nav indicator without travel animation). No reveals, no cursor, no
 *    parallax, no transitions, no loader.
 *  - Pointer effects (custom cursor, magnetic buttons, card spotlight, mouse parallax,
 *    wheel smoothing) start only when (hover: hover) and (pointer: fine) match, and a
 *    touch pointerdown switches the cursor off again on hybrid devices.
 *  - One passive scroll listener drives every scroll-linked effect through
 *    requestAnimationFrame; only transform/opacity are animated.
 *  - Events: listens to "servora:ready" (data processed) and "servora:content"
 *    (new dynamic markup rendered) dispatched by script.js.
 */
(function () {
  "use strict";

  var root = document.documentElement;
  var doc = document;

  function mq(q) {
    try { return window.matchMedia(q).matches; } catch (e) { return false; }
  }
  var REDUCE = mq("(prefers-reduced-motion: reduce)");
  var FINE = mq("(hover: hover) and (pointer: fine)");
  var raf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : function (f) { return setTimeout(f, 16); };

  function $(s, r) { return (r || doc).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  var started = false;

  /* ---------------------------------------------------------------- *
   * One scroll/resize scheduler
   * ---------------------------------------------------------------- */
  var scrollTasks = [];
  var scrollPending = false;
  function runScrollTasks() {
    scrollPending = false;
    for (var i = 0; i < scrollTasks.length; i++) scrollTasks[i]();
  }
  function requestScrollFrame() {
    if (!scrollPending) { scrollPending = true; raf(runScrollTasks); }
  }
  window.addEventListener("scroll", requestScrollFrame, { passive: true });
  window.addEventListener("resize", requestScrollFrame, { passive: true });

  /* ---------------------------------------------------------------- *
   * 15. Scroll progress  +  4. header scroll state
   * ---------------------------------------------------------------- */
  function initScrollUI() {
    var header = $(".site-header");
    var bar = doc.createElement("div");
    bar.className = "scroll-progress";
    bar.setAttribute("aria-hidden", "true");
    bar.innerHTML = "<i></i>";
    doc.body.appendChild(bar);
    function update() {
      var y = window.pageYOffset || root.scrollTop || 0;
      var max = Math.max(1, root.scrollHeight - window.innerHeight);
      bar.style.setProperty("--p", clamp(y / max, 0, 1).toFixed(4));
      if (header) header.classList.toggle("is-scrolled", y > 24);
    }
    scrollTasks.push(update);
    update();
  }

  /* ---------------------------------------------------------------- *
   * 4. Sliding active-link indicator (desktop navigation)
   * ---------------------------------------------------------------- */
  function initNavIndicator() {
    var nav = $(".site-header nav");
    var list = $("#site-nav");
    if (!nav || !list) return;
    var ind = doc.createElement("span");
    ind.className = "nav-indicator";
    ind.setAttribute("aria-hidden", "true");
    nav.appendChild(ind);
    var links = $all("li:not(.nav-cta) > a", list);
    var current = $('li:not(.nav-cta) > a[aria-current="page"]', list);

    function place(a, instant) {
      if (list.offsetParent === null || !a || window.innerWidth <= 760) {
        ind.style.opacity = "0";
        return;
      }
      if (instant) ind.style.transition = "none";
      ind.style.width = Math.max(8, a.offsetWidth - 32) + "px";
      ind.style.transform = "translateX(" + (a.offsetLeft + 16) + "px)";
      ind.style.opacity = "";
      if (instant) { void ind.offsetWidth; ind.style.transition = ""; }
    }
    function settle(instant) { place(current, instant); }

    list.addEventListener("mouseover", function (e) {
      var a = e.target.closest && e.target.closest("li:not(.nav-cta) > a");
      if (a) place(a);
    });
    list.addEventListener("focusin", function (e) {
      var a = e.target.closest && e.target.closest("li:not(.nav-cta) > a");
      if (a) place(a);
    });
    list.addEventListener("mouseleave", function () { settle(); });
    list.addEventListener("focusout", function () { settle(); });
    window.addEventListener("resize", function () { settle(true); }, { passive: true });
    settle(true);
    nav.classList.add("nav-ready");
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(function () { settle(true); });
    links.length; // (kept for readability: links are discovered by delegation above)
  }

  /* ---------------------------------------------------------------- *
   * 1 + 10. Reveal engine (fade / slide-up / stagger / split text) and counters
   * ---------------------------------------------------------------- */
  var io = null;
  var countIO = null;
  var parIO = null;
  var shapeIO = null;
  var parItems = [];

  function split(el) {
    el.setAttribute("data-split-done", "1");
    var n = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (ch) {
        if (ch.nodeType === 3) {
          var frag = doc.createDocumentFragment();
          ch.nodeValue.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(doc.createTextNode(part)); return; }
            var w = doc.createElement("span");
            w.className = "w";
            var wi = doc.createElement("span");
            wi.className = "wi";
            wi.style.setProperty("--i", Math.min(n++, 16));
            wi.textContent = part;
            w.appendChild(wi);
            frag.appendChild(w);
          });
          node.replaceChild(frag, ch);
        } else if (ch.nodeType === 1 && !/^(br|svg|img)$/i.test(ch.tagName)) {
          walk(ch);
        }
      });
    })(el);
  }

  function watch(el) {
    if (el.getAttribute("data-watched")) return;
    el.setAttribute("data-watched", "1");
    var delay = el.getAttribute("data-delay");
    if (delay) el.style.setProperty("--d", delay);
    if (io) io.observe(el); else el.classList.add("is-visible");
  }

  function countUp(el, target) {
    var dur = 1300, t0 = null;
    function ease(t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }
    function tick(ts) {
      if (t0 === null) t0 = ts;
      var p = clamp((ts - t0) / dur, 0, 1);
      el.textContent = String(Math.round(target * ease(p)));
      if (p < 1) raf(tick); else el.textContent = String(target);
    }
    raf(tick);
  }
  function watchCount(el) {
    if (el.getAttribute("data-count-watched")) return;
    var target = parseFloat(el.getAttribute("data-count"));
    if (isNaN(target)) return;
    el.setAttribute("data-count-watched", "1");
    el.textContent = "0";
    if (countIO) countIO.observe(el); else el.textContent = String(target);
  }

  function addParallax(el) {
    if (el.getAttribute("data-par-added")) return;
    el.setAttribute("data-par-added", "1");
    var item = { el: el, s: parseFloat(el.getAttribute("data-parallax")) || 0.1, vis: false };
    el._par = item;
    parItems.push(item);
    if (parIO) parIO.observe(el);
  }
  function parallaxFrame() {
    var vh = window.innerHeight;
    for (var i = 0; i < parItems.length; i++) {
      var p = parItems[i];
      if (!p.vis) continue;
      // measure the (untransformed) parent so our own translate never feeds back
      var base = p.el.parentElement || p.el;
      var r = base.getBoundingClientRect();
      var c = r.top + r.height / 2 - vh / 2;
      p.el.style.setProperty("--py", clamp(-c * p.s, -140, 140).toFixed(1) + "px");
    }
  }

  function prepare(scope) {
    scope = scope || doc;
    $all("[data-split]:not([data-split-done])", scope).forEach(split);
    $all("[data-stagger]", scope).forEach(function (c) {
      var kids = c.children;
      for (var i = 0; i < kids.length; i++) kids[i].style.setProperty("--i", Math.min(i, 10));
    });
    $all(".reveal,[data-reveal],[data-stagger],[data-split]", scope).forEach(watch);
    $all("[data-count]", scope).forEach(watchCount);
    $all("[data-parallax]", scope).forEach(addParallax);
    $all(".bg-shapes", scope).forEach(function (b) {
      if (b.getAttribute("data-shape-watched")) return;
      b.setAttribute("data-shape-watched", "1");
      if (shapeIO) shapeIO.observe(b);
    });
    requestScrollFrame();
  }

  function startReveal() {
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            en.target.classList.add("is-visible");
            io.unobserve(en.target);
          }
        });
      }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
      countIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            countIO.unobserve(en.target);
            countUp(en.target, parseFloat(en.target.getAttribute("data-count")));
          }
        });
      }, { threshold: 0.6 });
      parIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.target._par) en.target._par.vis = en.isIntersecting; });
        requestScrollFrame();
      }, { rootMargin: "20% 0px 20% 0px" });
      shapeIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { en.target.classList.toggle("is-off", !en.isIntersecting); });
      });
    }
    scrollTasks.push(parallaxFrame);
    started = true;
    prepare(doc);
    doc.addEventListener("servora:content", function () { prepare(doc); });
  }

  /* ---------------------------------------------------------------- *
   * 8. Mouse parallax for the hero artwork (fine pointers only)
   * ---------------------------------------------------------------- */
  function initHeroPointer() {
    var art = $(".hero-art");
    if (!art || !FINE) return;
    var hero = art.closest(".hero") || art;
    var items = $all("[data-depth]", art).map(function (el) {
      return { el: el, d: parseFloat(el.getAttribute("data-depth")) || 10 };
    });
    var tx = 0, ty = 0, cx = 0, cy = 0, run = false;
    function loop() {
      cx += (tx - cx) * 0.08;
      cy += (ty - cy) * 0.08;
      items.forEach(function (it) {
        it.el.style.setProperty("--dx", (cx * it.d).toFixed(2) + "px");
        it.el.style.setProperty("--dy", (cy * it.d).toFixed(2) + "px");
      });
      if (Math.abs(tx - cx) > 0.002 || Math.abs(ty - cy) > 0.002) raf(loop); else run = false;
    }
    function kick() { if (!run) { run = true; raf(loop); } }
    hero.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch") return;
      var r = hero.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      kick();
    }, { passive: true });
    hero.addEventListener("pointerleave", function () { tx = 0; ty = 0; kick(); });
  }

  /* ---------------------------------------------------------------- *
   * 5. Magnetic primary buttons
   * ---------------------------------------------------------------- */
  function initMagnetic() {
    if (!FINE) return;
    var mx = 0, my = 0, pending = false;
    function apply() {
      pending = false;
      $all(".btn-primary, .nav-cta a").forEach(function (el) {
        var r = el.getBoundingClientRect();
        var near = mx > r.left - 46 && mx < r.right + 46 && my > r.top - 46 && my < r.bottom + 46;
        if (near) {
          var dx = mx - (r.left + r.width / 2);
          var dy = my - (r.top + r.height / 2);
          el.style.setProperty("--mx", clamp(dx * 0.28, -12, 12).toFixed(1) + "px");
          el.style.setProperty("--my", clamp(dy * 0.34, -9, 9).toFixed(1) + "px");
          el._mag = true;
        } else if (el._mag) {
          el._mag = false;
          el.style.setProperty("--mx", "0px");
          el.style.setProperty("--my", "0px");
        }
      });
    }
    doc.addEventListener("mousemove", function (e) {
      mx = e.clientX; my = e.clientY;
      if (!pending) { pending = true; raf(apply); }
    }, { passive: true });
  }

  /* ---------------------------------------------------------------- *
   * 2. Custom cursor (+ 7. card spotlight)
   * ---------------------------------------------------------------- */
  function initCursor() {
    if (!FINE) return;
    var c = doc.createElement("div");
    c.className = "cursor";
    c.setAttribute("aria-hidden", "true");
    c.innerHTML = '<div class="cursor-ring"><span></span></div><div class="cursor-dot"><span></span></div>';
    doc.body.appendChild(c);
    var ring = c.firstChild, dot = c.lastChild;
    var x = -100, y = -100, rx = x, ry = y, running = false, shown = false, off = false;
    root.classList.add("has-cursor");

    function loop() {
      rx += (x - rx) * 0.2;
      ry += (y - ry) * 0.2;
      ring.style.transform = "translate3d(" + rx.toFixed(1) + "px," + ry.toFixed(1) + "px,0)";
      if (Math.abs(x - rx) > 0.1 || Math.abs(y - ry) > 0.1) raf(loop); else running = false;
    }
    function state(t) {
      var link = t && t.closest && t.closest("a, button, summary, label, select, input[type=checkbox], input[type=range], [role=button], .card");
      var text = t && t.closest && t.closest("input[type=text], input[type=email], input[type=search], textarea");
      c.classList.toggle("is-link", !!link && !text);
      c.classList.toggle("is-text", !!text);
    }
    doc.addEventListener("mousemove", function (e) {
      if (off) return;
      x = e.clientX; y = e.clientY;
      if (!shown) { shown = true; rx = x; ry = y; c.classList.add("is-active"); }
      dot.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      state(e.target);
      if (!running) { running = true; raf(loop); }
      var card = e.target.closest && e.target.closest(".card");
      if (card) {
        var r = card.getBoundingClientRect();
        card.style.setProperty("--px", (e.clientX - r.left).toFixed(0) + "px");
        card.style.setProperty("--py", (e.clientY - r.top).toFixed(0) + "px");
      }
    }, { passive: true });
    doc.addEventListener("mousedown", function () { c.classList.add("is-down"); });
    doc.addEventListener("mouseup", function () { c.classList.remove("is-down"); });
    doc.addEventListener("mouseout", function (e) { if (!e.relatedTarget) c.classList.remove("is-active"); });
    doc.addEventListener("mouseover", function () { if (shown && !off) c.classList.add("is-active"); });
    // hybrid devices: a touch means "stop pretending to be a mouse"
    doc.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch") {
        off = true;
        root.classList.remove("has-cursor");
        c.classList.remove("is-active");
      }
    }, { passive: true });
  }

  /* ---------------------------------------------------------------- *
   * 9. Smooth wheel scrolling (mouse wheels only; never trackpads, keyboard,
   *    scrollbars, nested scrollers, form controls or zoom gestures)
   * ---------------------------------------------------------------- */
  function initSmoothWheel() {
    if (!FINE) return;
    var target = 0, cur = 0, running = false;
    function maxY() { return Math.max(0, root.scrollHeight - window.innerHeight); }
    function scrollable(el) {
      while (el && el !== doc.body && el !== root) {
        if (el.nodeType === 1) {
          var tag = el.tagName;
          if (tag === "TEXTAREA" || tag === "SELECT") return true;
          var cs = window.getComputedStyle(el);
          if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1) return true;
        }
        el = el.parentNode;
      }
      return false;
    }
    function step() {
      cur += (target - cur) * 0.13;
      if (Math.abs(target - cur) < 0.6) {
        cur = target;
        running = false;
        window.scrollTo({ top: cur, behavior: "instant" });
        root.style.scrollBehavior = "";
        return;
      }
      window.scrollTo({ top: cur, behavior: "instant" });
      raf(step);
    }
    window.addEventListener("wheel", function (e) {
      if (e.ctrlKey || e.defaultPrevented || root.classList.contains("nav-open")) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      // trackpads and precision wheels send small/fractional deltas: leave them native
      if (e.deltaMode === 0 && (Math.abs(e.deltaY) < 40 || e.deltaY % 1 !== 0)) return;
      if (scrollable(e.target)) return;
      e.preventDefault();
      if (!running) {
        cur = window.pageYOffset;
        target = cur;
        root.style.scrollBehavior = "auto";
      }
      var dy = e.deltaMode === 1 ? e.deltaY * 34 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
      target = clamp(target + dy, 0, maxY());
      if (!running) { running = true; raf(step); }
    }, { passive: false });
    window.addEventListener("scroll", function () {
      if (!running) { cur = target = window.pageYOffset; }
    }, { passive: true });
  }

  /* ---------------------------------------------------------------- *
   * 3. Page transitions (shared curtain)  +  6. loader
   * ---------------------------------------------------------------- */
  function sameDestination(url) {
    return url.pathname === location.pathname && url.search === location.search;
  }
  function leaveTo(href) {
    if (root.classList.contains("is-leaving")) return;
    root.classList.add("is-leaving");
    root.classList.remove("nav-open");
    try { sessionStorage.setItem("servora-leaving", "1"); } catch (e) { /* storage blocked: next page simply loads without the curtain */ }
    setTimeout(function () { window.location.href = href; }, 440);
    // if navigation is cancelled or blocked, never leave the curtain up
    setTimeout(function () { root.classList.remove("is-leaving"); }, 3000);
  }
  function initTransitions() {
    doc.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest("a[href]");
      if (!a) return;
      if ((a.target && a.target !== "_self") || a.hasAttribute("download") || a.hasAttribute("data-no-transition")) return;
      var href = a.getAttribute("href");
      if (!href || href.charAt(0) === "#") return;
      var url;
      try { url = new URL(a.href, location.href); } catch (err) { return; }
      if (url.protocol !== location.protocol || url.host !== location.host) return;
      if (sameDestination(url)) return;
      e.preventDefault();
      leaveTo(url.href);
    });
    doc.addEventListener("submit", function (e) {
      var f = e.target;
      if (e.defaultPrevented || !f.matches || !f.matches("form[data-transition]")) return;
      var url = new URL(f.getAttribute("action") || location.href, location.href);
      new FormData(f).forEach(function (v, k) { if (String(v).trim() !== "") url.searchParams.set(k, v); });
      e.preventDefault();
      leaveTo(url.href);
    });
    // coming back via the browser's back/forward cache must never show a stuck curtain
    window.addEventListener("pageshow", function (e) {
      if (e.persisted) root.classList.remove("is-leaving");
    });
  }

  function intro(begin) {
    var covered = root.classList.contains("is-intro") || root.classList.contains("is-entering");
    var first = root.classList.contains("is-intro");
    if (first) { try { sessionStorage.setItem("servora-seen", "1"); } catch (e) { /* ignore */ } }
    if (!covered) { begin(); return; }

    var dataReady = root.getAttribute("data-ready") === "true";
    var fontsReady = false;
    var done = false;
    function go() {
      if (done) return;
      done = true;
      root.classList.add("is-revealed");
      setTimeout(begin, first ? 380 : 260);
      setTimeout(function () { root.classList.remove("is-intro", "is-entering", "is-revealed"); }, 1100);
    }
    function check() { if (dataReady && fontsReady) go(); }
    doc.addEventListener("servora:ready", function () { dataReady = true; check(); });
    // Wait only for what the page genuinely needs: its data and (at most 1 s) its web fonts.
    if (doc.fonts && doc.fonts.ready) {
      var cap = new Promise(function (r) { setTimeout(r, 1000); });
      Promise.race([doc.fonts.ready, cap]).then(function () { fontsReady = true; check(); });
    } else { fontsReady = true; }
    setTimeout(go, 2200); // hard failsafe
    check();
  }

  /* ---------------------------------------------------------------- *
   * Boot
   * ---------------------------------------------------------------- */
  function boot() {
    initScrollUI();
    initNavIndicator();
    if (REDUCE) { root.classList.add("is-ready"); return; }
    window.__servoraFx = true;
    initTransitions();
    initCursor();
    initMagnetic();
    initSmoothWheel();
    initHeroPointer();
    intro(function () {
      root.classList.add("is-ready");
      startReveal();
    });
  }

  window.ServoraFX = { refresh: function () { if (started) prepare(doc); } };

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot); else boot();
})();
