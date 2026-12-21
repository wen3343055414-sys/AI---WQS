import { randomUUID } from "node:crypto";

export const API_MAJOR = "1";
const methods = new Set(["GET", "HEAD", "POST", "PUT", "DELETE"]);
const requestHeaders = new Set(["content-type", "range"]);

export const legacyPath = path => path.startsWith("/api/v" + API_MAJOR + "/")
  ? "/api" + path.slice(6 + API_MAJOR.length) : path;
export const unsupportedVersion = path => /^\/api\/v\d+(?:\/|$)/.test(path);

function allowedOrigins(value) {
  const list = value ? value.split(",").map(origin => new URL(origin.trim())) : [];
  for (const url of list) {
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (!(url.protocol === "https:" || url.protocol === "http:" && loopback) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("FRONTEND_ORIGINS 需为 HTTPS origin，或使用 HTTP 的本机地址。");
    }
  }
  return new Set(list.map(url => url.origin));
}

export function apiBoundary({ origins = process.env.FRONTEND_ORIGINS, sameSite = process.env.COOKIE_SAME_SITE || "Strict",
  secure = process.env.COOKIE_SECURE === "true", accessLog = process.env.API_ACCESS_LOG === "true" } = {}) {
  const allowed = allowedOrigins(origins);
  if (!["Strict", "None"].includes(sameSite) || (sameSite === "None" && !secure)) {
    throw new Error("COOKIE_SAME_SITE 支持 Strict 或 None。None 需要 COOKIE_SECURE=true。");
  }
  const cookie = value => `wqs_session=${value}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${value ? 604800 : 0}${secure ? "; Secure" : ""}`;
  function inspect(request, response, path) {
    response.setHeader("X-Qiaozora-API-Version", API_MAJOR);
    const id = randomUUID();
    response.setHeader("X-Request-ID", id);
    if (accessLog) {
      const start = performance.now();
      response.once("finish", () => console.info(JSON.stringify({ event: "api.request", requestId: id,
        method: request.method, status: response.statusCode, durationMs: Math.round(performance.now() - start) })));
    }
    if (allowed.size) response.setHeader("Vary", "Origin");
    const origin = request.headers.origin;
    const fromAllowlist = allowed.has(origin);
    if (fromAllowlist) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Access-Control-Allow-Credentials", "true");
      response.setHeader("Access-Control-Expose-Headers", "X-Qiaozora-API-Version, X-Request-ID, Content-Disposition, Content-Range, Accept-Ranges");
    }
    if (request.method === "OPTIONS" && request.headers["access-control-request-method"]) {
      response.setHeader("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");
      const headers = (request.headers["access-control-request-headers"] || "").toLowerCase().split(",").map(name => name.trim()).filter(Boolean);
      const bearer = path === "/api/chat/completions";
      if (!fromAllowlist || !methods.has(request.headers["access-control-request-method"]) ||
          headers.some(name => !requestHeaders.has(name) && !(bearer && name === "authorization"))) {
        return { status: 403, error: "origin_rejected", message: "请求来源不匹配。" };
      }
      response.writeHead(204, { "Access-Control-Allow-Methods": [...methods].join(", "),
        "Access-Control-Allow-Headers": bearer ? "Content-Type, Range, Authorization" : "Content-Type, Range", "Access-Control-Max-Age": "600" });
      response.end();
      return { complete: true };
    }
    if (unsupportedVersion(path)) return { status: 404, error: "api_version_unsupported", message: "接口版本不存在。" };
    const sameOrigin = !origin || origin === "http://" + request.headers.host || origin === "https://" + request.headers.host;
    // Webhook 入站由外部系统服务器对服务器调用，没有浏览器来源；
    // 该入口只认连接专属令牌（connectors.receive 校验），不走来源校验。
    const hookPath = /^\/api\/connectors\/hooks\/connector_[a-f0-9]{32}$/.test(path);
    if (!hookPath && !["GET", "HEAD"].includes(request.method) && !fromAllowlist &&
      (request.headers["sec-fetch-site"] === "cross-site" || !sameOrigin)) {
      return { status: 403, error: "origin_rejected", message: "请求来源不匹配。" };
    }
    return {};
  }
  return { inspect, cookie };
}
