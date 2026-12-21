import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("连接器在主侧栏自动化与插件扩展之间，界面真实接后端", async () => {
  const [app, view, css, index, locale] = await Promise.all([
    read("qiaozora-frontend/public/app.js"),
    read("qiaozora-frontend/public/connectors.js"),
    read("qiaozora-frontend/public/connectors.css"),
    read("qiaozora-frontend/public/index.html"),
    read("qiaozora-frontend/public/locale.js"),
  ]);
  // 主侧栏顺序：自动化 → 连接器 → 插件扩展
  const automation = app.indexOf('["automation", "自动化"');
  const connectors = app.indexOf('["connectors", "连接器", "plug"]');
  const plugins = app.indexOf('["plugins", "插件扩展"');
  assert.ok(automation > 0 && connectors > automation && plugins > connectors,
    "connectors nav sits between automation and plugins");
  assert.match(app, /connectors: \{ label: "连接器侧栏"[^}]*group: "连接" \}/);
  assert.match(app, /connectors: \(\) => connectorsView\.render\(\)/);
  assert.match(app, /connectorsView\.mount\(\)/);
  assert.match(app, /connectorsView\.clear\(\)/);
  assert.match(index, /connectors\.css/);
  assert.match(locale, /"连接器": "Connectors"/);

  // 真实数据来源与操作，不放假数据
  for (const marker of ["/api/connectors", "/api/connectors/logs", "/test", "/update",
    "/delete", "/reset-token", "我的连接", "添加连接", "连接日志",
    "模板只预填", "尚未测试", "还没有连接", "暂无连接日志"]) {
    assert.ok(view.includes(marker), `connector view marker ${marker}`);
  }
  assert.doesNotMatch(view, /演示数据|demo/i);
  // 模板目录覆盖常见外部系统且带真实地址
  for (const marker of ["GitHub", "GitLab", "飞书", "钉钉", "企业微信", "Slack",
    "Discord", "Notion", "https://api.github.com", "https://open.feishu.cn/open-apis"]) {
    assert.ok(view.includes(marker), `template ${marker}`);
  }
  // 密钥只显示掩码
  assert.match(view, /credentialMask/);
  assert.doesNotMatch(view, /connection\.credential\b/);

  // 样式只用主题变量，窄屏单列
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, "no hard-coded colors");
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /\.connector-grid \{/);
});
