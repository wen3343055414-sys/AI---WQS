import { randomUUID } from "node:crypto";
import { HttpError } from "./store.js";
import { isWorkflowId } from "../public/workflow-core.js";

const day = 24 * 60 * 60 * 1000;
const recurrence = { once: 0, daily: day, weekly: 7 * day };
const events = { todo: "todos", project: "promptProjects" };
const triggerTypes = new Set(["manual", ...Object.keys(events)]);
const iso = ms => new Date(ms).toISOString();

export const automationRuleId = value => /^rule-[a-f0-9-]{36}$/.test(value);

function parseTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN;
  const ms = Date.parse(value + ":00+08:00");
  return Number.isFinite(ms) && iso(ms + 8 * 3600000).slice(0, 16) === value ? ms : NaN;
}

function ruleFromRow(row) {
  const { rule_id: id, kind, name, workflow_id: workflowId, event, repeat, first_at: firstAt, next_at: nextAt, enabled, goal } = row;
  return { id, kind, name, workflowId, event, repeat, firstAt, nextAt, enabled: Boolean(enabled), goal };
}

export class AutomationCenter {
  constructor(store, workflows) {
    this.store = store;
    this.workflows = workflows;
    const db = store.db;
    db.exec(`CREATE TABLE IF NOT EXISTS automation_rules (
      rule_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, name TEXT NOT NULL, workflow_id TEXT NOT NULL, event TEXT,
      repeat TEXT, first_at INTEGER, next_at INTEGER, enabled INTEGER NOT NULL, goal TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS automation_rules_owner ON automation_rules (user_id, kind, name);
    CREATE INDEX IF NOT EXISTS automation_rules_due ON automation_rules (next_at) WHERE enabled=1 AND kind='schedule';
    CREATE TABLE IF NOT EXISTS automation_queue (
      rule_id TEXT PRIMARY KEY REFERENCES automation_rules(rule_id) ON DELETE CASCADE,
      run_id TEXT NOT NULL, queued_at INTEGER NOT NULL, source TEXT NOT NULL
    );`);
    this.rules = db.prepare("SELECT * FROM automation_rules WHERE user_id=? ORDER BY kind,name,rule_id");
    this.rule = db.prepare("SELECT * FROM automation_rules WHERE user_id=? AND rule_id=?");
    this.write = db.prepare(`INSERT INTO automation_rules
      (rule_id,user_id,kind,name,workflow_id,event,repeat,first_at,next_at,enabled,goal) VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(rule_id) DO UPDATE SET name=excluded.name,workflow_id=excluded.workflow_id,event=excluded.event,
      repeat=excluded.repeat,first_at=excluded.first_at,next_at=excluded.next_at,enabled=excluded.enabled,goal=excluded.goal
      WHERE automation_rules.user_id=excluded.user_id AND automation_rules.kind=excluded.kind`);
    this.deleteRule = db.prepare("DELETE FROM automation_rules WHERE user_id=? AND rule_id=?");
    this.activeEvents = db.prepare("SELECT * FROM automation_rules WHERE user_id=? AND enabled=1 AND kind='trigger' AND event IN ('todo','project')");
    this.due = db.prepare("SELECT * FROM automation_rules WHERE enabled=1 AND kind='schedule' AND next_at<=? ORDER BY next_at LIMIT 100");
    this.advance = db.prepare("UPDATE automation_rules SET next_at=?,enabled=? WHERE rule_id=?");
    this.enqueue = db.prepare("INSERT OR IGNORE INTO automation_queue VALUES (?,?,?,?)");
    this.queuedJob = db.prepare("SELECT 1 FROM automation_queue WHERE rule_id=? AND run_id=?");
    this.dequeue = db.prepare("DELETE FROM automation_queue WHERE rule_id=? AND run_id=?");
    this.clearQueue = db.prepare("DELETE FROM automation_queue WHERE rule_id=?");
    this.queue = db.prepare(`SELECT rule.*,q.run_id,q.queued_at,q.source FROM automation_queue q
      JOIN automation_rules rule USING (rule_id) WHERE rule.user_id=? ORDER BY queued_at`);
    this.nextJob = db.prepare(`SELECT rule.*,q.run_id,q.queued_at,q.source FROM automation_queue q
      JOIN automation_rules rule USING (rule_id) ORDER BY queued_at,run_id LIMIT 1`);
    this.timer = null;
    this.draining = false;
  }
  list(userId, filters) {
    return {
      rules: this.rules.all(userId).map(ruleFromRow),
      queued: this.queue.all(userId).map(row => ({
        id: row.run_id, ruleId: row.rule_id, name: row.name, workflowId: row.workflow_id,
        queuedAt: iso(row.queued_at), source: JSON.parse(row.source),
      })),
      ...this.workflows.runHistory(userId, filters),
    };
  }
  update(userId, id, input, time = Date.now()) {
    if (!["schedule", "trigger"].includes(input.kind) || !isWorkflowId(input.workflowId) ||
        typeof input.name !== "string" || !input.name.trim() || input.name.length > 80 ||
        typeof input.enabled !== "boolean" || typeof input.goal !== "string" || input.goal.length > 4000) {
      throw new HttpError(400, "invalid_automation_rule", "请填写规则名称、工作流和有效的运行参数。");
    }
    return this.store.transaction(() => {
      const existing = id && this.rule.get(userId, id);
      if (id && (!existing || existing.kind !== input.kind)) throw this.missingRule();
      if (!existing && this.rules.all(userId).length >= 100) {
        throw new HttpError(409, "automation_rule_limit", "已达到 100 条自动化规则的上限。");
      }
      this.workflows.definition(userId, input.workflowId);
      let firstAt = null;
      let nextAt = null;
      let repeat = null;
      let event = null;
      if (input.kind === "schedule") {
        firstAt = parseTime(input.firstAt);
        repeat = input.repeat;
        if (!Number.isFinite(firstAt) || !Object.hasOwn(recurrence, repeat)) {
          throw new HttpError(400, "invalid_schedule_time", "请选择有效的北京时间和重复频率。");
        }
        const period = recurrence[repeat];
        if (input.enabled && !period && firstAt < time && !(existing?.enabled && existing.next_at === firstAt)) {
          throw new HttpError(400, "past_schedule_time", "单次任务须选择将来的时间。");
        }
        nextAt = firstAt;
        if (period && firstAt < time) nextAt += Math.ceil((time - firstAt) / period) * period;
      } else {
        event = input.event;
        if (!triggerTypes.has(event)) throw new HttpError(400, "invalid_automation_event", "请选择有效的触发事件。");
      }
      const ruleId = id || "rule-" + randomUUID();
      this.write.run(ruleId, userId, input.kind, input.name.trim(), input.workflowId, event, repeat, firstAt, nextAt,
        Number(input.enabled), input.goal.trim());
      if (existing) this.clearQueue.run(ruleId);
      return ruleFromRow(this.rule.get(userId, ruleId));
    });
  }
  missingRule() {
    return new HttpError(404, "automation_rule_missing", "规则已不存在。");
  }
  remove(userId, id) {
    if (!this.deleteRule.run(userId, id).changes) throw this.missingRule();
  }
  addJob(row, type, time) {
    const id = "run-" + randomUUID();
    return this.enqueue.run(row.rule_id, id, time, JSON.stringify({ type, ruleId: row.rule_id, name: row.name })).changes ? id : null;
  }
  runNow(userId, id, time = Date.now()) {
    const rule = this.rule.get(userId, id);
    if (!rule) throw this.missingRule();
    this.workflows.definition(userId, rule.workflow_id);
    const runId = this.addJob(rule, "rule-manual", time);
    if (!runId) throw new HttpError(409, "automation_already_queued", "这条规则已有一次运行在排队。");
    return runId;
  }
  workspaceHook(userId) {
    const rules = this.activeEvents.all(userId);
    if (!rules.length) return undefined;
    return (previous, current) => {
      const time = Date.now();
      const hasNew = Object.fromEntries(Object.entries(events).map(([event, field]) => {
        const existing = new Set(previous[field]?.map(item => item.id));
        return [event, current[field]?.some(item => !existing.has(item.id))];
      }));
      for (const rule of rules) {
        if (hasNew[rule.event]) this.addJob(rule, rule.event, time);
      }
    };
  }
  scheduleDue(time) {
    if (!this.due.get(time)) return;
    this.store.transaction(() => {
      for (const row of this.due.all(time)) {
        this.addJob(row, "schedule", time);
        const period = recurrence[row.repeat];
        const nextAt = period ? row.next_at + (Math.floor((time - row.next_at) / period) + 1) * period : null;
        this.advance.run(nextAt, Number(Boolean(period)), row.rule_id);
      }
    });
  }
  async tick(time = Date.now()) {
    if (this.draining) return;
    this.draining = true;
    try {
      this.scheduleDue(time);
      if (this.workflows.active) return;
      const job = this.nextJob.get();
      if (!job) return;
      const { user_id: userId, workflow_id: workflowId, rule_id: ruleId, run_id: runId } = job;
      if (!this.workflows.runRecord(userId, runId)) {
        const source = JSON.parse(job.source);
        try {
          const revision = this.store.read(userId).revision;
          await this.workflows.start(userId, workflowId, runId, revision, {
            source, goal: job.goal, canStart: () => this.queuedJob.get(ruleId, runId),
          });
        } catch (error) {
          if (["workflow_busy", "workflow_revision"].includes(error.code)) return;
          if (!this.queuedJob.get(ruleId, runId)) return;
          this.workflows.recordRun(userId, {
            id: runId, workflowId, name: job.name, status: "failed", source,
            startedAt: iso(time), finishedAt: iso(time), nodes: [],
            error: error instanceof HttpError ? error.message : "自动化运行启动失败。",
          });
        }
      }
      this.dequeue.run(ruleId, runId);
    } finally {
      this.draining = false;
    }
  }
  start() {
    if (this.timer) return;
    const run = () => this.tick().catch(error => console.error("Automation scheduler error:", error.name));
    this.timer = setInterval(run, 5000);
    this.timer.unref();
    void run();
  }
  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }
}
