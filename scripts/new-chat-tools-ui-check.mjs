import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { bridgeFixture } from "../qiaozora-backend/scripts/testing/mcp-fixture.mjs";
import { createApi } from "../qiaozora-backend/src/api.js";
import { ModelClient } from "../qiaozora-backend/src/model-client.js";
import { WorkspaceStore } from "../qiaozora-backend/src/store.js";
import { createFrontendServer } from "../qiaozora-frontend/scripts/serve.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : "playwright");
const directory = await mkdtemp(path.join(tmpdir(), "qiaozora-new-chat-"));
const output = path.resolve("artifacts/auth/new-chat-tools");
await mkdir(output, { recursive: true });
const models = [
  { key: "model_fixture", id: "deepseek-flash", name: "deepseek-flash", provider: "DeepSeek", reasoningEfforts: ["low", "high", "max"] },
  { key: "model_deep_pro", id: "deepseek-v4-pro", name: "deepseek-v4-pro", provider: "DeepSeek", reasoningEfforts: ["low", "high", "max"] },
  { key: "model_gemini", id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", provider: "Google", reasoningEfforts: ["low", "medium", "high"] },
];
const bridge = await bridgeFixture({ decorateConfig: () => ({
  model: models[0].id, provider: models[0].provider, models,
  catalog: [...models.map(model => ({ ...model, availability: "available" })),
    { key: "model_disabled", name: "已停用的模型", availability: "disabled" }],
}), decorateReply: input => ({ content: "联调回复：" + input.messages.at(-1).content }) });
const tokenFile = path.join(directory, "bridge-token");
await writeFile(tokenFile, bridge.token, { mode: 0o600 });
const store = new WorkspaceStore(directory);
const api = createApi(store, "new-chat-browser", new ModelClient(store, { baseUrl: bridge.origin + "/internal/model", tokenFile }));
const backend = createServer(async (request, response) => {
  const matched = await api(request, response, new URL(request.url, "http://localhost").pathname, (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(body));
  });
  if (!matched) { response.writeHead(404); response.end(); }
});
const listen = async server => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return "http://127.0.0.1:" + server.address().port;
};
const frontend = createFrontendServer({ api: await listen(backend) });
let browser;
try {
  const base = await listen(frontend);
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ viewport: { width: 1680, height: 950 }, colorScheme: "dark" });
  const password = randomBytes(20).toString("hex");
  const setup = await context.request.post(base + "/api/setup", { data: { password } });
  assert.equal(setup.status(), 200);
  const workspace = await (await context.request.get(base + "/api/workspace")).json();
  workspace.state.settings.theme = "dark";
  const saved = await context.request.put(base + "/api/workspace", { data: { state: workspace.state, baseRevision: workspace.revision } });
  assert.ok(saved.ok());
  await context.addInitScript(() => {
    const speech = window.fixtureSpeech = { heard: [], spoken: [], aborts: 0 };
    window.SpeechRecognition = class {
      start() { speech.active = this; queueMicrotask(() => this.onstart()); }
      stop() { queueMicrotask(() => this.onend()); }
      abort() { speech.aborts++; this.stop(); }
      say(text) {
        speech.heard.push(text);
        const result = [{ transcript: text }];
        result.isFinal = true;
        this.onresult({ resultIndex: 0, results: [result] });
        if (!this.continuous) this.stop();
      }
    };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(window, "speechSynthesis", { value: {
      speak(utterance) { speech.spoken.push(utterance.text); queueMicrotask(() => utterance.onend()); },
      cancel() {},
    } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base + "/#new-chat");
  const composer = page.locator("#message-form");
  const input = composer.locator("textarea");
  const rail = page.getByRole("region", { name: "已接入模型" });
  const track = rail.locator(".new-chat-model-track");
  await track.waitFor();
  await page.locator("#sidebar [data-menu-button]").click();
  await page.waitForFunction(() => document.body.classList.contains("sidebar-collapsed"));
  assert.deepEqual(await rail.locator(".new-chat-model-group").first().locator(".new-chat-model-chip").allTextContents().then(values => values.map(value => value.trim())),
    models.map(model => model.name));
  await page.waitForFunction(() => [...document.querySelectorAll(".new-chat-model-group:first-child img")].every(icon => icon.naturalWidth > 0));
  const offset = await track.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41);
  await page.waitForFunction(previous => new DOMMatrixReadOnly(getComputedStyle(document.querySelector(".new-chat-model-track")).transform).m41 > previous + 2, offset);
  const motion = rail.getByRole("button", { name: "暂停模型滚动" });
  await motion.click();
  assert.equal(await track.evaluate(element => getComputedStyle(element).animationPlayState), "paused");
  await motion.click();
  assert.equal(await composer.locator("select, [data-action='data-use']").count(), 0);
  await page.screenshot({ path: path.join(output, "desktop.png") });

  const reason = composer.getByLabel("选择推理强度", { exact: true });
  await reason.click();
  const slider = composer.getByRole("slider", { name: "推理强度" });
  await slider.press("End");
  assert.equal(await slider.getAttribute("aria-valuetext"), "最强");
  await slider.press("Escape");
  assert.equal(await slider.isVisible(), false);
  await reason.click();
  await page.screenshot({ path: path.join(output, "reasoning.png") });
  await rail.getByRole("button", { name: "选择模型", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "搜索已接入模型" });
  await search.fill("gemini");
  await page.locator('[data-action="new-chat-select-model"][data-id="model_gemini"]').click();
  await reason.click();
  assert.equal(await slider.getAttribute("aria-valuetext"), "自动");
  await slider.press("ArrowRight");
  assert.equal(await slider.getAttribute("aria-valuetext"), "轻量");
  await input.fill("已有草稿");
  const dictate = composer.getByRole("button", { name: "听写", exact: true });
  await dictate.click();
  await page.waitForFunction(() => document.querySelector("[data-voice-strip]").dataset.phase === "listening");
  await page.evaluate(() => window.fixtureSpeech.active.say("继续听写"));
  assert.equal(await input.inputValue(), "已有草稿继续听写");
  await dictate.click();
  assert.equal(bridge.state.calls.length, 0);
  await input.fill("已有草稿");

  const voice = composer.getByRole("button", { name: "语音聊天", exact: true });
  await voice.click();
  await page.waitForFunction(() => document.querySelector("[data-voice-strip]").dataset.phase === "listening");
  await page.evaluate(() => window.fixtureSpeech.active.say("语音问题"));
  await page.getByText("联调回复：语音问题", { exact: true }).waitFor();
  await page.getByRole("button", { name: "继续说话" }).waitFor();
  assert.equal(bridge.state.calls[0].modelKey, "model_gemini");
  assert.equal(bridge.state.calls[0].reasoningEffort, "low");
  assert.equal(bridge.state.calls[0].messages.at(-1).content, "语音问题");
  assert.deepEqual(await page.evaluate(() => window.fixtureSpeech.spoken), ["联调回复：语音问题"]);
  await page.getByRole("button", { name: "继续说话" }).click();
  await page.waitForFunction(() => document.querySelector("[data-voice-strip]").dataset.phase === "listening");
  await page.goto(base + "/#new-chat");
  await rail.waitFor();
  assert.equal(await voice.getAttribute("aria-pressed"), "false");
  assert.equal(await page.evaluate(() => window.fixtureSpeech.aborts), 1);
  assert.equal(await input.inputValue(), "已有草稿");
  await input.fill("");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await reason.click();
    await slider.waitFor();
    assert.ok(await composer.evaluate(form => {
      const bounds = form.getBoundingClientRect(), popup = form.querySelector(".new-chat-reasoning-panel").getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && popup.left >= bounds.left && popup.right <= bounds.right &&
        [...form.querySelectorAll(".composer-bottom button, .composer-bottom summary")].every(element => {
          const button = element.getBoundingClientRect();
          return button.left >= bounds.left && button.right <= bounds.right;
        });
    }));
    assert.equal(await track.evaluate(element => getComputedStyle(element).animationName), "none");
    if (width === 390) await page.screenshot({ path: path.join(output, "mobile.png") });
    await slider.press("Escape");
  }
  await page.evaluate(() => { window.SpeechRecognition = window.webkitSpeechRecognition = undefined; });
  await dictate.click();
  await page.getByText("当前浏览器不支持语音识别。", { exact: true }).waitFor();
  assert.equal(bridge.state.calls.length, 1);
  assert.deepEqual(errors, []);
  console.log("New chat passed: connected brand icons, rightward motion, pause, model selection, native effort, dictation, voice replies, navigation cleanup and 320/390px layouts.");
} catch (error) {
  console.log("::error title=new-chat-tools-ui-check::" + String(error?.stack || error).slice(0, 3000).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A"));
  throw error;
} finally {
  await browser?.close();
  await Promise.all([frontend, backend].map(server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); })));
  await bridge.close();
  store.close();
  await rm(directory, { recursive: true, force: true });
}
