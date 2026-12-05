import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApi } from "../src/api.js";
import { apiBoundary } from "../src/http/boundary.js";
import { publicWorkbenchMethods, workbenchOpenApi } from "../src/http/contract.js";
import { WorkspaceStore } from "../src/store.js";

test("versioned and legacy API paths share authentication, revisions and conflict errors", async t => {
  const data = await mkdtemp(join(tmpdir(), "qiaozora-contract-"));
  const store = new WorkspaceStore(data);
  const trusted = "https://frontend.example";
  const denied = "https://another.example";
  const api = createApi(store, "backend-fixture", {}, { boundary: apiBoundary({ origins: trusted, sameSite: "Strict", secure: true }) });
  const server = createServer(async (req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(req.method === "HEAD" ? undefined : JSON.stringify(body));
    };
    if (!await api(req, res, new URL(req.url, "http://localhost").pathname, json)) json(404, {});
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    store.close();
    await rm(data, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const request = (route, init) => fetch(base + route, init);
  const preflight = {
    method: "OPTIONS",
    headers: { Origin: trusted, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type" },
  };
  const accepted = await request("/api/v1/workspace", preflight);
  assert.equal(accepted.status, 204);
  assert.equal(accepted.headers.get("access-control-allow-origin"), trusted);
  assert.equal(accepted.headers.get("access-control-allow-credentials"), "true");
  assert.match(accepted.headers.get("vary"), /Access-Control-Request-Headers/);
  for (const headers of [{ ...preflight.headers, Origin: denied }, { ...preflight.headers, "Access-Control-Request-Headers": "x-unneeded" }]) {
    assert.equal((await request("/api/v1/workspace", { ...preflight, headers })).status, 403);
  }
  const bearer = { ...preflight, headers: { ...preflight.headers, "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization, content-type" } };
  const completions = await request("/api/v1/chat/completions", bearer);
  assert.equal(completions.status, 204);
  assert.match(completions.headers.get("access-control-allow-headers"), /Authorization/);
  assert.equal((await request("/api/v1/chat", bearer)).status, 403);
  const unmatched = await request("/api/v2/health");
  assert.equal(unmatched.status, 404);
  assert.equal((await unmatched.json()).error, "api_version_unsupported");
  const specification = await request("/api/v1/openapi.json");
  assert.equal(specification.headers.get("x-qiaozora-api-version"), "1");
  assert.ok(specification.headers.get("x-request-id"));
  assert.deepEqual(await specification.json(), workbenchOpenApi);

  const payload = { account: "version_fixture", email: "version@example.test", password: "temporary-fixture-password" };
  const register = await request("/api/v1/register", { method: "POST",
    headers: { "Content-Type": "application/json", Origin: trusted, "Sec-Fetch-Site": "cross-site" },
    body: JSON.stringify(payload) });
  assert.equal(register.status, 201);
  const { user } = await register.json();
  const session = register.headers.get("set-cookie");
  assert.match(session, /HttpOnly; SameSite=Strict; Path=\/; Max-Age=604800; Secure$/);
  const cookie = session.split(";")[0];
  const headers = { Cookie: cookie, Origin: trusted, "Content-Type": "application/json" };
  const legacy = await (await request("/api/workspace", { headers })).json();
  assert.equal(legacy.userId, user.id);
  assert.deepEqual(await (await request("/api/v1/workspace", { headers })).json(), legacy);
  const { state } = legacy;
  state.prompts[0].title = "Saved via API v1";
  const edit = { method: "PUT", headers, body: JSON.stringify({ state, userId: user.id, baseRevision: legacy.revision }) };
  assert.equal((await request("/api/v1/workspace", { ...edit, headers: { ...headers, Origin: denied } })).status, 403);
  assert.equal((await request("/api/v1/workspace", edit)).status, 200);
  const current = await (await request("/api/workspace", { headers })).json();
  assert.deepEqual(current.state, state);
  const conflict = await request("/api/workspace", edit);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "revision_conflict");
  assert.equal((await request("/api/v1/logout", { method: "POST", headers })).status, 200);
  assert.equal((await request("/api/workspace", { headers })).status, 401);
});

test("gateway allowance is limited to documented browser routes and methods", () => {
  assert.deepEqual(publicWorkbenchMethods("/api/v1/workflows/workflow-example/run"), ["GET", "HEAD", "POST"]);
  assert.deepEqual(publicWorkbenchMethods("/api/automation/rules/rule-" + "a".repeat(36) + "/run"), ["POST"]);
  assert.deepEqual(publicWorkbenchMethods("/api/v1/materials/material_" + "a".repeat(32)), ["GET", "HEAD", "DELETE"]);
  assert.deepEqual(publicWorkbenchMethods("/api/v1/chat/completions"), ["POST"]);
  assert.deepEqual(publicWorkbenchMethods("/api/v1/platform/orders"), ["GET", "POST"]);
  for (const route of ["/api/v1/setup", "/api/v1/model-providers", "/api/v2/status", "/api/v1/../status",
    "/api/internal/platform/users", "/api/v1/internal/platform/users", "/api/v1/console/users"]) {
    assert.equal(publicWorkbenchMethods(route), undefined);
  }
  assert.throws(() => apiBoundary({ sameSite: "None", secure: false }));
  assert.throws(() => apiBoundary({ origins: "https://frontend.example/a" }));
});
