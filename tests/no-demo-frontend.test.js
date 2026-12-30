import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import * as core from "../qiaozora-frontend/public/core.js";
import { WorkspaceSync } from "../qiaozora-frontend/public/sync.js";

const root = path.resolve(import.meta.dirname, "..");
const productionFiles = ["qiaozora-frontend/public", "qiaozora-frontend/admin"]
  .flatMap(dir => readdirSync(path.join(root, dir), { recursive: true })
    .filter(name => /\.(js|html)$/.test(name))
    .map(name => path.join(dir, name)));

test("production frontend has no demo/local-mode entry points", () => {
  const banned = [
    /enterDemo/, /demoReply/, /recordExchange/, /打开工作台演示/,
    /静态演示版/, /静态版 · 浏览器保存/, /mode === "local"/, /mode !== "local"/,
    /previewOnly/, /界面验收环境/,
  ];
  for (const file of productionFiles) {
    const text = readFileSync(path.join(root, file), "utf8");
    for (const pattern of banned)
      assert.doesNotMatch(text, pattern, `${file} must not contain ${pattern}`);
  }
  // 用户明确要求「更多」主区域只显示大字「敬请期待」：仅允许该页渲染与语言包
  // 两处出现，其余生产文件仍禁止敬请期待占位。
  const comingSoonFiles = productionFiles
    .filter(file => readFileSync(path.join(root, file), "utf8").includes("敬请期待"))
    .map(file => file.split(path.sep).join("/")).sort();
  assert.deepEqual(comingSoonFiles, [
    "qiaozora-frontend/public/app.js",
    "qiaozora-frontend/public/locale.js",
  ]);
  const app = readFileSync(path.join(root, "qiaozora-frontend/public/app.js"), "utf8");
  assert.match(app, /more-coming-soon[\s\S]*?t\("敬请期待"\)/);
  assert.equal(app.split("敬请期待").length - 1, 1);
  assert.equal("demoReply" in core, false);
  assert.equal("recordExchange" in core, false);
});

test("workspace writes require an authenticated server session", () => {
  const sync = Object.create(WorkspaceSync.prototype);
  for (const [mode, authenticated, expected] of [
    ["connecting", false, false], ["offline", false, false],
    ["server", false, false], ["server", true, true],
  ]) {
    Object.assign(sync, { mode, authenticated });
    assert.equal(sync.canWrite, expected, `${mode}/${authenticated}`);
  }
});

test("initial prompt templates are not preset as user favorites", () => {
  const state = core.createInitialState();
  assert.ok(state.prompts.length > 0);
  assert.ok(state.prompts.every(prompt => prompt.favorite === false));
  assert.equal(state.sessions.length, 0);
  assert.equal(state.tasks.length, 0);
});

const read = file => readFileSync(path.join(root, file), "utf8");

test("home overview uses real totals and quick questions are preserved on failure", () => {
  const app = read("qiaozora-frontend/public/app.js");
  const home = read("qiaozora-frontend/public/home-enhance.js");
  for (const [attr, dataset] of [["data-home-conversation-total", "homeConversationTotal"],
    ["data-home-pending-total", "homePendingTotal"], ["data-home-overdue-total", "homeOverdueTotal"]]) {
    assert.match(app, new RegExp(attr));
    assert.match(home, new RegExp(`total\\("${dataset}"\\)`));
  }
  const overview = home.slice(home.indexOf("function enhanceOverview"), home.indexOf("function enhanceShortcuts"));
  assert.doesNotMatch(overview, /home-row/);
  assert.match(home, /pendingHomeQuestion/);
  assert.match(home, /问题已保留在输入框中/);
  // 首页最近对话 / 待办任务面板已删除，概览计数改挂常用功能区。
  assert.doesNotMatch(app, /home-recent-title|home-pending-title|home-columns|home-panel/);
  assert.match(app, /class="home-shortcuts"[^>]*data-home-conversation-total/);
  assert.match(home, /querySelector\("\.home-shortcuts"\)/);
  assert.doesNotMatch(home, /enhancePanels|home-panel/);
  assert.match(app, /isDemoOnlySession/);
  assert.match(app, /countedSessions\(\)\.length/);
});

test("plugin chat is gated before sending by global and selected-model tool support", () => {
  const app = read("qiaozora-frontend/public/app.js");
  assert.match(app, /function pluginChatProblem\(\)/);
  assert.match(app, /modelConfig\.toolCalling !== true/);
  assert.match(app, /model\.toolCalling === false/);
  assert.match(app, /plugin-use-chat/);
  assert.match(app, /令牌在服务端加密保存，加密密钥保存在服务端数据目录/);
  assert.doesNotMatch(app, /令牌按账号加密保存/);
});

test("group members use catalog availability instead of implying unavailable models are ready", () => {
  const app = read("qiaozora-frontend/public/app.js");
  const center = read("qiaozora-frontend/public/chat-center.js");
  for (const label of ["已配置", "已停用", "待配置", "视频模型待接入"]) assert.match(app, new RegExp(label));
  assert.match(center, /已配置/);
  assert.doesNotMatch(app, /部分成员已停用/);
});

test("workspace mutations do not claim server confirmation before sync", () => {
  const app = read("qiaozora-frontend/public/app.js");
  const workflows = read("qiaozora-frontend/public/workflows.js");
  for (const old of ["对话已置顶", "会话已归档", "任务已完成", "任务已删除", "项目已删除",
    "提示词已删除", "对话名称已更新", "任务已保存", "项目已保存", "提示词已保存", "资料已更新", "备份已恢复"])
    assert.doesNotMatch(app, new RegExp(`toast\\("[^"]*${old}`));
  assert.match(app, /已提交，正在同步/);
  assert.match(workflows, /节点保存已提交，正在同步/);
});

test("creative entrances, unauthenticated controls, and labels describe real behavior", () => {
  const app = read("qiaozora-frontend/public/app.js");
  const creative = read("qiaozora-frontend/public/creative-studio.js");
  const automation = read("qiaozora-frontend/public/automation-center.js");
  const usage = read("qiaozora-frontend/public/usage.js");
  const home = read("qiaozora-frontend/public/home-controls.js");
  const workflows = read("qiaozora-frontend/public/workflows.js");
  const account = read("qiaozora-frontend/public/account-settings.js");
  assert.match(creative, /\["image-design", "图像生成"/);
  assert.match(creative, /\["video-generation", "视频脚本"/);
  assert.match(automation, /登录后可使用自动化/);
  assert.match(usage, /登录后查看实际用量/);
  assert.doesNotMatch(usage, /requests: 0/);
  assert.match(home, /登录后可以查看并升级套餐/);
  assert.match(home, /本机月度预算已保存/);
  assert.match(home, /plan\.current/);
  assert.match(home, /plan\.effectiveQuota/);
  assert.match(workflows, /未配置默认模型/);
  assert.doesNotMatch(workflows, /\|\| "默认模型"/);
  assert.match(automation, /未记录模型/);
  assert.match(app, /Token 用量可在「模型用量」查看/);
  assert.match(account, /sms: "短信验证码"/);
});

test("account deletion and workspace backup disclose their exact scope", () => {
  const app = read("qiaozora-frontend/public/app.js");
  const account = read("qiaozora-frontend/public/account-settings.js");
  const settings = read("qiaozora-frontend/public/settings-view.js");
  assert.match(account, /历史订单和工单会解除账号关联后保留/);
  assert.doesNotMatch(account, /账户余额|尚未使用的会员权益|\[暂不注销\]|\[确认注销\]/);
  assert.match(app, /工作空间备份/);
  assert.match(app, /不会恢复回收站、账号、套餐、订单、用量、插件凭据、办公文件和资料原文件/);
  assert.match(app, /workflows\.length/);
  assert.match(settings, /恢复工作空间备份/);
  assert.doesNotMatch(app + settings, /t\("数据备份"\)|t\("数据上传"\)/);
});

test("admin draft, ticket reply, and routing trial are labeled truthfully", () => {
  const pages = read("qiaozora-frontend/admin/console-pages.js");
  const consoleJs = read("qiaozora-frontend/admin/console.js");
  assert.match(pages, /data-draft-state/);
  assert.match(pages, /有未保存修改/);
  assert.match(consoleJs, /paintDraftState/);
  assert.match(pages, /保存站内回复/);
  assert.match(pages, /不会通过邮件或短信发送/);
  assert.match(pages, /估算分/);
  assert.match(pages, /不代表实际请求结果/);
});
