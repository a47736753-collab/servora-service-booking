"use strict";

const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const ROOT = __dirname;
const WORK = path.join(ROOT, "data/task3-working");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg"
};
const PAGES = new Set(["index.html", "services.html", "service-details.html", "booking.html", "about.html", "contact.html"]);
const ID = /^SERVICE-\d{4}$/;
const SLOT = /^([01]\d|2[0-3]):[0-5]\d$/;
const BOOKING_FIELDS = ["service_id", "booking_date", "available_slot"];
const MAX_BODY = 8192;

function readFixture(name) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(WORK, name), "utf8"));
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

function validService(s) {
  return Boolean(s && typeof s.service_id === "string" && ID.test(s.service_id)
    && typeof s.name === "string" && s.name.trim()
    && Number.isInteger(s.duration_min) && s.duration_min >= 1 && s.duration_min <= 480
    && typeof s.price === "number" && Number.isFinite(s.price) && s.price >= 0
    && typeof s.available_slot === "string" && SLOT.test(s.available_slot));
}

// A fixed demo timezone keeps hosted and browser validation consistent.
function demoClock(now) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const p = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return { date: p.year + "-" + p.month + "-" + p.day, time: p.hour + ":" + p.minute };
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers
  });
  res.end(JSON.stringify(body));
}

function failure(res, status, code, message, fields = {}, headers) {
  json(res, status, { error: { code, message, fields } }, headers);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let length = 0;
    let chunks = [];
    req.on("data", chunk => {
      length += chunk.length;
      if (length <= MAX_BODY) chunks.push(chunk);
      else chunks = [];
    });
    req.on("end", () => {
      if (length > MAX_BODY) return reject({ status: 413, code: "BODY_TOO_LARGE", message: "Request is too large." });
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject({ status: 400, code: "INVALID_JSON", message: "Send a valid JSON object." });
      }
    });
    req.on("error", reject);
  });
}

function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function createHandler({ delayMs = 850, slowMs = 3400, now = () => new Date(), records = readFixture("services.json"), invalidRecords = readFixture("invalid.json") } = {}) {
  const canonical = new Map();
  for (const s of records || []) {
    if (validService(s) && !canonical.has(s.service_id)) canonical.set(s.service_id, s);
  }
  // A self-contained, non-authoritative reference works across serverless instances.
  // References contain only public demo service ID/date and a random UUID. No database,
  // secrets or real booking/authentication claim. A fabricated valid-format ID can decode.
  function bookingFor(ref, service, date) {
    return { booking_id: ref, status: "confirmed", service_id: service.service_id,
      name: service.name, duration_min: service.duration_min, price: service.price,
      available_slot: service.available_slot, booking_date: date };
  }
  return async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      const pathname = decodeURIComponent(url.pathname);
      const method = req.method;
      if (pathname.startsWith("/api/")) {
        const isList = pathname === "/api/services";
        const detail = /^\/api\/services\/([^/]+)$/.exec(pathname);
        const isBook = pathname === "/api/bookings";
        const receipt = /^\/api\/bookings\/([^/]+)$/.exec(pathname);
        if (!isList && !detail && !isBook && !receipt && pathname !== "/api/health") {
          return failure(res, 404, "NOT_FOUND", "API endpoint not found.");
        }
        const allowed = isBook ? "POST" : "GET";
        if (method !== allowed) return failure(res, 405, "METHOD_NOT_ALLOWED", "Use " + allowed + " for this endpoint.", {}, { Allow: allowed });
        if (pathname === "/api/health") return json(res, 200, { status: "ok", mode: "mock", synthetic: true });
        const scenario = url.searchParams.get("simulate") || "";
        const dataset = url.searchParams.get("dataset") || "";
        if (!["", "slow", "error"].includes(scenario) || !["", "empty", "invalid", "missing"].includes(dataset)) {
          return failure(res, 400, "UNKNOWN_SCENARIO", "Unknown mock test scenario.");
        }
        await wait(scenario === "slow" ? slowMs : delayMs);
        if (res.destroyed) return;
        if (scenario === "error") {
          return failure(res, 503, "SIMULATED_FAILURE", "The mock API is temporarily unavailable. Please try again.");
        }
        if (isList || detail) {
          const data = dataset === "empty" ? [] : dataset === "invalid" ? invalidRecords : dataset === "missing" ? null : records;
          if (!data) return failure(res, 503, "DATA_UNAVAILABLE", "The service dataset could not be loaded.");
          if (isList) return json(res, 200, { services: data, count: data.length, synthetic: true });
          const found = data.find(s => s && s.service_id === detail[1]);
          if (!found) return failure(res, 404, "SERVICE_NOT_FOUND", "The requested service does not exist.");
          return json(res, 200, { service: found, synthetic: true });
        }
        if (receipt) {
          const ref = receipt[1];
          const match = /^DEMO-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}-(\d{4})-(\d{4}-\d{2}-\d{2})$/.exec(ref);
          const service = match && canonical.get("SERVICE-" + match[1]);
          if (!service || !validDate(match[2])) return failure(res, 404, "BOOKING_NOT_FOUND", "This demo reference is invalid or unavailable.");
          return json(res, 200, { booking: bookingFor(ref, service, match[2]), synthetic: true });
        }
        // POST /api/bookings. Only three non-personal fields are accepted.
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
          return failure(res, 415, "CONTENT_TYPE", "Send the booking as application/json.");
        }
        let body;
        try { body = await readJson(req); }
        catch (error) { return failure(res, error.status || 400, error.code || "INVALID_JSON", error.message || "Invalid request."); }
        if (!body || Array.isArray(body) || typeof body !== "object") {
          return failure(res, 400, "INVALID_BODY", "A booking must be a JSON object.");
        }
        if (Object.keys(body).some(key => !BOOKING_FIELDS.includes(key))) {
          return failure(res, 400, "UNEXPECTED_FIELDS", "Only service_id, booking_date and available_slot are accepted. Do not send personal details.");
        }
        const missing = {};
        BOOKING_FIELDS.forEach(key => {
          if (typeof body[key] !== "string" || !body[key].trim()) missing[key] = "This field is required.";
        });
        if (Object.keys(missing).length) return failure(res, 400, "MISSING_FIELDS", "Complete the required booking fields.", missing);
        if (!records) return failure(res, 503, "DATA_UNAVAILABLE", "The service dataset could not be loaded.");
        const service = canonical.get(body.service_id);
        if (!service) return failure(res, 404, "SERVICE_NOT_FOUND", "Choose a valid service.", { service_id: "This service is unavailable." });
        const clock = demoClock(now());
        const today = clock.date;
        const currentTime = clock.time;
        const issues = {};
        if (!validDate(body.booking_date)) issues.booking_date = "Choose a valid calendar date.";
        else if (body.booking_date < today) issues.booking_date = "Choose today or a future date.";
        if (body.available_slot !== service.available_slot) issues.available_slot = "Choose the supplied time (" + service.available_slot + ").";
        else if (body.booking_date === today && body.available_slot <= currentTime) issues.available_slot = "This time has passed today. Choose a future date.";
        if (Object.keys(issues).length) return failure(res, 422, "INVALID_BOOKING", "Correct the booking details and try again.", issues);
        const ref = "DEMO-" + randomUUID().toUpperCase() + "-" + service.service_id.slice(-4) + "-" + body.booking_date;
        const booking = bookingFor(ref, service, body.booking_date);
        return json(res, 201, { booking, synthetic: true }, { Location: "/api/bookings/" + ref });
      }
      // Same-origin static frontend; serve only expected public assets (no original documents or server code).
      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, { Allow: "GET, HEAD" }); return res.end("Method not allowed");
      }
      const relative = pathname === "/" ? "index.html" : pathname.slice(1);
      if (!(PAGES.has(relative) || /^(?:css|js|images)\/[a-zA-Z0-9_.-]+$/.test(relative))) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Not found");
      }
      const type = MIME[path.extname(relative)];
      if (!type) { res.writeHead(404); return res.end("Not found"); }
      const file = await fsp.readFile(path.join(ROOT, relative)).catch(() => null);
      if (!file) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": type, "Content-Length": file.length, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(method === "HEAD" ? undefined : file);
    } catch (error) {
      if (!res.headersSent && !res.destroyed) {
        const isURI = error instanceof URIError;
        failure(res, isURI ? 400 : 500, isURI ? "INVALID_URL" : "SERVER_ERROR", isURI ? "Invalid URL." : "Something went wrong in the mock API.");
      } else if (!res.destroyed) res.end();
    }
  };
}

function createServer(options) { return http.createServer(createHandler(options)); }

if (require.main === module) {
  const port = Number(process.env.PORT || 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) { console.error("PORT must be a valid TCP port."); process.exit(1); }
  const server = createServer();
  server.on("error", err => { console.error(err.code === "EADDRINUSE" ? "Port already in use. Close the other server or set PORT to a different number." : err.message); process.exitCode = 1; });
  server.listen(port, "127.0.0.1", () => console.log("Servora: http://127.0.0.1:" + port + "/ (local synthetic API)"));
}
module.exports = { createServer, createHandler, validService, validDate, demoClock };
