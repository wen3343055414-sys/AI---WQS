import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { mcpFixture, bridgeFixture } from '../qiaozora-backend/scripts/testing/mcp-fixture.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const directory = await mkdtemp(path.join(os.tmpdir(), 'wqs-plugin-ui-'));
const output = path.resolve('artifacts/auth');
await mkdir(output, { recursive: true });
const mcp = await mcpFixture({ sse: true, delayMs: 200, decorateResult(call, result) {
  if (call.name !== 'create_issue') return result;
  return { ...result, content: [...result.content, { type: 'resource', resource: {
    name: '插件交付.txt', uri: 'fixture://issue/report', mimeType: 'text/plain', text: '已完成插件交付。',
  } }] };
} });
const standInPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHQsAAAAASUVORK5CYII=';
const sampleWebm = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAHFEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggETTbuMU6uEHFO7a1OsggGv7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECPQAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhDuaygDgkLCBILqBEpqBAlWwhFW5gQESVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dcLngQCjvYEAAIAQAwCdASogABIAAEcIhYWImYSIAgICdaoD+AP6AghZLpBw/vCwN/+p0DNlkH/U6f/w4+owoP/C/gAcU7trkbuPs4EAt4r3gQHxggFo8IED';
const fence = '\x60'.repeat(3);
let exposeCatalog = false;
const bridge = await bridgeFixture({ images: true, stream: () => 25, decorateConfig(config) {
  const [vision, text] = config.models;
  const models = [{ ...vision, name: 'Atlas Vision' },
    { ...text, name: 'Harbor Text', providerId: 'text-fixture', provider: '联调文本服务' }];
  if (!exposeCatalog) return { models };
  const catalog = models.map(model => ({ ...model, availability: 'available' }));
  catalog.push(
    { ...models[1], key: 'model_fixture_paused', id: 'fixture-writer', name: 'Draft Writer', availability: 'disabled' },
    { ...models[0], key: 'model_fixture_setup', id: 'fixture-vision-pro', name: 'Atlas Vision Pro', availability: 'needs-setup' },
    { key: 'model_fixture_video', id: 'fixture-video', name: 'Studio Video', providerId: 'video-fixture',
      provider: '联调视频服务', video: true, availability: 'catalog-only' },
  );
  return { models, catalog };
}, async decorateReply(input) {
  const content = input.messages.at(-1).content;
  if (content.includes('制作工作流联调演示站')) {
    const stage = content.match(/\n\n任务 ([^\n]+)/)?.[1] || '项目';
    if (stage === '界面设计' || stage === '功能开发') await new Promise(resolve => setTimeout(resolve, 2700));
    return { content: stage + '联调结果', finishReason: 'stop' };
  }
  if (content.includes('文件：需求.md')) return {
    content: ['归档附件联调', fence + 'markdown filename="联调计划.md"', '# 资料空间计划', fence].join('\n'),
    files: [{ name: '封面.png', mime: 'image/png', data: standInPng }],
  };
  if (content === '生成 AI 对话资料空间报告') return {
    content: '资料空间报告已生成。',
    files: [{ name: '联调报告.pdf', mime: 'application/pdf', data: Buffer.from('%PDF fixture').toString('base64') },
      { name: '联调短片.webm', mime: 'application/octet-stream', data: sampleWebm },
      { name: '联调交付.zip', mime: 'application/zip', data: Buffer.from('fixture archive').toString('base64') }],
  };
} });
const tokenFile = path.join(directory, 'bridge-token'); await writeFile(tokenFile, bridge.token);
const child = spawn(process.execPath, ['scripts/start-workbench.mjs'], { env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: directory,
  APP_VERSION: 'plugin-preview', MODEL_GATEWAY_URL: bridge.origin + '/internal/model',
  MODEL_BRIDGE_TOKEN_FILE: tokenFile, MCP_ALLOWED_LOCAL_ORIGINS: mcp.origin }, stdio: ['ignore', 'pipe', 'pipe'] });
let browser, pageForFailure, contextForFailure, baseForFailure;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Plugin UI server startup timed out')), 10000);
    child.stdout.on('data', data => { const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/); if (match) { clearTimeout(timer); resolve(match[0]); } });
    child.once('error', reject); child.once('exit', code => { clearTimeout(timer); reject(new Error('Plugin UI server exited: ' + code)); });
  });
  baseForFailure = base;
  const password = randomBytes(18).toString('hex');
  assert.equal((await fetch(base + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })).status, 200);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  let page = await context.newPage();
  const errors = [];
  context.on('page', tab => tab.on('pageerror', error => errors.push(error.message)));
  const openNewConversation = async () => {
    await page.locator('#sidebar a[href="#creation"]').click();
    await page.locator('#creation-sidebar .sidebar-new-chat').click();
  };
  const openModelPicker = async () => {
    await page.locator('.new-chat-model-rail').getByRole('button', { name: '选择模型', exact: true }).click();
    const options = page.locator('.new-chat-model-options');
    await options.waitFor();
    return options;
  };
  const chooseModel = async key => {
    const options = await openModelPicker();
    await options.locator(`button[data-id="${key}"]`).click();
  };
  const openMaterials = async () => {
    await page.locator('#sidebar a.sidebar-settings').click();
    await page.locator('.data-settings a[href="#knowledge"]').click();
  };
  pageForFailure = page; contextForFailure = context;
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/#plugins', { waitUntil: 'networkidle' });
  await page.locator('#public-login').click();
  await page.locator('#auth-account').fill('admin'); await page.locator('#auth-password').fill(password);
  const [workspace] = await Promise.all([
    context.waitForEvent('page'),
    page.locator('.server-access').getByRole('button', { name: '登录', exact: true }).click(),
  ]);
  await workspace.locator('#sidebar').waitFor();
  await page.close();
  page = pageForFailure = workspace;
  await page.goto(base + '/#settings');
  const versions = page.getByRole('region', { name: '版本与更新', exact: true });
  const update = versions.getByRole('link', { name: '检查更新', exact: true });
  assert.equal(await update.getAttribute('href'), 'http://127.0.0.1:3100/#deployment');
  assert.equal(await update.getAttribute('target'), '_blank');
  assert.equal(await versions.locator('[data-server-version]').getAttribute('title'), 'plugin-preview-models-v1');

  const squareLink = page.locator('#sidebar').getByRole('link', { name: '模型广场', exact: true });
  await squareLink.click();
  await page.getByRole('heading', { name: '模型广场', exact: true }).waitFor();
  const modelCards = page.locator('.model-square-card');
  await modelCards.nth(1).waitFor();
  assert.equal(await modelCards.count(), 2, 'An older bridge can supply the list of usable models');
  assert.equal(await squareLink.getAttribute('aria-current'), 'page');
  assert.equal(await page.getByRole('link', { name: '接入设置', exact: true }).count(), 0, 'Model square header must not render the connection settings link');
  assert.equal(await page.getByRole('button', { name: '接入设置', exact: true }).count(), 0, 'Model square header must not render the connection settings button');
  assert.equal(await page.locator('.page-intro .btn, .page-intro a').count(), 0, 'Model square header must not leave an empty action placeholder');
  assert.equal(await page.locator('#model-square-provider').count(), 1, 'Provider filter remains available');
  assert.equal(await page.locator('#model-square-search').count(), 1, 'Model search remains available');
  assert.ok(await modelCards.getByRole('button', { name: /开始对话/ }).count() >= 1, 'Start chat actions remain available');

  const videoTab = page.getByRole('button', { name: '视频模型', exact: true });
  await videoTab.click();
  await page.getByRole('heading', { name: '暂无视频模型', exact: true }).waitFor();
  await page.getByRole('button', { name: '全部', exact: true }).click();

  exposeCatalog = true;
  await page.goto(base + '/#settings');
  await squareLink.click();
  await modelCards.nth(4).waitFor();
  const textModels = page.getByRole('region', { name: '常用模型', exact: true });
  const visionModels = page.getByRole('region', { name: '图文模型', exact: true });
  const videoModels = page.getByRole('region', { name: '视频模型', exact: true });
  await videoModels.getByRole('heading', { name: 'Studio Video', exact: true }).waitFor();
  await videoTab.click();
  assert.equal(await modelCards.count(), 1);
  assert.equal(await videoModels.getByRole('button', { name: /开始对话/ }).count(), 0);
  await videoModels.getByText('视频生成待接入', { exact: true }).waitFor();
  await page.getByRole('button', { name: '全部', exact: true }).click();
  assert.equal(await textModels.locator('.model-square-card').count(), 2);
  assert.equal(await visionModels.locator('.model-square-card').count(), 2);
  assert.equal(await textModels.getByText('已停用', { exact: true }).count(), 1);
  assert.equal(await visionModels.getByText('待配置', { exact: true }).count(), 1);
  assert.equal(await visionModels.getByText('默认', { exact: true }).count(), 1);
  assert.equal(await modelCards.getByRole('button', { name: /开始对话/ }).count(), 2);

  const providerFilter = page.getByRole('combobox', { name: '筛选服务商', exact: true });
  await providerFilter.selectOption('联调文本服务');
  assert.equal(await modelCards.count(), 2);
  await page.getByRole('button', { name: '图文模型', exact: true }).click();
  await page.getByRole('heading', { name: '没有匹配的模型', exact: true }).waitFor();
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();
  assert.equal(await modelCards.count(), 5);
  await page.locator('#model-square-search').fill('hArBoR');
  assert.equal(await modelCards.count(), 1);
  await page.locator('#model-square-search').fill('fixture-text');
  assert.equal(await modelCards.count(), 1);
  await page.getByRole('button', { name: '与 Harbor Text 开始对话', exact: true }).click();
  await page.waitForURL('**/#new-chat');
  const modelOptions = await openModelPicker();
  assert.equal(await modelOptions.locator('[aria-pressed="true"]').getAttribute('data-id'), 'model_fixture_text');
  assert.equal(await modelOptions.locator('button[data-id="model_fixture_video"]').count(), 0);
  assert.equal(bridge.state.calls.length, 0);
  await modelOptions.locator('button[data-id=""]').click();
  await squareLink.click();
  await page.locator('#model-square-search').fill('');
  await page.locator('#toast').waitFor({ state: 'hidden' });
  await page.screenshot({ path: path.join(output, 'model-square-desktop.png') });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.waitForFunction(() => Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
  assert.ok(await page.locator('#main').evaluate(element => element.scrollWidth <= element.clientWidth));
  await page.screenshot({ path: path.join(output, 'model-square-mobile-320.png') });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForFunction(() => !document.querySelector('#sidebar').inert);
  await page.goto(base + '/#settings');
  const darkSaved = page.waitForResponse(response => response.url().endsWith('/api/workspace') && response.request().method() === 'PUT');
  await page.getByRole('button', { name: '深色', exact: true }).click();
  assert.ok((await darkSaved).ok());
  await squareLink.click();
  await modelCards.nth(4).waitFor();
  await page.screenshot({ path: path.join(output, 'model-square-dark.png') });

  await page.goto(base + '/#settings');
  const lightSaved = page.waitForResponse(response => response.url().endsWith('/api/workspace') && response.request().method() === 'PUT');
  await page.getByRole('button', { name: '浅色', exact: true }).click();
  assert.ok((await lightSaved).ok());
  await page.goto(base + '/#plugins');
  await page.locator('[data-action="plugin-connect-github"]:enabled').waitFor();
  assert.equal(await page.getByText('内置工具', { exact: true }).count(), 0);
  assert.equal(await page.locator('.plugin-connection').count(), 0);
  assert.equal(await page.locator('.plugin-catalog-card').count(), 2);
  await page.locator('[data-action="plugin-connect-github"]').click();
  const form = page.locator('#plugin-connect-form');
  assert.equal(await form.locator('[name="endpoint"]').inputValue(), 'https://api.githubcopilot.com/mcp/');
  assert.equal(await form.locator('[name="endpoint"]').getAttribute('readonly'), '');
  assert.equal(await form.locator('[name="token"]').getAttribute('type'), 'password');
  assert.equal(await form.locator('a[href="https://github.com/settings/personal-access-tokens/new"]').count(), 1);
  assert.equal(await form.locator('details').evaluate(node => node.open), false);
  await page.screenshot({ path: path.join(output, 'plugins-github-auth-desktop.png') });
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await page.locator('.plugin-catalog-card').filter({ has: page.getByRole('heading', { name: '自定义 MCP', exact: true }) }).getByRole('button', { name: '添加服务' }).click();
  await form.locator('[name="name"]').fill('GitHub 协作联调');
  await form.locator('[name="endpoint"]').fill(mcp.endpoint);
  await form.locator('[name="authMode"]').selectOption('bearer');
  await form.locator('[name="token"]').fill('invalid-fixture-token');
  await form.getByRole('button', { name: '连接并验证', exact: true }).click();
  await form.locator('#form-error').filter({ hasText: '认证失败' }).waitFor();
  assert.equal(await page.locator('.plugin-connection').count(), 0);
  await form.locator('[name="token"]').fill(mcp.token);
  await form.getByRole('button', { name: '连接并验证', exact: true }).click();
  await form.waitFor({ state: 'hidden' });
  const card = page.locator('.plugin-connection');
  await card.getByText('已连接', { exact: true }).waitFor();
  assert.equal(mcp.state.initializations, 1);
  const data = await (await context.request.get(base + '/api/plugins')).json();
  const id = data.connections[0].id;
  assert.equal(data.connections[0].toolCount, 2);
  assert.ok(!JSON.stringify(data).includes(mcp.token));
  assert.equal(await page.evaluate(value => JSON.stringify(localStorage).includes(value), mcp.token), false);
  await page.screenshot({ path: path.join(output, 'plugins-center-desktop.png'), fullPage: true });
  await card.getByRole('button', { name: '查看工具', exact: true }).click();
  await page.locator('#plugin-tools-form').waitFor();
  assert.equal(await page.locator('.plugin-tool-row').count(), 2);
  const repositoryTool = page.locator('[data-tool-name="get_repository"] input[type="checkbox"]');
  const repositoryToolEnabled = await repositoryTool.isChecked();
  const pluginToolSearch = page.locator('#plugin-tool-search');
  await pluginToolSearch.fill('unknown-fixture-tool');
  await page.locator('#plugin-tool-empty').waitFor();
  assert.equal(await page.locator('.plugin-tool-row:visible').count(), 0);
  await pluginToolSearch.fill('get_repository');
  assert.equal(await page.locator('.plugin-tool-row:visible').count(), 1);
  assert.equal(await repositoryTool.isChecked(), repositoryToolEnabled);
  await pluginToolSearch.clear();
  await page.screenshot({ path: path.join(output, 'plugins-tools-desktop.png') });
  await page.locator('[data-tool-name="get_repository"]').getByRole('button', { name: '执行工具', exact: true }).click();
  await page.locator('#plugin-call-args').fill('{"owner":"actual-owner","repo":"actual-repo"}');
  await page.getByRole('button', { name: '执行工具', exact: true }).click();
  await page.locator('[data-call-status="success"]').waitFor();
  assert.match(await page.locator('#plugin-call-result').innerText(), /actual-owner\/actual-repo/);
  assert.equal(mcp.state.calls.length, 1);
  assert.equal(await page.locator('#plugin-call-args').getAttribute('readonly'), '');
  assert.equal(await page.getByRole('button', { name: '执行工具', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: '准备新调用', exact: true }).click();
  assert.equal(await page.locator('#plugin-call-args').getAttribute('readonly'), null);
  assert.equal(mcp.state.calls.length, 1);
  await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
  await card.getByRole('button', { name: '查看工具', exact: true }).click();
  await page.getByRole('button', { name: '保存对话工具', exact: true }).click();
  await page.locator('#plugin-tools-form').waitFor({ state: 'hidden' });
  await card.getByRole('button', { name: '在对话中使用', exact: true }).click();
  await page.locator('.new-chat-start').waitFor();
  await page.locator('#message-input').fill('读取 GitHub 仓库信息');
  await page.locator('#message-form button[type="submit"]').click();
  await page.locator('.plugin-approval').waitFor();
  assert.ok(new URL(page.url()).hash.startsWith('#new-chat/'));
  assert.equal(await page.locator('.chat-layout').count(), 0);
  assert.equal(mcp.state.calls.length, 1, 'planning must not execute tools');
  assert.match(await page.locator('.plugin-approval').innerText(), /get_repository/);
  assert.match(await page.locator('.plugin-approval pre').innerText(), /fixture-owner/);
  await page.screenshot({ path: path.join(output, 'plugins-approval-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: '取消操作', exact: true }).click();
  await page.locator('.plugin-approval').waitFor({ state: 'hidden' });
  await page.locator('#message-form').getByRole('button', { name: '发送', exact: true }).waitFor();
  assert.match(await page.locator('.model-request-status').innerText(), /已取消/);
  assert.equal(mcp.state.calls.length, 1);
  assert.equal(bridge.state.calls.length, 1, 'cancel must not create another model request');
  await openNewConversation();
  await page.waitForFunction(() => location.hash === '#new-chat' && document.querySelector('#message-input')?.form.dataset.draft === 'new' && document.activeElement?.id === 'message-input');
  await page.locator('#message-input').fill('创建 GitHub issue');
  await page.locator('#message-form button[type="submit"]').click();
  await page.locator('.plugin-approval').waitFor();
  assert.match(await page.locator('.plugin-approval').innerText(), /create_issue/);
  const beforeApproval = mcp.state.calls.length;
  await page.getByRole('button', { name: '确认并执行', exact: true }).click();
  await page.locator('.plugin-approval').waitFor({ state: 'hidden' });
  await page.locator('#messages').getByText('已读取插件返回结果：', { exact: false }).waitFor();
  assert.equal(mcp.state.calls.length, beforeApproval + 1);
  assert.equal(mcp.state.calls.at(-1).name, 'create_issue');
  assert.equal(mcp.state.calls.at(-1).arguments.title, '协作任务');
  await page.getByRole('group', { name: '已归档附件' }).getByRole('button', { name: '插件交付.txt', exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, 'plugins-result-desktop.png'), fullPage: true });
  await page.goto(base + '/#plugins'); await page.getByText('已连接', { exact: true }).waitFor();
  await page.reload({ waitUntil: 'networkidle' }); await page.getByText('已连接', { exact: true }).waitFor();
  assert.equal((await (await context.request.get(base + '/api/plugins')).json()).connections[0].id, id);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(() => Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
    assert.ok(await page.locator('.main').evaluate(element => element.scrollWidth <= element.clientWidth), 'Plugin catalog must fit mobile');
    await page.screenshot({ path: path.join(output, 'plugins-center-mobile-' + width + '.png'), fullPage: true });
    await card.getByRole('button', { name: '查看工具', exact: true }).click();
    assert.ok(await page.locator('#dialog').evaluate(element => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().width <= innerWidth));
    await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const bobPassword = randomBytes(18).toString('hex');
  assert.equal((await context.request.post(base + '/api/register', { data: { account: 'plugin_bob', email: 'plugin-bob@example.test', password: bobPassword } })).status(), 201);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('[data-action="plugin-connect-github"]:enabled').waitFor();
  assert.equal(await page.locator('.plugin-connection').count(), 0);
  assert.equal((await (await context.request.get(base + '/api/plugins')).json()).connections.length, 0);
  assert.deepEqual((await (await context.request.get(base + '/api/materials')).json()).items, []);
  assert.equal(await page.getByText('GitHub 协作联调', { exact: true }).count(), 0);
  assert.equal((await context.request.post(base + '/api/login', { data: { account: 'admin', password } })).status(), 200);
  await page.reload({ waitUntil: 'networkidle' }); await page.getByText('已连接', { exact: true }).waitFor();
  const management = card.locator('details.row-actions');
  await management.locator('summary').click();
  await management.getByRole('button', { name: '断开连接', exact: true }).click();
  assert.equal(await management.evaluate(node => node.open), false);
  await page.locator('#dialog').getByRole('button', { name: '断开连接', exact: true }).click();
  await card.waitFor({ state: 'hidden' });
  assert.equal((await (await context.request.get(base + '/api/plugins')).json()).connections.length, 0);
  await openNewConversation();
  const composer = page.locator('.new-chat-input');
  const input = composer.locator('textarea');
  const send = composer.locator('.chat-send');
  await page.locator('.new-chat-start').waitFor();
  await chooseModel('model_fixture');
  await input.fill('   ');
  assert.ok(await send.isDisabled(), 'Blank messages must not be sent');
  const first = '独立会话首条消息';
  await input.fill(first);
  assert.equal(await send.isEnabled(), true);
  await input.press('End');
  await input.press('Shift+Enter');
  assert.equal(await input.inputValue(), first + '\n');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
  assert.equal(new URL(page.url()).hash, '#new-chat');
  const beforeSimple = bridge.state.calls.length;
  await input.press('Enter');
  await page.waitForURL(url => url.hash.startsWith('#new-chat/'));
  const threadHash = new URL(page.url()).hash;
  await page.locator('.new-chat-thread #messages .message.assistant').first().waitFor();
  assert.equal(await page.locator('.chat-layout, #chat-session-panel, #chat-members-panel, .chat-mode-switch').count(), 0);
  assert.equal(await page.locator('#messages .message.user .message-content').innerText(), first);
  assert.equal(bridge.state.calls.length, beforeSimple + 1);
  assert.equal(bridge.state.calls.at(-1).modelKey, 'model_fixture');
  await input.fill('继续追问本轮对话');
  await send.click();
  await page.locator('#messages .message.assistant').nth(1).waitFor();
  assert.equal(new URL(page.url()).hash, threadHash);
  assert.equal(bridge.state.calls.length, beforeSimple + 2);
  assert.ok(bridge.state.calls.at(-1).messages.some(message => message.content === first));
  await page.waitForFunction(async sessionId => {
    const response = await fetch('/api/workspace', { cache: 'no-store' });
    if (!response.ok) return false;
    const { state } = await response.json();
    return state.sessions.some(session => session.id === sessionId && session.simple === true && session.messages.length === 4);
  }, threadHash.split('/')[1], { polling: 100 });
  await page.goto(base + '/#tasks');
  const threadLink = page.getByRole('link', { name: '继续对话：' + first, exact: true });
  assert.equal(await threadLink.getAttribute('href'), threadHash);
  await threadLink.click();
  await page.locator('.new-chat-thread #messages .message.assistant').nth(1).waitFor();
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.new-chat-thread #messages .message.assistant').nth(1).waitFor();
  const threadId = threadHash.split('/')[1];
  await page.locator('#sidebar nav a[href="#home"]').hover();
  const homeSidebar = page.locator('#home-sidebar');
  await homeSidebar.waitFor();
  await homeSidebar.getByRole('button', { name: '新对话', exact: true }).press('ArrowRight');
  const simpleMenu = page.locator('#new-chat-list [data-new-chat-session="' + threadId + '"] .row-actions');
  await simpleMenu.locator('summary').click();
  const [pinSaved] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/workspace') && response.request().method() === 'PUT'),
    simpleMenu.getByRole('button', { name: '置顶会话', exact: true }).click(),
  ]);
  assert.ok(pinSaved.ok());
  await page.goto(base + '/#chat');
  const aiList = page.locator('#chat-session-list');
  await aiList.waitFor();
  assert.deepEqual(await aiList.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))), ['#chat']);
  await page.locator('#chat-search').fill(first);
  await aiList.getByText('没有匹配的会话', { exact: true }).waitFor();
  await page.goto(base + '/#chat/' + threadId);
  await page.waitForFunction(hash => location.hash === hash, threadHash);
  await page.locator('.new-chat-thread #messages .message.assistant').nth(1).waitFor();
  assert.equal(await aiList.count(), 0);
  await page.screenshot({ path: path.join(output, 'new-conversation-reply-desktop.png') });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(() => Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
    assert.ok(await page.locator('.new-chat-thread').evaluate(element => {
      const messages = element.querySelector('#messages').getBoundingClientRect();
      const send = element.querySelector('.chat-send').getBoundingClientRect();
      return element.scrollWidth === element.clientWidth && messages.height > 0 && send.bottom <= innerHeight + 1;
    }), 'Conversation reply and composer must fit mobile width ' + width);
    await page.screenshot({ path: path.join(output, 'new-conversation-reply-mobile-' + width + '.png') });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openNewConversation();
  await page.locator('.new-chat-start').waitFor();
  const upload = composer.getByRole('button', { name: '上传图片或文件', exact: true });
  const pick = async files => {
    const chooser = page.waitForEvent('filechooser');
    await upload.click();
    const dialog = await chooser;
    assert.equal(dialog.isMultiple(), true);
    await dialog.setFiles(files);
  };
  const imageBytes = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 160; canvas.height = 120;
    const paint = canvas.getContext('2d');
    paint.fillStyle = '#175ac9'; paint.fillRect(0, 0, 160, 120);
    paint.fillStyle = '#ffffff'; paint.fillRect(38, 32, 82, 55);
    return canvas.toDataURL().split(',')[1];
  }), 'base64');
  const beforeUpload = bridge.state.calls.length;
  await pick([
    { name: '界面.png', mimeType: 'image/png', buffer: imageBytes },
    { name: '需求.md', mimeType: 'text/markdown', buffer: Buffer.from('附件联调正文：交付时间是周五。') },
    { name: '待移除.txt', mimeType: 'text/plain', buffer: Buffer.from('这段正文不能出现在模型请求里。') },
  ]);
  const files = composer.getByRole('group', { name: '待发送附件' });
  const remove = files.getByRole('button', { name: '移除 待移除.txt', exact: true });
  await remove.waitFor();
  await page.waitForFunction(() => document.querySelector('#chat-draft-files img')?.naturalWidth > 0);
  await remove.click();
  assert.equal(await files.getByText('待移除.txt', { exact: true }).count(), 0);
  assert.equal(bridge.state.calls.length, beforeUpload, 'Selecting files alone must not contact a provider');
  await chooseModel('model_fixture_text');
  await composer.getByText('发送图片需要支持识图的模型。', { exact: true }).waitFor();
  assert.ok(await send.isDisabled());
  await chooseModel('model_fixture');
  assert.equal(await files.locator('.chat-file').count(), 2);
  assert.equal(await input.inputValue(), '');
  assert.equal(await send.isEnabled(), true, 'An attachment can be sent without an extra text prompt');
  await page.screenshot({ path: path.join(output, 'new-conversation-attachments.png') });
  await send.click();
  await page.waitForURL(url => url.hash.startsWith('#new-chat/'));
  await page.locator('#messages .message.assistant').first().waitFor();
  assert.equal(bridge.state.calls.length, beforeUpload + 1);
  const turn = bridge.state.calls.at(-1).messages.at(-1);
  assert.match(turn.content, /文件：需求\.md\n附件联调正文/);
  assert.doesNotMatch(turn.content, /待移除/);
  assert.equal(turn.images.length, 1);
  assert.match(turn.images[0].mime, /^image\/(webp|png)$/);
  assert.ok(turn.images[0].data.length > 20);
  const attachedId = new URL(page.url()).hash.split('/')[1];
  await page.waitForFunction(async id => {
    const response = await fetch('/api/workspace', { cache: 'no-store' });
    if (!response.ok) return false;
    const { state } = await response.json();
    return state.sessions.some(session => session.id === id && session.messages[0].attachments?.length === 2 && session.messages.length === 2);
  }, attachedId, { polling: 100 });
  await page.reload({ waitUntil: 'networkidle' });
  const sentFiles = page.getByRole('group', { name: '消息附件' });
  await sentFiles.getByText('需求.md', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('.chat-files-sent img')?.naturalWidth > 0);
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.locator('.main-new-chat').evaluate(element => element.scrollWidth <= element.clientWidth));
  await page.screenshot({ path: path.join(output, 'new-conversation-attachments-mobile.png') });
  const rejected = await context.request.post(base + '/api/chat', { data: {
    requestId: 'fixture-images-invalid', assistant: 'general',
    messages: [{ role: 'user', content: 'fixture', images: [{ mime: 'image/svg+xml', data: 'PHN2Zz4=' }] }],
  } });
  assert.equal(rejected.status(), 400);
  assert.equal(bridge.state.calls.length, beforeUpload + 1);
  await page.getByRole('group', { name: '已归档附件' }).getByRole('button', { name: '联调计划.md', exact: true }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + '/#chat');
  await page.locator('#message-input').fill('生成 AI 对话资料空间报告');
  await page.locator('#message-input').press('Enter');
  await page.getByRole('group', { name: '已归档附件' }).getByRole('button', { name: '联调报告.pdf', exact: true }).waitFor();
  assert.doesNotMatch(await page.locator('#toast').textContent(), /Stack overflow|Maximum call stack/i);
  assert.equal(await page.locator('#messages').getByRole('button', { name: '联调报告.pdf', exact: true }).count(), 1);
  await openMaterials();
  await page.getByRole('heading', { name: '资料空间', exact: true }).waitFor();
  await page.getByRole('heading', { name: '联调报告.pdf', exact: true }).waitFor();
  const materialResult = page.locator('#document-results');
  const originFilter = page.getByRole('combobox', { name: '资料来源', exact: true });
  await originFilter.selectOption('chat');
  assert.equal(await materialResult.getByRole('heading', { name: '联调计划.md', exact: true }).count(), 0);
  await page.getByRole('button', { name: '列表视图', exact: true }).click();
  assert.equal(await materialResult.locator('.material-items').getAttribute('data-view'), 'list');
  await page.locator('#document-search').fill('生成 AI 对话资料空间报告');
  assert.equal(await materialResult.locator('.document-card').count(), 3);
  await page.locator('#document-search').fill('');
  await page.getByRole('button', { name: '文件', exact: true }).click();
  await materialResult.getByRole('heading', { name: '联调交付.zip', exact: true }).waitFor();
  await page.getByRole('button', { name: '视频', exact: true }).click();
  const videoCard = materialResult.locator('.document-card').filter({ hasText: '联调短片.webm' });
  await videoCard.getByRole('button', { name: '查看', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#dialog video')?.videoWidth === 32);
  assert.equal(await page.locator('#dialog video').evaluate(video => video.controls), true);
  await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
  await originFilter.selectOption('all');
  await page.getByRole('button', { name: '网格视图', exact: true }).click();
  await page.getByRole('button', { name: '图片', exact: true }).click();
  assert.equal(await materialResult.locator('.document-card').count(), 2);
  await page.getByRole('heading', { name: '封面.png', exact: true }).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('#document-results .material-visual img')].some(image => image.naturalWidth > 0));
  await page.getByRole('button', { name: '文档', exact: true }).click();
  const generatedDoc = materialResult.locator('.document-card').filter({ has: page.getByRole('heading', { name: '联调计划.md', exact: true }) });
  await generatedDoc.getByRole('button', { name: '查看', exact: true }).click();
  await page.getByText('# 资料空间计划', { exact: true }).waitFor();
  const archiveDownload = page.waitForEvent('download');
  await page.locator('#dialog').getByRole('link', { name: '下载', exact: true }).click();
  const downloaded = await archiveDownload;
  assert.equal(downloaded.suggestedFilename(), '联调计划.md');
  assert.equal(await readFile(await downloaded.path(), 'utf8'), '# 资料空间计划');
  const source = page.locator('#dialog').getByRole('link', { name: '查看来源', exact: true });
  assert.equal(await source.getAttribute('href'), '#new-chat/' + attachedId);
  await source.click();
  await page.waitForURL(url => url.hash === '#new-chat/' + attachedId);
  await openMaterials();
  await page.getByRole('button', { name: '全部', exact: true }).click();
  await page.screenshot({ path: path.join(output, 'material-space-desktop.png') });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: '联调报告.pdf', exact: true }).waitFor();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(() => Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
    assert.ok(await page.locator('#main').evaluate(element => element.scrollWidth <= element.clientWidth),
      'Material space must fit the ' + width + 'px viewport');
    await page.screenshot({ path: path.join(output, 'material-space-mobile-' + width + '.png') });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#sidebar').getByRole('link', { name: '自动化', exact: true }).click();
  await page.getByRole('heading', { name: '自动化总览', exact: true }).waitFor();
  await page.locator('.automation-entry[href="#workflows"]').click();
  const board = page.locator('#workflow-board');
  assert.equal(await board.locator('h1.visually-hidden').textContent(), '智能工作流');
  await board.getByRole('button', { name: '新建工作流', exact: true }).click();
  const definition = page.locator('[data-flow-form="definition"]');
  await definition.getByLabel('名称').fill('并行开发联调');
  await definition.getByLabel('项目目标').fill('制作工作流联调演示站');
  await definition.getByRole('button', { name: '创建工作流', exact: true }).click();
  await page.waitForURL(url => url.hash.startsWith('#workflows/workflow-'));
  await board.getByRole('combobox', { name: '切换工作流' }).waitFor();
  const boardNodes = board.locator('.flow-node');
  assert.equal(await boardNodes.count(), 5);
  const palette = board.locator('#flow-node-palette');
  const canvas = board.locator('.flow-viewport');
  const beforePaletteCollapse = (await canvas.boundingBox()).width;
  await board.getByRole('button', { name: '收起节点栏', exact: true }).click();
  await palette.waitFor({ state: 'hidden' });
  assert.ok((await canvas.boundingBox()).width > beforePaletteCollapse + 80);
  await page.screenshot({ path: path.join(output, 'workflow-palette-collapsed.png') });
  await board.getByRole('button', { name: '展开节点栏', exact: true }).click();
  await palette.waitFor();
  const designHandle = board.getByRole('button', { name: '选择节点 界面设计', exact: true });
  await designHandle.scrollIntoViewIfNeeded();
  const design = designHandle.locator('..'), handle = await designHandle.boundingBox();
  assert.ok(handle);
  const beforeMove = await design.evaluate(node => node.style.left);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 40, handle.y + handle.height / 2 + 14, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(old => {
    const node = document.querySelector('[aria-label="选择节点 界面设计"]')?.parentElement;
    return node && node.style.left !== old;
  }, beforeMove);
  const moved = await design.evaluate(node => node.style.left);
  await board.getByRole('button', { name: '添加测试审查', exact: true }).click();
  assert.equal(await boardNodes.count(), 6);
  const review = board.getByRole('button', { name: '选择节点 测试审查', exact: true }).last().locator('..');
  await design.getByRole('button', { name: '从 界面设计 连线', exact: true }).click();
  await review.getByRole('button', { name: '连接到 测试审查', exact: true }).click();
  assert.equal(await board.locator('.flow-edge').count(), 6);
  await palette.getByRole('button', { name: '添加自定义节点', exact: true }).click();
  const customForm = page.locator('[data-flow-form="custom-node"]');
  const customPrompt = '核对交付清单并整理需要跟进的事项。';
  await customForm.getByLabel('名称').fill('需求核对');
  await customForm.getByLabel('模型', { exact: true }).selectOption('model_fixture_text');
  await customForm.getByLabel('任务指令').fill(customPrompt);
  await customForm.getByRole('button', { name: '添加节点', exact: true }).click();
  const customHandle = board.getByRole('button', { name: '选择节点 需求核对', exact: true });
  await customHandle.waitFor();
  assert.equal(await boardNodes.count(), 7);
  await board.getByRole('button', { name: '从 交付汇总 连线', exact: true }).click();
  await board.getByRole('button', { name: '连接到 需求核对', exact: true }).click();
  assert.equal(await board.locator('.flow-edge').count(), 7);
  await board.getByRole('button', { name: '选择节点 功能开发', exact: true }).click();
  const nodeForm = board.locator('[data-flow-form="node"]');
  assert.equal(await nodeForm.getByLabel('模型', { exact: true }).inputValue(), 'model_fixture_text');
  const inspector = board.locator('#flow-node-settings');
  await page.waitForFunction(() => {
    const editor = document.querySelector('.flow-sheet').getBoundingClientRect();
    const workspace = document.querySelector('.workspace').getBoundingClientRect();
    return Math.abs(editor.left - workspace.left) < 2 && Math.abs(editor.right - innerWidth) < 2 &&
      Math.abs(editor.bottom - innerHeight) < 2;
  });
  const canvasWidth = (await canvas.boundingBox()).width;
  await nodeForm.getByLabel('任务指令').fill('交付演示站的实现和验证步骤。');
  await board.getByRole('button', { name: '收起节点设置', exact: true }).click();
  await inspector.waitFor({ state: 'hidden' });
  assert.ok((await canvas.boundingBox()).width > canvasWidth + 80);
  await page.screenshot({ path: path.join(output, 'workflow-inspector-collapsed.png') });
  await board.getByRole('button', { name: '展开节点设置', exact: true }).click();
  assert.equal(await nodeForm.getByLabel('任务指令').inputValue(), '交付演示站的实现和验证步骤。');
  const saveNode = nodeForm.getByRole('button', { name: '保存节点', exact: true });
  assert.ok(await saveNode.evaluate(node => {
    const formStyle = getComputedStyle(node.form);
    const contentRight = node.form.getBoundingClientRect().right -
      parseFloat(formStyle.paddingRight) - parseFloat(formStyle.borderRightWidth);
    return Math.abs(node.getBoundingClientRect().right - contentRight) < 2;
  }));
  await saveNode.click();
  const startFlow = board.getByRole('button', { name: '运行工作流', exact: true });
  await startFlow.click();
  await page.waitForFunction(() => document.querySelectorAll('.flow-cursor:not([hidden])').length === 2);
  const stageModels = await board.locator('.flow-cursor:not([hidden]) strong').allTextContents();
  assert.ok(stageModels.includes('Harbor Text') && stageModels.includes('Atlas Vision'));
  await page.screenshot({ path: path.join(output, 'workflow-parallel-desktop.png') });
  await page.waitForFunction(() => String(document.querySelector('.flow-run-status')?.dataset.status) === 'success');
  const workflowCalls = bridge.state.calls.filter(call => call.messages.at(-1).content.includes('制作工作流联调演示站'));
  assert.equal(workflowCalls.length, 7);
  const customCall = workflowCalls.find(call => call.messages.at(-1).content.includes(customPrompt));
  assert.equal(customCall?.modelKey, 'model_fixture_text');
  assert.match(customCall.messages.at(-1).content, /交付汇总联调结果/);
  const reviewInput = workflowCalls.find(call => call.messages.at(-1).content.includes('界面设计联调结果') &&
    call.messages.at(-1).content.includes('功能开发联调结果'));
  assert.ok(reviewInput, 'The shared review gets the results of both upstream models');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => String(document.querySelector('.flow-run-status')?.dataset.status) === 'success');
  assert.equal(await design.evaluate(node => node.style.left), moved);
  assert.equal(await board.locator('.flow-edge').count(), 7);
  await customHandle.click();
  assert.equal(await nodeForm.getByLabel('任务指令').inputValue(), customPrompt);
  assert.equal(await nodeForm.getByLabel('模型', { exact: true }).inputValue(), 'model_fixture_text');
  await designHandle.click();
  await board.getByRole('button', { name: '查看结果', exact: true }).click();
  await page.getByText('界面设计联调结果', { exact: true }).waitFor();
  await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
  assert.ok(await board.evaluate(element => element.scrollWidth <= element.clientWidth));
  await board.getByRole('button', { name: '收起节点栏', exact: true }).click();
  await palette.waitFor({ state: 'hidden' });
  await board.getByRole('button', { name: '展开节点栏', exact: true }).click();
  await palette.waitFor();
  await board.getByRole('button', { name: '适应画布', exact: true }).click();
  await page.screenshot({ path: path.join(output, 'workflow-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#sidebar a[href="#data-center"]').hover();
  await page.locator('#data-center-sidebar').getByRole('link', { name: '模型用量', exact: true }).click();
  await page.getByRole('heading', { name: '模型用量', exact: true }).waitFor();
  const usage = page.locator('#usage-dashboard');
  await usage.locator('.usage-kpi').nth(3).waitFor();
  const week = usage.getByRole('button', { name: '每周', exact: true });
  assert.equal(await week.getAttribute('aria-pressed'), 'true');
  await usage.getByRole('region', { name: '模型调用明细表', exact: true }).waitFor();
  assert.equal(await usage.locator('[data-usage-point]').count(), 7);
  await usage.getByRole('button', { name: '调用', exact: true }).click();
  await usage.locator('[data-usage-series="calls"]').waitFor();
  await usage.getByRole('button', { name: 'Token', exact: true }).click();
  await usage.getByRole('button', { name: '每日', exact: true }).click();
  await usage.locator('[data-usage-point]').nth(23).waitFor({ state: 'attached' });
  assert.equal(await usage.locator('[data-usage-point]').count(), 24);
  await usage.getByRole('button', { name: '每月', exact: true }).click();
  await usage.locator('[data-usage-point]').nth(27).waitFor({ state: 'attached' });
  assert.ok(await usage.locator('[data-usage-point]').count() <= 31);
  await usage.getByRole('button', { name: '上一周期', exact: true }).click();
  await usage.getByText('该周期暂无模型调用', { exact: true }).waitFor();
  await usage.getByRole('button', { name: '本期', exact: true }).click();
  await usage.getByRole('region', { name: '模型调用明细表', exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, 'model-usage-desktop.png'), fullPage: true });

  await usage.getByRole('combobox', { name: '筛选调用来源' }).selectOption('workflow');
  const details = usage.getByRole('region', { name: '模型调用明细表' });
  await details.waitFor();
  assert.equal(await details.locator('tbody tr').count(), workflowCalls.length);
  assert.equal(await details.getByText('工作流', { exact: true }).count(), workflowCalls.length);
  const modelFilter = usage.getByRole('combobox', { name: '筛选模型' });
  await modelFilter.selectOption('model_fixture_text');
  await details.waitFor();
  assert.ok(await details.getByText('Harbor Text', { exact: true }).count() > 0);
  assert.equal(await details.getByText('Atlas Vision', { exact: true }).count(), 0);
  const savedCsv = page.waitForEvent('download');
  await usage.getByRole('button', { name: '导出统计', exact: true }).click();
  const csv = await savedCsv;
  assert.match(csv.suggestedFilename(), /^宙桥 QIAOZORA-模型用量-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.match(await readFile(await csv.path(), 'utf8'), /^\uFEFF"起始日期".*\r\n.*"Harbor Text"/);
  await usage.getByRole('combobox', { name: '筛选请求状态' }).selectOption('failed');
  await usage.getByText('没有符合条件的请求', { exact: true }).waitFor();
  await usage.getByRole('combobox', { name: '筛选请求状态' }).selectOption('');
  await details.waitFor();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(() => Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
    assert.ok(await usage.evaluate(element => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth),
      'Model usage must fit the ' + width + 'px viewport');
    await page.screenshot({ path: path.join(output, 'model-usage-mobile-' + width + '.png'), fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log('Model usage passed: real model events, periods, trend, source and model filters, status, export, and mobile layout.');
  console.log('Smart workflow passed: title and navigation, folding panels, custom node creation and execution, linked inputs, right-aligned save, persistence, and mobile layout.');
  console.log('Model square passed: catalog updates, text, vision and video categories, empty video state, provider filter, text chat selection, and responsive layout.');
  console.log('Material space passed: both conversation modes, streamed file replies, image thumbnails, video preview, type and source filters, search, view switch, download, original conversation, reload, and responsive layout.');
  console.log('New conversation upload passed: native chooser, image preview, document content, removal, text-only model guard, real bridge payload, persistence, and mobile layout.');
  console.log('Standalone chat browser flow passed: model selection, empty and IME guards, Enter and Shift+Enter, first and follow-up replies, persistence, history reopening, isolation from AI chat, and mobile layout.');
  console.log('MCP browser flow passed: real HTTP discovery and execution, auth failure, secret isolation, native tool catalog, manual calls, consent/cancel, model continuation, account isolation, persistence, disconnect, and desktop/320/390px layouts.');
} catch (error) {
  if (pageForFailure && contextForFailure && baseForFailure) {
    const data = await (await contextForFailure.request.get(baseForFailure + '/api/workspace')).json();
    console.log('Plugin UI diagnostics: ' + JSON.stringify({
      tasks: data.state?.tasks.map(task => ({ status: task.status, error: task.error, pluginIds: task.pluginIds })).slice(0, 3),
      bridgeCalls: bridge.state.calls.length, toolCalls: mcp.state.calls.length,
      ui: await pageForFailure.evaluate(() => ({ hash: location.hash, toast: document.querySelector('#toast')?.textContent,
        draft: document.querySelector('#message-form')?.dataset.draft,
        inputLength: document.querySelector('#message-input')?.value.length, disabled: document.querySelector('#message-form button[type="submit"]')?.disabled,
        viewport: innerWidth, main: { width: document.querySelector('.main')?.clientWidth, scrollWidth: document.querySelector('.main')?.scrollWidth },
        overflow: [...document.querySelectorAll('.main *')].filter(el => el.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map(el => ({ tag: el.tagName, cls: el.className, right: Math.round(el.getBoundingClientRect().right) })) }))
    }));
    await pageForFailure.evaluate(() => document.querySelectorAll('[data-plugin-secret]').forEach(input => { input.value = ''; }));
    await pageForFailure.screenshot({ path: path.join(output, 'plugins-failure.png'), fullPage: true });
  }
  console.log("::error title=plugins-ui-check::" + String(error?.stack || error).slice(0, 3000).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A"));
  throw error;
} finally {
  if (browser) await browser.close();
  if (child.exitCode === null && child.signalCode === null) { const stopped = once(child, 'exit'); child.kill(); await stopped; }
  await mcp.close(); await bridge.close();
  await rm(directory, { recursive: true, force: true });
}
