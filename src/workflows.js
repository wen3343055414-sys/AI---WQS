import { HttpError } from "./store.js";
import { validateWorkflow, workflowParents, WORKFLOW_STAGES } from "../public/workflow-core.js";

export const automationRunId = value => typeof value === "string" && /^run-[a-f0-9-]{32,48}$/.test(value);
const busy = status => status === "running" || status === "stopping";
const stopStates = new Set(["failed", "blocked", "cancelled"]);
const now = () => new Date().toISOString();
const parallelLimit = 2;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function resolveModels(workflow, config) {
  const models = new Map((config.models || []).map(model => [model.key, model]));
  return workflow.nodes.map(node => {
    const key = node.modelKey || config.defaultModelKey || "";
    const model = models.get(key);
    if (node.modelKey && !model) throw new HttpError(409, "workflow_model_unavailable", "节点「" + node.title + "」使用的模型已停用。");
    if (!node.modelKey && !config.ready) throw new HttpError(409, "workflow_model_unavailable", "请在服务端配置默认模型，或给节点选择可用模型。");
    return { id: node.id, title: node.title, status: "pending", modelKey: key,
      model: model?.name || model?.id || config.model || "", provider: model?.provider || config.provider || "" };
  });
}
function inputFor(workflow, node, parents) {
  const budget = Math.floor(31000 / Math.max(1, parents.length));
  const upstream = parents.map(parent => "[" + parent.title + "]\n" +
    (parent.output.length > budget ? parent.output.slice(0, budget) + "\n[上游输出已截取]" : parent.output)).join("\n\n");
  return ["项目 " + workflow.name, "目标\n" + workflow.goal, "任务 " + node.title, node.prompt,
    upstream ? "上游产出\n" + upstream : ""].filter(Boolean).join("\n\n");
}

export class WorkflowRunner {
  constructor(store, model) {
    this.store = store;
    this.model = model;
    this.active = null;
    const db = store.db;
    db.exec(`CREATE TABLE IF NOT EXISTS workflow_runs (
      user_id INTEGER NOT NULL REFERENCES users(id), workflow_id TEXT NOT NULL,
      status TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(user_id,workflow_id)
    );`);
    this.read = db.prepare("SELECT body FROM workflow_runs WHERE user_id=? AND workflow_id=?");
    this.write = db.prepare(`INSERT INTO workflow_runs (user_id,workflow_id,status,body) VALUES (?,?,?,?)
      ON CONFLICT(user_id,workflow_id) DO UPDATE SET status=excluded.status,body=excluded.body`);
    db.exec(`CREATE TABLE IF NOT EXISTS workflow_run_history (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, run_id TEXT NOT NULL,
      name TEXT NOT NULL, started_at TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (user_id,run_id)
    );
    CREATE INDEX IF NOT EXISTS workflow_run_history_started ON workflow_run_history (user_id,started_at DESC,run_id DESC);
    INSERT OR IGNORE INTO workflow_run_history
      SELECT user_id,json_extract(body,'$.id'),json_extract(body,'$.name'),json_extract(body,'$.startedAt'),status,
        coalesce(json_extract(body,'$.source.type'),'manual'),body FROM workflow_runs;`);
    this.readHistory = db.prepare("SELECT body FROM workflow_run_history WHERE user_id=? AND run_id=?");
    this.writeHistory = db.prepare(`INSERT INTO workflow_run_history VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(user_id,run_id) DO UPDATE SET status=excluded.status,body=excluded.body`);
    const match = "user_id=? AND (?='' OR status=?) AND (?='' OR source=?) AND (instr(lower(name),lower(?))>0 OR instr(run_id,?)>0)";
    this.countHistory = db.prepare(`SELECT count(*) AS total FROM workflow_run_history WHERE ${match}`);
    this.pageHistory = db.prepare(`SELECT body FROM workflow_run_history WHERE ${match} ORDER BY started_at DESC,run_id DESC LIMIT 25 OFFSET ?`);
    for (const row of db.prepare("SELECT user_id,body FROM workflow_runs WHERE status IN ('running','stopping')").all()) {
      const run = JSON.parse(row.body);
      run.status = "interrupted";
      run.finishedAt = now();
      for (const step of run.nodes) {
        if (step.status === "running") Object.assign(step, { status: "failed", finishedAt: run.finishedAt, error: "服务重启，模型结果待确认。" });
        else if (step.status === "pending") step.status = "cancelled";
      }
      this.save(row.user_id, run);
    }
  }
  definition(userId, workflowId) {
    const workflow = this.store.read(userId).state.workflows?.find(item => item.id === workflowId);
    if (!workflow) throw new HttpError(404, "workflow_missing", "工作流不存在。");
    return workflow;
  }
  save(userId, run) {
    this.store.transaction(() => {
      this.write.run(userId, run.workflowId, run.status, JSON.stringify(run));
      this.recordRun(userId, run);
    });
  }
  recordRun(userId, run) {
    this.writeHistory.run(userId, run.id, run.name, run.startedAt, run.status, run.source?.type || "manual", JSON.stringify(run));
  }
  runRecord(userId, runId) {
    const row = this.readHistory.get(userId, runId);
    return row ? JSON.parse(row.body) : null;
  }
  runHistory(userId, { page = 0, status = "", source = "", search = "" } = {}) {
    const args = [userId, status, status, source, source, search, search.toLowerCase()];
    const total = this.countHistory.get(...args).total;
    const runs = this.pageHistory.all(...args, page * 25).map(({ body }) => {
      const { id, workflowId, name, startedAt, finishedAt, status, source, nodes } = JSON.parse(body);
      return { id, workflowId, name, startedAt, finishedAt, status, source, nodeCount: nodes.length, completed: nodes.filter(step => step.status === "success").length,
        tokens: nodes.reduce((sum, step) => sum + (step.tokens || 0), 0) };
    });
    return { runs, total, page, pageSize: 25 };
  }
  latest(userId, workflowId) {
    this.definition(userId, workflowId);
    const row = this.read.get(userId, workflowId);
    return row ? JSON.parse(row.body) : null;
  }
  async start(userId, workflowId, requestId, revision, { source, goal, canStart } = {}) {
    if (!automationRunId(requestId))
      throw new HttpError(400, "invalid_workflow_request", "运行编号无效。");
    const snapshot = this.store.read(userId);
    if (snapshot.revision !== revision) throw new HttpError(409, "workflow_revision", "工作流有更新，请同步后再运行。");
    const definition = snapshot.state.workflows?.find(item => item.id === workflowId);
    if (!definition) throw new HttpError(404, "workflow_missing", "工作流不存在。");
    const recorded = this.runRecord(userId, requestId);
    if (recorded?.workflowId === workflowId) return recorded;
    if (recorded) throw new HttpError(409, "workflow_changed", "运行编号已被另一个工作流使用。");
    const workflow = goal ? { ...definition, goal } : definition;
    const existing = this.read.get(userId, workflowId);
    if (existing) {
      const latest = JSON.parse(existing.body);
      if (busy(latest.status)) return latest;
    }
    if (!validateWorkflow(workflow) || !workflow.goal.trim() || !workflow.nodes.length)
      throw new HttpError(400, "workflow_needs_setup", "填写项目目标并添加节点后再运行。");
    if (this.active) throw new HttpError(409, "workflow_busy", "模型通道正在运行工作流，请在本轮结束后再试。");
    const active = { userId, run: null };
    this.active = active;
    try {
      const nodes = resolveModels(workflow, await this.model.config());
      const titles = new Map(nodes.map(node => [node.id, node.title]));
      for (const node of nodes) node.upstream = workflowParents(workflow, node.id).map(id => titles.get(id));
      if (this.store.read(userId).revision !== revision)
        throw new HttpError(409, "workflow_revision", "工作流有更新，请同步后再运行。");
      if (canStart && !canStart()) throw new HttpError(409, "automation_queue_changed", "排队规则已更新。");
      const run = { id: requestId, workflowId, name: workflow.name, status: "running", startedAt: now(), goal: workflow.goal, nodes,
        ...(source ? { source } : {}) };
      active.run = run;
      this.save(userId, run);
      this.execute(userId, workflow, run).catch(error => {
        run.status = "interrupted";
        run.finishedAt = now();
        for (const step of run.nodes) if (["running", "pending"].includes(step.status)) step.status = "cancelled";
        try { this.save(userId, run); } catch { console.error("Workflow state could not be saved"); }
        console.error("Workflow error:", error.name);
      }).finally(() => { if (this.active === active) this.active = null; });
      return structuredClone(run);
    } catch (error) {
      if (this.active === active) this.active = null;
      throw error;
    }
  }
  stop(userId, workflowId, runId) {
    const latest = this.latest(userId, workflowId);
    if (!latest || latest.id !== runId) throw new HttpError(409, "workflow_changed", "运行已变化，请刷新后再操作。");
    if (!busy(latest.status) || this.active?.userId !== userId || this.active.run?.id !== runId) return latest;
    const run = this.active.run;
    run.status = "stopping";
    for (const step of run.nodes) if (step.status === "pending") step.status = "cancelled";
    this.save(userId, run);
    return structuredClone(run);
  }
  async execute(userId, workflow, run) {
    const byId = new Map(run.nodes.map(step => [step.id, step]));
    const inFlight = new Map();
    const parents = new Map(workflow.nodes.map(node => [node.id, workflowParents(workflow, node.id).map(id => byId.get(id))]));
    for (;;) {
      if (run.status === "running") {
        for (const node of workflow.nodes) {
          const step = byId.get(node.id);
          if (step.status !== "pending") continue;
          const previous = parents.get(node.id);
          if (previous.some(parent => stopStates.has(parent.status))) step.status = "blocked";
          else if (inFlight.size < parallelLimit && previous.every(parent => parent.status === "success")) {
            const operation = this.executeStep(userId, workflow, run, node, step, previous)
              .finally(() => inFlight.delete(node.id));
            inFlight.set(node.id, operation);
          }
        }
      }
      if (!inFlight.size) break;
      await Promise.race(inFlight.values());
    }
    const failed = run.nodes.some(step => step.status !== "success");
    for (const step of run.nodes) if (step.status === "pending") step.status = "blocked";
    run.status = run.status === "stopping" ? "cancelled" : failed ? "failed" : "success";
    run.finishedAt = now();
    this.save(userId, run);
  }
  async executeStep(userId, workflow, run, node, step, parents) {
    Object.assign(step, { status: "running", startedAt: now() });
    this.save(userId, run);
    try {
      const input = { requestId: run.id + "-" + (run.nodes.indexOf(step) + 1), assistant: WORKFLOW_STAGES[node.stage].assistant,
        messages: [{ role: "user", content: inputFor(workflow, node, parents) }],
        ...(step.modelKey ? { modelKey: step.modelKey } : {}) };
      const deadline = Date.now() + 30000;
      let reply;
      for (;;) {
        if (run.status === "stopping") { step.status = "cancelled"; return; }
        try {
          reply = await this.model.chat(input, userId, "workflow");
          break;
        } catch (error) {
          if (error.code !== "chat_busy" || Date.now() >= deadline) throw error;
          await wait(350);
        }
      }
      if (typeof reply?.content !== "string" || !reply.content.trim()) throw new HttpError(502, "workflow_empty_reply", "模型未返回可显示的结果。");
      step.status = "success";
      step.output = reply.content.length > 16000 ? reply.content.slice(0, 16000) + "\n[输出已截取]" : reply.content;
      step.model = typeof reply.model === "string" && reply.model ? reply.model.slice(0, 200) : step.model;
      if (Number.isSafeInteger(reply.usage?.totalTokens) && reply.usage.totalTokens >= 0) step.tokens = reply.usage.totalTokens;
    } catch (error) {
      step.status = "failed";
      step.error = error instanceof HttpError ? error.message.slice(0, 300) : "模型请求未完成。";
    } finally {
      step.finishedAt = now();
      this.save(userId, run);
    }
  }
}
