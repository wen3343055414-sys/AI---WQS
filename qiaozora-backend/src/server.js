import { createServer } from "node:http";
import { WorkspaceStore } from "./store.js";
import { createApi } from "./api.js";
import { ModelClient } from "./model-client.js";
import { Intelligence } from "./intelligence.js";
import { AutomationCenter } from "./automation.js";
import { WorkflowRunner } from "./workflows.js";
import { OfficeLibrary } from "./office-library.js";
import { PRODUCT_NAME } from "./domain/product.js";
import release from "../package.json" with { type: "json" };

process.umask(0o077);
const store = new WorkspaceStore(process.env.DATA_DIR || "./data");
const runtimeVersion = (process.env.APP_VERSION || `${release.version}-local`) + (process.env.MODEL_GATEWAY_URL ? '-models-v1' : '');
const model = new ModelClient(store);
const intelligence = new Intelligence(store, model);
const workflows = new WorkflowRunner(store, model);
const automation = new AutomationCenter(store, workflows);
const officeLibrary = new OfficeLibrary(store);
const api = createApi(store, runtimeVersion, model, { intelligence, workflows, automation, officeOptions: { library: officeLibrary } });

const host = process.env.HOST ?? "127.0.0.1";
const portValue = process.env.PORT ?? "3000";
if (!host.trim() || !/^\d+$/.test(portValue) || Number(portValue) > 65535) {
  console.error("配置错误：HOST 不能为空；PORT 必须为 0–65535 的整数。");
  process.exit(1);
}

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
  return json(404, { error: "Not found" });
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
  try { store.recycleBin.purge(); officeLibrary.purge(); }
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
if (process.connected) process.once("disconnect", () => process.kill(process.pid, "SIGTERM"));
