import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("电脑操作是 AI 智能体控制台，真实状态保留且无底部入口面板", async () => {
  const [app, css] = await Promise.all([
    read("qiaozora-frontend/public/app.js"),
    read("qiaozora-frontend/public/fullbleed.css"),
  ]);
  const start = app.indexOf("function computerPage()");
  const page = app.slice(start, app.indexOf("function pluginReady(", start));
  assert.ok(start > 0, "computerPage exists");

  // 三区控制台结构
  for (const marker of ["任务指挥", "执行舞台", "智能体状态与动作日志", "computer-task-input",
    "computer-example", "computer-start", "agent-state"]) {
    assert.match(page, new RegExp(marker), `console should include ${marker}`);
  }
  // 无桌面代理时诚实空状态，不冒充控制桌面
  assert.match(page, /未连接桌面代理/);
  assert.match(page, /不直接控制你的电脑桌面/);
  assert.doesNotMatch(page, /假|演示数据|demo/i);
  // 状态卡继续用真实数据来源
  for (const marker of ["pluginStatusText()", "modelStatusText()", "state.workflows",
    "state.todos", "sync?.versionText", "pluginHistory", "pluginConnections"]) {
    assert.ok(page.includes(marker), `real data source ${marker}`);
  }
  // 底部「自动化 / 连接与工具」入口面板已删除，专属函数与样式无残留
  for (const marker of ["utility-groups", "utilityPanel", "utilityLink", "连接与工具"]) {
    assert.ok(!app.includes(marker), `bottom panel residue ${marker} removed`);
    assert.ok(!css.includes(marker), `bottom panel style ${marker} removed`);
  }
  assert.ok(!css.includes(".utility-link"), "bottom panel link styles removed");
  // 控制台其余入口保留（指标卡、任务指挥、执行舞台）
  for (const href of ["#workflows", "#agent-collaboration", "#run-logs",
    "#plugins", "#models", "#settings/version", "#automation", "#todo"]) {
    assert.ok(page.includes(`"${href}"`), `entry ${href} retained`);
  }
  assert.match(page, /最近插件调用/);
  assert.match(page, /执行前会请求你的确认/);

  // 任务下发走真实新对话 + 已就绪插件选择，工具确认沿用现有机制
  const action = app.slice(app.indexOf('case "computer-start"'),
    app.indexOf('case "plugin-connect"', app.indexOf('case "computer-start"')));
  assert.match(action, /startNewConversation\(\)/);
  assert.match(action, /pluginConnections\.filter\(pluginReady\)/);
  assert.match(action, /selectedPluginIds\.add/);
  assert.match(action, /requestSubmit\(\)/);
  assert.match(action, /请先登录工作台/);
  assert.match(action, /请先配置模型/);

  // 执行舞台全屏：标题行右侧按钮、全屏层只含舞台内容、Esc/关闭/退出全屏同步
  assert.match(page, /agent-stage-head/);
  assert.match(page, /iconButton\("computer-stage-fullscreen", t\("全屏"\), "maximize"\)/);
  for (const marker of ["openStageFullscreen", "closeStageFullscreen", "requestFullscreen",
    "fullscreenchange", "computer-stage-fullscreen-close", "退出全屏",
    '".agent-screen", ".agent-checks"']) {
    assert.ok(app.includes(marker), `stage fullscreen ${marker}`);
  }
  // 全屏层铺满整个视口贴边，内部不限宽居中
  assert.match(css, /\.agent-stage-fullscreen \{[^}]*inset: 0;[^}]*width: 100dvw;[^}]*height: 100dvh;/s);
  assert.doesNotMatch(css, /\.agent-stage-fullscreen[^{]*\{[^}]*1180px/s);

  // 控制台样式只用主题变量
  const consoleCss = css.slice(css.indexOf("AI 智能体控制台"), css.indexOf("登录 / 注册弹窗"));
  assert.match(consoleCss, /\.agent-grid \{/);
  assert.doesNotMatch(consoleCss, /#[0-9a-fA-F]{3,8}\b/, "no hard-coded colors");
});
