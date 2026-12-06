import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";
import { normalizeApiBase } from "../public/api-client.js";
import release from "../package.json" with { type: "json" };

const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8",
};
const files = /^\/(?:model-logos\/)?[a-zA-Z0-9_-]+\.(?:html|css|js|png|svg|webp|md|txt)$/;
const hopHeaders = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"];

function forwarded(headers) {
  const names = new Set([...hopHeaders, ...String(headers.connection || "").toLowerCase().split(",").map(name => name.trim())]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !names.has(name)));
}

function proxy(upstream, request, response, send) {
  const headers = forwarded(request.headers);
  headers["x-qiaozora-client-ip"] = request.socket.remoteAddress || "";
  if (upstream.protocol === "https:") headers.host = upstream.host;
  const createRequest = upstream.protocol === "https:" ? httpsRequest : httpRequest;
  const outbound = createRequest(upstream, { method: request.method, path: request.url, headers }, incoming => {
    response.writeHead(incoming.statusCode, forwarded(incoming.headers));
    incoming.on("error", () => response.destroy());
    incoming.pipe(response);
  });
  outbound.setTimeout(160_000, () => outbound.destroy());
  outbound.on("error", () => {
    if (response.headersSent) response.destroy();
    else if (!response.destroyed) send(502, types[".json"], '{"error":"api_unavailable","message":"服务暂时无法连接，请稍后重试。"}');
  });
  request.on("error", () => outbound.destroy());
  response.on("close", () => { if (!response.writableFinished) outbound.destroy(); });
  request.pipe(outbound);
}

function apiUpstream(value) {
  if (!value) return null;
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("QIAOZORA_API_UPSTREAM 必须为 HTTP 或 HTTPS origin。");
  }
  return url;
}

export function createFrontendServer({ admin = false, built = false, api = "", apiBase = "/api",
  version = release.version, websiteOrigin = "http://127.0.0.1:3200", officeOrigin = "" } = {}) {
  const upstream = apiUpstream(api);
  const origin = normalizeApiBase(apiBase);
  const remote = origin.startsWith("/") ? "" : " " + new URL(origin).origin;
  const config = JSON.stringify({ apiBase: origin, frontendVersion: version });
  const office = !admin && officeOrigin ? apiUpstream(officeOrigin).origin : "";
  const officeScript = office ? " " + office + "/web-apps/apps/api/documents/api.js" : "";
  const officeFrame = office ? " frame-src " + office + ";" : "";
  const directory = new URL(built ? (admin ? "../dist-admin/" : "../dist/") : (admin ? "../admin/" : "../public/"), import.meta.url);
  const policy = admin
    ? `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src ${new URL(websiteOrigin).origin}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'`
    : `default-src 'self'; script-src 'self'${officeScript}; style-src 'self'; img-src 'self' data:${remote}; connect-src 'self'${remote};${officeFrame}${remote ? " media-src 'self'" + remote + ";" : ""} object-src 'none'; base-uri 'none'; frame-ancestors 'none'`;
  const server = createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", policy);
    if (admin) response.setHeader("X-Frame-Options", "DENY");
    const send = (status, type, body) => {
      response.writeHead(status, { "Content-Type": type });
      response.end(request.method === "HEAD" ? undefined : body);
    };
    const pathname = request.url.split("?")[0];
    if (upstream && pathname.startsWith("/api/") && !pathname.includes("\\")) return proxy(upstream, request, response, send);
    if (!["GET", "HEAD"].includes(request.method)) {
      response.setHeader("Allow", "GET, HEAD");
      return send(405, types[".json"], '{"error":"Method not allowed"}');
    }
    if (pathname === "/_health") return send(200, types[".json"], JSON.stringify({ status: "ok", version }));
    if (pathname === "/runtime-config.json") return send(200, types[".json"], config);
    const name = pathname === "/" ? "/index.html" : admin && ["/operations", "/operations/"].includes(pathname) ? "/operations.html" : pathname;
    if (!files.test(name)) return send(404, types[".json"], '{"error":"Not found"}');
    const file = admin && !built && name === "/api-client.js"
      ? new URL("../public/api-client.js", import.meta.url) : new URL(name.slice(1), directory);
    try { send(200, types[extname(name)], await readFile(file)); }
    catch (error) {
      send(error.code === "ENOENT" ? 404 : 500, types[".json"],
        error.code === "ENOENT" ? '{"error":"Not found"}' : '{"error":"Internal server error"}');
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.connected) process.once("disconnect", () => process.kill(process.pid, "SIGTERM"));
  const admin = process.argv.includes("--admin");
  const port = Number(process.env.QIAOZORA_FRONTEND_PORT ?? (admin ? 3101 : 3000));
  const host = process.env.QIAOZORA_FRONTEND_HOST ?? "127.0.0.1";
  const frontend = createFrontendServer({ admin, built: process.argv.includes("--built"), api: process.env.QIAOZORA_API_UPSTREAM,
    apiBase: process.env.QIAOZORA_API_BASE, version: process.env.FRONTEND_VERSION, websiteOrigin: process.env.QIAOZORA_WEBSITE_ORIGIN,
    officeOrigin: process.env.QIAOZORA_OFFICE_ORIGIN });
  frontend.listen(port, host, () => {
    const address = frontend.address();
    const name = address.family === "IPv6" ? "[" + address.address + "]" : address.address;
    console.log(`宙桥 QIAOZORA frontend running at http://${name}:${address.port}`);
  });
}
