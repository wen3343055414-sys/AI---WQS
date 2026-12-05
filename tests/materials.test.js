import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beginChat, chatMessages, finishChat, removeSession } from "../qiaozora-frontend/public/core.js";
import { WorkspaceStore } from "../qiaozora-backend/src/store.js";
import { createApi } from "../qiaozora-backend/src/api.js";
import { pluginFiles, saveConversationFiles } from "../qiaozora-backend/src/material-assets.js";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHQsAAAAASUVORK5CYII=", "base64");

test("both conversation entry points archive real files by account without replaying or deleting the source archive", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "wqs-materials-"));
  const store = new WorkspaceStore(directory);
  const owner = store.setup("fixture-material-password");
  const other = store.register({ account: "other", email: "other@example.test", password: "fixture-other-password" });
  const cookies = { owner: "wqs_session=" + store.createSession(owner.id), other: "wqs_session=" + store.createSession(other.id) };
  const video = Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109]);
  const attach = (name, mime, data) => ({ name, mime, data: data.toString("base64") });
  const fence = "\x60".repeat(3);
  const api = createApi(store, "materials-test", { chat: async input => ({
    requestId: input.requestId, model: "fixture", finishReason: "stop",
    content: ["生成结果", fence + 'markdown filename="计划.md"', "# 交付清单", fence, fence + "js", "42", fence].join("\n"),
    files: [attach("插图.png", "image/png", png), attach("成片.mp4", "application/octet-stream", video),
      attach("合同.pdf", "application/pdf", Buffer.from("%PDF test")),
      attach("素材.zip", "application/zip", Buffer.from("archive bytes"))],
  }) });
  const server = createServer((request, response) => api(request, response, new URL(request.url, "http://localhost").pathname, (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const request = (route, { account = "owner", method = "GET", body, headers = {} } = {}) => fetch(base + route, {
    method, headers: { Cookie: cookies[account], ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const list = async (account = "owner") => (await (await request("/api/materials", { account })).json()).items;
  const { state, revision } = store.read(owner.id);
  const simple = beginChat(state, "", "生成新对话资料");
  const ai = beginChat(state, "", "生成 AI 对话资料");
  const simpleSession = state.sessions.find(session => session.id === simple.sessionId);
  simpleSession.simple = true;
  simpleSession.messages[0].attachments = [{ name: "输入说明.txt", mime: "text/plain", data: "原始说明" }];
  let saved = store.save(state, revision, owner.id);
  const inputFor = started => {
    const task = state.tasks.find(item => item.id === started.taskId);
    return { userId: owner.id, requestId: task.requestId, assistant: "general",
      messages: chatMessages(state.sessions.find(item => item.id === task.sessionId), task.userMessageId) };
  };
  for (const started of [simple, ai]) {
    const input = inputFor(started);
    const response = await request("/api/chat", { method: "POST", body: input });
    assert.equal(response.status, 200);
    const reply = await response.json();
    assert.equal(reply.artifacts.length, 5);
    assert.equal(reply.files, undefined);
    finishChat(state, started.taskId, reply);
    const replay = await request("/api/chat", { method: "POST", body: input });
    assert.deepEqual((await replay.json()).artifacts, reply.artifacts);
  }
  saved = store.save(state, saved.revision, owner.id);
  const items = await list();
  assert.equal(items.length, 11);
  assert.ok(items.some(item => item.name === "输入说明.txt" && item.origin === "upload" && item.simple));
  assert.ok(items.some(item => item.name === "计划.md" && item.kind === "document" && !item.simple && item.sessionId === ai.sessionId));
  const videoItem = items.find(item => item.simple && item.kind === "video");
  assert.equal(videoItem.mime, "video/mp4");
  store.db.prepare("UPDATE user_materials SET mime='application/octet-stream',kind='file' WHERE user_id=? AND id=?").run(owner.id, videoItem.id);
  assert.equal((await list()).find(item => item.id === videoItem.id).kind, "video");
  const pathFor = item => "/api/materials/" + item.id;
  const range = await request(pathFor(videoItem), { headers: { Range: "bytes=4-7" } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-type"), "video/mp4");
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), video.subarray(4, 8));
  const picture = items.find(item => item.kind === "image");
  const downloaded = await request(pathFor(picture) + "?download=1");
  assert.match(downloaded.headers.get("content-disposition"), /^attachment/);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), png);
  assert.deepEqual(await list("other"), []);
  assert.equal((await request(pathFor(picture), { account: "other" })).status, 404);

  const pluginSource = store.chatMaterialSource(owner.id, inputFor(ai).requestId);
  const mcp = pluginFiles({ content: [{ type: "resource",
    resource: { uri: "fixture://素材", name: "插件说明.txt", mimeType: "text/plain", text: "插件返回的全文" },
  }] });
  const plugin = await saveConversationFiles(store, owner.id, pluginSource, "fixture-invocation-1", "plugin", mcp);
  assert.equal(plugin.files.length, 1);
  assert.equal(await (await request(pathFor(plugin.files[0]))).text(), "插件返回的全文");

  assert.equal((await request(pathFor(videoItem), { method: "DELETE", body: { userId: owner.id } })).status, 200);
  const replay = await request("/api/chat", { method: "POST", body: inputFor(simple) });
  assert.ok(!(await replay.json()).artifacts.some(file => file.id === videoItem.id));
  removeSession(state, simple.sessionId);
  store.save(state, saved.revision, owner.id);
  const anotherInstance = new WorkspaceStore(directory);
  try {
    const persisted = anotherInstance.listMaterials(owner.id);
    assert.ok(persisted.some(item => item.name === "输入说明.txt" && item.sessionId === simple.sessionId));
    assert.ok(persisted.some(item => item.id === plugin.files[0].id));
    assert.ok(!persisted.some(item => item.id === videoItem.id));
  } finally { anotherInstance.close(); }

  const [deletedVideo] = (await (await request("/api/recycle-bin")).json()).items;
  assert.equal(deletedVideo.id, videoItem.id);
  assert.equal(deletedVideo.kind, "video");
  assert.equal(deletedVideo.title, "成片.mp4");
  assert.equal(deletedVideo.data, undefined);
  assert.deepEqual((await (await request("/api/recycle-bin", { account: "other" })).json()).items, []);
  const restorePath = "/api/recycle-bin/" + videoItem.id + "/restore";
  const otherRestore = await request(restorePath, { account: "other", method: "POST", body: { userId: other.id, baseRevision: 0 } });
  assert.equal(otherRestore.status, 404);
  const restore = await request(restorePath, { method: "POST", body: { userId: owner.id } });
  assert.equal(restore.status, 200);
  const recovered = await request(pathFor(videoItem), { headers: { Range: "bytes=4-7" } });
  assert.equal(recovered.status, 206);
  assert.deepEqual(Buffer.from(await recovered.arrayBuffer()), video.subarray(4, 8));
  assert.deepEqual((await (await request("/api/recycle-bin")).json()).items, []);
});
