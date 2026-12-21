import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("首页输入框删除插件按钮，聊天与侧栏插件入口保留", async () => {
  const app = await read("qiaozora-frontend/public/app.js");

  const composerStart = app.indexOf("function MessageComposer(session, simple)");
  const composer = app.slice(composerStart, app.indexOf("function promptCard", composerStart));
  assert.ok(composerStart > 0, "MessageComposer exists");
  // 插件按钮只在已有会话的跟进输入框渲染；首页新对话（session 为空）不渲染。
  assert.match(composer, /simple && session \? composerPluginButton\(\)/);
  assert.doesNotMatch(composer, /\$\{simple \? composerPluginButton\(\)/);
  // 工具栏其余控件保留：上传、推理、语音、发送。
  assert.match(composer, /chat-upload/);
  assert.match(composer, /reasoningButton\(icon\)/);
  assert.match(composer, /voiceButtons\(icon\)/);
  assert.match(composer, /type="submit" class="chat-send"/);

  // 插件按钮组件与选择逻辑保留，供聊天跟进输入框使用。
  assert.match(app, /function composerPluginButton\(\)/);
  assert.match(app, /"plugin-picker"/);
  // 主侧栏「插件扩展」入口保留。
  assert.match(app, /\["plugins", "插件扩展", "puzzle"\]/);
});
