import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureProviderKey, platformFixture, sessionAt } from '../../scripts/testing/platform-fixture.mjs';

const password = 'local-test-password-only';
const read = (channel, page, query = '') => channel('/api/console/' + page + query);
const send = (channel, page, action, data) => channel('/api/console/' + page, { ...data, action });
const accepted = result => {
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return result.data;
};

test('first-time API onboarding verifies and saves connected models for the workbench', async t => {
  const fixture = await platformFixture({ seedModel: false });
  t.after(() => fixture.close());
  const admin = sessionAt(fixture.adminOrigin), user = sessionAt(fixture.workbenchOrigin);
  const observer = sessionAt(fixture.adminOrigin);
  accepted(await admin('/api/setup', { password }));
  const account = accepted(await send(admin, 'users', 'create', { account: 'model-user', email: 'model@example.test', password }));
  accepted(await user('/api/login', { account: 'model-user', password }));
  const endpoint = '/api/v1/console/models';
  const model = { action: 'connect', provider: '任意厂商名称', name: '新接入模型', modelId: 'model-from-provider', type: '推理对话',
    protocol: 'openai', baseUrl: fixture.providerOrigin + '/secure/v1/chat/completions' };
  const invitation = accepted(await send(admin, 'settings', 'invite', { account: 'models-staff', name: '模型维护', scopes: ['models'] }));
  accepted(await observer('/api/activate', { invitation: invitation.token, password }));
  assert.equal((await observer(endpoint, { ...model, apiKey: fixtureProviderKey })).status, 403);
  assert.equal((await admin(endpoint, { ...model, apiKey: fixtureProviderKey }, { 'X-Admin-CSRF': '' })).status, 403);
  assert.equal(fixture.providerCalls(), 0);
  const rejected = await admin(endpoint, { ...model, apiKey: 'invalid-fixture-key' });
  assert.equal(rejected.status, 502);
  assert.match(rejected.data.message, /认证失败/);
  assert.equal(accepted(await admin(endpoint)).providers.length, 0);
  assert.deepEqual(accepted(await user('/api/v1/model-config')).models, []);

  const saved = accepted(await admin(endpoint, { ...model, apiKey: fixtureProviderKey }));
  const panel = accepted(await admin(endpoint));
  assert.equal(panel.models[0].type, model.type);
  assert.equal(panel.models[0].availability, 'available');
  assert.equal(panel.providers[0].baseUrl, fixture.providerOrigin + '/secure/v1');
  assert.equal(panel.providers[0].lastTest.check, 'model');
  assert.equal(panel.providers[0].hasApiKey, true);
  assert.ok(!JSON.stringify(panel).includes(fixtureProviderKey));
  const credential = fixture.adminStore.db.prepare('SELECT key_cipher FROM ai_providers WHERE id=?').get(saved.providerId);
  assert.ok(credential.key_cipher && !credential.key_cipher.includes(fixtureProviderKey));
  assert.equal((await admin(endpoint, { ...model, apiKey: fixtureProviderKey })).status, 409);
  const second = accepted(await admin(endpoint, { ...model, modelId: 'second-provider-model', name: '', apiKey: '' }));
  assert.equal(second.providerId, saved.providerId);
  const config = accepted(await user('/api/v1/model-config'));
  assert.equal(config.defaultModelKey, saved.id);
  assert.ok([fixtureProviderKey, 'baseUrl', 'key_cipher'].every(value => !JSON.stringify(config).includes(value)));
  const messages = [{ role: 'user', content: '调用选中的模型' }];
  const reply = accepted(await user('/api/v1/chat', { userId: account.id, requestId: 'new_provider_request_01', modelKey: saved.id,
    assistant: 'general', messages }));
  assert.equal(reply.content, '测试服务回复：调用选中的模型');
  assert.equal(reply.model, model.modelId);
  assert.equal(fixture.providerCalls(), 3);
  const verified = accepted(await admin(endpoint, { action: 'probe', id: saved.id }));
  assert.equal(verified.ok, true);
  assert.equal(fixture.providerCalls(), 4);
  accepted(await admin(endpoint, { action: 'edit', id: saved.id, name: saved.name, revision: saved.revision, type: '业务问答', enabled: false }));
  const disabled = accepted(await user('/api/v1/model-config'));
  assert.equal(disabled.models.some(entry => entry.key === saved.id), false);

  const custom = { request: { engine: '{{model}}', prompt: '{{prompt}}', max_new_tokens: '{{maxTokens}}' },
    responsePath: '/reply/answer', output: 'text', keyHeader: 'X-Fixture-Key', keyPrefix: '' };
  const customInput = { action: 'connect', provider: '同步 JSON 厂商', name: '自定义模型', modelId: 'fixture-native-json',
    type: '文本对话', protocol: 'custom-json', baseUrl: fixture.providerOrigin + '/generate?api-version=2024-10-21', apiKey: fixtureProviderKey, custom };
  assert.equal((await admin(endpoint, { ...customInput, baseUrl: fixture.providerOrigin + '/generate?key=fixture' })).status, 400);
  assert.equal((await admin(endpoint, { ...customInput, custom: { ...custom, responsePath: '/missing' } })).status, 502);
  assert.equal(accepted(await admin(endpoint)).providers.length, 1);
  const native = accepted(await admin(endpoint, customInput));
  assert.equal(accepted(await user('/api/v1/model-config')).models.find(item => item.key === native.id).toolCalling, false);
  const nativeConfig = JSON.parse(fixture.adminStore.db.prepare('SELECT config FROM ai_providers WHERE id=?').get(native.providerId).config);
  assert.equal(nativeConfig.enabled, false);
  assert.equal(nativeConfig.customEnabled, true);
  const nativeReply = accepted(await user('/api/v1/chat', { userId: account.id, requestId: 'new_provider_request_02', modelKey: native.id,
    assistant: 'general', messages }));
  assert.equal(nativeReply.content, '自定义回复：调用选中的模型');
  const image = accepted(await admin(endpoint, { ...customInput, modelId: 'fixture-image-json', type: '图像',
    baseUrl: fixture.providerOrigin + '/draw', custom: { ...custom, responsePath: '/image/base64', output: 'base64', mime: 'image/png' } }));
  const imageReply = accepted(await user('/api/v1/chat', { userId: account.id, requestId: 'new_provider_request_03', modelKey: image.id,
    assistant: 'general', messages }));
  assert.equal(imageReply.files[0].mime, 'image/png');
  assert.match(imageReply.files[0].data, /^iVBOR/);
});

test('platform console connects real workspace records, policy, live calls and scoped admin sessions', async t => {
  const fixture = await platformFixture();
  t.after(() => fixture.close());
  const admin = sessionAt(fixture.adminOrigin), user = sessionAt(fixture.workbenchOrigin);
  const visitor = sessionAt(fixture.adminOrigin);
  assert.equal((await read(visitor, 'users')).status, 401);
  assert.equal((await user('/api/internal/platform/users')).status, 403);
  assert.equal((await user('/api/v1/internal/platform/users')).status, 403);
  assert.equal((await user('/api/v1/platform/plan-usage')).status, 401);
  accepted(await admin('/api/setup', { password }));
  const account = accepted(await send(admin, 'users', 'create', { account: 'platform-user', name: '平台用户', email: 'local@example.test', password }));
  assert.equal(accepted(await read(admin, 'users', '?q=平台用户')).rows[0].id, account.id);
  assert.equal(accepted(await admin('/api/v1/console/users?q=平台用户')).rows[0].id, account.id);
  assert.equal((await admin('/api/console/users', { action: 'block', ids: [account.id], blocked: true }, { 'X-Admin-CSRF': '' })).status, 403);
  accepted(await send(admin, 'users', 'block', { ids: [account.id], blocked: true }));
  assert.equal((await user('/api/login', { account: 'platform-user', password })).status, 401);
  accepted(await send(admin, 'users', 'block', { ids: [account.id], blocked: false }));
  accepted(await user('/api/login', { account: 'platform-user', password }));
  accepted(await user('/api/v1/platform/verification', { organization: '联调企业', reference: 'local-registry-test' }));
  assert.equal(accepted(await read(admin, 'users', '?status=verification')).rows[0].id, account.id);
  accepted(await send(admin, 'users', 'verification', { id: account.id, state: 'verified' }));
  assert.equal(accepted(await user('/api/platform/verification')).verification.state, 'verified');
  const key = accepted(await send(admin, 'keys', 'issue', { userId: account.id, name: '集成验证密钥', modelKey: fixture.model.id, dailyLimit: 1 }));
  const request = { model: 'local-test-model', messages: [{ role: 'user', content: '验证调用' }] };
  const auth = { Authorization: 'Bearer ' + key.secret };
  const chat = accepted(await user('/api/v1/chat/completions', request, auth));
  assert.equal(chat.choices[0].message.content, '测试服务回复：验证调用');
  assert.equal(chat.usage.total_tokens, 14);
  assert.equal((await user('/api/v1/chat/completions', request, auth)).status, 429);
  assert.equal(fixture.providerCalls(), 1);
  const planUsage = async () => accepted(await user('/api/v1/platform/plan-usage'));
  const freeUsage = await planUsage();
  assert.deepEqual(freeUsage.plan, { name: '免费版', tier: '免费版' });
  assert.deepEqual(freeUsage.day, { date: new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10), calls: 1, limit: null });
  accepted(await send(admin, 'users', 'access', { id: account.id, quota: 9, planId: 'free' }));
  accepted(await send(admin, 'risk', 'rule', { id: 'free', kind: '免费版单日调用', threshold: 5, active: true }));
  assert.equal((await planUsage()).day.limit, 5);
  accepted(await send(admin, 'users', 'access', { id: account.id, quota: null, planId: 'free' }));
  accepted(await send(admin, 'risk', 'rule', { id: 'free', kind: '免费版单日调用', threshold: 5, active: false }));
  const logs = accepted(await read(admin, 'logs'));
  assert.equal(logs.rows[0].tokens, 14);
  assert.equal(logs.rows[0].apiKey, key.mask);
  assert.equal(accepted(await send(admin, 'keys', 'usage', { id: key.id })).calls, 1);
  const keys = await read(admin, 'keys');
  assert.equal(JSON.stringify(keys).includes(key.secret), false);
  accepted(await send(admin, 'keys', 'revoke', { id: key.id }));
  assert.equal((await user('/api/v1/chat/completions', request, auth)).status, 401);

  const submission = accepted(await user('/api/platform/submit', { title: '上线前验证', kind: '智能体', body: '提交到审核队列' }));
  assert.equal((await user('/api/platform/content?id=' + submission.id)).status, 404);
  accepted(await send(admin, 'content', 'review', { ids: [submission.id], operation: 'approve' }));
  assert.equal(accepted(await user('/api/platform/content?id=' + submission.id)).title, '上线前验证');
  const ticket = accepted(await user('/api/platform/tickets', { action: 'create', subject: '配额咨询', kind: '技术类', body: '请问如何调整额度？' }));
  accepted(await send(admin, 'tickets', 'update', { id: ticket.id, operation: 'reply', body: '额度已经核对。' }));
  assert.equal(accepted(await user('/api/platform/tickets?id=' + ticket.id)).messages.at(-1).body, '额度已经核对。');

  const plan = accepted(await send(admin, 'orders', 'plan', { name: '联调套餐', tier: '专业版', amount: 5900, quota: 100, active: true }));
  accepted(await send(admin, 'risk', 'rule', { id: 'payment', kind: '大额充值复核', threshold: 5000, active: true }));
  const coupon = accepted(await send(admin, 'marketing', 'coupon', { code: 'JOIN10', name: '新用户 9 折', discount: 10, maxUses: 1 }));
  accepted(await send(admin, 'marketing', 'campaign', { name: '首次注册', kind: '新人', couponId: coupon.id }));
  const order = accepted(await user('/api/platform/orders', { planId: plan.id, coupon: 'JOIN10' }));
  assert.equal(order.amount, 5310);
  assert.equal((await user('/api/platform/orders', { planId: plan.id, coupon: 'JOIN10' })).status, 409);
  assert.equal((await send(admin, 'orders', 'transition', { id: order.id, operation: 'payment', reference: 'local-payment-1' })).status, 409);
  const review = accepted(await read(admin, 'risk')).rows.find(row => row.description.endsWith(order.id));
  accepted(await send(admin, 'risk', 'review', { id: review.id, operation: 'allow' }));
  accepted(await send(admin, 'orders', 'transition', { id: order.id, operation: 'payment', reference: 'local-payment-1' }));
  const paidUsage = await planUsage();
  assert.deepEqual(paidUsage.plan, { name: '联调套餐', tier: '专业版' });
  assert.equal(paidUsage.day.limit, 100);
  assert.equal(accepted(await read(admin, 'finance')).net, 5310);
  accepted(await user('/api/platform/order-status', { id: order.id, action: 'refund' }));
  accepted(await send(admin, 'orders', 'transition', { id: order.id, operation: 'approve' }));
  assert.equal(accepted(await read(admin, 'finance')).net, 5310);
  accepted(await send(admin, 'orders', 'transition', { id: order.id, operation: 'refundPaid', reference: 'local-refund-1' }));
  assert.equal(accepted(await read(admin, 'finance')).net, 0);

  const routing = accepted(await read(admin, 'routing'));
  accepted(await send(admin, 'routing', 'save', { ...routing.policy, enabled: true }));
  accepted(await user('/api/chat', { userId: account.id, requestId: 'test_routing_request', assistant: 'general', messages: request.messages }));
  assert.equal(accepted(await read(admin, 'routing')).stats.decisions, 1);
  accepted(await send(admin, 'overview', 'announce', { title: '更新', body: '联调公告' }));
  assert.equal(accepted(await user('/api/status')).platform.announcement, '联调公告');

  const settings = accepted(await read(admin, 'settings'));
  accepted(await send(admin, 'settings', 'save', { site: { ...settings.site, registration: false }, settings: settings.settings }));
  assert.equal((await user('/api/register', { account: 'new_account', email: 'other@example.test', password })).status, 403);
  const invite = accepted(await send(admin, 'settings', 'invite', { account: 'ops-test', name: '值班客服', scopes: ['tickets'] }));
  const staff = accepted(await visitor('/api/activate', { invitation: invite.token, password }));
  assert.deepEqual(staff.actor.scopes, ['tickets']);
  assert.equal(fixture.adminStore.db.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 1);
  assert.equal(fixture.adminStore.db.prepare('SELECT COUNT(*) AS count FROM platform_staff_sessions WHERE member=?').get(invite.id).count, 1);
  assert.equal((await read(visitor, 'tickets')).status, 200);
  assert.equal((await read(visitor, 'keys')).status, 403);
  assert.equal((await visitor('/api/overview')).status, 403);
  assert.equal((await visitor('/api/activate', { invitation: invite.token, password })).status, 409);
  accepted(await send(admin, 'settings', 'permissions', { id: invite.id, active: false, scopes: ['tickets'] }));
  assert.equal((await read(visitor, 'tickets')).status, 401);
  assert.equal(fixture.adminStore.db.prepare('SELECT COUNT(*) AS count FROM platform_staff_sessions').get().count, 0);
  accepted(await send(admin, 'users', 'block', { ids: [account.id], blocked: true }));
  assert.equal((await user('/api/account')).status, 401);
});
