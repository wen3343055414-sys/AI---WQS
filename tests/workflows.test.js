import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInitialState, validateState, uid } from "../public/core.js";
import { canConnectWorkflow, projectWorkflow, validateWorkflow, workflowPosition } from "../public/workflow-core.js";
import { WorkspaceStore } from "../src/store.js";
import { createApi } from "../src/api.js";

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
});
