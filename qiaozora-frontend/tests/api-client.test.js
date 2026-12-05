import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { apiFetch, normalizeApiBase } from "../public/api-client.js";
import { createFrontendServer } from "../scripts/serve.mjs";

test("public runtime configuration accepts versioned same-origin and explicit HTTPS origins", () => {
  assert.equal(normalizeApiBase(), "/api");
  assert.equal(normalizeApiBase("/api/v1"), "/api/v1");
  assert.equal(normalizeApiBase("https://api.example"), "https://api.example/api");
  assert.equal(normalizeApiBase("http://127.0.0.1:4000/api/v1"), "http://127.0.0.1:4000/api/v1");
  for (const value of ["//api.example", "https://api.example/other", "https://api.example/api?secret=1",
    "https://user:pass@api.example", "http://api.example", "javascript:alert(1)"]) assert.throws(() => normalizeApiBase(value));
});

test("the API client preserves the caller's timeout policy", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  await apiFetch("/api/model-settings/test", { method: "POST" });
  const signal = AbortSignal.timeout(10_000);
  await apiFetch("/api/workspace", { signal });
  assert.equal(fetch.mock.calls[0].arguments[1].signal, undefined);
  assert.equal(fetch.mock.calls[1].arguments[1].signal, signal);
  assert.equal(fetch.mock.calls[0].arguments[1].credentials, "include");
});

test("a frontend with no API process serves the original published HTML and static assets", async t => {
  const frontend = createFrontendServer({ version: "frontend-fixture" });
  const listening = once(frontend, "listening");
  frontend.listen(0, "127.0.0.1");
  await listening;
  t.after(() => new Promise(resolve => { frontend.close(resolve); frontend.closeAllConnections(); }));
  const base = "http://127.0.0.1:" + frontend.address().port;
  const response = await fetch(base);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /宙桥 QIAOZORA · 全球 AI 模型生态/);
  assert.equal((await fetch(base + "/api/status")).status, 404);
  assert.equal((await fetch(base + "/model-logos/gemini.svg")).status, 200);
  const config = await (await fetch(base + "/runtime-config.json")).json();
  assert.deepEqual(config, { apiBase: "/api", frontendVersion: "frontend-fixture" });
  for (const route of ["/admin/index.html", "/config.json", "/.env", "/src/server.js"]) {
    assert.equal((await fetch(base + route)).status, 404);
  }
});

test("the frontend proxy records the connected peer as the client address", async t => {
  const backend = createServer((request, response) => response.end(request.headers["x-qiaozora-client-ip"]));
  const address = async server => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
    return "http://127.0.0.1:" + server.address().port;
  };
  const frontend = await address(createFrontendServer({ api: await address(backend) }));
  const result = await fetch(frontend + "/api/v1/status", { headers: { "X-Qiaozora-Client-IP": "192.0.2.8" } });
  assert.equal(result.status, 200);
  assert.equal(await result.text(), "127.0.0.1");
});
