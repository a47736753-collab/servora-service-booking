/* Servora - behaviour for all pages.
 *
 * Task 3 data flow: supplied CSV → generated JSON → local Node mock REST API
 * → fetch() via js/api.js → validate records → render. Booking is an async POST
 * with an API receipt; no real reservations and no name/email transmission.
 * The dataset and API test modes are always labeled on screen.
 */
(function () {
  "use strict";

  /* ------------------------------------------------------------------ *
   * Constants & presentation copy (fictional, display-only - see README)
   * ------------------------------------------------------------------ */
  var TYPE_COPY = {
    "Sample A": { tag: "Everyday essentials", text: "Straightforward services for the things on your list that keep slipping." },
    "Sample B": { tag: "Flexible picks", text: "A wide spread of lengths and prices so you can fit a service around your day." },
    "Sample C": { tag: "The full range", text: "Our largest group, from quick sessions to long, thorough appointments." }
  };
  var DEFAULT_COPY = { tag: "Service", text: "A practice service from the supplied dataset." };
  var ID_PATTERN = /^SERVICE-\d{4}$/;
  var SLOT_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
  var MAX_DURATION = 480; // documented constraint: 1..480 minutes
  var DURATION_BUCKETS = [
    { key: "quick", label: "Quick (under 30 min)", test: function (d) { return d < 30; } },
    { key: "standard", label: "Standard (30\u201360 min)", test: function (d) { return d >= 30 && d <= 60; } },
    { key: "extended", label: "Extended (over 60 min)", test: function (d) { return d > 60; } }
  ];

  /* ------------------------------------------------------------------ *
   * Small helpers
   * ------------------------------------------------------------------ */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function copyFor(name) { return TYPE_COPY[name] || DEFAULT_COPY; }
  function fmtDuration(min) {
    if (min < 60) return min + " min";
    var h = Math.floor(min / 60), m = min % 60;
    return h + " h" + (m ? " " + m + " min" : "");
  }
  function avg(list) {
    return list.reduce(function (s, n) { return s + n; }, 0) / (list.length || 1);
  }
  function params() { return new URLSearchParams(window.location.search); }
  var TYPE_IMG = { "Sample A": "images/type-a.svg", "Sample B": "images/type-b.svg", "Sample C": "images/type-c.svg" };
  // tells effects.js that new markup exists (reveals, split text, counters)
  function announce() {
    try { document.dispatchEvent(new CustomEvent("servora:content")); } catch (e) { /* old browser: effects simply stay off */ }
  }
  function liCard(s, i) {
    return '<li style="--i:' + Math.min(i, 12) + '">' + cardHTML(s) + "</li>";
  }
  function ringSVG(min) {
    var p = Math.min(1, min / 90).toFixed(2);
    return '<svg class="ring" viewBox="0 0 30 30" aria-hidden="true" focusable="false"><circle class="bg" cx="15" cy="15" r="12"/>' +
      '<circle class="fg" cx="15" cy="15" r="12" style="--p:' + p + '"/></svg>';
  }
  function clockSVG(slot) {
    var m = /^(\d\d):(\d\d)$/.exec(slot) || [0, "12", "00"];
    var h = (parseInt(m[1], 10) % 12), mi = parseInt(m[2], 10);
    var ticks = "";
    for (var i = 0; i < 12; i++) {
      var a = i * Math.PI / 6, major = i % 3 === 0, r1 = major ? 36 : 40, r2 = 44;
      ticks += '<line class="tick" x1="' + (50 + r1 * Math.sin(a)).toFixed(1) + '" y1="' + (50 - r1 * Math.cos(a)).toFixed(1) +
        '" x2="' + (50 + r2 * Math.sin(a)).toFixed(1) + '" y2="' + (50 - r2 * Math.cos(a)).toFixed(1) + '"/>';
    }
    return '<svg class="clock" viewBox="0 0 100 100" role="img" aria-label="Clock face showing ' + esc(slot) + '"><circle class="face" cx="50" cy="50" r="47"/>' + ticks +
      '<line class="hand m" x1="50" y1="50" x2="50" y2="17" style="--rot:' + (mi * 6) + 'deg"/>' +
      '<line class="hand h" x1="50" y1="50" x2="50" y2="29" style="--rot:' + (h * 30 + mi * 0.5) + 'deg"/><circle class="cap" cx="50" cy="50" r="4.5"/></svg>';
  }

  /* ------------------------------------------------------------------ *
   * Validation
   * ------------------------------------------------------------------ */
  function validateRecord(r) {
    var issues = [];
    if (!r || typeof r !== "object") return ["Record is not an object"];
    if (typeof r.service_id !== "string" || !ID_PATTERN.test(r.service_id)) {
      issues.push("service_id must look like SERVICE-0001 (got " + JSON.stringify(r.service_id) + ")");
    }
    if (typeof r.name !== "string" || r.name.trim() === "") issues.push("name is missing");
    if (typeof r.duration_min !== "number" || !isFinite(r.duration_min) || r.duration_min <= 0 ||
        r.duration_min > MAX_DURATION || Math.floor(r.duration_min) !== r.duration_min) {
      issues.push("duration_min must be a whole number from 1 to " + MAX_DURATION + " (got " + JSON.stringify(r.duration_min) + ")");
    }
    if (typeof r.price !== "number" || !isFinite(r.price) || r.price < 0) {
      issues.push("price must be a number of 0 or more (got " + JSON.stringify(r.price) + ")");
    }
    if (typeof r.available_slot !== "string" || !SLOT_PATTERN.test(r.available_slot)) {
      issues.push("available_slot must be a 24-hour time such as 09:00 (got " + JSON.stringify(r.available_slot) + ")");
    }
    return issues;
  }

  /* Returns { status, valid[], invalid[{record, issues}], testDataset } */
  function processData(raw) {
    var out = { status: "ok", valid: [], invalid: [] };
    if (!Array.isArray(raw)) { out.status = "missing"; return out; }
    if (raw.length === 0) { out.status = "empty"; return out; }
    var seen = {};
    raw.forEach(function (rec, i) {
      var issues = validateRecord(rec);
      if (!issues.length) {
        if (seen[rec.service_id]) issues.push("Duplicate service_id " + rec.service_id);
        else seen[rec.service_id] = true;
      }
      if (issues.length) out.invalid.push({ index: i + 1, record: rec, issues: issues });
      else out.valid.push(rec);
    });
    if (!out.valid.length) out.status = "all-invalid";
    return out;
  }

  var apiClient;
  function getAPI() {
    if (!apiClient) apiClient = window.ServoraAPI.createClient();
    return apiClient;
  }
  function loadingMarkup(label, nested) {
    return '<div class="api-loading"' + (nested ? "" : ' role="status"') + '><span class="api-spinner" aria-hidden="true"></span><span>' + esc(label) + '</span></div>';
  }
  function setLoading(page, phase) {
    var target = { home: "#home-status", services: "#data-status", details: "#detail", booking: "#booking-data-status", contact: "#contact-data-status" }[page];
    var host = target && $(target);
    var main = $("#main");
    if (main) main.setAttribute("data-api-state", phase);
    if (host) host.innerHTML = phase === "loading" ? loadingMarkup(page === "details" ? "Loading service details from the mock API…" : "Loading services from the mock API…") : "";
    if (page === "services") $("#catalog").hidden = phase !== "success";
  }
  async function loadData(page) {
    var p = params(), ds = p.get("dataset") || "", simulation = p.get("api") || "";
    if (page === "about") return { raw: [], dataset: "" };
    var settings = { dataset: ds, simulate: simulation };
    try {
      var records = await window.ServoraAPI.withState(async function () {
        if (location.protocol === "file:") throw new window.ServoraAPI.ApiError("Start the local mock API with npm start and open http://127.0.0.1:8000/.", 0, "NETWORK_ERROR");
        var values = await getAPI().listServices(settings);
        // Details retain comparison data from the list and request the specific service.
        var id = p.get("id");
        if (page === "details" && id && values.some(function(s) { return s && s.service_id === id; })) {
          var detail = await getAPI().getService(id, settings);
          values = values.map(function(s) { return s && s.service_id === id ? detail : s; });
        }
        return values;
      }, function(phase) { setLoading(page, phase); });
      return { raw: records, dataset: ds };
    } catch (error) {
      setLoading(page, "error");
      return { raw: undefined, dataset: ds, apiError: error };
    }
  }

  /* ------------------------------------------------------------------ *
   * Shared notices
   * ------------------------------------------------------------------ */
  function statusNotice(state) {
    if (state.status === "missing") {
      return '<div class="notice notice-error" role="alert"><h2>Service data could not be loaded</h2>' +
        "<p>" + esc(state.apiError && state.apiError.message || "The service list is unavailable right now.") + '</p><button type="button" class="btn btn-ghost btn-sm" data-api-retry>Retry</button></div>';
    }
    if (state.status === "empty") {
      return '<div class="empty-state" role="status"><div class="glyph" aria-hidden="true">' + iconCalendar() + "</div>" +
        "<h2>No services are available yet</h2><p>The service list is empty at the moment. Please check back soon.</p></div>";
    }
    if (state.status === "all-invalid") {
      return '<div class="notice notice-error" role="alert"><h2>No usable services</h2><p>Every record in the supplied data failed validation, so nothing can be shown.</p>' +
        invalidDetails(state) + "</div>";
    }
    return "";
  }
  function invalidDetails(state) {
    if (!state.invalid.length) return "";
    var items = state.invalid.map(function (x) {
      var id = x.record && x.record.service_id ? x.record.service_id : "record " + x.index;
      return "<li><strong>" + esc(id) + "</strong>: " + x.issues.map(esc).join("; ") + "</li>";
    }).join("");
    return "<details><summary>Show " + state.invalid.length + " skipped record" + (state.invalid.length === 1 ? "" : "s") + "</summary><ul>" + items + "</ul></details>";
  }
  function invalidNotice(state) {
    if (!state.invalid.length || state.status === "all-invalid") return "";
    var n = state.invalid.length;
    return '<div class="notice notice-warn" role="status"><h2>' + n + " record" + (n === 1 ? " was" : "s were") + " skipped</h2>" +
      "<p>" + (n === 1 ? "It does" : "They do") + " not meet the data rules, so " + (n === 1 ? "it is" : "they are") + " not listed below.</p>" +
      invalidDetails(state) + "</div>";
  }
  function testBanner(dataset) {
    var p = params(), simulation = p.get("api"), booking = p.get("booking");
    if (!dataset && !simulation && !booking) return;
    var labels = [];
    if (dataset) labels.push("dataset=" + dataset);
    if (simulation) labels.push("services=" + simulation);
    if (booking) labels.push("booking=" + booking);
    var reset = new URL(location.href);
    ["dataset","api","booking"].forEach(function(key) { reset.searchParams.delete(key); });
    var el = document.createElement("div");
    el.className = "notice notice-warn";
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", "Mock API test notice");
    el.style.margin = "0";
    el.style.borderRadius = "0";
    el.innerHTML = '<div class="wrap"><strong>Mock API test mode:</strong> ' + esc(labels.join(" · ")) +
      ' (synthetic test scenario). <a href="' + esc(reset.href) + '">Use normal API</a></div>';
    var header = $(".site-header");
    if (header) header.parentNode.insertBefore(el, header.nextSibling);
  }

  /* ------------------------------------------------------------------ *
   * Icons (inline, decorative)
   * ------------------------------------------------------------------ */
  function iconCalendar() {
    return '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#14243A" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>';
  }
  function iconSearch() {
    return '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#14243A" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
  }

  /* ------------------------------------------------------------------ *
   * Service card (shared by home, services, details)
   * ------------------------------------------------------------------ */
  function cardHTML(s, headingTag) {
    var h = headingTag || "h3";
    return '<article class="card" data-type="' + esc(s.name) + '">' +
      '<div class="card-top"><div><span class="card-id">' + esc(s.service_id) + "</span><" + h + ">" + esc(s.name) + "</" + h + ">" + "</div>" +
      '<span class="chip chip-slot"><span class="visually-hidden">Available slot </span>' + esc(s.available_slot) + "</span></div>" +
      '<dl class="card-facts"><div><dt>Duration</dt><dd class="dur">' + ringSVG(s.duration_min) + s.duration_min + ' min</dd></div>' +
      '<div><dt>Price</dt><dd class="price">' + s.price + "</dd></div></dl>" +
      '<a class="card-link" href="service-details.html?id=' + encodeURIComponent(s.service_id) + '">View details' +
      '<span class="visually-hidden"> for ' + esc(s.name) + ", " + esc(s.service_id) + '</span> <span class="arrow" aria-hidden="true">\u2192</span></a>' +
      '<a class="card-book" href="booking.html?id=' + encodeURIComponent(s.service_id) + '">Book now<span class="visually-hidden"> for ' + esc(s.name) + ', ' + esc(s.service_id) + '</span></a></article>';
  }

  /* ------------------------------------------------------------------ *
   * Chrome: nav toggle, current page, reveal on scroll
   * ------------------------------------------------------------------ */
  function initChrome() {
    var toggle = $(".nav-toggle"), list = $("#site-nav");
    if (toggle && list) {
      $all("li", list).forEach(function (li, i) { li.style.setProperty("--i", i); });
      var root = document.documentElement;
      var setOpen = function (open, restoreFocus) {
        list.classList.toggle("is-open", open);
        root.classList.toggle("nav-open", open);
        toggle.setAttribute("aria-expanded", String(open));
        if (!open && restoreFocus) toggle.focus();
      };
      toggle.addEventListener("click", function () { setOpen(!list.classList.contains("is-open")); });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && list.classList.contains("is-open")) setOpen(false, true);
      });
      list.addEventListener("click", function (e) { if (e.target.closest("a")) setOpen(false); });
      window.addEventListener("resize", function () {
        if (window.innerWidth > 760 && list.classList.contains("is-open")) setOpen(false);
      });
    }
    var top = $(".to-top");
    if (top) top.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); });
    initFaq();
  }

  /* Accessible accordion: buttons with aria-expanded/aria-controls, arrow/Home/End keys */
  function initFaq() {
    $all(".faq").forEach(function (faq) {
      var items = $all(".faq-item", faq);
      var btns = items.map(function (it) { return $(".faq-q", it); });
      items.forEach(function (it, idx) {
        var b = btns[idx];
        var open = it.getAttribute("data-open") === "true";
        it.classList.toggle("is-open", open);
        b.setAttribute("aria-expanded", String(open));
        b.addEventListener("click", function () {
          var o = !it.classList.contains("is-open");
          it.classList.toggle("is-open", o);
          b.setAttribute("aria-expanded", String(o));
        });
        b.addEventListener("keydown", function (e) {
          var n = -1, len = btns.length;
          if (e.key === "ArrowDown") n = (idx + 1) % len;
          else if (e.key === "ArrowUp") n = (idx - 1 + len) % len;
          else if (e.key === "Home") n = 0;
          else if (e.key === "End") n = len - 1;
          if (n > -1) { e.preventDefault(); btns[n].focus(); }
        });
      });
      faq.classList.add("faq-ready");
    });
  }

  /* ------------------------------------------------------------------ *
   * HOME
   * ------------------------------------------------------------------ */
  function initHome(state) {
    var statsEl = $("#home-stats");
    var featured = $("#featured-list");
    var types = $("#type-list");
    var status = $("#home-status");

    if (state.status !== "ok" && state.status !== "all-invalid" && !state.valid.length) {
      if (status) status.innerHTML = statusNotice(state);
      if (statsEl) statsEl.closest("section").hidden = true;
      if (featured) featured.closest("section").hidden = true;
      if (types) types.closest("section").hidden = true;
      return;
    }
    var v = state.valid;
    var typeNames = unique(v.map(function (s) { return s.name; })).sort();
    var slots = unique(v.map(function (s) { return s.available_slot; })).sort();
    if (statsEl) {
      statsEl.innerHTML =
        '<div class="stat"><dt>Services</dt><dd data-count="' + v.length + '">' + v.length + "</dd></div>" +
        '<div class="stat"><dt>Service types</dt><dd data-count="' + typeNames.length + '">' + typeNames.length + "</dd></div>" +
        '<div class="stat"><dt>Daily time slots</dt><dd data-count="' + slots.length + '">' + slots.length + "</dd></div>";
    }
    if (featured) {
      var wanted = ["SERVICE-0001", "SERVICE-0002", "SERVICE-0003"];
      var picks = wanted.map(function (id) { return v.filter(function (s) { return s.service_id === id; })[0]; }).filter(Boolean);
      if (picks.length < 3) picks = v.slice(0, 3);
      featured.innerHTML = picks.map(function (s, i) { return liCard(s, i); }).join("");
    }
    if (types) {
      types.innerHTML = typeNames.map(function (t) {
        var group = v.filter(function (s) { return s.name === t; });
        var prices = group.map(function (s) { return s.price; });
        var c = copyFor(t);
        return '<li class="type-card">' + (TYPE_IMG[t] ? '<div class="type-media"><img src="' + TYPE_IMG[t] + '" alt="" width="600" height="400" loading="lazy" decoding="async"></div>' : "") + "<h3>" + esc(t) + "</h3><p><strong>" + esc(c.tag) + "</strong></p>" +
          '<p class="count">' + group.length + '</p><p>services \u00b7 prices ' + Math.min.apply(null, prices) + "\u2013" + Math.max.apply(null, prices) + "</p>" +
          '<p style="margin-top:.8rem">' + esc(c.text) + "</p>" +
          '<a class="btn btn-ghost btn-sm" href="services.html?type=' + encodeURIComponent(t) + '">Browse ' + esc(t) +
          ' <span class="arrow" aria-hidden="true">\u2192</span></a></li>';
      }).join("");
    }
    if (status && state.invalid.length) status.innerHTML = invalidNotice(state);
    announce();
  }
  function unique(arr) { return arr.filter(function (x, i) { return arr.indexOf(x) === i; }); }

  /* ------------------------------------------------------------------ *
   * SERVICES (search, filter, sort)
   * ------------------------------------------------------------------ */
  function initServices(state) {
    var root = $("#catalog");
    var statusEl = $("#data-status");
    if (!root) return;
    if (state.status === "missing" || state.status === "empty" || state.status === "all-invalid") {
      statusEl.innerHTML = statusNotice(state);
      root.hidden = true;
      return;
    }
    statusEl.innerHTML = invalidNotice(state);
    root.hidden = false;

    var all = state.valid;
    var typeNames = unique(all.map(function (s) { return s.name; })).sort();
    var slotNames = unique(all.map(function (s) { return s.available_slot; })).sort();
    var pMin = Math.min.apply(null, all.map(function (s) { return s.price; }));
    var pMax = Math.max.apply(null, all.map(function (s) { return s.price; }));

    var meta = $("#page-meta");
    if (meta) {
      meta.innerHTML = "<li>" + all.length + " services</li><li>" + typeNames.length + " types</li><li>" + slotNames.length + " daily slots</li><li>Prices " + pMin + "\u2013" + pMax + "</li>";
    }
    var q = $("#f-q"), sortSel = $("#f-sort"), range = $("#f-price"), out = $("#f-price-out");
    var chipsEl = $("#active-filters"), chipActions = [];
    var grid = $("#results"), count = $("#result-count"), empty = $("#empty");

    function checks(containerId, name, values, labeler, counter) {
      $("#" + containerId).innerHTML = values.map(function (val, i) {
        var id = name + "-" + i;
        return '<div class="check-row"><input type="checkbox" id="' + id + '" name="' + name + '" value="' + esc(val) + '">' +
          '<label for="' + id + '">' + esc(labeler(val)) + '</label><span class="n" aria-hidden="true">' + counter(val) + "</span></div>";
      }).join("");
    }
    checks("f-types", "type", typeNames, function (v) { return v; }, function (v) { return all.filter(function (s) { return s.name === v; }).length; });
    checks("f-slots", "slot", slotNames, function (v) { return v; }, function (v) { return all.filter(function (s) { return s.available_slot === v; }).length; });
    checks("f-durs", "dur", DURATION_BUCKETS.map(function (b) { return b.key; }),
      function (k) { return DURATION_BUCKETS.filter(function (b) { return b.key === k; })[0].label; },
      function (k) { var b = DURATION_BUCKETS.filter(function (x) { return x.key === k; })[0]; return all.filter(function (s) { return b.test(s.duration_min); }).length; });

    range.min = pMin; range.max = pMax; range.step = 1; range.value = pMax;
    $("#f-price-min").textContent = pMin; $("#f-price-max").textContent = pMax;

    // Restore state from URL
    var p = params();
    q.value = p.get("q") || "";
    if (p.get("sort")) sortSel.value = p.get("sort");
    if (p.get("price")) range.value = Math.min(pMax, Math.max(pMin, Number(p.get("price")) || pMax));
    [["type", "type"], ["slot", "slot"], ["dur", "dur"]].forEach(function (pair) {
      var wanted = p.getAll(pair[0]);
      $all('input[name="' + pair[1] + '"]').forEach(function (cb) { cb.checked = wanted.indexOf(cb.value) !== -1; });
    });

    function selected(name) { return $all('input[name="' + name + '"]:checked').map(function (c) { return c.value; }); }

    var sorters = {
      "id": function (a, b) { return a.service_id < b.service_id ? -1 : 1; },
      "price-asc": function (a, b) { return a.price - b.price || (a.service_id < b.service_id ? -1 : 1); },
      "price-desc": function (a, b) { return b.price - a.price || (a.service_id < b.service_id ? -1 : 1); },
      "duration-asc": function (a, b) { return a.duration_min - b.duration_min || (a.service_id < b.service_id ? -1 : 1); },
      "duration-desc": function (a, b) { return b.duration_min - a.duration_min || (a.service_id < b.service_id ? -1 : 1); },
      "slot": function (a, b) { return a.available_slot < b.available_slot ? -1 : a.available_slot > b.available_slot ? 1 : (a.service_id < b.service_id ? -1 : 1); }
    };

    function apply(announce) {
      var term = q.value.trim().toLowerCase();
      var tSel = selected("type"), sSel = selected("slot"), dSel = selected("dur");
      var maxPrice = Number(range.value);
      out.textContent = maxPrice;
      var list = all.filter(function (s) {
        if (term && (s.service_id + " " + s.name + " " + s.available_slot + " " + s.duration_min + " " + s.price).toLowerCase().indexOf(term) === -1) return false;
        if (tSel.length && tSel.indexOf(s.name) === -1) return false;
        if (sSel.length && sSel.indexOf(s.available_slot) === -1) return false;
        if (dSel.length && !DURATION_BUCKETS.some(function (b) { return dSel.indexOf(b.key) !== -1 && b.test(s.duration_min); })) return false;
        if (s.price > maxPrice) return false;
        return true;
      }).sort(sorters[sortSel.value] || sorters.id);

      grid.innerHTML = list.map(function (s, i) { return liCard(s, i); }).join("");
      renderChips(term, tSel, sSel, dSel, maxPrice);
      grid.hidden = list.length === 0;
      empty.hidden = list.length !== 0;
      count.textContent = "Showing " + list.length + " of " + all.length + " services";

      // keep the URL shareable without adding history entries
      var np = new URLSearchParams();
      if (term) np.set("q", q.value.trim());
      tSel.forEach(function (v) { np.append("type", v); });
      sSel.forEach(function (v) { np.append("slot", v); });
      dSel.forEach(function (v) { np.append("dur", v); });
      if (maxPrice < pMax) np.set("price", maxPrice);
      if (sortSel.value !== "id") np.set("sort", sortSel.value);
      var ds = params().get("dataset");
      if (ds) np.set("dataset", ds);
      var scenario = params().get("api");
      if (scenario) np.set("api", scenario);
      var qs = np.toString();
      try { history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "")); } catch (e) { /* file:// in some browsers */ }
    }

    function bucketLabel(k) { return DURATION_BUCKETS.filter(function (b) { return b.key === k; })[0].label; }
    function uncheck(name, val) {
      $all('input[name="' + name + '"]').forEach(function (cb) { if (cb.value === val) cb.checked = false; });
    }
    function renderChips(term, tSel, sSel, dSel, maxPrice) {
      chipActions = [];
      var labels = [];
      if (term) { labels.push('Search: \u201c' + q.value.trim() + '\u201d'); chipActions.push(function () { q.value = ""; }); }
      tSel.forEach(function (v) { labels.push(v); chipActions.push(function () { uncheck("type", v); }); });
      sSel.forEach(function (v) { labels.push("Slot " + v); chipActions.push(function () { uncheck("slot", v); }); });
      dSel.forEach(function (v) { labels.push(bucketLabel(v)); chipActions.push(function () { uncheck("dur", v); }); });
      if (maxPrice < pMax) { labels.push("Price up to " + maxPrice); chipActions.push(function () { range.value = pMax; }); }
      chipsEl.hidden = labels.length === 0;
      chipsEl.innerHTML = labels.map(function (l, i) {
        return '<li><button type="button" class="chip-remove" data-i="' + i + '" aria-label="Remove filter: ' + esc(l) + '">' + esc(l) +
          '<span class="x" aria-hidden="true">\u00d7</span></button></li>';
      }).join("");
    }
    chipsEl.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-i]");
      if (!b) return;
      chipActions[Number(b.getAttribute("data-i"))]();
      apply();
      var next = chipsEl.querySelector("button");
      (next || sortSel).focus();
    });

    var form = $("#filter-form");
    form.addEventListener("input", function () { apply(); });
    form.addEventListener("change", function () { apply(); });
    form.addEventListener("submit", function (e) { e.preventDefault(); apply(); });
    // The sort <select> lives outside the <form> (it is linked with form="filter-form"),
    // so its events do not bubble to the form and need their own listener.
    sortSel.addEventListener("change", function () { apply(); });
    function reset() {
      q.value = ""; sortSel.value = "id"; range.value = pMax;
      $all('#filter-form input[type="checkbox"]').forEach(function (c) { c.checked = false; });
      apply();
      q.focus();
    }
    $("#reset-filters").addEventListener("click", reset);
    $("#empty-reset").addEventListener("click", reset);

    // mobile filter panel
    var panel = $("#filters"), tgl = $("#filter-toggle");
    tgl.addEventListener("click", function () {
      var open = panel.classList.toggle("is-open");
      tgl.setAttribute("aria-expanded", String(open));
    });

    apply();
    announce();
  }

  /* ------------------------------------------------------------------ *
   * SERVICE DETAILS
   * ------------------------------------------------------------------ */
  function initDetails(state) {
    var host = $("#detail");
    if (!host) return;
    var id = params().get("id");
    function stop(title, body, retry) {
      host.innerHTML = '<div class="empty-state" role="status"><div class="glyph" aria-hidden="true">' + iconSearch() + "</div><h1>" + esc(title) +
        "</h1><p>" + body + '</p>' + (retry ? '<button class="btn btn-ghost btn-sm" type="button" data-api-retry>Retry</button> ' : "") + '<a class="btn btn-primary" href="services.html">Browse all services <span class="arrow" aria-hidden="true">\u2192</span></a></div>';
      document.title = title + " \u2013 Servora";
    }
    if (state.status === "missing" || state.status === "empty") {
      stop(state.status === "missing" ? "Service data could not be loaded" : "No services are available yet", state.status === "missing" ? esc(state.apiError && state.apiError.message || "Please try again later.") : "Please try again later.", state.status === "missing");
      return;
    }
    if (!id) { stop("No service selected", "Choose a service from the list to see its details."); return; }
    var s = state.valid.filter(function (x) { return x.service_id === id; })[0];
    if (!s) {
      var bad = state.invalid.filter(function (x) { return x.record && x.record.service_id === id; })[0];
      if (bad) stop("This service can\u2019t be shown", "Its record failed data validation: " + esc(bad.issues.join("; ")) + ".");
      else stop("Service not found", "We couldn\u2019t find a service with the reference \u201c" + esc(id) + "\u201d.");
      return;
    }
    var group = state.valid.filter(function (x) { return x.name === s.name; });
    var avgPrice = avg(group.map(function (x) { return x.price; }));
    var avgDur = avg(group.map(function (x) { return x.duration_min; }));
    var related = group.filter(function (x) { return x.service_id !== s.service_id; }).slice(0, 3);
    var c = copyFor(s.name);
    function diff(value, mean, unit) {
      var d = Math.round(value - mean);
      if (d === 0) return "About the same as the " + esc(s.name) + " average";
      return Math.abs(d) + unit + (d > 0 ? " above" : " below") + " the " + esc(s.name) + " average (" + Math.round(mean) + unit + ")";
    }
    document.title = s.name + " \u00b7 " + s.service_id + " \u2013 Servora";
    host.innerHTML =
      '<div class="page-head"><nav class="breadcrumb" aria-label="Breadcrumb"><ol><li><a href="index.html">Home</a></li><li><a href="services.html">Services</a></li><li aria-current="page">' + esc(s.service_id) + "</li></ol>" +
      '<span class="eyebrow">' + esc(c.tag) + '</span><h1 data-split>' + esc(s.name) + '</h1><p class="lede">' + esc(c.text) + " <span style=\"white-space:nowrap\">Reference " + esc(s.service_id) + ".</span></p></div>" +
      '<div class="detail-grid"><div><h2 class="visually-hidden">Service facts</h2><dl class="facts">' +
      '<div class="fact"><dt>Duration</dt><dd>' + s.duration_min + ' min<small>' + (s.duration_min >= 60 ? fmtDuration(s.duration_min) + " \u00b7 " : "") + diff(s.duration_min, avgDur, " min") + "</small></dd></div>" +
      '<div class="fact"><dt>Price</dt><dd>' + s.price + "<small>" + diff(s.price, avgPrice, "") + ". Currency is not specified in the supplied data.</small></dd></div>" +
      '<div class="fact"><dt>Available slot</dt><dd>' + esc(s.available_slot) + "<small>One slot is listed for this service.</small></dd></div>" +
      '<div class="fact"><dt>Service type</dt><dd>' + esc(s.name) + "<small>" + group.length + " services of this type</small></dd></div></dl>" +
      '<h2>What to expect</h2><p>This is a practice listing built from the supplied dataset. It shows the duration, price and next available slot exactly as provided; you can try a simulated booking without reserving anything.</p></div>' +
      '<aside class="panel" aria-labelledby="panel-title">' + clockSVG(s.available_slot) + '<h2 id="panel-title">Next available time</h2><p class="slot-big">' + esc(s.available_slot) + "</p>" +
      "<p>" + fmtDuration(s.duration_min) + " \u00b7 price " + s.price + '</p><a class="btn btn-primary" href="booking.html?id=' + encodeURIComponent(s.service_id) + '">Book this service <span class="arrow" aria-hidden="true">\u2192</span></a><a class="btn btn-ghost" href="contact.html?service=' + encodeURIComponent(s.service_id) + '">Ask about this service <span class="arrow" aria-hidden="true">\u2192</span></a>' +
      "<small>Demonstration only: nothing is reserved or charged.</small></aside></div>" +
      (related.length ? '<section class="related" aria-labelledby="related-title"><h2 id="related-title">More ' + esc(s.name) + '</h2><ul class="card-grid">' +
        related.map(function (x, i) { return liCard(x, i); }).join("") + "</ul></section>" : "");
    var h1 = $("h1", host); if (h1) { h1.setAttribute("tabindex", "-1"); }
    announce();
    var clock = $(".clock", host);
    if (clock) (window.requestAnimationFrame || setTimeout)(function () { setTimeout(function () { clock.classList.add("is-set"); }, 350); });
  }

  /* ------------------------------------------------------------------ *
   * CONTACT (demonstration form - nothing is sent anywhere)
   * ------------------------------------------------------------------ */
  function initContact(state) {
    var form = $("#contact-form");
    if (!form) return;
    var sel = $("#c-service");
    $("#contact-data-status").innerHTML = statusNotice(state) + invalidNotice(state);
    sel.disabled = !state.valid.length;
    state.valid.forEach(function (s) {
      var o = document.createElement("option");
      o.value = s.service_id;
      o.textContent = s.service_id + " \u2013 " + s.name + " (" + s.duration_min + " min)";
      sel.appendChild(o);
    });
    var pre = params().get("service");
    if (pre && state.valid.some(function (s) { return s.service_id === pre; })) sel.value = pre;

    var summary = $("#error-summary");
    var rules = {
      "c-name": function (v) { return v.trim().length < 2 ? "Enter your name (at least 2 characters)." : ""; },
      "c-email": function (v) { return !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? "Enter a valid email address, for example name@example.com." : ""; },
      "c-message": function (v) { return v.trim().length < 10 ? "Write a short message (at least 10 characters)." : ""; }
    };
    function setError(id, msg) {
      var input = document.getElementById(id), err = document.getElementById(id + "-err");
      if (msg) { input.setAttribute("aria-invalid", "true"); err.textContent = msg; err.hidden = false; }
      else { input.removeAttribute("aria-invalid"); err.textContent = ""; err.hidden = true; }
    }
    // Errors appear on blur but are cleared while typing (input), never on blur: removing
    // an error message when the field loses focus can shift the layout between mousedown
    // and mouseup and make the click on "Send" miss its target.
    Object.keys(rules).forEach(function (id) {
      var el = document.getElementById(id);
      el.addEventListener("blur", function () { var m = rules[id](this.value); if (m) setError(id, m); });
      el.addEventListener("input", function () { if (el.getAttribute("aria-invalid") === "true" && !rules[id](this.value)) setError(id, ""); });
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var errors = [];
      Object.keys(rules).forEach(function (id) {
        var msg = rules[id](document.getElementById(id).value);
        setError(id, msg);
        if (msg) errors.push({ id: id, msg: msg, label: $('label[for="' + id + '"]').firstChild.textContent.trim() });
      });
      if (errors.length) {
        summary.hidden = false;
        summary.innerHTML = "<h2>Please fix " + errors.length + " problem" + (errors.length === 1 ? "" : "s") + "</h2><ul>" +
          errors.map(function (er) { return '<li><a href="#' + er.id + '">' + esc(er.label) + ": " + esc(er.msg) + "</a></li>"; }).join("") + "</ul>";
        summary.focus();
        return;
      }
      summary.hidden = true;
      form.hidden = true;
      var ok = $("#form-success");
      ok.hidden = false;
      ok.focus();
    });
    $("#form-again").addEventListener("click", function () {
      form.reset(); form.hidden = false; $("#form-success").hidden = true; $("#c-name").focus();
    });
    form.hidden = false;
  }

  function demoClock(now) {
    var parts = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
    var p = {};
    parts.forEach(function(part) { p[part.type] = part.value; });
    return {date:p.year+"-"+p.month+"-"+p.day,time:p.hour+":"+p.minute};
  }
  /* Reused by the booking form and the standalone validation tests. */
  function validateBookingField(id, value, service, date, now, badDate) {
    var v = String(value || "").trim();
    var clock = demoClock(now), today = clock.date;
    if (id === "b-service") return service && service.service_id === v ? "" : "Choose a service from the list.";
    if (id === "b-date") {
      if (badDate || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return "Choose a valid booking date.";
      var parsed = new Date(v + "T00:00:00Z");
      if (isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== v) return "Choose a valid booking date.";
      if (v < today) return "Choose today or a future date.";
    }
    if (id === "b-slot") {
      if (!service) return "Choose a service first, then its available time.";
      if (v !== service.available_slot) return "Choose the available time for this service (" + service.available_slot + ").";
      if (date === today && v <= clock.time) return "This time has passed today. Choose a future date.";
    }
    if (id === "b-name" && (v.length < 2 || v.length > 80)) return "Enter a fictional name with 2–80 characters.";
    if (id === "b-email" && (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v))) return "Enter a valid fictional email, for example alex@example.com.";
    return "";
  }
  /* BOOKING: asynchronous local mock API; no real reservations or personal data transmission. */
  function initBooking(state) {
    var form = $("#booking-form"), summary = $("#booking-errors"), success = $("#booking-success");
    if (!form) return;
    $("#booking-data-status").innerHTML = statusNotice(state) + invalidNotice(state);
    if (!state.valid.length) return;
    var service = $("#b-service"), slot = $("#b-slot"), date = $("#b-date");
    var ids = ["b-service", "b-date", "b-slot", "b-name", "b-email"];
    var attempted = false;
    function localDate(now) {
      return demoClock(now).date;
    }
    function selected() { return state.valid.find(function (s) { return s.service_id === service.value; }); }
    function option(value, label) {
      var o = document.createElement("option"); o.value = value; o.textContent = label; return o;
    }
    state.valid.forEach(function (s) { service.appendChild(option(s.service_id, s.name + " · " + s.service_id)); });
    date.min = localDate(new Date());
    function fillSlots() {
      slot.replaceChildren(option("", "Choose a time"));
      var s = selected();
      if (s) slot.appendChild(option(s.available_slot, s.available_slot));
    }
    function refresh() {
      var s = selected();
      $("#booking-service-name").textContent = s ? s.name : "Choose a service";
      $("#booking-service-id").textContent = s ? s.service_id : "No service selected";
      $("#booking-duration").textContent = s ? s.duration_min + " min" : "—";
      $("#booking-price").textContent = s ? String(s.price) : "—";
      $("#booking-date").textContent = date.value || "—";
      $("#booking-slot").textContent = s ? s.available_slot : "—";
    }
    function check(id) {
      var field = document.getElementById(id);
      return validateBookingField(id, field.value, selected(), date.value, new Date(), date.validity.badInput);
    }
    function validate(focus) {
      var errors = [];
      ids.forEach(function(id) {
        var field = document.getElementById(id), err = document.getElementById(id + "-err"), message = check(id);
        err.textContent = message; err.hidden = !message;
        if (message) { field.setAttribute("aria-invalid","true"); errors.push({id:id,message:message}); }
        else field.removeAttribute("aria-invalid");
      });
      summary.hidden = !errors.length;
      summary.replaceChildren();
      if (errors.length) {
        var heading = document.createElement("h2"); heading.textContent="Please fix " + errors.length + (errors.length === 1 ? " problem" : " problems"); summary.appendChild(heading);
        var ul = document.createElement("ul");
        errors.forEach(function(e) {
          var li = document.createElement("li"), link = document.createElement("a");
          link.href = "#" + e.id; link.textContent = e.message;
          link.addEventListener("click",function(ev) { ev.preventDefault(); document.getElementById(e.id).focus(); });
          li.appendChild(link); ul.appendChild(li);
        });
        summary.appendChild(ul); if (focus) summary.focus();
      }
      return errors.length === 0;
    }
    function changed() { refresh(); if (attempted) validate(false); }
    service.addEventListener("change", function() { fillSlots(); changed(); });
    [date, slot, $("#b-name"), $("#b-email")].forEach(function(field) { field.addEventListener("input", changed); field.addEventListener("change", changed); });
    var pre = params().get("id");
    if (pre && state.valid.some(function(s) { return s.service_id === pre; })) service.value = pre;
    else if (pre) {
      var w = document.createElement("p"); w.className="notice notice-warn"; w.setAttribute("role","status"); w.textContent="The requested service is unavailable. Please choose another service from the list."; $("#booking-data-status").appendChild(w);
    }
    fillSlots(); refresh(); form.hidden = false;
    var submitting = false, receipt = null;
    var submitButton = $(".booking-submit", form);
    var apiStatus = $("#booking-api-status"), apiError = $("#booking-api-error");
    var receiptButton = $("#receipt-check"), receiptStatus = $("#receipt-status");
    function clearRequestNotice() {
      apiStatus.hidden = true; apiStatus.textContent = "";
      apiError.hidden = true; apiError.textContent = "";
    }
    function bookingPhase(phase) {
      submitting = phase === "loading";
      form.setAttribute("data-booking-state", phase);
      // Prevent a second click and edits while the request is pending.
      ids.forEach(function(id) { document.getElementById(id).disabled = submitting; });
      submitButton.disabled = submitting;
      submitButton.setAttribute("aria-busy", String(submitting));
      $("#booking-submit-label").textContent = submitting ? "Confirming booking…" : (phase === "error" ? "Retry demo booking" : "Confirm demo booking");
      apiStatus.hidden = !submitting;
      apiStatus.innerHTML = submitting ? loadingMarkup("Submitting booking to the mock API…", true) : "";
    }
    function showBookingError(error) {
      apiError.replaceChildren();
      var heading = document.createElement("h2");
      heading.textContent = "Booking could not be confirmed";
      var message = document.createElement("p");
      message.textContent = error.message || "Something went wrong. Please try again.";
      apiError.appendChild(heading); apiError.appendChild(message);
      var fields = { service_id: "b-service", booking_date: "b-date", available_slot: "b-slot" };
      Object.keys(fields).forEach(function(key) {
        if (!error.fields || !error.fields[key]) return;
        var id = fields[key], field = document.getElementById(id), err = document.getElementById(id + "-err");
        err.textContent = error.fields[key]; err.hidden = false; field.setAttribute("aria-invalid","true");
      });
      apiError.hidden = false;
      apiError.focus();
    }
    bookingPhase("idle");
    form.addEventListener("submit", async function(e) {
      e.preventDefault();
      if (submitting) return;
      clearRequestNotice();
      attempted = true;
      if (!validate(true)) return;
      var s = selected();
      var values = { service_id: s.service_id, booking_date: date.value, available_slot: slot.value };
      try {
        receipt = await window.ServoraAPI.withState(function() {
          return getAPI().createBooking(values, { simulate: params().get("booking") || "" });
        }, bookingPhase);
        var b = receipt;
        $("#booking-confirmation").textContent = b.name + " (" + b.service_id + ") · " + b.booking_date + " at " + b.available_slot + " · " + b.duration_min + " min · price " + b.price + ".";
        $("#booking-reference").textContent = b.booking_id;
        // Personal contact values are never included in the request and are cleared now.
        $("#b-name").value = ""; $("#b-email").value = "";
        receiptStatus.hidden = true; receiptStatus.textContent = "";
        form.hidden = true; success.hidden = false; success.focus();
      } catch (error) {
        bookingPhase("error");
        showBookingError(error);
      }
    });
    receiptButton.addEventListener("click", async function() {
      if (!receipt || receiptButton.disabled) return;
      var checking = receipt;
      receiptButton.disabled = true; receiptStatus.hidden = false;
      receiptStatus.textContent = "Checking demo receipt…";
      try {
        var saved = await getAPI().getBooking(checking.booking_id);
        if (receipt !== checking) return;
        receiptStatus.textContent = "Receipt verified by the API (demo format only): " + saved.status + " · " + saved.booking_date + " at " + saved.available_slot + ".";
      } catch (error) {
        if (receipt === checking) receiptStatus.textContent = error.message || "Receipt could not be retrieved. Try again.";
      } finally { if (receipt === checking) receiptButton.disabled = false; }
    });
    $("#booking-again").addEventListener("click", function() {
      attempted = false; receipt = null; receiptButton.disabled = false; form.reset(); date.min = localDate(new Date()); fillSlots();
      ids.forEach(function(id) { document.getElementById(id).removeAttribute("aria-invalid"); var err = document.getElementById(id+"-err"); err.hidden=true; err.textContent=""; });
      clearRequestNotice(); bookingPhase("idle");
      receiptStatus.hidden = true; receiptStatus.textContent = "";
      summary.hidden = true; success.hidden = true; form.hidden = false; refresh(); service.focus();
    });

  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", function () {
    initChrome();
    var page = document.body.getAttribute("data-page");
    testBanner(params().get("dataset"));
    document.addEventListener("click", function(e) {
      if (e.target.closest && e.target.closest("[data-api-retry]")) location.reload();
    });
    var demo = $("#api-demo-controls");
    if (demo) {
      // Keep the selected service reference when toggling booking demo cases.
      $all("a", demo).forEach(function(link) {
        var dest = new URL(link.href);
        var current = params();
        if (page === "booking" && current.get("id")) dest.searchParams.set("id", current.get("id"));
        link.href = dest.href;
        if (dest.pathname === location.pathname && dest.searchParams.toString() === current.toString()) link.setAttribute("aria-current", "page");
      });
      if (params().get("api") || params().get("dataset") || params().get("booking")) demo.open = true;
    }
    loadData(page).then(function (res) {
      var state = processData(res.raw);
      state.apiError = res.apiError;
      if (page === "home") initHome(state);
      else if (page === "services") initServices(state);
      else if (page === "details") initDetails(state);
      else if (page === "contact") initContact(state);
      else if (page === "booking") initBooking(state);
      document.documentElement.setAttribute("data-ready", "true");
      try { document.dispatchEvent(new CustomEvent("servora:ready")); } catch (e) { /* ignore */ }
      // exposed for the automated validation script (tests/run_validation.py)
      window.SERVORA_STATE = { status: state.status, valid: state.valid.length, invalid: state.invalid.length };
    });
  });

  window.ServoraValidate = validateRecord;
  window.ServoraBookingValidate = validateBookingField;
})();
