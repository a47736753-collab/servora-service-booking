// Vercel's Web Standard Function forwards to the same handler as npm start.
import { Readable } from "node:stream";
import server from "../server.js";
const handle = server.createHandler();

export default {
  async fetch(request) {
    const url = new URL(request.url);
    // Explicit rewrite parameter also supports runtimes exposing the rewritten URL.
    if (url.pathname === "/api/index" || url.pathname === "/api/index.mjs") {
      const route = url.searchParams.get("__route");
      if (!route) return Response.json({ error: { code:"NOT_FOUND", message:"API endpoint not found." } }, {status:404});
      url.pathname = "/api/" + route.replace(/^\/+/, "");
      url.searchParams.delete("__route");
    }
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", {status:404});
    const req = request.body ? Readable.fromWeb(request.body) : Readable.from([]);
    req.method = request.method;
    req.url = url.pathname + url.search;
    req.headers = Object.fromEntries(request.headers.entries());

    return new Promise((resolve, reject) => {
      let status = 200, headers = {};
      const res = {
        headersSent:false, destroyed:false,
        writeHead(code, fields) { status = code; headers = fields; this.headersSent = true; },
        end(body) { resolve(new Response(body ?? null, {status, headers})); }
      };
      Promise.resolve(handle(req,res)).catch(reject);
    });
  }
};
