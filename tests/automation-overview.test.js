import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("自动化落点是总览，工作流画布保留独立路由与返回入口", async () => {
  const [app, center, workflows] = await Promise.all([
    read("qiaozora-frontend/public/app.js"),
    read("qiaozora-frontend/public/automation-center.js"),
    read("qiaozora-frontend/public/workflows.js"),
  ]);

  // 主侧栏「自动化」指向总览；「工作流」是副侧栏中的画布入口。
  assert.match(app, /\["automation", "自动化", "workflow"\]/);
  assert.match(app, /\["workflows", "工作流", "workflow"\]/);
  assert.match(
    app,
    /automation: \["automation", "workflows", "schedules", "triggers", "run-logs", "run-audit", "agent-collaboration", "computer"\]/,
  );
  assert.match(app, /automation: \(\) => automationView\.renderOverview\(\)/);
  assert.match(app, /workflows: \(\) => workflows\.render\(\)/);

  // 总览是卡片/列表运营界面，不是画布；数据来自既有自动化接口与工作区工作流。
  assert.match(center, /data-automation-page="overview"/);
  assert.match(center, /自动化总览/);
  assert.doesNotMatch(center, /flow-canvas|flow-node/);
  assert.match(center, /automation-run-workflow/);
  assert.match(center, /automation-new-rule/);
  assert.match(center, /#run-audit\//);

  // 画布工具栏有明确的返回自动化总览入口。
  assert.match(workflows, /class="btn flow-back" href="#automation"/);
});
