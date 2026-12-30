import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("AI 创作界面重设计：横幅收紧、胶囊标签、字数/清空、模板卡片，真实功能保留", async () => {
  const [css, app, locale] = await Promise.all([
    read("qiaozora-frontend/public/creation.css"),
    read("qiaozora-frontend/public/app.js"),
    read("qiaozora-frontend/public/locale.js"),
  ]);
  // 横幅收紧 + 副文案，背景走 --banner-* 三主题变量，不用深蓝硬编码。
  assert.match(css, /\.creation-hero \{[^}]*min-height: clamp\(122px, 15cqi, 168px\)/);
  assert.match(css, /\.creation-hero \{[^}]*var\(--banner-field\)/);
  assert.doesNotMatch(css, /\.creation-hero[^}]*var\(--dark-/);
  assert.match(app, /creation-hero-copy[\s\S]*?一处起草，带入新对话继续/);
  // 标签胶囊轨道，选中态仍 aria-pressed。
  assert.match(css, /\.creation-modes \{[^}]*border-radius: 999px/);
  assert.match(css, /\.creation-mode\[aria-pressed="true"\]/);
  // 字数统计与清空为真实功能：输入同步更新，清空删除当前模式草稿。
  assert.match(app, /id="creation-count"/);
  assert.match(app, /case "creation-clear": \{[\s\S]*?creationDrafts\.delete\(creationMode\)/);
  assert.match(app, /#creation-count"\)\.textContent/);
  // 模板卡片带说明且撑满右栏；无障碍名保持模板名（auth-ui 断言依赖）。
  assert.match(css, /\.creation-template-list \{[^}]*flex: 1/);
  assert.match(css, /\.creation-template \{[^}]*flex: 1;[^}]*min-height: 92px/);
  assert.match(app, /creation-template-copy[\s\S]*?aria-label="\$\{t\(item\.template\)\}"/);
  // 带入新对话真实跳转保留，窄屏单列，reduced-motion 无位移。
  assert.match(app, /draftChat\(`\$\{t\(creationModes\[creationMode\]\.instruction\)\}/);
  assert.match(css, /@container \(max-width: 900px\) \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  // 新文案有英文对照。
  for (const key of ["一处起草", "标题、正文与行动引导", "主体、构图、光线与画幅", "按时间段拆镜头与旁白", "清空"])
    assert.ok(locale.includes(key), `locale 缺 ${key}`);
});
