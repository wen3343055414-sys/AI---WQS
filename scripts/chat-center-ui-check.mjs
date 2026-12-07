import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { STORAGE_KEY } from '../qiaozora-frontend/public/core.js';
import { createFrontendServer } from '../qiaozora-frontend/scripts/serve.mjs';
import { startFrontend, startService } from './processes.mjs';
import { bridgeFixture } from '../qiaozora-backend/scripts/testing/mcp-fixture.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const data = await mkdtemp(path.join(tmpdir(), 'wqs-chat-center-ui-'));
const direct = process.env.QIAOZORA_UI_DIRECT === '1';
const output = path.resolve(direct ? 'artifacts/direct' : 'artifacts/auth');
await mkdir(output, { recursive: true });
const bridge = await bridgeFixture({ images: true,
  avatars: { model_fixture_text: 'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=' },
  stream: input => input.messages.at(-1).content.includes('停止联调') ? 8000 : 650,
  decorateConfig(config) {
    const [a, b] = config.models;
    return { models: [{ ...a, name: 'Atlas Vision', preset: 'deepseek' }, { ...b, name: 'Harbor Text', avatarRevision: 1 }] };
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
const environment = { HOST: '127.0.0.1', PORT: '0', DATA_DIR: data, FRONTEND_ORIGINS: '',
  APP_VERSION: 'chat-center-fixture', MODEL_GATEWAY_URL: bridge.origin + '/internal/model', MODEL_BRIDGE_TOKEN_FILE: tokenFile };
let browser, page, backend, frontend, listener;
const failedRequests = [];
try {
  let base;
  if (direct) {
    listener = createServer();
    await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + listener.address().port;
    environment.FRONTEND_ORIGINS = base;
  }
  backend = await startService('../qiaozora-backend/src/server.js', [], environment);
  if (direct) {
    const configured = createFrontendServer({ apiBase: backend.origin + '/api/v1' });
    listener.on('request', configured.listeners('request')[0]);
  } else {
    frontend = await startFrontend({ QIAOZORA_FRONTEND_PORT: '0', QIAOZORA_FRONTEND_HOST: '127.0.0.1',
      QIAOZORA_API_BASE: '/api', QIAOZORA_API_UPSTREAM: backend.origin });
    base = frontend.origin;
  }
  const apiRoute = path => (direct ? '/api/v1' : '/api') + path;
  const apiOrigin = direct ? backend.origin : base;
  const password = 'fixture-chat-center-password';
  assert.equal((await fetch(apiOrigin + apiRoute('/setup'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })).status, 200);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  page = await context.newPage();
  const errors = [];
  const inspectPage = tab => {
    tab.on('pageerror', error => errors.push(error.message));
    tab.on('response', response => {
      const status = response.status();
      if (status >= 500) failedRequests.push({
        method: response.request().method(), path: new URL(response.url()).pathname, status,
      });
    });
  };
  inspectPage(page);
  context.on('page', inspectPage);
  await page.goto(base + '/#chat');
  await page.locator('#public-login').click();
  await page.locator('#auth-account').fill('admin');
  await page.locator('#auth-password').fill(password);
  const [workspace] = await Promise.all([
    context.waitForEvent('page'),
    page.locator('.server-access').getByRole('button', { name: '登录', exact: true }).click(),
  ]);
  await workspace.locator('#sidebar').waitFor();
  await page.close();
  page = workspace;
  await page.goto(base + '/#settings');
  const userName = '联调成员 <样例>';
  await page.getByRole('button', { name: '编辑资料', exact: true }).click();
  const profileForm = page.locator('#account-settings-form');
  await profileForm.getByLabel('用户名', { exact: true }).fill(userName);
  await profileForm.getByRole('button', { name: '保存', exact: true }).click();
  await page.locator('[data-profile-name]').filter({ hasText: userName }).waitFor();
  await page.goto(base + '/#chat');

  const root = page.locator('.chat-center'), sidebar = root.locator('#chat-session-panel'), members = root.locator('#chat-members-panel');
  const transcript = root.locator('#chat-message-list'), composer = page.locator('#message-form');
  const expectUserName = () => transcript.locator('.message.user .message-label strong')
    .filter({ hasText: userName }).last().waitFor();
  const expectAvatar = (area, source) => page.waitForFunction(({ area, source }) =>
    [...document.querySelectorAll(area + ' img.model-brand-image')].some(image =>
      image.getAttribute('src') === source && image.complete && image.naturalWidth > 0), { area, source });
  const officialAvatar = './model-logos/deepseek.svg', uploadedAvatar = (direct ? apiOrigin : '') + apiRoute('/model-avatars/model_fixture_text?rev=1');
  const send = async text => {
    await composer.locator('textarea').fill(text);
    await page.waitForFunction(() => !document.querySelector('#message-form button[type="submit"]')?.disabled);
    await composer.locator('textarea').press('Enter');
  };
  const makeRoom = async (title, mode) => {
    await sidebar.getByRole('button', { name: '新建会话', exact: true }).click();
    const form = page.locator('#room-create-form');
    await form.getByLabel('会话名称').fill(title);
    await form.getByLabel('对话模式').selectOption(mode);
    await form.getByRole('button', { name: '新建会话', exact: true }).click();
    await root.getByRole('heading', { name: title, exact: true }).waitFor();
    assert.equal(await root.locator('.chat-mode-switch, .chat-starters').count(), 0);
    // 空状态只删左右漂浮图标块与四张快捷提问卡；中心图标、轨道、问候、
    // 标题、模型副标题与输入框保留。
    const welcome = root.locator('.chat-welcome');
    await welcome.locator('.chat-welcome-greeting').waitFor();
    assert.equal(await welcome.locator('.chat-hero-left, .chat-hero-right').count(), 0);
    assert.equal(await welcome.locator('.chat-quick-prompts, .chat-starter').count(), 0);
    assert.equal(await welcome.locator('.chat-hero-center').count(), 1);
    assert.equal(await welcome.locator('.chat-hero-orbit').count(), 2);
    assert.match(await welcome.locator('.chat-welcome-greeting').innerText(),
      /^(夜深了|早上好|上午好|中午好|下午好|晚上好)$/);
    assert.equal(await welcome.locator('h2').innerText(), {
      single: '今天想聊点什么？', group: '想和大家聊点什么？', collaborate: '想一起完成什么？',
    }[mode]);
    assert.match(await welcome.locator('.chat-welcome-subtitle').innerText(), /随时开始|位成员已就绪/);
    await composer.locator('textarea').waitFor();
    assert.equal(await root.locator('.chat-header .row-actions').count(), mode === 'collaborate' ? 1 : 0);
    assert.equal(await composer.locator('select, [data-action="attach"], [data-action="plugin-picker"], [data-action="room-option"]').count(), 0);
  };
  const addTeam = async () => {
    await members.getByRole('button', { name: '添加成员', exact: true }).first().click();
    const team = page.locator('#chat-team-form');
    await team.locator('input[name="members"][value="model_fixture"]').check();
    await team.locator('input[name="members"][value="model_fixture_text"]').check();
    await team.getByRole('button', { name: '保存成员', exact: true }).click();
  };
  await sidebar.getByRole('heading', { name: '聊天', exact: true }).waitFor();
  await sidebar.getByRole('searchbox', { name: '搜索聊天', exact: true }).waitFor();
  assert.equal(await sidebar.getByRole('button', { name: /^(全部会话|收藏会话)$/ }).count(), 0);
  await makeRoom('对话中心验收室', 'single');
  const singleUrl = page.url();
  await members.getByRole('button', { name: '选择模型', exact: true }).click();
  const modelForm = page.locator('#room-model-form');
  const select = modelForm.locator('select[name="modelKey"]');
  await select.locator('option[value="model_fixture_text"]').waitFor({ state: 'attached' });
  await select.selectOption('model_fixture');
  await modelForm.getByRole('button', { name: '保存', exact: true }).click();
  await composer.getByRole('button', { name: '上传图片或文件', exact: true }).waitFor();
  await composer.locator('#chat-upload-input').setInputFiles({ name: '验收需求.md', mimeType: 'text/markdown', buffer: Buffer.from('验收文档正文') });
  await composer.getByText('验收需求.md', { exact: true }).waitFor();
  await send('单聊联调请求');
  await root.locator('.room-stream-text').first().waitFor();
  await transcript.getByText('Atlas 的独立回答', { exact: true }).waitFor();
  await expectUserName();
  await expectAvatar('#chat-message-list .message.assistant', officialAvatar);
  await expectAvatar('#chat-members-panel', officialAvatar);
  assert.ok(await transcript.getByRole('table').count());
  assert.match(bridge.state.calls.at(-1).messages.at(-1).content, /验收文档正文/);

  await root.getByRole('button', { name: '成员', exact: true }).click();
  await members.waitFor({ state: 'hidden' });
  await root.getByRole('button', { name: '成员', exact: true }).click();
  await members.waitFor();
  await makeRoom('群聊验收室', 'group');
  await addTeam();
  const singleFilter = sidebar.getByRole('button', { name: '我的单聊', exact: true });
  const rooms = sidebar.locator('#chat-session-list');
  await singleFilter.click();
  await rooms.getByText('对话中心验收室', { exact: true }).waitFor();
  assert.equal(await rooms.getByText('群聊验收室', { exact: true }).count(), 0);
  await singleFilter.click();
  await rooms.getByText('群聊验收室', { exact: true }).waitFor();
  const groupUrl = page.url();
  const roomActions = title => rooms.locator('.room-session-entry > .row-actions').filter({
    has: page.locator('summary[aria-label="' + title + '的会话操作"]'),
  });
  const singleActions = roomActions('对话中心验收室'), groupActions = roomActions('群聊验收室');
  await composer.locator('textarea').fill('管理其他聊天时保留草稿');
  await singleActions.locator('summary').click();
  await singleActions.getByRole('button', { name: '收藏会话', exact: true }).click();
  await singleActions.locator('summary').click();
  await singleActions.getByRole('button', { name: '取消收藏', exact: true }).waitFor();
  await singleActions.getByRole('button', { name: '归档会话', exact: true }).click();
  await singleActions.waitFor({ state: 'detached' });
  assert.equal(page.url(), groupUrl);
  await sidebar.getByRole('button', { name: '已归档', exact: true }).click();
  await singleActions.locator('summary').click();
  await singleActions.getByRole('button', { name: '恢复会话', exact: true }).click();
  await sidebar.getByRole('button', { name: '返回聊天', exact: true }).click();
  assert.equal(page.url(), groupUrl);
  assert.equal(await composer.locator('textarea').inputValue(), '管理其他聊天时保留草稿');
  await members.getByRole('button', { name: '配置 Atlas Vision', exact: true }).click();
  await page.getByLabel('显示名称').fill('架构 Agent');
  await page.getByLabel('能力与工作指令').fill('用表格说明验证结果。');
  await page.getByRole('button', { name: '保存 Agent', exact: true }).click();
  await members.getByText('架构 Agent', { exact: true }).first().waitFor();
  const count = bridge.state.calls.length;
  await send('群聊并发联调');
  await transcript.getByText('Atlas 的独立回答', { exact: true }).waitFor();
  await transcript.getByText('Harbor 的独立回答', { exact: true }).waitFor();
  assert.deepEqual(bridge.state.calls.slice(count).map(item => item.modelKey).sort(), ['model_fixture', 'model_fixture_text']);
  assert.equal(await transcript.locator('.assistant').count(), 2);
  await expectUserName();
  await expectAvatar('#chat-message-list .message.assistant', officialAvatar);
  await expectAvatar('#chat-message-list .message.assistant', uploadedAvatar);
  await expectAvatar('#chat-session-list', officialAvatar);
  await expectAvatar('.chat-header', uploadedAvatar);
  await groupActions.locator('summary').click();
  const groupMenu = groupActions.locator('.row-action-list');
  await groupMenu.waitFor();
  assert.ok(await groupMenu.evaluate(menu => {
    const row = menu.closest('.room-session-entry'), trigger = row.querySelector('summary'), link = row.querySelector('a');
    const rail = menu.closest('#chat-session-list').getBoundingClientRect(), bounds = menu.getBoundingClientRect();
    return trigger.getBoundingClientRect().left >= link.getBoundingClientRect().right - 1 &&
      bounds.left >= rail.left && bounds.right <= rail.right;
  }), 'The group menu is anchored to the right end of the conversation row');
  // 会话菜单重新设计：六个动作完整显示不被裁切，按钮/菜单尺寸与 aria 正确，
  // 列表撑满面板高度，滚动条为细的低调样式。
  assert.deepEqual(await groupMenu.getByRole('button').allTextContents(),
    ['重命名对话', '导出会话', '置顶会话', '收藏会话', '归档会话', '删除会话']);
  assert.equal(await groupActions.locator('summary').getAttribute('aria-haspopup'), 'menu');
  assert.equal(await groupActions.locator('summary').getAttribute('aria-expanded'), 'true');
  assert.ok(await groupMenu.evaluate(menu => {
    const list = menu.closest('#chat-session-list'), rail = list.getBoundingClientRect();
    const panel = list.closest('#chat-session-panel').getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const trigger = menu.closest('.room-session-entry').querySelector('summary').getBoundingClientRect();
    const items = [...menu.querySelectorAll('button')];
    const style = getComputedStyle(list);
    return bounds.width >= 180 && bounds.top >= rail.top && bounds.bottom <= rail.bottom &&
      bounds.right < rail.right && menu.scrollHeight <= menu.clientHeight + 1 &&
      items.every(item => { const height = item.getBoundingClientRect().height; return height >= 36 && height <= 40; }) &&
      trigger.width === 32 && trigger.height === 32 &&
      Math.abs(rail.bottom - (panel.bottom - 11)) <= 2 &&
      style.scrollbarWidth === 'thin' && style.scrollbarGutter === 'stable';
  }), 'The conversation menu is fully visible with a thin scrollbar and a full-height list');
  await page.screenshot({ path: path.join(output, 'chat-center-group-row-actions.png') });
  await page.keyboard.press('Escape');
  await groupMenu.waitFor({ state: 'hidden' });
  assert.equal(await groupActions.locator('summary').getAttribute('aria-expanded'), 'false');
  assert.ok(await groupActions.locator('summary').evaluate(node => node === document.activeElement),
    'Escape closes the conversation menu and returns focus to its button');

  await composer.getByRole('button', { name: '选择回复成员', exact: true }).click();
  await page.locator('#room-targets-form [value="model_fixture_text"]').check();
  await page.getByRole('button', { name: '应用', exact: true }).click();
  const targeted = bridge.state.calls.length;
  await send('只询问指定成员');
  await page.waitForFunction(() => document.querySelectorAll('#chat-message-list .message.assistant').length === 3);
  assert.equal(bridge.state.calls.length, targeted + 1);
  assert.equal(bridge.state.calls.at(-1).modelKey, 'model_fixture_text');

  await makeRoom('协作验收室', 'collaborate');
  await addTeam();
  await send('开发网站协作联调');
  await members.getByText('主控拆解', { exact: true }).waitFor();
  await members.getByText('评审需求架构', { exact: true }).first().waitFor();
  await transcript.getByText('交付联调总结', { exact: true }).waitFor();
  await expectUserName();
  const review = bridge.state.calls.find(input => input.messages.at(-1).content.includes('你的子任务是：评审需求架构'));
  assert.match(review.messages.at(-1).content, /架构分工联调结果/);
  await page.reload({ waitUntil: 'networkidle' });
  await transcript.getByText('交付联调总结', { exact: true }).waitFor();
  await expectUserName();
  await expectAvatar('#chat-members-panel', uploadedAvatar);
  await members.getByText('主控拆解', { exact: true }).waitFor();

  for (const [width, height] of [[1920, 1080], [2048, 1118], [2560, 1440], [390, 844], [320, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => innerWidth > 760 || Math.abs(document.querySelector('.workspace').getBoundingClientRect().left) < 0.5);
    assert.ok(await root.evaluate(element => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth),
      'Chat center must fit viewport ' + width);
    await page.waitForFunction(() => {
      const chat = document.querySelector('.chat-center').getBoundingClientRect();
      const top = document.querySelector('.topbar').getBoundingClientRect();
      const workspace = document.querySelector('.workspace').getBoundingClientRect();
      // 非首页桌面顶栏隐藏（矩形为零），左缘以工作区为准；窄屏顶栏保留占 62px。
      return Math.abs(chat.left - workspace.left) < 2 && Math.abs(chat.top - top.bottom) < 2 &&
        Math.abs(chat.right - innerWidth) < 2 && Math.abs(chat.bottom - innerHeight) < 2;
    });
    await page.screenshot({ path: path.join(output, 'chat-center-' + width + '.png') });
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(singleUrl);
  await root.getByRole('heading', { name: '对话中心验收室', exact: true }).waitFor();
  await send('停止联调');
  await root.locator('.room-stream-text').first().waitFor();
  await composer.getByRole('button', { name: '停止生成', exact: true }).click();
  await members.getByText('已停止', { exact: true }).first().waitFor();

  await page.goto(base + '/#new-chat');
  const threads = page.locator('#new-chat-list');
  const homeNav = page.locator('#sidebar nav a[href="#home"]');
  const homeSidebar = page.locator('#home-sidebar');
  const threadEntry = homeSidebar.getByRole('button', { name: '新对话', exact: true });
  const threadStart = threads.getByRole('button', { name: '新对话', exact: true });
  const previewThreads = async () => {
    const hash = new URL(page.url()).hash;
    await homeNav.hover();
    await threadEntry.hover();
    await threads.waitFor();
    assert.equal(new URL(page.url()).hash, hash);
    assert.equal(await threadEntry.getAttribute('aria-expanded'), 'true');
  };
  const openThreadsWithKeyboard = async () => {
    await homeNav.hover();
    await homeSidebar.waitFor();
    await threadEntry.press('ArrowRight');
    await threads.waitFor();
    assert.ok(await threadStart.evaluate(button => button === document.activeElement));
  };
  const openMobileThreads = async () => {
    await page.locator('.topbar [data-menu-button]').click();
    await homeNav.click();
    await threadEntry.click();
    await threads.waitFor();
  };
  const recent = threads.locator('[data-new-chat-section="recent"]');
  const pinned = threads.locator('[data-new-chat-section="pinned"]');
  await threads.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.topbar [aria-controls="new-chat-list"]').count(), 0);
  await composer.locator('textarea').focus();
  await previewThreads();
  assert.ok(await composer.locator('textarea').evaluate(input => input === document.activeElement));
  await page.waitForFunction(() => {
    const sidebar = document.querySelector('#home-sidebar').getBoundingClientRect();
    const list = document.querySelector('#new-chat-list').getBoundingClientRect();
    const header = document.querySelector('.topbar').getBoundingClientRect();
    const main = document.querySelector('#main').getBoundingClientRect();
    return Math.abs(sidebar.right - list.left) < 1 && Math.abs(header.bottom - list.top) < 1 &&
      Math.abs(list.right - main.left) < 1;
  });
  await threadStart.hover();
  assert.ok(await homeSidebar.isVisible());
  assert.ok(await threadStart.evaluate(button => button.matches(':hover')));
  assert.ok(await threadStart.evaluate(button => button.nextElementSibling?.dataset.newChatSection === 'pinned'));
  assert.deepEqual(await threads.locator('[data-new-chat-section] > summary').allTextContents().then(labels => labels.map(label => label.trim())), ['置顶', '项目', '最近']);
  await page.locator('#page-title').hover();
  await threads.waitFor({ state: 'hidden' });
  await homeSidebar.waitFor({ state: 'hidden' });
  await send('新对话列表联调甲');
  await page.locator('.new-chat-thread .message.assistant').first().waitFor();
  const firstTitle = '新对话列表联调甲', secondTitle = '新对话列表联调乙', renamedTitle = firstTitle + '已改名';
  const threadActions = title => threads.locator('.new-chat-list-entry > .row-actions').filter({
    has: page.locator('summary[aria-label="' + title + '的会话操作"]'),
  });
  let firstThread = recent.getByRole('link', { name: firstTitle, exact: true });
  await previewThreads();
  await firstThread.waitFor();
  await threadStart.click();
  await page.locator('.new-chat-start #message-form[data-draft="new"]').waitFor();
  await previewThreads();
  assert.ok(await recent.locator('ul').evaluate(list => {
    const extra = Array.from({ length: 60 }, () => list.firstElementChild.cloneNode(true));
    list.append(...extra);
    const rail = list.closest('#new-chat-list');
    const scrolls = rail.scrollHeight > rail.clientHeight && rail.getBoundingClientRect().bottom <= innerHeight + 1;
    extra.forEach(row => row.remove());
    return scrolls;
  }), 'A long history must scroll inside the rail and fit in the workspace');
  await send('新对话列表联调乙');
  await page.getByRole('heading', { name: '新对话列表联调乙', exact: true }).waitFor();
  await page.locator('.new-chat-thread .message.assistant').first().waitFor();
  assert.equal(await page.locator('.new-chat-thread-header .row-actions').count(), 0);
  const draft = composer.locator('textarea');
  await draft.fill('隐藏后保留输入');
  await openThreadsWithKeyboard();
  const firstMenu = threadActions(firstTitle);
  await firstMenu.locator('summary').click();
  const options = firstMenu.locator('.row-action-list');
  await options.waitFor();
  assert.deepEqual(await options.getByRole('button').allTextContents(),
    ['重命名对话', '导出会话', '置顶会话', '删除会话']);
  assert.ok(await options.evaluate(menu => {
    const rail = menu.closest('#new-chat-list').getBoundingClientRect(), bounds = menu.getBoundingClientRect();
    const row = menu.closest('li'), link = row.querySelector('a'), trigger = row.querySelector('.row-actions summary');
    return bounds.left >= rail.left && bounds.right <= rail.right &&
      link.getBoundingClientRect().right <= trigger.getBoundingClientRect().left + 1;
  }), 'The row action control is on the right and its popup fits inside the rail');
  await page.screenshot({ path: path.join(output, 'new-chat-row-actions-desktop.png') });
  await options.getByRole('button', { name: '重命名对话', exact: true }).click();
  const rename = page.locator('#session-name-form');
  await rename.getByLabel('对话名称').fill(renamedTitle);
  await rename.getByRole('button', { name: '保存名称', exact: true }).click();
  firstThread = recent.getByRole('link', { name: renamedTitle, exact: true });
  await firstThread.waitFor();
  assert.equal(await page.locator('#page-title').textContent(), secondTitle);
  assert.equal(await draft.inputValue(), '隐藏后保留输入');

  const secondMenu = threadActions(secondTitle);
  await secondMenu.locator('summary').click();
  const pinSaved = page.waitForResponse(response =>
    new URL(response.url()).pathname === apiRoute('/workspace') && response.request().method() === 'PUT' &&
    response.request().postDataJSON().state.sessions.some(item => item.title === secondTitle && item.pinned));
  await secondMenu.getByRole('button', { name: '置顶会话', exact: true }).click();
  assert.ok((await pinSaved).ok(), 'The pinned conversation should be saved');
  const secondThread = pinned.getByRole('link', { name: '新对话列表联调乙', exact: true });
  await secondThread.waitFor();
  assert.equal(await secondThread.getAttribute('aria-current'), 'page');
  assert.equal(await recent.getByRole('link').count(), 1);
  await recent.locator(':scope > summary').click();
  await firstThread.waitFor({ state: 'hidden' });
  await recent.locator(':scope > summary').click();
  await firstThread.waitFor();

  await page.keyboard.press('Escape');
  await threads.waitFor({ state: 'hidden' });
  assert.equal(await threadEntry.getAttribute('aria-expanded'), 'false');
  await draft.hover();
  await previewThreads();
  assert.equal(await draft.inputValue(), '隐藏后保留输入');
  const splitter = page.locator('[data-chat-list-resize]');
  const start = Number(await splitter.getAttribute('aria-valuenow'));
  const handle = await splitter.boundingBox();
  assert.ok(handle);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 64, handle.y + handle.height / 2, { steps: 8 });
  await page.mouse.up();
  assert.equal(Number(await splitter.getAttribute('aria-valuenow')), start + 64);
  await splitter.press('ArrowRight');
  const expandedWidth = Number(await splitter.getAttribute('aria-valuenow'));
  assert.ok(expandedWidth > start + 64);
  await draft.fill('');
  const status = await (await page.request.get(apiOrigin + apiRoute('/status'))).json();
  const key = STORAGE_KEY + '.pending.' + status.serverId + '.' + status.user.id;
  await page.waitForFunction(key => localStorage.getItem(key) === null, key);
  const saved = await (await page.request.get(apiOrigin + apiRoute('/workspace'))).json();
  assert.ok(saved.state.sessions.some(item => item.title === secondTitle && item.pinned));
  // Leave the committed snapshot in the browser cache as if the save reply was lost.
  await page.evaluate(({ key, state, revision }) => {
    localStorage.setItem(key, JSON.stringify({ state, baseRevision: revision - 1 }));
  }, { key, state: saved.state, revision: saved.revision });
  await page.reload({ waitUntil: 'networkidle' });
  await previewThreads();
  await secondThread.waitFor();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
  assert.equal(await page.locator('#sync-conflict').isVisible(), false);
  assert.equal(Number(await splitter.getAttribute('aria-valuenow')), expandedWidth);
  await page.screenshot({ path: path.join(output, 'new-chat-rail-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await threads.waitFor({ state: 'hidden' });
  await openMobileThreads();
  await firstThread.waitFor();
  assert.ok(await threadStart.evaluate(node => node === document.activeElement));
  assert.ok(await page.locator('.main').evaluate(element => element.inert));
  const mobileMenu = threadActions(renamedTitle);
  await mobileMenu.locator('summary').press('Enter');
  const mobileRename = mobileMenu.getByRole('button', { name: '重命名对话', exact: true });
  await mobileRename.waitFor();
  await page.keyboard.press('Tab');
  assert.ok(await mobileRename.evaluate(node => node === document.activeElement));
  await page.screenshot({ path: path.join(output, 'new-chat-row-actions-mobile.png') });
  await page.keyboard.press('Escape');
  await mobileRename.waitFor({ state: 'hidden' });
  assert.equal(await threadEntry.getAttribute('aria-expanded'), 'true');
  await page.screenshot({ path: path.join(output, 'new-chat-rail-mobile.png') });
  await firstThread.click();
  await page.getByRole('heading', { name: renamedTitle, exact: true }).waitFor();
  await threads.waitFor({ state: 'hidden' });
  await page.locator('.new-chat-thread .message.assistant').first().waitFor();
  const firstUrl = page.url();
  await draft.fill('删除其他会话时保留输入');
  await openMobileThreads();
  await secondMenu.locator('summary').click();
  await secondMenu.getByRole('button', { name: '删除会话', exact: true }).click();
  const recycle = page.waitForResponse(response =>
    new URL(response.url()).pathname === apiRoute('/recycle-bin') && response.request().method() === 'POST');
  await page.locator('#dialog [data-action="confirm"]').click();
  const recycled = await recycle;
  assert.ok(recycled.ok(), 'Moving the conversation to the recycle bin returned HTTP ' + recycled.status());
  await secondThread.waitFor({ state: 'detached' });
  assert.equal(new URL(page.url()).hash, '#home');
  await firstThread.click();
  await page.waitForURL(firstUrl);
  await threads.waitFor({ state: 'hidden' });
  assert.equal(await draft.inputValue(), '删除其他会话时保留输入');
  await openMobileThreads();
  await threadStart.click();
  await page.locator('.new-chat-start #message-form[data-draft="new"]').waitFor();
  await threads.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.id === 'message-input');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(base + '/#models');
  await expectAvatar('.model-square-card', officialAvatar);
  await expectAvatar('.model-square-card', uploadedAvatar);
  await page.screenshot({ path: path.join(output, 'model-square-brand-avatars.png') });
  await page.goto(base + '/#home');
  await page.locator('.home-toolbar-search').click();
  await page.locator('#global-search').fill('Atlas Vision');
  const modelResult = page.getByRole('option', { name: /Atlas Vision/ }).filter({ hasText: '模型' });
  await modelResult.click();
  await page.waitForURL('**/#models');
  assert.equal(await page.locator('#model-square-search').inputValue(), 'Atlas Vision');
  await expectAvatar('.model-square-card', officialAvatar);
  assert.deepEqual(errors, []);
  assert.deepEqual(failedRequests, []);
  console.log('AI chat center passed: group and collaboration scheduling, bridge deltas, permissions, files, stop, profile names, row actions, shared model avatars and full workspace layout.');
  console.log('New chat rail passed: hover and keyboard opening, row actions, pinning, resizing, draft retention, mobile access, and recycling after a lost save confirmation.');
} catch (error) {
  if (page) {
    console.log('Failed server requests: ' + JSON.stringify(failedRequests));
    console.log('Chat center browser diagnostics: ' + JSON.stringify(await page.evaluate(() => ({
      route: location.hash, lastToast: document.querySelector('#toast')?.textContent,
      syncConflict: document.querySelector('#sync-conflict')?.hidden === false,
      progress: document.querySelector('#chat-progress')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 1200),
      activeCategory: document.querySelector('.room-filter[aria-pressed="true"]')?.textContent,
      visibleReplies: document.querySelectorAll('#chat-message-list .assistant').length,
      dialog: document.querySelector('dialog[open] h2')?.textContent,
      modelChoices: [...document.querySelectorAll('#room-model-form option')].map(option => option.value),
    }))));
    await page.screenshot({ path: path.join(output, 'chat-center-failure.png'), fullPage: true });
  }
  console.log("::error title=chat-center-ui-check::" + String(error?.stack || error).slice(0, 3000).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A"));
  throw error;
} finally {
  await browser?.close();
  if (listener) await new Promise(resolve => { listener.close(resolve); listener.closeAllConnections(); });
  await Promise.all([backend?.stop(), frontend?.stop()]);
  await bridge.close();
  await rm(data, { recursive: true, force: true });
}
