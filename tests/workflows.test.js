import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInitialState, validateState, uid, saveTodo } from "../qiaozora-frontend/public/core.js";
import { canConnectWorkflow, projectWorkflow, validateWorkflow, workflowPosition } from "../qiaozora-frontend/public/workflow-core.js";
import { WorkspaceStore } from "../qiaozora-backend/src/store.js";
import { createApi } from "../qiaozora-backend/src/api.js";
import { WorkflowRunner } from "../qiaozora-backend/src/workflows.js";
import { AutomationCenter } from "../qiaozora-backend/src/automation.js";

const modelConfig = {
  ready: true, model: "规划模型", defaultModelKey: "model_a",
  models: [{ key: "model_a", name: "设计模型" }, { key: "model_b", name: "开发模型" }],
};
const example = () => projectWorkflow("workflow-example", () => uid("node"), "项目开发", "制作一个可访问的项目首页。", ["model_a", "model_b"]);

test("workflow graphs validate their positions, links, models, and optional state field", () => {
  const flow = example(), state = createInitialState();
  delete state.workflows;
  assert.equal(validateState(state), true);
  state.workflows = [flow];
  assert.equal(validateState(state), true);
  assert.deepEqual(workflowPosition(-4, 900), { x: 0, y: 572 });
  assert.equal(canConnectWorkflow(flow, flow.nodes[4].id, flow.nodes[0].id), false);
  assert.equal(canConnectWorkflow(flow, flow.nodes[1].id, flow.nodes[0].id), false);
  assert.equal(canConnectWorkflow(flow, flow.nodes[0].id, flow.nodes[1].id), false);
  const invalid = structuredClone(flow);
  invalid.edges.push({ from: invalid.nodes[4].id, to: invalid.nodes[0].id });
  assert.equal(validateWorkflow(invalid), false);
  invalid.edges.pop();
  invalid.nodes[1].x = -1;
  assert.equal(validateWorkflow(invalid), false);
  invalid.nodes[1].x = 0;
  invalid.nodes[1].modelKey = "https://example.test";
  assert.equal(validateWorkflow(invalid), false);
});

test("workflow API runs independent models together, passes their outputs downstream and isolates accounts", async t => {
  const directory = await mkdtemp(join(tmpdir(), "wqs-workflows-"));
  const store = new WorkspaceStore(directory);
  const owner = store.setup("workflow-fixture-password");
  const other = store.register({ account: "alternate", email: "alternate@example.test", password: "another-fixture-password" });
  const ownerCookie = "wqs_session=" + store.createSession(owner.id);
  const otherCookie = "wqs_session=" + store.createSession(other.id);

  const flow = example();
  const { state, revision } = store.read(owner.id);
  state.workflows = [flow];
  const saved = store.save(state, revision, owner.id);

  const calls = [];
  const model = {
    config: async () => modelConfig,
    chat(input, userId) {
      assert.equal(userId, owner.id);
      const title = input.messages[0].content.match(/\n\n任务 ([^\n]+)/)[1];
      return new Promise(resolve => calls.push({
        input, title, release: () => resolve({ content: title + "的交付", model: input.modelKey, usage: { totalTokens: 30 } }),
      }));
    },
  };
  const api = createApi(store, "workflow-test", model);
  const server = createServer((req, res) => api(req, res, new URL(req.url, "http://localhost").pathname, (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const url = "http://127.0.0.1:" + server.address().port + "/api/workflows/" + flow.id + "/run";
  const post = (body, cookie = ownerCookie, suffix = "") => fetch(url + suffix, {
    method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const run = async () => (await (await fetch(url, { headers: { Cookie: ownerCookie } })).json()).run;
  const until = async check => {
    const end = Date.now() + 3000;
    while (!await check()) {
      if (Date.now() > end) assert.fail("workflow did not reach the expected state");
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const start = { userId: owner.id, requestId: uid("run"), revision: saved.revision };
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Cookie: otherCookie } })).status, 404);
  assert.equal((await post(start, otherCookie)).status, 401);
  assert.equal((await post({ ...start, revision: 0 })).status, 409);
  const response = await post(start);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).run.id, start.requestId);
  assert.equal(calls.length, 1);
  calls[0].release();
  await until(() => calls.length === 3);
  assert.deepEqual(calls.slice(1).map(call => call.input.modelKey), ["model_a", "model_b"]);
  assert.equal((await run()).nodes.filter(node => node.status === "running").length, 2);
  assert.match(calls[1].input.messages[0].content, /需求规划的交付/);
  assert.match(calls[2].input.messages[0].content, /需求规划的交付/);
  calls[2].release();
  await until(async () => (await run()).nodes.find(node => node.title === "功能开发").status === "success");
  assert.equal(calls.length, 3);
  calls[1].release();
  await until(() => calls.length === 4);
  assert.match(calls[3].input.messages[0].content, /界面设计的交付[\s\S]*功能开发的交付/);
  calls[3].release();
  await until(() => calls.length === 5);
  calls[4].release();
  await until(async () => (await run()).status === "success");
  assert.equal((await run()).nodes.reduce((sum, node) => sum + node.tokens, 0), 150);
  const replay = await post(start);
  assert.equal((await replay.json()).run.status, "success");
  assert.equal(calls.length, 5);

  const second = await post({ ...start, requestId: uid("run") });
  const secondRun = (await second.json()).run;
  assert.ok(secondRun);
  assert.equal(calls.length, 6);
  const stopped = await post({ userId: owner.id, runId: secondRun.id }, ownerCookie, "/stop");
  assert.equal((await stopped.json()).run.status, "stopping");
  calls[5].release();
  await until(async () => (await run()).status === "cancelled");
  assert.equal(calls.length, 6);
  assert.equal((await run()).nodes.filter(node => node.status === "cancelled").length, 4);
  const automationUrl = new URL("/api/automation", url);
  const responseOwner = await fetch(automationUrl, { headers: { Cookie: ownerCookie } });
  const history = await responseOwner.json();
  assert.equal(responseOwner.status, 200);
  assert.equal(history.total, 2);
  assert.deepEqual(history.runs.map(item => item.status), ["cancelled", "success"]);
  const recordUrl = new URL("/api/automation/runs/" + start.requestId, url);
  const recorded = await fetch(recordUrl, { headers: { Cookie: ownerCookie } });
  assert.equal((await recorded.json()).run.nodes[0].output, "需求规划的交付");
  assert.equal((await fetch(recordUrl, { headers: { Cookie: otherCookie } })).status, 404);
});

test("automation schedules and workspace triggers queue owned work and keep past outputs for replay", async t => {
  const directory = await mkdtemp(join(tmpdir(), "wqs-automation-"));
  const store = new WorkspaceStore(directory);
  const owner = store.setup("automation-fixture-password");
  const other = store.register({ account: "other", email: "other@example.test", password: "automation-test-only" });
  t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });

  const flow = example();
  const { state, revision } = store.read(owner.id);
  state.workflows = [flow];
  const saved = store.save(state, revision, owner.id);
  const calls = [];
  const model = { config: async () => modelConfig, async chat(input, userId) {
    calls.push({ input, userId });
    return { content: "交付内容", model: input.modelKey, usage: { totalTokens: 4 } };
  }};
  const runner = new WorkflowRunner(store, model);
  const automation = new AutomationCenter(store, runner);
  const time = Date.parse("2035-01-03T00:00:00Z");
  const first = Date.parse("2035-01-05T00:30:00Z");
  const common = { workflowId: flow.id, enabled: true, goal: "" };
  const once = automation.update(owner.id, "", { ...common, kind: "schedule", name: "定时交付",
    repeat: "once", firstAt: "2035-01-05T08:30", goal: "生成一份项目周报。" }, time);
  assert.equal(once.firstAt, first);
  const trigger = automation.update(owner.id, "", { ...common, kind: "trigger", name: "新增待办后执行", event: "todo" }, time);
  assert.throws(() => automation.update(other.id, once.id, { ...common, kind: "schedule", name: "跨账号" }), { code: "automation_rule_missing" });
  const untilIdle = async () => {
    const deadline = Date.now() + 3000;
    while (runner.active) {
      if (Date.now() > deadline) assert.fail("automation run did not complete");
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };

  await automation.tick(first - 1);
  assert.equal(calls.length, 0);
  await automation.tick(first);
  await untilIdle();
  await automation.tick(first + 5000);
  assert.equal(calls.length, flow.nodes.length);
  assert.match(calls[0].input.messages[0].content, /生成一份项目周报。/);
  const list = automation.list(owner.id, { source: "schedule" });
  assert.equal(list.total, 1);
  assert.equal(list.runs[0].status, "success");
  assert.equal(list.runs[0].completed, flow.nodes.length);
  assert.equal(list.runs[0].tokens, flow.nodes.length * 4);
  assert.equal(list.rules.find(rule => rule.id === once.id).enabled, false);
  const scheduledRun = runner.runRecord(owner.id, list.runs[0].id);
  assert.ok(scheduledRun.nodes[1].upstream.includes(flow.nodes[0].title));

  saveTodo(state, "", { title: "自动化回归验收", notes: "" }, new Date(time).toISOString());
  assert.ok(validateState(state));
  assert.throws(() => store.save(state, revision, owner.id, automation.workspaceHook(owner.id)), { code: "revision_conflict" });
  assert.equal(automation.list(owner.id).queued.length, 0);
  const next = store.save(state, saved.revision, owner.id, automation.workspaceHook(owner.id));
  store.save(state, next.revision, owner.id, automation.workspaceHook(owner.id));
  assert.equal(automation.list(owner.id).queued.length, 1);
  assert.equal(automation.list(owner.id).queued[0].ruleId, trigger.id);
  await automation.tick(first + 10000);
  await untilIdle();
  assert.equal(calls.length, flow.nodes.length * 2);
  assert.ok(calls.every(call => call.userId === owner.id));
  assert.equal(automation.list(owner.id, { source: "todo" }).total, 1);
  assert.equal(runner.runRecord(owner.id, scheduledRun.id).nodes[0].output, "交付内容");
  assert.equal(automation.list(other.id).total, 0);
  assert.equal(runner.runRecord(other.id, scheduledRun.id), null);
  assert.throws(() => automation.runNow(other.id, trigger.id), { code: "automation_rule_missing" });
});

test("工作流画布重新设计：进度环、状态徽标、流动连线与悬浮缩放保留", async () => {
  const { readFile } = await import("node:fs/promises");
  const [css, js] = await Promise.all([
    readFile(new URL("../qiaozora-frontend/public/workflows.css", import.meta.url), "utf8"),
    readFile(new URL("../qiaozora-frontend/public/workflows.js", import.meta.url), "utf8"),
  ]);
  for (const token of [".flow-progress-ring", "conic-gradient(var(--primary)",
    ".flow-edge.is-live", "@keyframes flow-dash", ".flow-node-state",
    'data-status="running"] .flow-node-state', ".flow-zoom {",
    "border-radius: 999px", ".flow-unsaved", "prefers-reduced-motion", ".flow-canvas-empty:not(.flow-empty-state)"])
    assert.ok(css.includes(token), `workflows.css 缺少 ${token}`);
  for (const token of [".flow-breadcrumb", ".flow-title-dot", ".flow-stage-note",
    ".flow-inspector-node", ".flow-count", "url(#flow-edge-grad)", "backdrop-filter"])
    assert.ok(css.includes(token), `workflows.css 缺少 v3 ${token}`);
  for (const token of ["flow-progress-ring", "is-live", "data-flow-unsaved", "flow-stage-add",
    "flow-breadcrumb", "data-flow-title-dot", "flow-stage-note", "data-flow-count", "flow-edge-grad"])
    assert.ok(js.includes(token), `workflows.js 缺少 ${token}`);
  // 呈现层不写死颜色：新设计块只引用主题变量。
  const block = css.slice(css.indexOf("工作流画布重新设计"));
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, "画布新设计不得写死色值");
});
