import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { usageDate, usageQuery, usageWindow } from "../qiaozora-frontend/public/usage-core.js";
import { ModelClient } from "../qiaozora-backend/src/model-client.js";
import { modelRequestKey } from "../qiaozora-backend/src/model-usage.js";
import { HttpError, WorkspaceStore } from "../qiaozora-backend/src/store.js";

const fixtureModel = { modelKey: "model_fixture", model: "fixture-text", provider: "联调服务" };
const measured = { promptTokens: 8, completionTokens: 4, totalTokens: 12, cachedTokens: 2, reasoningTokens: 1 };
const filters = (params = {}, now = Date.now()) => usageQuery(new URLSearchParams(params), now);
const millis = stamp => new Date(stamp).getTime();

test("model usage calendar uses Beijing midnights, Monday weeks, and elapsed comparisons", () => {
  const now = millis("2026-12-01T01:30:00+08:00");
  assert.equal(usageDate(now), "2026-12-01");
  assert.equal(usageDate(millis("2026-12-01T15:59:59Z")), "2026-12-01");
  assert.equal(usageDate(millis("2026-12-01T16:00:00Z")), "2026-12-02");
  const day = usageWindow("day", "2026-12-01", now);
  assert.equal(day.from, millis("2026-11-30T16:00:00Z"));
  assert.equal(day.previousFrom, millis("2026-11-29T16:00:00Z"));
  assert.equal(day.previousTo - day.previousFrom, day.to - day.from);
  assert.equal(day.bucketCount, 24);
  const week = usageWindow("week", "2026-12-01", now);
  assert.deepEqual([week.firstDate, week.lastDate, week.previousDate, week.nextDate, week.bucketCount],
    ["2026-11-30", "2026-12-06", "2026-11-23", "2026-12-07", 7]);
  const feb = usageWindow("month", "2024-02-29", now);
  assert.deepEqual([feb.firstDate, feb.lastDate, feb.previousDate, feb.nextDate, feb.bucketCount, feb.current],
    ["2024-02-01", "2024-02-29", "2024-01-01", "2024-03-01", 29, false]);
  for (const bad of [{ period: "year" }, { date: "2024-02-30" }, { date: "2026-12-02" }, { page: "0" }, { source: "foreign" }, { status: "unknown" }])
    assert.equal(filters(bad, now), null);
});

test("usage counts requests by account, records real tokens and outcomes, and deduplicates retries", async t => {
  const directory = mkdtempSync(path.join(tmpdir(), "wqs-usage-"));
  const store = new WorkspaceStore(directory);
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
  const legacy = store.setup("usage-fixture-password");
  const other = store.register({ account: "UsageFixture", email: "usage@example.test", password: "usage-other-password" });
  const model = new ModelClient(store);
  const input = { requestId: "request_usage_fixture", modelKey: fixtureModel.modelKey, messages: [{ role: "user", content: "fixture payload" }] };
  let hits = 0;
  model.request = async endpoint => {
    assert.equal(endpoint, "/chat");
    hits++;
    return { ...fixtureModel, content: "fixture response", ...(hits === 1 ? { usage: measured } : {}) };
  };
  await Promise.all([model.chat(input, undefined, "new-chat"), model.chat(input, undefined, "new-chat")]);
  await model.chat(input, undefined, "new-chat");
  assert.equal(hits, 1);
  await model.chat(input, other.id, "chat");
  assert.equal(hits, 2);
  await model.chat({ ...input, requestId: "request_usage_unmetered" }, undefined, "plugin");
  model.request = async () => { throw new HttpError(429, "quota", "fixture response"); };
  const failed = { ...input, requestId: "request_usage_failure" };
  await assert.rejects(model.chat(failed, undefined, "workflow"), { status: 429 });

  const now = Date.now();
  const reportFor = (user, params = {}) => store.modelUsage.report(user.id, filters(params, now), now);
  const report = reportFor(legacy);
  assert.deepEqual([report.total.requests, report.total.succeeded, report.total.failed, report.total.metered], [3, 2, 1, 1]);
  assert.deepEqual([report.total.inputTokens, report.total.outputTokens, report.total.totalTokens], [8, 4, 12]);
  assert.deepEqual([report.total.cachedTokens, report.total.reasoningTokens], [2, 1]);
  assert.equal(report.trend.reduce((n, bucket) => n + bucket.totalTokens, 0), 12);
  assert.ok(report.total.p95 >= 0);
  assert.deepEqual(report.bySource.map(item => item.source).sort(), ["new-chat", "plugin", "workflow"]);
  assert.equal(reportFor(legacy, { source: "plugin" }).recent[0].totalTokens, null);
  assert.equal(reportFor(legacy, { model: fixtureModel.modelKey, status: "failed" }).recent[0].httpStatus, 429);
  assert.equal(reportFor(legacy, { page: "99" }).page, 1);
  assert.equal(reportFor(other).total.requests, 1);
  assert.equal(reportFor(other).total.metered, 0);
  assert.equal(reportFor(other).recent[0].inputTokens, null);
  assert.ok(!JSON.stringify(report).includes("fixture payload"));
  assert.ok(!JSON.stringify(report).includes("fixture response"));
});

test("legacy cache backfill attributes exact request IDs once and keeps token gaps", t => {
  const directory = mkdtempSync(path.join(tmpdir(), "wqs-usage-backfill-"));
  let store = new WorkspaceStore(directory);
  t.after(() => { store?.close(); rmSync(directory, { recursive: true, force: true }); });
  const legacy = store.setup("usage-fixture-password");
  const other = store.register({ account: "CacheFixture", email: "cache@example.test", password: "usage-other-password" });
  new ModelClient(store);
  const at = millis("2026-11-30T15:59:59Z"), now = millis("2026-12-01T12:00:00+08:00");
  const cached = store.db.prepare("INSERT INTO model_replies VALUES (?,?,?,?)");
  const legacyRequest = "request_fixture_legacy", otherRequest = "run-fixture-workflow";
  const insert = (id, original, time, usage) =>
    cached.run(id, "fixture-fingerprint", time, JSON.stringify({ requestId: original, ...fixtureModel, usage }));
  insert(legacyRequest, legacyRequest, at, measured);
  insert(modelRequestKey(other.id, otherRequest), otherRequest, at + 1000, null);
  insert(modelRequestKey(999, otherRequest), otherRequest, at, measured);
  insert("request_mismatched", "request_other_identity_fail", at, measured);
  // Recreate a pre-upgrade database in this isolated fixture.
  store.db.exec("DROP TABLE workbench_model_usage");
  store.close();
  store = new WorkspaceStore(directory);
  const reportFor = (user, date) => store.modelUsage.report(user.id, filters({ period: "day", date }, now), now);
  const previous = reportFor(legacy, "2026-11-30");
  assert.deepEqual([previous.total.requests, previous.total.totalTokens, previous.recent[0].latencyMs], [1, 12, null]);
  assert.equal(reportFor(legacy, "2026-12-01").total.requests, 0);
  assert.equal(reportFor(other, "2026-11-30").total.requests, 0);
  const current = reportFor(other, "2026-12-01");
  assert.deepEqual([current.total.requests, current.total.metered, current.recent[0].source], [1, 0, "workflow"]);
  store.modelUsage.start(other.id, "request_interrupted_fixture", "workflow", fixtureModel, at + 2000);
  store.close();
  store = new WorkspaceStore(directory);
  assert.equal(reportFor(legacy, "2026-11-30").total.requests, 1);
  assert.equal(reportFor(other, "2026-12-01").total.interrupted, 1);
});
