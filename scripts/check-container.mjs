import assert from "node:assert/strict";

const base = process.argv[2] || "http://127.0.0.1:3000";
const get = (path, options = {}) =>
  fetch(`${base}${path}`, {
    signal: AbortSignal.timeout(5000),
    ...options,
  });

try {
  const health = await get("/api/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok", app: "AI---WQS", product: "宙桥 QIAOZORA" });
  const status = await (await get("/api/status")).json();
  assert.equal(status.mode, "server");
  assert.equal(typeof status.serverId, "string");
  assert.equal((await get("/api/workspace")).status, 401);
  assert.equal((await get("/api/platform/plan-usage")).status, 401);
  assert.equal((await get("/api/intelligence")).status, 401);

  const home = await get("/");
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-type"), /text\/html/);
  const html = await home.text();
  assert.match(html, /<title>宙桥 QIAOZORA · 全球 AI 模型生态<\/title>/);
  assert.match(html, /<link rel="icon" type="image\/png" sizes="192x192" href="\.\/qiaozora\.png"\s*\/?>/);

  for (const [path, mime] of [
    ["/app.js", "javascript"],
    ["/core.js", "javascript"],
    ["/sync.js", "javascript"],
    ["/auth.js", "javascript"],
    ["/auth.css", "text/css"],
    ["/public-home.css", "text/css"],
    ["/public-home.js", "javascript"],
    ["/model-universe.js", "javascript"],
    ["/model-logos/gemini.svg", "image/svg+xml"],
    ["/model-logos/kling.svg", "image/svg+xml"],
    ["/intel.js", "javascript"],
    ["/intel.css", "text/css"],
    ["/styles.css", "text/css"],
    ["/new-chat-tools.css", "text/css"],
    ["/new-chat-tools.js", "javascript"],
    ["/new-chat-voice.js", "javascript"],
    ["/recycle-bin.css", "text/css"],
    ["/recycle-bin.js", "javascript"],
    ["/recycle-bin-core.js", "javascript"],
    ["/home.css", "text/css"],
    ["/settings.css", "text/css"],
    ["/settings-view.js", "javascript"],
    ["/plan-quota.css", "text/css"],
    ["/plan-quota.js", "javascript"],
    ["/home-orbit.webp", "image/webp"],
    ["/creation.css", "text/css"],
    ["/data-center.css", "text/css"],
    ["/creation-art.webp", "image/webp"],
    ["/utility-pages.css", "text/css"],
    ["/brand.js", "javascript"],
    ["/qiaozora.png", "image/png"],
    ["/favicon.svg", "image/svg+xml"],
  ]) {
    const asset = await get(path);
    assert.equal(asset.status, 200, path);
    assert.ok(asset.headers.get("content-type").includes(mime), path);
    assert.ok((await asset.arrayBuffer()).byteLength > 0, path);
  }

  for (const path of ["/.env", "/.git/config", "/src/server.js", "/package.json"]) {
    assert.equal((await get(path)).status, 404, path);
  }
  const head = await get("/", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await get("/api/health", { method: "POST" })).status, 405);
  console.log(`容器 HTTP 验收通过：${base}`);
} catch (error) {
  console.error(`容器 HTTP 验收失败：${error.message}`);
  process.exitCode = 1;
}
