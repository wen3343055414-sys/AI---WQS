import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { recordLegacyDemoExchange as recordExchange } from "./legacy-history-fixture.js";
import { RECYCLE_RETENTION_MS } from "../qiaozora-frontend/public/recycle-bin-core.js";
import { WorkspaceStore } from "../qiaozora-backend/src/store.js";

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "wqs-recycle-"));
  const store = new WorkspaceStore(directory);
  t.after(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const userId = store.setup("fixture-recycle-password").id;
  return { store, userId };
}

test("recycling a turn and its conversation keeps tasks and restores the original message order", async t => {
  const { store, userId } = await fixture(t);
  const original = store.read(userId);
  const { state } = original;
  const sessionId = recordExchange(state, "", "First turn", "AI 对话", "2026-10-01T02:00:00.000Z");
  const messageId = state.sessions[0].messages[0].id;
  const firstTask = state.tasks[0];
  firstTask.userMessageId = messageId;
  recordExchange(state, sessionId, "Second turn", "AI 对话", "2026-10-01T03:00:00.000Z");
  const originalMessages = structuredClone(state.sessions[0].messages);
  const saved = store.save(state, original.revision, userId);

  const target = { type: "message", sessionId, id: messageId };
  assert.throws(() => store.recycleWorkspaceItem(userId, original.revision, target), { code: "revision_conflict" });
  assert.deepEqual(store.recycleBin.list(userId, 0).items, []);
  const moved = store.recycleWorkspaceItem(userId, saved.revision, target);
  assert.deepEqual(moved.state.sessions[0].messages, originalMessages.slice(2));
  assert.equal(moved.state.tasks.length, 1);
  const [turn] = store.recycleBin.list(userId, 0).items;
  assert.equal(turn.kind, "message");
  assert.equal(turn.source, state.sessions[0].title);
  assert.equal(turn.expiresAt - turn.deletedAt, RECYCLE_RETENTION_MS);
  assert.equal(turn.payload, undefined);

  const removed = store.recycleWorkspaceItem(userId, moved.revision, { type: "session", id: sessionId });
  assert.equal(removed.state.sessions.length, 0);
  assert.equal(removed.state.tasks.length, 0);
  assert.throws(() => store.restoreRecycledItem(userId, removed.revision, turn.id), { code: "session_missing" });
  const conversation = store.recycleBin.list(userId, 0).items.find(item => item.kind === "session");
  const restored = store.restoreRecycledItem(userId, removed.revision, conversation.id);
  assert.deepEqual(restored.state.sessions[0].messages, originalMessages.slice(2));
  const together = store.restoreRecycledItem(userId, restored.revision, turn.id);
  assert.deepEqual(together.state.sessions[0].messages, originalMessages);
  assert.ok(together.state.tasks.some(task => task.id === firstTask.id));
  assert.deepEqual(store.recycleBin.list(userId, 0).items, []);
  assert.throws(() => store.restoreRecycledItem(userId, together.revision, turn.id), { code: "recycle_missing" });
});

test("expiration is inclusive at 90 days and preserves newer entries and live records", async t => {
  const { store, userId } = await fixture(t);
  const { state, revision } = store.read(userId);
  const document = { id: "doc-1", name: "Notes.md", tag: "", createdAt: "2026-10-01T03:00:00.000Z",
    size: 11, kind: "text", content: "Basic notes" };
  state.documents.push(document);
  const saved = store.save(state, revision, userId);
  const removed = store.recycleWorkspaceItem(userId, saved.revision, { type: "document", id: document.id });
  assert.deepEqual(removed.state.documents, []);
  const [entry] = store.recycleBin.list(userId, 0).items;
  const restored = store.restoreRecycledItem(userId, removed.revision, entry.id);
  assert.deepEqual(restored.state.documents, [document]);
  assert.deepEqual(store.recycleBin.list(userId, 0).items, []);

  store.recycleWorkspaceItem(userId, restored.revision, { type: "document", id: document.id });
  const [deleted] = store.recycleBin.list(userId, 0).items;
  const source = { sessionId: "fixture", sessionTitle: "Archive source", simple: false };
  const bytes = Buffer.from("fixture archive bytes");
  const materialId = store.materials.id(source, "archive", 0, "reply");
  store.materials.save(userId, materialId, { data: bytes, name: "bundle.zip", mime: "application/zip" },
    source, "reply", document.createdAt);
  assert.equal(store.recycleMaterial(userId, materialId), true);
  store.db.prepare("UPDATE recycle_bin SET deleted_at=? WHERE user_id=? AND id=?").run(deleted.deletedAt + 1000, userId, materialId);

  assert.equal(store.recycleBin.purge(deleted.expiresAt - 1), 0);
  assert.ok(store.recycleBin.get(userId, deleted.id, deleted.expiresAt - 1));
  assert.equal(store.recycleBin.get(userId, deleted.id, deleted.expiresAt), undefined);
  assert.equal(store.recycleBin.purge(deleted.expiresAt), 1);
  assert.equal(store.db.prepare("SELECT COUNT(*) AS count FROM recycle_bin").get().count, 1);
  assert.ok(store.recycleBin.get(userId, materialId, deleted.expiresAt));

  assert.equal(store.recycleBin.purge(deleted.expiresAt + 1000), 1);
  assert.equal(store.materials.get(userId, materialId), undefined);
  assert.equal(store.materials.save(userId, materialId, { data: bytes, name: "bundle.zip" }, source, "reply", document.createdAt), null);
  assert.deepEqual(store.read(userId).state.documents, []);
});
