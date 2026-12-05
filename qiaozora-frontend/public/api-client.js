const defaultBase = "/api";
let apiBase = defaultBase;

export function normalizeApiBase(value = defaultBase) {
  if (typeof value !== "string") throw new Error("API 地址配置无效。");
  if (/^\/api(?:\/v1)?$/.test(value)) return value;
  const url = new URL(value);
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!localHttp && url.protocol !== "https:") || url.username || url.password || url.search || url.hash ||
      !/^\/(?:api(?:\/v1)?)?$/.test(url.pathname)) throw new Error("API 地址配置无效。");
  return url.origin + (url.pathname === "/" ? defaultBase : url.pathname);
}

export async function configureApi() {
  const url = new URL("./runtime-config.json", import.meta.url);
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (response.status === 404 || (response.ok && !response.headers.get("content-type")?.includes("application/json"))) return;
  if (!response.ok) throw new Error("无法读取 API 配置。");
  apiBase = normalizeApiBase((await response.json()).apiBase);
}

export function apiUrl(path) {
  if (typeof path !== "string" || !path.startsWith("/api/")) throw new Error("API 路径无效。");
  return apiBase + path.slice(defaultBase.length);
}

export const usingDefaultApi = () => apiBase === defaultBase;

export function apiFetch(path, options = {}) {
  return fetch(apiUrl(path), { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(10000), ...options });
}

export function apiEvents(path) {
  return new EventSource(apiUrl(path), { withCredentials: true });
}
