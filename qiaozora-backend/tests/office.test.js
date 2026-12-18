import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import testRunner from "node:test";
import { createApi } from "../src/api.js";
import { OfficeLibrary } from "../src/office-library.js";
import { createOfficeApi } from "../src/office.js";
import { WorkspaceStore } from "../src/store.js";

const template = extension => readFile(new URL("../src/office-templates/blank." + extension, import.meta.url));
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const tokenFor = (secret, payload) => {
  const text = encode({ alg: "HS256", typ: "JWT" }) + "." + encode(payload);
  return text + "." + createHmac("sha256", secret).update(text).digest("base64url");
};

testRunner("Office files, signed editor sessions, and revision writes are scoped to the owning account", async context => {
  const directory = await mkdtemp(join(tmpdir(), "qiaozora-office-"));
  const store = new WorkspaceStore(directory);
  const library = new OfficeLibrary(store);
  const password = randomBytes(16).toString("hex");
  const first = store.setup(password), other = store.register({ account: "office-other", email: "office-other@example.test", password });
  const cookie = "wqs_session=" + store.createSession(first.id);
  const otherCookie = "wqs_session=" + store.createSession(other.id);
  const secret = randomBytes(32).toString("hex");
  const config = { secret, publicOrigin: "http://localhost:8880", internalOrigin: "http://office-docs", storageOrigin: "http://backend:3000" };
  const source = await template("docx");
  const saved = Buffer.concat([source, Buffer.from("office-fixture-save")]);
  const api = createApi(store, "fixture", {}, { officeOptions: { library, config, fetchImpl: async url => {
    if (url === "http://office-docs/healthcheck") return new Response("true");
    assert.equal(url, "http://office-docs/cache/files/edited.docx");
    return new Response(saved);
  } } });
  const server = createServer(async (req, res) => {
    const json = (status, value) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };
    if (!await api(req, res, new URL(req.url, "http://localhost").pathname, json)) json(404, {});
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const get = (route, auth = cookie) => fetch(origin + route, { headers: { Cookie: auth } });
  const post = (route, body, auth = cookie) => fetch(origin + route, { method: "POST", body: JSON.stringify(body),
    headers: { Cookie: auth, "Content-Type": "application/json" } });
  assert.equal((await get("/api/v1/office", "")).status, 401);
  const created = await Promise.all(["docx", "xlsx", "pptx", "pdf"].map(async extension => {
    const response = await post("/api/v1/office/files", { userId: first.id, name: "办公回归", extension });
    assert.equal(response.status, 201);
    const file = await response.json();
    const download = await get("/api/office/files/" + file.id + "/download");
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), await template(extension));
    return file;
  }));
  const file = created[0], route = "/api/office/files/" + file.id;
  assert.equal((await get(route, otherCookie)).status, 404);
  assert.equal((await post(route + "/rename", { userId: other.id, name: "未授权.docx" }, otherCookie)).status, 404);
  assert.equal((await post(route + "/rename", { userId: first.id, name: "wrong.xlsx" })).status, 400);
  assert.equal((await post(route + "/favorite", { userId: first.id, favorite: true })).status, 200);
  const provider = await (await get(route + "/editor")).json();
  assert.equal(provider.config.documentType, "word");
  assert.equal(provider.config.editorConfig.mode, "edit");
  assert.equal(provider.apiScript, config.publicOrigin + "/web-apps/apps/api/documents/api.js");
  const { document, editorConfig } = provider.config;
  const sourcePath = document.url.slice(config.storageOrigin.length);
  const callbackPath = editorConfig.callbackUrl.slice(config.storageOrigin.length);
  assert.deepEqual(Buffer.from(await (await get(sourcePath, "")).arrayBuffer()), source);
  assert.equal((await post(callbackPath, { status: 2, key: document.key }, "")).status, 403);
  const callback = status => post(callbackPath, { token: tokenFor(secret, { payload: { status,
    key: document.key, url: config.publicOrigin + "/cache/files/edited.docx" } }) }, "");
  assert.deepEqual(await (await callback(6)).json(), { error: 0 });
  assert.equal((await (await get(route)).json()).file.revision, 2);
  assert.equal((await (await get(route + "/editor")).json()).config.document.key, document.key);
  assert.deepEqual(await (await callback(2)).json(), { error: 0 });
  assert.deepEqual(await (await callback(2)).json(), { error: 0 });
  assert.notEqual((await (await get(route + "/editor")).json()).config.document.key, document.key);
  assert.equal((await get(sourcePath, "")).status, 403);
  assert.deepEqual((await (await get(route + "/history")).json()).versions.map(v => v.revision), [2, 1]);
  assert.deepEqual(Buffer.from(await (await get(route + "/download?revision=1")).arrayBuffer()), source);
  assert.deepEqual(Buffer.from(await (await get(route + "/download")).arrayBuffer()), saved);
  const copy = await (await post(route + "/restore-version", { userId: first.id, revision: 1 })).json();
  assert.notEqual(copy.id, file.id);
  assert.deepEqual(Buffer.from(await (await get("/api/office/files/" + copy.id + "/download")).arrayBuffer()), source);
  await post(route + "/trash", { userId: first.id });
  assert.equal((await get(route + "/download")).status, 404);
  await post(route + "/restore", { userId: first.id });
  assert.deepEqual(Buffer.from(await (await get(route + "/download")).arrayBuffer()), saved);
  const upload = async (name, body) => fetch(origin + "/api/office/upload?" + new URLSearchParams({ name, userId: first.id }),
    { method: "POST", body, headers: { Cookie: cookie, "Content-Type": "application/octet-stream" } });
  assert.equal((await upload("损坏的文档.docx", Buffer.from([0x50]))).status, 422);
  assert.equal((await upload("导入.docx", source)).status, 201);
  assert.equal((await (await get("/api/office", otherCookie)).json()).files.length, 0);
  const listing = await (await get("/api/office")).json();
  assert.equal(listing.editor, true, "editor is reported connected only after its health check answers");
  assert.equal(listing.editorState, "connected");
  assert.equal(listing.usage.files, listing.files.length);
  assert.ok(listing.usage.bytes >= listing.files.reduce((sum, entry) => sum + entry.size, 0),
    "usage bytes include revision history");
  assert.equal(listing.usage.maxFiles, 500);
  assert.equal(listing.usage.maxBytes, 512 * 1024 * 1024);
  assert.deepEqual((await (await get("/api/office", otherCookie)).json()).usage,
    { files: 0, bytes: 0, maxFiles: 500, maxBytes: 512 * 1024 * 1024 });
});

testRunner("Editor state distinguishes starting from unconfigured", async () => {
  const library = { list: () => [], usage: () => ({ files: 0, bytes: 0, maxFiles: 500, maxBytes: 512 * 1024 * 1024 }) };
  const call = async options => {
    const api = createOfficeApi(null, async () => ({}), { library, ...options });
    let body;
    await api.authenticated({ method: "GET" }, null, new URL("http://localhost/api/office"),
      (status, value) => { body = value; }, { id: "user-1" });
    return body;
  };
  const config = { secret: "x".repeat(32), publicOrigin: "http://localhost:8880",
    internalOrigin: "http://office-docs", storageOrigin: "http://backend:3000" };
  const starting = await call({ config, fetchImpl: async () => { throw new Error("not up yet"); } });
  assert.equal(starting.editor, false);
  assert.equal(starting.editorState, "starting",
    "a configured editor that has not answered is downloading or starting, not disconnected");
  const unconfigured = await call({ config: null });
  assert.equal(unconfigured.editorState, "unconfigured");
});
