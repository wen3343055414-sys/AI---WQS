import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixtureProviderKey, platformFixture, sessionAt } from '../qiaozora-backend/scripts/testing/platform-fixture.mjs';
import { createFrontendServer } from '../qiaozora-frontend/scripts/serve.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const frontend = createFrontendServer({ admin: true, apiBase: '/api/v1' });
await new Promise(resolve => frontend.listen(0, '127.0.0.1', resolve));
const output = path.resolve('artifacts/auth');
const password = 'browser-acceptance-password';
let browser, fixture, workbenchFrontend;
try {
  fixture = await platformFixture({ staticOrigin: 'http://127.0.0.1:' + frontend.address().port });
  await mkdir(output, { recursive: true });
  browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : { channel: 'chrome' }),
    headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) errors.push(message.text());
  });
  const adminRequests = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/v1/')) adminRequests.push(request.url()); });
  await page.goto(fixture.adminOrigin);
  await page.getByRole('heading', { name: '设置管理密码' }).waitFor();
  await page.getByLabel('管理密码', { exact: true }).fill(password);
  await page.getByLabel('确认密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '设置密码并登录' }).click();
  const sidebar = page.getByRole('navigation', { name: '后台导航' });
  async function navigate(key, name) {
    const nav = page.locator(`#navigation [data-go="${key}"]`);
    await nav.click();
    await page.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
    assert.equal(await nav.getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('#main .notice').count(), 0);
  }
  await page.getByRole('heading', { name: '数据概览', exact: true, level: 1 }).waitFor();
  assert.equal(await sidebar.locator('a').count(), 15);
  // 顶部标题栏已整条删除：无占位，侧栏与工作区顶栏直接贴齐页面顶部。
  assert.equal(await page.locator('.window-bar').count(), 0);
  assert.equal(await page.getByRole('button', { name: '切换后台导航' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: '更多操作' }).count(), 0);
  assert.equal((await page.locator('#sidebar').boundingBox()).y, 0);
  assert.equal((await page.locator('.topbar').boundingBox()).y, 0);
  await navigate('users', '用户管理');
  await page.getByRole('button', { name: '+ 新增用户' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('账号', { exact: true }).fill('acceptance-user');
  await dialog.getByLabel('邮箱', { exact: true }).fill('acceptance@example.test');
  await dialog.getByLabel('昵称', { exact: true }).fill('界面联调用户');
  await dialog.getByLabel('初始密码', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: '新增用户', exact: true }).click();
  await page.getByRole('row').filter({ hasText: '界面联调用户' }).waitFor();
  await page.reload();
  const userRow = page.getByRole('row').filter({ hasText: '界面联调用户' });
  await userRow.getByRole('button', { name: '查看', exact: true }).click();
  await dialog.getByText('用户 ID', { exact: true }).waitFor();
  const accountId = Number(await dialog.locator('dd').first().innerText());
  assert.ok(accountId > 0);
  await page.keyboard.press('Escape');
  await userRow.getByRole('button', { name: '调额度' }).click();
  await dialog.getByLabel('单日调用额度').fill('42');
  await dialog.getByRole('button', { name: '保存' }).click();
  await userRow.getByText('42 次 / 日').waitFor();
  await page.getByRole('searchbox').fill('没有这个用户');
  await page.getByRole('cell', { name: '暂无记录' }).waitFor();
  await page.getByRole('button', { name: '↺ 重置' }).click();
  await userRow.waitFor();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '⇩ 导出 Excel' }).click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /\.xlsx$/);
  assert.equal((await readFile(await download.path())).subarray(0, 4).toString('hex'), '504b0304');
  await page.screenshot({ path: path.join(output, 'console-users.png') });

  await navigate('models', '模型管理');
  await page.getByRole('row').filter({ hasText: '本机测试模型' }).getByRole('button', { name: '编辑', exact: true }).click();
  await dialog.getByLabel('输入价 / 1K（元）', { exact: true }).fill('0.018');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByText('¥0.018', { exact: true }).first().waitFor();
  await page.getByRole('button', { name: '切换深色模式' }).click();
  await page.getByRole('button', { name: '+ 接入新模型', exact: true }).click();
  await dialog.getByRole('heading', { name: '服务商API接入设置', exact: true }).waitFor();
  for (const label of ['厂商', '类型', '接口地址', 'API 密钥']) {
    assert.equal(await dialog.getByLabel(label, { exact: true }).evaluate(node => node.tagName), 'INPUT');
  }
  assert.equal(await dialog.getByLabel('API 密钥', { exact: true }).getAttribute('type'), 'password');
  await dialog.getByLabel('厂商', { exact: true }).fill('浏览器联调服务商');
  await dialog.getByLabel('模型 ID', { exact: true }).fill('browser-onboarded-model');
  await dialog.getByLabel('显示名称', { exact: true }).fill('新接入的前端模型');
  await dialog.getByLabel('类型', { exact: true }).fill('推理对话');
  await dialog.getByLabel('接口地址', { exact: true }).fill(fixture.providerOrigin + '/secure/v1/chat/completions');
  await page.screenshot({ path: path.join(output, 'console-provider-onboarding.png') });
  await dialog.getByLabel('API 密钥', { exact: true }).fill('wrong-fixture-key');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await dialog.getByRole('alert').getByText(/认证失败/).waitFor();
  await dialog.getByLabel('API 密钥', { exact: true }).fill(fixtureProviderKey);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  const onboarded = page.getByRole('row').filter({ hasText: '新接入的前端模型' });
  await onboarded.getByText('已上架', { exact: true }).waitFor();
  await page.getByRole('button', { name: '切换浅色模式' }).click();
  await page.reload();
  await onboarded.getByText('推理对话', { exact: true }).waitFor();
  await onboarded.getByRole('button', { name: '测速', exact: true }).click();
  await dialog.getByText(/模型调用成功/).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '+ 接入新模型', exact: true }).click();
  await dialog.getByLabel('厂商', { exact: true }).fill('自定义协议联调');
  await dialog.getByLabel('模型 ID', { exact: true }).fill('browser-custom-model');
  await dialog.getByLabel('接口协议', { exact: true }).selectOption('custom-json');
  await dialog.getByLabel('接口地址', { exact: true }).fill(fixture.providerOrigin + '/generate');
  await dialog.getByLabel('API 密钥', { exact: true }).fill(fixtureProviderKey);
  await dialog.getByLabel('请求体模板', { exact: true }).fill('{"engine":"{{model}}","prompt":"{{prompt}}"}');
  await dialog.getByLabel('响应字段', { exact: true }).fill('/reply/answer');
  await dialog.getByLabel('密钥请求头', { exact: true }).fill('X-Fixture-Key');
  await dialog.getByLabel('密钥前缀', { exact: true }).fill('');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('row').filter({ hasText: 'browser-custom-model' }).getByText('已上架', { exact: true }).waitFor();
  const workbench = sessionAt(fixture.workbenchOrigin);
  assert.equal((await workbench('/api/v1/login', { account: 'acceptance-user', password })).status, 200);
  const { models: published } = (await workbench('/api/v1/model-config')).data;
  for (const [modelId, expected] of [['browser-onboarded-model', '测试服务回复：'], ['browser-custom-model', '自定义回复：']]) {
    const modelKey = published.find(model => model.id === modelId).key;
    const reply = await workbench('/api/v1/chat', { userId: accountId, requestId: 'test_' + modelId, assistant: 'general', modelKey,
      messages: [{ role: 'user', content: '验证工作台调用' }] });
    assert.equal(reply.status, 200);
    assert.equal(reply.data.content, expected + '验证工作台调用');
    assert.ok(!JSON.stringify(reply.data).includes(fixtureProviderKey));
  }
  workbenchFrontend = createFrontendServer({ api: fixture.workbenchOrigin, apiBase: '/api/v1' });
  await new Promise(resolve => workbenchFrontend.listen(0, '127.0.0.1', resolve));
  const workbenchUrl = 'http://127.0.0.1:' + workbenchFrontend.address().port;
  const loginPage = await browser.newPage();
  await loginPage.goto(workbenchUrl);
  await loginPage.locator('#public-login').click();
  await loginPage.locator('#auth-account').fill('acceptance-user');
  await loginPage.locator('#auth-password').fill(password);
  const [workbenchPage] = await Promise.all([
    loginPage.context().waitForEvent('page'),
    loginPage.locator('.server-access').getByRole('button', { name: '登录', exact: true }).click(),
  ]);
  await workbenchPage.locator('#sidebar').waitFor();
  await workbenchPage.goto(workbenchUrl + '/#new-chat');
  const composer = workbenchPage.locator('#message-form');
  await workbenchPage.locator('.new-chat-model-rail').getByRole('button', { name: '选择模型', exact: true }).click();
  await workbenchPage.locator(`.new-chat-model-option[data-id="${published.find(model => model.id === 'browser-custom-model').key}"]`).click();
  await composer.locator('textarea').fill('网页接入验证');
  await composer.locator('textarea').press('Enter');
  await workbenchPage.getByText('自定义回复：网页接入验证', { exact: true }).waitFor();
  await loginPage.context().close();
  await navigate('logs', 'API 调用日志');
  await navigate('orders', '订单与套餐');
  await navigate('content', '内容管理');
  await page.getByRole('button', { name: '+ 新建内容' }).click();
  await dialog.getByLabel('内容标题').fill('新建审核联调');
  await dialog.getByLabel('内容', { exact: true }).fill('这条记录用于验证真实提交和审核。');
  await dialog.getByRole('button', { name: '提交审核' }).click();
  const reviewRow = page.getByRole('row').filter({ hasText: '新建审核联调' });
  await reviewRow.getByRole('button', { name: '通过', exact: true }).click();
  await reviewRow.getByText('已上架', { exact: true }).waitFor();
  await navigate('marketing', '营销中心');
  await navigate('tickets', '工单客服');
  await page.getByRole('button', { name: '+ 新建工单' }).click();
  await dialog.getByLabel('用户 ID', { exact: true }).fill(String(accountId));
  await dialog.getByLabel('问题标题').fill('客服联调工单');
  await dialog.getByLabel('问题内容').fill('这条工单来自浏览器联调。');
  await dialog.getByRole('button', { name: '创建工单', exact: true }).click();
  await page.getByRole('textbox', { name: '回复内容' }).fill('已核对，额度为 42 次 / 日。');
  await page.getByRole('button', { name: '保存站内回复' }).click();
  await page.locator('.bubble.admin').getByText('已核对，额度为 42 次 / 日。').waitFor();
  await page.screenshot({ path: path.join(output, 'console-tickets.png') });

  await navigate('keys', 'API 密钥管理');
  await page.getByRole('button', { name: '+ 新建密钥（代客）' }).click();
  await dialog.getByLabel('所属用户 ID', { exact: true }).fill(String(accountId));
  await dialog.getByLabel('密钥名称').fill('浏览器联调密钥');
  await dialog.getByRole('button', { name: '创建密钥', exact: true }).click();
  await dialog.getByRole('heading', { name: 'API 密钥已创建' }).waitFor();
  const secret = await dialog.locator('.secret').textContent();
  const client = sessionAt(fixture.workbenchOrigin);
  const completion = await client('/api/v1/chat/completions', { messages: [{ role: 'user', content: '检查密钥生效' }] }, { Authorization: 'Bearer ' + secret });
  assert.equal(completion.status, 200);
  await page.keyboard.press('Escape');
  await page.getByRole('row').filter({ hasText: 'acceptance-user' }).getByRole('button', { name: '用量', exact: true }).click();
  assert.match(await dialog.innerText(), /14/);
  await page.keyboard.press('Escape');

  await navigate('channels', '上游渠道监控');
  await page.getByRole('row').filter({ hasText: '本机测试渠道' }).getByRole('button', { name: '探活', exact: true }).click();
  await dialog.getByText(/连接成功/).waitFor();
  await page.keyboard.press('Escape');
  await navigate('routing', '智能路由');
  await page.getByRole('button', { name: '成本优先', exact: true }).click();
  await page.getByRole('switch', { name: '启用智能路由', exact: true }).click();
  await page.getByRole('button', { name: '保存策略', exact: true }).click();
  await page.getByRole('button', { name: '▶ 试算路由' }).click();
  await page.getByText('本机测试模型', { exact: true }).last().waitFor();
  await page.screenshot({ path: path.join(output, 'console-routing.png') });
  await navigate('risk', '风控中心');
  await navigate('finance', '财务统计');
  await navigate('settings', '系统设置');
  await page.getByLabel('站点标语').fill('平台工作台联调');
  await page.getByRole('button', { name: '保存全部设置' }).click();
  await page.getByRole('status').filter({ hasText: '系统设置已保存' }).waitFor();
  assert.equal((await client('/api/status')).data.platform.tagline, '平台工作台联调');
  await page.screenshot({ path: path.join(output, 'console-settings.png'), fullPage: true });
  await navigate('ops', '运维与安全');
  await page.getByRole('heading', { name: '服务健康', exact: true }).waitFor();
  await page.getByRole('heading', { name: '操作审计', exact: true }).waitFor();
  await page.getByRole('heading', { name: '管理员会话', exact: true }).waitFor();
  await page.getByText('当前会话', { exact: true }).waitFor();
  await page.getByRole('button', { name: '登录失败记录', exact: true }).click();
  await page.getByRole('cell', { name: '暂无符合条件的审计记录' }).waitFor();
  await page.getByRole('button', { name: '↻ 刷新', exact: true }).click();
  await page.screenshot({ path: path.join(output, 'console-ops.png'), fullPage: true });
  await page.locator('.profile').click();
  await dialog.getByRole('button', { name: '修改管理密码', exact: true }).click();
  await dialog.getByRole('heading', { name: '修改管理密码', exact: true }).waitFor();
  await dialog.getByLabel('当前密码', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await dialog.getByRole('searchbox').fill('数据概览');
  await dialog.getByRole('button', { name: '数据概览', exact: true }).click();
  await page.getByRole('heading', { name: '数据概览', exact: true, level: 1 }).waitFor();
  await page.screenshot({ path: path.join(output, 'console-overview.png') });
  await page.getByRole('button', { name: '切换深色模式' }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.getByRole('button', { name: '切换浅色模式' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  // 窄屏无顶部标题栏与侧栏开关，页面切换走顶部搜索入口。
  assert.equal(await page.locator('.window-bar').count(), 0);
  assert.equal((await page.locator('.topbar').boundingBox()).y, 0);
  async function searchNavigate(name) {
    await page.locator('.search-launch').click();
    await dialog.getByRole('searchbox').fill(name);
    await dialog.getByRole('button', { name, exact: true }).click();
    await page.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
  }
  await searchNavigate('用户管理');
  assert.equal(await page.locator('#sidebar').evaluate(node => node.inert), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.screenshot({ path: path.join(output, 'console-mobile.png') });
  await searchNavigate('模型管理');
  await page.getByRole('button', { name: '+ 接入新模型', exact: true }).click();
  await dialog.getByRole('heading', { name: '服务商API接入设置', exact: true }).waitFor();
  assert.ok((await dialog.boundingBox()).width < 390);
  await dialog.getByRole('button', { name: '保存', exact: true }).scrollIntoViewIfNeeded();
  assert.ok(await dialog.getByRole('button', { name: '保存', exact: true }).isVisible());
  await page.keyboard.press('Escape');
  assert.ok(adminRequests.some(url => url.includes('/api/v1/console/users')));
  assert.deepEqual(errors, []);
  console.log('宙桥后台 15 个页面、服务商接入、工作台调用和移动导航验证通过。');
} catch (error) {
  console.log("::error title=platform-console-ui-check::" + String(error?.stack || error).slice(0, 3000).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A"));
  throw error;
} finally {
  await browser?.close();
  if (workbenchFrontend) await new Promise(resolve => { workbenchFrontend.close(resolve); workbenchFrontend.closeAllConnections(); });
  await fixture?.close();
  await new Promise(resolve => { frontend.close(resolve); frontend.closeAllConnections(); });
}
