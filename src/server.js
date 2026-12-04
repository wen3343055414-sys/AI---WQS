import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { WorkspaceStore } from "./store.js";
import { createApi } from "./api.js";
import { ModelClient } from "./model-client.js";
import { Intelligence } from "./intelligence.js";
import { AutomationCenter } from "./automation.js";
import { WorkflowRunner } from "./workflows.js";
import { PRODUCT_NAME } from "../public/brand.js";
import { MODEL_BRAND_ASSETS } from "../public/model-brand.js";

process.umask(0o077);
const store = new WorkspaceStore(process.env.DATA_DIR || "./data");
const runtimeVersion = (process.env.APP_VERSION || "0.3.0-local") + (process.env.MODEL_GATEWAY_URL ? '-models-v1' : '');
const model = new ModelClient(store);
const intelligence = new Intelligence(store, model);
const workflows = new WorkflowRunner(store, model);
const automation = new AutomationCenter(store, workflows);
const api = createApi(store, runtimeVersion, model, { intelligence, workflows, automation });

const host = process.env.HOST ?? "127.0.0.1";
const portValue = process.env.PORT ?? "3000";
if (!host.trim() || !/^\d+$/.test(portValue) || Number(portValue) > 65535) {
  console.error("配置错误：HOST 不能为空；PORT 必须为 0–65535 的整数。");
  process.exit(1);
}

// 只暴露明确列出的资源，避免将源码或 .env 作为静态文件公开。
const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/home.css", ["home.css", "text/css; charset=utf-8"]],
  ["/home-orbit.webp", ["home-orbit.webp", "image/webp"]],
  ["/creation.css", ["creation.css", "text/css; charset=utf-8"]],
  ["/data-center.css", ["data-center.css", "text/css; charset=utf-8"]],
  ["/utility-pages.css", ["utility-pages.css", "text/css; charset=utf-8"]],
  ["/creation-art.webp", ["creation-art.webp", "image/webp"]],
  ["/automation-center.js", ["automation-center.js", "text/javascript; charset=utf-8"]],
  ["/creative-studio.js", ["creative-studio.js", "text/javascript; charset=utf-8"]],
  ["/workspace-studios.css", ["workspace-studios.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/chat-center.js", ["chat-center.js", "text/javascript; charset=utf-8"]],
  ["/model-brand.js", ["model-brand.js", "text/javascript; charset=utf-8"]],
  ...Object.values(MODEL_BRAND_ASSETS).map(name => ["/model-logos/" + name, ["model-logos/" + name, "image/svg+xml"]]),
  ["/chat-runs.js", ["chat-runs.js", "text/javascript; charset=utf-8"]],
  ["/chat-center.css", ["chat-center.css", "text/css; charset=utf-8"]],
  ["/recycle-bin-core.js", ["recycle-bin-core.js", "text/javascript; charset=utf-8"]],
  ["/recycle-bin.js", ["recycle-bin.js", "text/javascript; charset=utf-8"]],
  ["/recycle-bin.css", ["recycle-bin.css", "text/css; charset=utf-8"]],
  ["/core.js", ["core.js", "text/javascript; charset=utf-8"]],
  ["/locale.js", ["locale.js", "text/javascript; charset=utf-8"]],
  ["/sync.js", ["sync.js", "text/javascript; charset=utf-8"]],
  ["/auth.js", ["auth.js", "text/javascript; charset=utf-8"]],
  ["/auth.css", ["auth.css", "text/css; charset=utf-8"]],
  ["/public-home.js", ["public-home.js", "text/javascript; charset=utf-8"]],
  ["/public-home.css", ["public-home.css", "text/css; charset=utf-8"]],
  ["/model-universe.js", ["model-universe.js", "text/javascript; charset=utf-8"]],
  ["/account-settings.js", ["account-settings.js", "text/javascript; charset=utf-8"]],
  ["/intel.js", ["intel.js", "text/javascript; charset=utf-8"]],
  ["/intel.css", ["intel.css", "text/css; charset=utf-8"]],
  ["/usage.js", ["usage.js", "text/javascript; charset=utf-8"]],
  ["/usage-core.js", ["usage-core.js", "text/javascript; charset=utf-8"]],
  ["/usage.css", ["usage.css", "text/css; charset=utf-8"]],
  ["/workflows.css", ["workflows.css", "text/css; charset=utf-8"]],
  ["/workflow-core.js", ["workflow-core.js", "text/javascript; charset=utf-8"]],
  ["/workflows.js", ["workflows.js", "text/javascript; charset=utf-8"]],
  ["/brand.js", ["brand.js", "text/javascript; charset=utf-8"]],
  ["/qiaozora.png", ["qiaozora.png", "image/png"]],
  ["/favicon.svg", ["favicon.svg", "image/svg+xml"]],
]);

const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  const send = (status, contentType, body) => {
    res.writeHead(status, { "Content-Type": contentType });
    res.end(req.method === "HEAD" ? undefined : body);
  };
  const json = (status, body) =>
    send(status, "application/json; charset=utf-8", JSON.stringify(body));

  let pathname;
  try {
    pathname = new URL(req.url, "http://localhost").pathname;
  } catch {
    return json(400, { error: "Bad request" });
  }
  if (await api(req, res, pathname, json)) return;
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return json(405, { error: "Method not allowed" });
  }
  const asset = assets.get(pathname);
  if (!asset) return json(404, { error: "Not found" });
  try {
    const body = await readFile(
      new URL(`../public/${asset[0]}`, import.meta.url),
    );
    send(200, asset[1], body);
  } catch (error) {
    console.error("读取页面资源失败：", error.message);
    json(500, { error: "Internal server error" });
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;

server.on("error", (error) => {
  console.error(
    `启动失败：${error.code ?? error.message}；请检查 HOST、PORT 或端口占用。`,
  );
  process.exit(1);
});
function purgeRecycleBin() {
  try { store.recycleBin.purge(); }
  catch (error) { console.error("清理回收站失败：", error.code || error.name); }
}
purgeRecycleBin();
const recycleTimer = setInterval(purgeRecycleBin, 60_000).unref();
server.listen(Number(portValue), host, () => {
  const address = server.address();
  const urlHost = address.address.includes(":")
    ? `[${address.address}]`
    : address.address;
  console.log(`${PRODUCT_NAME} running at http://${urlHost}:${address.port}`);
  intelligence.start();
  automation.start();
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    clearInterval(recycleTimer);
    intelligence.stop();
    automation.stop();
    server.close(() => { store.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
