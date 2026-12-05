import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { beginChatPlan, createInitialState, roomHistory, uid } from "../qiaozora-frontend/public/core.js";
import { TaskOrchestrator, readAssignments } from "../qiaozora-backend/src/chat-orchestrator.js";
import { WorkspaceStore } from "../qiaozora-backend/src/store.js";

const models = [
  { key: "model_architect", name: "架构 Agent", id: "fixture-architect", provider: "fixture", imageInput: true },
  { key: "model_reviewer", name: "审校 Agent", id: "fixture-reviewer", provider: "fixture" },
  { key: "model_private", name: "分析 Agent", id: "fixture-private", provider: "fixture" },
];
const setup = { mode: "collaborate", leadKey: models[0].key, members: [
  { modelKey: models[0].key, role: "planning" },
  { modelKey: models[1].key, role: "review" },
  { modelKey: models[2].key, role: "analysis", history: "latest", share: false },
] };
const plan = { tasks: [
  { index: 0, assignment: "制定架构方案", dependsOn: [] },
  { index: 1, assignment: "验证架构方案", dependsOn: [0] },
  { index: 2, assignment: "整理私有备忘", dependsOn: [] },
] };
const output = content => ({ content, model: "fixture-chat", finishReason: "stop" });

test("shared transcript honors retrieval scope, private replies and member selection", () => {
  const state = createInitialState();
  const { sessionId } = beginChatPlan(state, "", "第一轮", "AI 对话", setup, models);
  const session = state.sessions.find(item => item.id === sessionId);
  const createdAt = new Date().toISOString();
  session.messages.push(
    { id: uid("message"), role: "assistant", content: "仅最后成员可读的备忘", createdAt,
      author: { modelKey: models[2].key, name: "Private", share: false } },
    { id: uid("message"), role: "assistant", content: "第一轮共享方案", createdAt,
      author: { modelKey: models[0].key, name: "Architect" } },
  );
  const { taskId } = beginChatPlan(state, sessionId, "第二轮", "AI 对话", setup, models, [models[0].key, models[1].key]);
  const task = state.tasks.find(item => item.id === taskId);
  assert.equal(task.chatPlan.mode, "group");
  assert.equal(task.chatPlan.steps.length, 2);
  const shared = roomHistory(session, task.userMessageId, { ...setup.members[1], history: "shared" });
  const own = roomHistory(session, task.userMessageId, { ...setup.members[2], history: "own" });
  const latest = roomHistory(session, task.userMessageId, setup.members[2]);
  assert.match(JSON.stringify(shared), /第一轮共享方案/);
  assert.doesNotMatch(JSON.stringify(shared), /私有|备忘/);
  assert.match(JSON.stringify(own), /仅最后成员可读的备忘/);
  assert.doesNotMatch(JSON.stringify(own), /共享方案/);
  assert.deepEqual(latest.map(item => item.content), ["第二轮"]);
});

test("planner accepts a bounded acyclic graph and rejects a dependency cycle", () => {
  assert.deepEqual(readAssignments(JSON.stringify(plan), models).map(task => task.dependsOn), [[], [0], []]);
  const invalid = structuredClone(plan);
  invalid.tasks[0].dependsOn = [1];
  assert.equal(readAssignments(JSON.stringify(invalid), models), null);
});

test("server dispatches real requests, passes permitted dependencies, persists and stops runs by account", async t => {
  const directory = mkdtempSync(path.join(tmpdir(), "wqs-chat-center-"));
  let store = new WorkspaceStore(directory);
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
  const owner = store.setup("fixture-workbench-password");
  const stranger = store.register({ account: "roomFixture", email: "room@example.test", password: "fixture-other-password" });
  const calls = [];
  let active = 0, peak = 0;
  const fixture = { async chat(input, account, source, options) {
    const prompt = input.messages.at(-1).content;
    calls.push({ ...input, account, source, prompt });
    if (prompt.includes("主控 Agent。把用户目标")) return { ...output(JSON.stringify(plan)), requestId: input.requestId };
    active++;
    peak = Math.max(active, peak);
    try {
      options.onDelta?.("真实片段");
      await delay(prompt.includes("停止联调") ? 8000 : 35, undefined, { signal: options.signal });
      const content = prompt.includes("整合成员交付") ? "最终联调交付" :
        input.modelKey === models[0].key ? "共享架构交付" : input.modelKey === models[1].key ? "共享审校交付" : "保密分析结果";
      return { ...output(content), requestId: input.requestId, modelKey: input.modelKey };
    } finally { active--; }
  } };
  const runner = new TaskOrchestrator(store, fixture, { search: async () => [
    { title: "联调来源", url: "https://zh.wikipedia.org/?curid=1", extract: "公开来源内容" },
  ] });
  const enqueue = (content, mode, sessionId, web = false) => {
    const { state, revision } = store.read(owner.id);
    const result = beginChatPlan(state, sessionId, content, "AI 对话", { ...setup, mode }, models);
    state.tasks[0].roomOptions = { web, deep: true };
    store.save(state, revision, owner.id);
    return result;
  };
  const turn = enqueue("制作联调网站", "collaborate", undefined, true);
  const started = runner.start(owner, turn.taskId);
  assert.equal(started.status, "running");
  assert.throws(() => runner.get(stranger.id, turn.taskId), { status: 404 });
  assert.equal(runner.start(owner, turn.taskId).id, turn.taskId);
  await runner.operations.get(runner.key(owner.id, turn.taskId)).operation;
  const success = runner.get(owner.id, turn.taskId);
  assert.equal(success.status, "success");
  assert.equal(success.planner.usedModel, true);
  assert.equal(success.references[0].title, "联调来源");
  assert.equal(calls.length, 5);
  assert.equal(peak, 2);
  assert.ok(calls.every(call => call.account === owner.id && call.source === "chat" && call.deep));
  const review = calls.find(call => call.modelKey === models[1].key);
  const summary = calls.at(-1);
  assert.match(review.prompt, /共享架构交付/);
  assert.match(summary.prompt, /共享审校交付/);
  assert.doesNotMatch(summary.prompt, /保密分析结果/);
  const stopped = enqueue("停止联调", "group", turn.sessionId);
  runner.start(owner, stopped.taskId);
  const operation = runner.operations.get(runner.key(owner.id, stopped.taskId)).operation;
  runner.stop(owner.id, stopped.taskId);
  await operation;
  assert.equal(runner.get(owner.id, stopped.taskId).status, "cancelled");
  store.close();
  store = new WorkspaceStore(directory);
  const reopened = new TaskOrchestrator(store, fixture);
  assert.equal(reopened.get(owner.id, turn.taskId).steps.at(-1).result.content, "最终联调交付");
  const { state, revision } = store.read(owner.id);
  state.tasks = [];
  store.save(state, revision, owner.id);
  assert.throws(() => reopened.get(owner.id, turn.taskId), { status: 404 });
});
