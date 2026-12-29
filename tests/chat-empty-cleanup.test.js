import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("聊天空状态删除漂浮图标块与快捷提问卡，其他保留", async () => {
  const [app, empty, styles, locale] = await Promise.all([
    read("qiaozora-frontend/public/app.js"),
    read("qiaozora-frontend/public/chat-empty.js"),
    read("qiaozora-frontend/public/styles.css"),
    read("qiaozora-frontend/public/locale.js"),
  ]);

  const welcomeStart = app.indexOf("function chatHeroMark(mode");
  const welcome = app.slice(welcomeStart, app.indexOf("function chatTranscript", welcomeStart));
  assert.ok(welcomeStart > 0, "chatWelcome exists");
  assert.doesNotMatch(welcome, /chat-hero-left|chat-hero-right/);
  assert.match(welcome, /chat-hero-orbit/);
  assert.match(welcome, /chat-hero-center/);
  assert.match(welcome, /今天想聊点什么？/);

  assert.doesNotMatch(empty, /starters|chat-quick-prompts|chat-starter|message-input/);
  assert.match(empty, /chat-welcome-greeting/);
  assert.match(empty, /chat-welcome-subtitle/);
  assert.match(empty, /chat-hero-orbit-inner/);

  // 新对话页红框区与聊天空状态一模一样：共用 chatHeroMark 双轨道标记，
  // 同一 chat-empty 增强加问候胶囊，不再有单独的小图标。
  assert.match(app, /function chatHeroMark\(mode = "single"\)/);
  assert.match(app, /chatHeroMark\(mode\)/);
  assert.match(app, /new-chat-heading">\$\{chatHeroMark\(\)\}/);
  assert.doesNotMatch(app, /new-chat-mark/);
  assert.match(empty, /\.new-chat-heading:not\(\[data-enhanced\]\)/);
  assert.doesNotMatch(styles, /\.new-chat-mark/);

  assert.doesNotMatch(styles, /\.chat-hero-left|\.chat-hero-right|\.chat-quick-prompts|\.chat-starter/);
  assert.match(styles, /\.chat-hero-orbit \{/);
  assert.match(styles, /\.chat-hero-center \{/);
  assert.match(styles, /\.chat-welcome-greeting \{/);
  assert.match(styles, /\.chat-welcome-subtitle \{/);

  for (const prompt of [
    "帮我写一份新品发布文案",
    "帮我写一个数据去重函数",
    "分析这组数据的趋势",
    "给我一份活动策划方案",
  ]) {
    assert.doesNotMatch(locale, new RegExp(prompt));
  }
});
