/* Servora Task 4 — progressive motion with native scrolling.
 * No scroll hijacking, custom cursor, delayed navigation, or invisible-before-JS content.
 */
(function () {
  "use strict";
  var root = document.documentElement, doc = document;
  var preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  var scrollTasks = [], pending = false;
  function $(s,r){return (r||doc).querySelector(s);}
  function $all(s,r){return Array.from((r||doc).querySelectorAll(s));}
  function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
  function schedule(){
    if(pending) return;
    pending=true;
    requestAnimationFrame(function(){pending=false;scrollTasks.forEach(function(fn){fn();});});
  }
  window.addEventListener("scroll",schedule,{passive:true});
  window.addEventListener("resize",schedule,{passive:true});
  var requestScrollFrame = schedule;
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


  var observer, watched = new WeakSet();
  function reveal(el) {
    if (preference.matches || el.matches(":focus-within") || el.closest("[hidden]")) return;
    el.classList.add("motion-enter");
    el.addEventListener("animationend", function done(e) {
      if (e.target !== el) return;
      el.classList.remove("motion-enter");
      el.removeEventListener("animationend",done);
    });
  }
  function refresh() {
    if(preference.matches || !observer) return;
    var targets=$all("[data-reveal], [data-split], [data-stagger] > *, #results > li, .booking-grid .form-card, .booking-summary, .hero-art");
    targets.forEach(function(el) {
      if(watched.has(el)) return;
      watched.add(el);
      var parent=el.parentElement;
      if(parent && parent.hasAttribute("data-stagger")){
        el.style.setProperty("--motion-delay", Math.min(Array.from(parent.children).indexOf(el),4)*45+"ms");
      }
      observer.observe(el);
    });
    schedule();
  }
  function boot() {
    initScrollUI(); initNavIndicator();
    root.classList.add("motion-ready");
    if("IntersectionObserver" in window) {
      observer=new IntersectionObserver(function(entries){
        entries.forEach(function(entry){
          if(entry.isIntersecting){observer.unobserve(entry.target);reveal(entry.target);}
        });
      },{threshold:0.08});
      refresh();
    }
    doc.addEventListener("servora:content",refresh);
    // If the user changes the OS motion preference, immediately stop active effects.
    if(preference.addEventListener) preference.addEventListener("change",function(){
      if(preference.matches) $all(".motion-enter").forEach(function(el){el.classList.remove("motion-enter");});
      else refresh();
    });
  }
  window.ServoraFX={refresh:refresh};
  if(doc.readyState==="loading") doc.addEventListener("DOMContentLoaded",boot); else boot();
})();
