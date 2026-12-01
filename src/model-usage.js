import { createHash } from "node:crypto";
import { USAGE_SOURCES } from "../public/usage-core.js";

const idPattern = /^model_[A-Za-z0-9_-]{1,64}$/;
const sourceFor = id => id.startsWith("request_mcp_") ? "plugin" : id.startsWith("run-") ? "workflow" : id.startsWith("brief_") ? "brief" : "other";
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const modelRequestKey = (userId, id) => "request_user_" + hash([userId, id]);
const label = v => typeof v === "string" ? v.trim().slice(0, 200).toWellFormed() : "";
function identity(value = {}) {
  const modelKey = typeof value.modelKey === "string" && idPattern.test(value.modelKey) ? value.modelKey : null;
  const model = label(value.model) || "默认模型";
  const provider = label(value.provider);
  return { id: modelKey || "label_" + hash([provider, model]).slice(0, 32), modelKey, model, provider };
}
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
function tokens(value) {
  const input = count(value?.promptTokens), output = count(value?.completionTokens), total = count(value?.totalTokens);
  if (input === null || output === null || total !== input + output) return [null, null, null, null, null];
  const cached = count(value.cachedTokens), reasoning = count(value.reasoningTokens);
  return [input, output, total, cached !== null && cached <= input ? cached : null,
    reasoning !== null && reasoning <= output ? reasoning : null];
}
const aggregate = `COUNT(*) AS requests, COALESCE(SUM(status='success'),0) AS succeeded,
  COALESCE(SUM(status='failed'),0) AS failed, COALESCE(SUM(status='running'),0) AS running,
  COALESCE(SUM(status='interrupted'),0) AS interrupted,
  COUNT(total_tokens) AS metered, COALESCE(SUM(total_tokens),0) AS totalTokens,
  COALESCE(SUM(input_tokens),0) AS inputTokens, COALESCE(SUM(output_tokens),0) AS outputTokens,
  COUNT(cached_tokens) AS cacheReported, COALESCE(SUM(cached_tokens),0) AS cachedTokens,
  COALESCE(SUM(CASE WHEN cached_tokens IS NOT NULL THEN input_tokens END),0) AS cacheInput,
  COUNT(reasoning_tokens) AS reasoningReported, COALESCE(SUM(reasoning_tokens),0) AS reasoningTokens,
  COUNT(CASE WHEN status='success' THEN latency_ms END) AS timed,
  ROUND(AVG(CASE WHEN status='success' THEN latency_ms END)) AS averageMs`;
const bucketFields = `COUNT(*) AS requests, COALESCE(SUM(status='failed'),0) AS failed,
  COUNT(total_tokens) AS metered, COALESCE(SUM(total_tokens),0) AS totalTokens,
  COALESCE(SUM(input_tokens),0) AS inputTokens, COALESCE(SUM(output_tokens),0) AS outputTokens`;
const pageSize = 20;
function scope(userId, from, to, model, source) {
  const terms = ["user_id=?", "started_at>=?", "started_at<?"], args = [userId, from, to];
  if (model) { terms.push("model_id=?"); args.push(model); }
  if (source) { terms.push("source=?"); args.push(source); }
  return { where: terms.join(" AND "), args };
}
function cachedSources(state) {
  const map = new Map();
  const sessions = new Map();
  for (const session of Array.isArray(state?.sessions) ? state.sessions : []) {
    if (session?.id) sessions.set(session.id, session.simple === true);
  }
  for (const task of Array.isArray(state?.tasks) ? state.tasks : []) {
    if (!sessions.has(task?.sessionId)) continue;
    const source = sessions.get(task.sessionId) ? "new-chat" : "chat";
    if (task.requestId) map.set(task.requestId, source);
    const steps = task.chatPlan?.steps;
    for (const step of Array.isArray(steps) ? steps : []) if (step?.requestId) map.set(step.requestId, source);
  }
  return map;
}

export class ModelUsage {
  constructor(store) {
    this.db = store.db;
    store.transaction(() => {
      const existed = this.hasTable("workbench_model_usage");
      this.db.exec(`CREATE TABLE IF NOT EXISTS workbench_model_usage (
        user_id INTEGER NOT NULL REFERENCES users(id), request_id TEXT NOT NULL,
        model_id TEXT NOT NULL, model_key TEXT, model TEXT NOT NULL, provider TEXT NOT NULL,
        source TEXT NOT NULL, started_at INTEGER NOT NULL, latency_ms INTEGER, status TEXT NOT NULL,
        input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER, cached_tokens INTEGER, reasoning_tokens INTEGER,
        http_status INTEGER, PRIMARY KEY(user_id,request_id)
      );
      CREATE INDEX IF NOT EXISTS usage_by_account_time ON workbench_model_usage(user_id,started_at DESC,request_id);
      CREATE INDEX IF NOT EXISTS usage_by_account_model ON workbench_model_usage(user_id,model_id,started_at DESC);
      UPDATE workbench_model_usage SET status='interrupted' WHERE status='running';`);
      if (!existed && this.hasTable("model_replies")) this.importCache(store.legacyId());
    });
    this.insert = this.db.prepare(`INSERT INTO workbench_model_usage
      (user_id,request_id,model_id,model_key,model,provider,source,started_at,status)
      VALUES (?,?,?,?,?,?,?,?,'running')
      ON CONFLICT(user_id,request_id) DO UPDATE SET status='running',latency_ms=NULL,http_status=NULL
      WHERE workbench_model_usage.status<>'success'`);
    this.update = this.db.prepare(`UPDATE workbench_model_usage SET
      model_id=?,model_key=?,model=?,provider=?,status=?,latency_ms=?,input_tokens=?,output_tokens=?,total_tokens=?,
      cached_tokens=?,reasoning_tokens=?,http_status=? WHERE user_id=? AND request_id=? AND status<>'success'`);
  }
  hasTable(name) {
    return Boolean(this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name));
  }
  importCache(legacyId) {
    const accounts = this.db.prepare("SELECT user_id,CASE WHEN json_valid(body) THEN body ELSE '{}' END AS body FROM user_workspaces").all()
      .map(row => ({ id: row.user_id, sources: cachedSources(JSON.parse(row.body)) }));
    if (!accounts.length) return;
    const rows = this.db.prepare(`SELECT request_id AS id, created_at AS at,
      json_extract(response,'$.requestId') AS original, json_extract(response,'$.model') AS model,
      json_extract(response,'$.modelKey') AS modelKey, json_extract(response,'$.provider') AS provider,
      CASE WHEN json_type(response,'$.usage')='object' THEN json_extract(response,'$.usage') END AS usage
      FROM model_replies WHERE json_valid(response)`).all();
    const save = this.db.prepare(`INSERT OR IGNORE INTO workbench_model_usage
      (user_id,request_id,model_id,model_key,model,provider,source,started_at,status,input_tokens,output_tokens,total_tokens,cached_tokens,reasoning_tokens)
      VALUES (?,?,?,?,?,?,?,?,'success',?,?,?,?,?)`);
    for (const row of rows) {
      if (typeof row.original !== "string" || !/^[A-Za-z0-9_-]{12,100}$/.test(row.original) ||
        !Number.isSafeInteger(row.at) || !label(row.model)) continue;
      const account = row.id.startsWith("request_user_")
        ? accounts.find(user => modelRequestKey(user.id, row.original) === row.id)
        : row.id === row.original ? accounts.find(user => user.id === legacyId) : null;
      if (!account) continue;
      const model = identity(row);
      const usage = typeof row.usage === "string" ? JSON.parse(row.usage) : null;
      save.run(account.id, row.id, model.id, model.modelKey, model.model, model.provider,
        account.sources.get(row.original) || sourceFor(row.original), row.at, ...tokens(usage));
    }
  }
  start(userId, requestId, source, model, time) {
    const value = identity(model);
    this.insert.run(userId, requestId, value.id, value.modelKey, value.model, value.provider,
      Object.hasOwn(USAGE_SOURCES, source) ? source : "other", time);
  }
  finish(userId, requestId, requestedModel, started, reply, error) {
    const actual = reply ? {
      modelKey: reply.modelKey ?? requestedModel.modelKey, model: reply.model || requestedModel.model,
      provider: reply.provider || requestedModel.provider,
    } : requestedModel;
    const value = identity(actual);
    const httpStatus = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 ? error.status : null;
    this.update.run(value.id, value.modelKey, value.model, value.provider, error?.code === "model_cancelled" ? "interrupted" : error ? "failed" : "success",
      Math.max(0, Date.now() - started), ...tokens(reply?.usage), httpStatus, userId, requestId);
  }
  report(userId, filters, now = Date.now()) {
    const { window, source, model, status, period, date } = filters;
    const current = scope(userId, window.from, window.to, model, source);
    const previous = scope(userId, window.previousFrom, window.previousTo, model, source);
    const { where, args } = current;
    const total = this.db.prepare("SELECT " + aggregate + " FROM workbench_model_usage WHERE " + where).get(...args);
    const comparison = this.db.prepare("SELECT " + aggregate + " FROM workbench_model_usage WHERE " + previous.where).get(...previous.args);
    const p95 = total.timed ? this.db.prepare("SELECT latency_ms AS ms FROM workbench_model_usage WHERE " + where +
      " AND status='success' AND latency_ms IS NOT NULL ORDER BY latency_ms LIMIT 1 OFFSET ?").get(...args, Math.ceil(total.timed * .95) - 1).ms : null;
    const byModel = this.db.prepare(`SELECT model_id AS id, model_key AS modelKey, MAX(model) AS model,
      MAX(provider) AS provider, ${aggregate} FROM workbench_model_usage WHERE ${where}
      GROUP BY model_id,model_key ORDER BY totalTokens DESC,requests DESC,model`).all(...args);
    const bySource = this.db.prepare("SELECT source," + bucketFields + " FROM workbench_model_usage WHERE " +
      where + " GROUP BY source ORDER BY requests DESC").all(...args);
    const buckets = this.db.prepare(`SELECT CAST((started_at - ?) / ? AS INTEGER) AS bucket, ${bucketFields}
      FROM workbench_model_usage WHERE ${where} GROUP BY bucket`).all(window.from, window.bucketMs, ...args);
    const bucketMap = new Map(buckets.map(({ bucket, ...summary }) => [bucket, summary]));
    const trend = Array.from({ length: window.bucketCount }, (_, i) => {
      const start = window.from + i * window.bucketMs;
      return { start, future: start > now, ...(bucketMap.get(i) || { requests: 0, failed: 0, metered: 0, totalTokens: 0, inputTokens: 0, outputTokens: 0 }) };
    });
    const log = status ? { where: where + " AND status=?", args: [...args, status] } : current;
    const logTotal = status ? this.db.prepare("SELECT COUNT(*) AS n FROM workbench_model_usage WHERE " + log.where).get(...log.args).n : total.requests;
    const pages = Math.max(1, Math.ceil(logTotal / pageSize)), page = Math.min(pages, filters.page);
    const recent = this.db.prepare(`SELECT started_at AS time, model_id AS modelId, model,provider,source,status,http_status AS httpStatus,
      input_tokens AS inputTokens,output_tokens AS outputTokens,total_tokens AS totalTokens,
      cached_tokens AS cachedTokens,reasoning_tokens AS reasoningTokens,latency_ms AS latencyMs
      FROM workbench_model_usage WHERE ${log.where} ORDER BY started_at DESC,request_id LIMIT ? OFFSET ?`)
      .all(...log.args, pageSize, (page - 1) * pageSize);
    const options = this.db.prepare(`SELECT model_id AS id, model_key AS modelKey, MAX(model) AS model, MAX(provider) AS provider
      FROM workbench_model_usage WHERE user_id=? GROUP BY model_id,model_key ORDER BY model,provider`).all(userId);
    const coverage = this.db.prepare("SELECT MIN(started_at) AS since FROM workbench_model_usage WHERE user_id=?").get(userId);
    return { userId, reportAt: now, period, date, source, model, status, window, total: { ...total, p95 }, comparison,
      trend, byModel, bySource, recent, logTotal, page, pages, options, since: coverage.since };
  }
}
