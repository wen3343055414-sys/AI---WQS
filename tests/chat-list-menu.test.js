import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("聊天会话菜单按钮、下拉菜单与列表滚动条重新设计（仅聊天列表）", async () => {
  const [css, app] = await Promise.all([
    read("qiaozora-frontend/public/chat-center.css"),
    read("qiaozora-frontend/public/app.js"),
  ]);

  // 本轮样式块：限定在 #chat-session-list 与 .room-session-entry，不扩散到其他界面。
  const start = css.indexOf("聊天会话列表（仅 #chat-session-list）");
  assert.ok(start > 0, "chat list menu style block exists");
  const block = css.slice(start, css.indexOf(".new-chat-list-empty", start));
  assert.match(block, /#chat-session-list \{\s*flex: 1 1 auto;\s*min-height: 0;/);
  assert.match(block, /scrollbar-gutter: stable;/);
  assert.match(block, /scrollbar-width: thin;/);
  assert.match(block, /#chat-session-list::-webkit-scrollbar \{ width: 8px;/);
  assert.match(block, /#chat-session-list::-webkit-scrollbar-button \{ display: none;/);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, "no hard-coded colors, theme variables only");

  // 「···」按钮 32px、圆角，菜单 188px 悬浮卡、菜单项 38px、删除项危险色分隔。
  assert.match(block, /\.room-session-entry \.row-actions > summary \{\s*width: 32px;/);
  assert.match(block, /border-radius: 9px;/);
  assert.match(block, /\.room-session-entry \.row-action-list \{[^}]*width: 188px;/);
  assert.match(block, /\.room-session-entry \.row-action-list \{[^}]*border-radius: 12px;/);
  assert.match(block, /\.room-session-entry \.row-action-list \.btn \{\s*min-height: 38px;/);
  assert.match(block, /\.menu-danger \{[^}]*color: var\(--danger\);/);

  // 菜单动作原样保留六项，按钮带 aria-haspopup/aria-expanded 并随开合同步。
  for (const action of ["rename-session", "export-session", "pin-session",
    "room-favorite", "room-archive", "delete-session"]) {
    assert.match(app, new RegExp(`button\\("${action}"`));
  }
  assert.match(app, /aria-haspopup="menu" aria-expanded="false"/);
  assert.match(app, /setAttribute\("aria-expanded", String\(detail\.open\)\)/);
});
