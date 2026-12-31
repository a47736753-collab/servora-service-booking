/* Minimal DOM contract harness. Runs the actual page script and real HTTP API client.
 * It does not emulate layout, CSS, keyboard behavior, browser accessibility, or HTML rendering.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const API = require("../js/api");
const ROOT = path.join(__dirname, "..");

class Element {
  constructor(doc, tag="div") {
    this.doc = doc; this.tagName = tag; this.attrs = {}; this.handlers = {}; this.children = [];
    this.hidden = false; this.disabled = false; this.value = ""; this.validity = { badInput: false };
    this.style = {}; this._text = ""; this._html = "";
  }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  getAttribute(key) { return this.attrs[key] ?? null; }
  removeAttribute(key) { delete this.attrs[key]; }
  set textContent(value) { this._text = String(value); this._html = ""; this.children = []; }
  get textContent() { return this._text + this.children.map(x => x.textContent).join(" "); }
  set innerHTML(value) { this._html = String(value); this._text = ""; this.children = []; }
  get innerHTML() { return this._html; }
  appendChild(e) { this.children.push(e); return e; }
  replaceChildren(...items) { this.children = [...items]; this._text = ""; this._html = ""; }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  emit(type) {
    const event = { target:this, preventDefault() {} };
    return Promise.all((this.handlers[type] || []).map(handler => handler(event)));
  }
  focus() { this.doc.activeElement = this; }
  closest() { return null; }
  querySelector(sel) { return this.doc.querySelector(sel); }
  querySelectorAll() { return []; }
  reset() {
    for (const id of ["b-service","b-date","b-slot","b-name","b-email"]) {
      const field = this.doc.getElementById(id); if (field) field.value = "";
    }
  }
}

function mount(base, route, {now = new Date(2026,11,31,12,0), requests=[]} = {}) {
  const loc = new URL(route, base);
  const page = loc.pathname.slice(1) || "index.html";
  const source = fs.readFileSync(path.join(ROOT,page),"utf8");
  const doc = {
    elements: new Map(), handlers: {},
    getElementById(id) { return this.elements.get(id) || null; },
    querySelector(sel) { return sel.startsWith("#") ? this.getElementById(sel.slice(1)) : sel === ".booking-submit" ? this.submit : null; },
    querySelectorAll() { return []; },
    createElement(tag) { return new Element(this,tag); },
    addEventListener(type,handler) { (this.handlers[type] ||= []).push(handler); },
    dispatchEvent() {}
  };
  for(const [tag] of source.matchAll(/<[a-z][\w-]*\b[^>]*>/gi)) {
    const id = /\sid="([^"]+)"/.exec(tag);
    const klass = /\sclass="([^"]+)"/.exec(tag);
    if (!id && !klass?.[1].split(/\s+/).includes("booking-submit")) continue;
    const el = new Element(doc,tag.match(/^<([\w-]+)/)[1]);
    if (/\shidden(?=\s|=|>)/.test(tag)) el.hidden = true;
    if (id) { el.setAttribute("id",id[1]); doc.elements.set(id[1],el); }
    if (klass?.[1].split(/\s+/).includes("booking-submit")) doc.submit = el;
  }
  if(doc.getElementById("f-sort")) doc.getElementById("f-sort").value="id";
  doc.body = new Element(doc,"body");
  doc.body.setAttribute("data-page", /<body\s+data-page="([^"]+)"/.exec(source)[1]);
  doc.documentElement = new Element(doc,"html");
  const fetchImpl = async (url,init) => {
    requests.push({ route:new URL(url).pathname, query:new URL(url).search, method:init.method,
      body:init.body ? JSON.parse(init.body) : null });
    return fetch(url,init);
  };
  const window = {
    location: loc,
    ServoraAPI: {...API, createClient:()=>API.createClient({baseUrl:new URL("api/",base).href,fetchImpl})}
  };
  const time=now.valueOf();
  class FixedDate extends Date { constructor(...args){super(...(args.length?args:[time]));} static now(){return time;} }
  const sandbox = { window, document:doc, location:loc, URL, URLSearchParams, Date:FixedDate,
    history:{replaceState(_state,_title,url){loc.href=new URL(url,loc).href;}},
    CustomEvent:class {}, setTimeout, clearTimeout, console };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT,"js/script.js"),"utf8"),sandbox);
  for (const handler of doc.handlers.DOMContentLoaded || []) handler();
  return {
    doc, window, loc, requests,
    el(id) { const e=doc.getElementById(id); if(!e)throw Error("Missing element #"+id);return e; },
    async ready() {
      for(let i=0;i<200;i++){
        if(doc.documentElement.getAttribute("data-ready")==="true") return;
        await new Promise(r=>setTimeout(r,10));
      }
      throw Error("Frontend did not reach data-ready.");
    },
    async fillBooking() {
      const e=id=>doc.getElementById(id);
      e("b-service").value="SERVICE-0001"; await e("b-service").emit("change");
      e("b-date").value="2027-01-07"; await e("b-date").emit("input");
      e("b-slot").value="11:00"; await e("b-slot").emit("change");
      e("b-name").value="Alex Sample"; await e("b-name").emit("input");
      e("b-email").value="alex@example.com"; await e("b-email").emit("input");
    }
  };
}
module.exports = { mount };
