import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { bridgeFixture } from './testing/mcp-fixture.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const data = await mkdtemp(path.join(tmpdir(), 'wqs-chat-center-ui-'));
const output = path.resolve('artifacts/auth');
await mkdir(output, { recursive: true });
const bridge = await bridgeFixture({ images: true,
  stream: input => input.messages.at(-1).content.includes('停止联调') ? 8000 : 650,
  decorateConfig(config) {
    const [a, b] = config.models;
    return { models: [{ ...a, name: 'Atlas Vision' }, { ...b, name: 'Harbor Text' }] };
  },
  async decorateReply(input) {
    const question = input.messages.at(-1).content;
    if (question.includes('主控 Agent。把用户目标')) {
      await new Promise(resolve => setTimeout(resolve, 500));
      return { content: JSON.stringify({ tasks: [
        { index: 0, assignment: '完成需求架构', dependsOn: [] }, { index: 1, assignment: '评审需求架构', dependsOn: [0] },
      ] }), finishReason: 'stop' };
    }
    if (question.includes('整合成员交付')) return { content: '交付联调总结', finishReason: 'stop' };
    if (question.includes('评审需求架构')) return { content: '审校确认联调结果', finishReason: 'stop' };
    if (question.includes('完成需求架构')) return { content: '架构分工联调结果', finishReason: 'stop' };
    return { content: (input.modelKey === 'model_fixture_text' ? 'Harbor' : 'Atlas') +
      ' 的独立回答\n\n| 阶段 | 状态 |\n| --- | --- |\n| 联调 | 完成 |', finishReason: 'stop' };
  },
});
const tokenFile = path.join(data, 'bridge-token');
await writeFile(tokenFile, bridge.token);
const child = spawn(process.execPath, ['src/server.js'], { env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: data,
  APP_VERSION: 'chat-center-fixture', MODEL_GATEWAY_URL: bridge.origin + '/internal/model', MODEL_BRIDGE_TOKEN_FILE: tokenFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let browser, page;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chat center server startup timed out')), 10000);
    child.stdout.on('data', bytes => { const match = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+/); if (match) { clearTimeout(timer); resolve(match[0]); } });
    child.once('error', reject);
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Chat center server exited: ' + code)); });
  });
  const password = 'fixture-chat-center-password';
  assert.equal((await fetch(base + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })).status, 200);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/#chat');
  await page.locator('#auth-account').fill('admin');
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.locator('.server-access[open]').waitFor({ state: 'hidden' });

  const root = page.locator('.chat-center'), sidebar = root.locator('#chat-session-panel'), members = root.locator('#chat-members-panel');
  const transcript = root.locator('#chat-message-list'), composer = root.locator('#message-form');
  const send = async text => {
    await composer.locator('textarea').fill(text);
    await page.waitForFunction(() => !document.querySelector('#message-form button[type="submit"]')?.disabled);
    await composer.locator('textarea').press('Enter');
  };
  await sidebar.getByRole('button', { name: '新建会话', exact: true }).click();
  await page.getByLabel('会话名称').fill('对话中心验收室');
  await page.locator('#room-create-form').getByRole('button', { name: '新建会话', exact: true }).click();
  await page.getByRole('heading', { name: '对话中心验收室', exact: true }).waitFor();
  const select = composer.getByRole('combobox', { name: '选择 AI 模型' });
  await select.locator('option[value="model_fixture_text"]').waitFor({ state: 'attached' });
  await select.selectOption('model_fixture');
  await composer.locator('#chat-upload-input').setInputFiles({ name: '验收需求.md', mimeType: 'text/markdown', buffer: Buffer.from('验收文档正文') });
  await composer.getByText('验收需求.md', { exact: true }).waitFor();
  await send('单聊联调请求');
  await root.locator('.room-stream-text').first().waitFor();
  await transcript.getByText('Atlas 的独立回答', { exact: true }).waitFor();
  assert.ok(await transcript.getByRole('table').count());
  assert.match(bridge.state.calls.at(-1).messages.at(-1).content, /验收文档正文/);

  await root.getByRole('button', { name: '成员', exact: true }).click();
  await members.waitFor({ state: 'hidden' });
  await root.getByRole('button', { name: '成员', exact: true }).click();
  await members.waitFor();
  await root.getByRole('button', { name: '群聊', exact: true }).click();
  const team = page.locator('#chat-team-form');
  await team.locator('[value="model_fixture"]').check();
  await team.locator('[value="model_fixture_text"]').check();
  await team.getByRole('button', { name: '保存成员', exact: true }).click();
  await members.getByRole('button', { name: '配置 Atlas Vision', exact: true }).click();
  await page.getByLabel('显示名称').fill('架构 Agent');
  await page.getByLabel('能力与工作指令').fill('用表格说明验证结果。');
  await page.getByRole('button', { name: '保存 Agent', exact: true }).click();
  await members.getByText('架构 Agent', { exact: true }).first().waitFor();
  const count = bridge.state.calls.length;
  await send('群聊并发联调');
  await transcript.getByText('Harbor 的独立回答', { exact: true }).waitFor();
  assert.deepEqual(bridge.state.calls.slice(count).map(item => item.modelKey).sort(), ['model_fixture', 'model_fixture_text']);
  assert.equal(await transcript.locator('.assistant').count(), 3);

  await composer.getByRole('button', { name: '选择回复成员', exact: true }).click();
  await page.locator('#room-targets-form [value="model_fixture_text"]').check();
  await page.getByRole('button', { name: '应用', exact: true }).click();
  const targeted = bridge.state.calls.length;
  await send('只询问指定成员');
  await page.waitForFunction(() => document.querySelectorAll('#chat-message-list .message.assistant').length === 4);
  assert.equal(bridge.state.calls.length, targeted + 1);
  assert.equal(bridge.state.calls.at(-1).modelKey, 'model_fixture_text');

  await root.getByRole('button', { name: '协作', exact: true }).click();
  await send('开发网站协作联调');
  await members.getByText('主控拆解', { exact: true }).waitFor();
  await members.getByText('评审需求架构', { exact: true }).first().waitFor();
  await transcript.getByText('交付联调总结', { exact: true }).waitFor();
  const review = bridge.state.calls.find(input => input.messages.at(-1).content.includes('你的子任务是：评审需求架构'));
  assert.match(review.messages.at(-1).content, /架构分工联调结果/);
  await page.reload({ waitUntil: 'networkidle' });
  await transcript.getByText('交付联调总结', { exact: true }).waitFor();
  await members.getByText('主控拆解', { exact: true }).waitFor();

  for (const [width, height] of [[1920, 1080], [2048, 1118], [2560, 1440], [390, 844], [320, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => innerWidth > 760 || Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
    assert.ok(await root.evaluate(element => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth),
      'Chat center must fit viewport ' + width);
    await page.screenshot({ path: path.join(output, 'chat-center-' + width + '.png') });
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await root.getByRole('button', { name: '单聊', exact: true }).click();
  await send('停止联调');
  await root.locator('.room-stream-text').first().waitFor();
  await composer.getByRole('button', { name: '停止生成', exact: true }).click();
  await members.getByText('已停止', { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
  console.log('AI chat center passed: real bridge deltas, permissions, independent group turns, assignments, files, stop, reload and responsive layouts.');
} catch (error) {
  if (page) {
    console.log('Chat center browser diagnostics: ' + JSON.stringify(await page.evaluate(() => ({
      route: location.hash, error: document.querySelector('#toast:not([hidden])')?.textContent,
      progress: document.querySelector('#chat-progress')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 1200),
      activeMode: document.querySelector('.chat-mode-button[aria-pressed="true"]')?.textContent,
      visibleReplies: document.querySelectorAll('#chat-message-list .assistant').length,
    }))));
    await page.screenshot({ path: path.join(output, 'chat-center-failure.png'), fullPage: true });
  }
  throw error;
} finally {
  await browser?.close();
  if (child.exitCode === null && child.signalCode === null) { const done = once(child, 'exit'); child.kill(); await done; }
  await bridge.close();
  await rm(data, { recursive: true, force: true });
}
