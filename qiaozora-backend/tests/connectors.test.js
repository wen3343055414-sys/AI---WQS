import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { WorkspaceStore } from '../src/store.js';
import { ConnectorService, connectorAddressAllowed, normalizeConnectorUrl, probeConnector } from '../src/connectors.js';
import { createApi } from '../src/api.js';

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'wqs-connectors-'));
  const seen = [];
  const fixture = createServer((req, res) => {
    seen.push({ url: req.url, authorization: req.headers.authorization || '', apiKey: req.headers['x-api-key'] || '' });
    if (req.url === '/redirect') { res.writeHead(302, { Location: '/user' }); res.end(); return; }
    if (req.url === '/user' && req.headers.authorization === 'Bearer fixture-token-123') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"login":"fixture"}'); return;
    }
    res.writeHead(401, { 'Content-Type': 'application/json' }); res.end('{"message":"bad credentials"}');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const store = new WorkspaceStore(directory);
  const owner = store.setup(randomBytes(18).toString('hex'));
  const bob = store.register({ account: 'connector_bob', email: 'connector-bob@example.test', password: randomBytes(18).toString('hex') });
  const service = new ConnectorService(store);
  t.after(async () => {
    await new Promise(resolve => { fixture.close(resolve); fixture.closeAllConnections(); });
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  return { directory, fixture, seen, store, owner, bob, service,
    baseUrl: 'http://127.0.0.1:' + fixture.address().port };
}
const apiInput = baseUrl => ({ kind: 'api', name: 'GitHub', template: 'github', baseUrl,
  authMode: 'bearer', credential: 'fixture-token-123', testPath: '/user' });

test('API connection test really calls the service and persists status, code and latency', async t => {
  const { service, owner, baseUrl, seen } = await setup(t);
  const created = service.create(owner.id, apiInput(baseUrl));
  assert.equal(created.status, 'untested');
  assert.equal(created.hasCredential, true);
  assert.equal(created.credentialMask, '••••••••');
  const tested = await service.test(owner.id, created.id);
  assert.equal(tested.status, 'connected');
  assert.equal(tested.httpStatus, 200);
  assert.ok(Number.isInteger(tested.latencyMs) && tested.latencyMs >= 0);
  assert.ok(tested.checkedAt);
  assert.equal(seen.at(-1).authorization, 'Bearer fixture-token-123');
  const { connections, stats } = service.list(owner.id);
  assert.equal(connections[0].status, 'connected');
  assert.deepEqual(stats, { total: 1, connected: 1, error: 0, disabled: 0 });
  const logs = service.logs(owner.id);
  assert.equal(logs[0].kind, 'test');
  assert.equal(logs[0].status, 'success');
  // 鉴权失败如实落为异常并记录 HTTP 状态码。
  const wrong = service.create(owner.id, { ...apiInput(baseUrl), name: '错误令牌', credential: 'wrong-token-456' });
  const failed = await service.test(owner.id, wrong.id);
  assert.equal(failed.status, 'error');
  assert.equal(failed.httpStatus, 401);
  assert.match(failed.error, /鉴权失败/);
  assert.equal(service.list(owner.id).stats.error, 1);
});

test('credentials are encrypted on disk, masked in views, blank edit keeps them', async t => {
  const { service, owner, baseUrl, store, directory } = await setup(t);
  const created = service.create(owner.id, apiInput(baseUrl));
  const row = store.db.prepare('SELECT * FROM connector_connections WHERE id=?').get(created.id);
  assert.ok(row.credential && !row.credential.includes('fixture-token-123'));
  assert.equal((await readFile(path.join(directory, 'connectors.key'))).length, 32);
  assert.ok(!JSON.stringify([created, service.list(owner.id), service.logs(owner.id)]).includes('fixture-token-123'));
  const renamed = service.update(owner.id, created.id,
    { name: 'GitHub 主账号', baseUrl, authMode: 'bearer', credential: '', testPath: '/user' });
  assert.equal(renamed.name, 'GitHub 主账号');
  assert.equal((await service.test(owner.id, created.id)).status, 'connected');
  const disabled = service.update(owner.id, created.id, { enabled: false });
  assert.equal(disabled.enabled, false);
  assert.equal(service.list(owner.id).stats.disabled, 1);
  service.remove(owner.id, created.id);
  assert.equal(service.list(owner.id).connections.length, 0);
});

test('connections are isolated per account', async t => {
  const { service, owner, bob, baseUrl } = await setup(t);
  const created = service.create(owner.id, apiInput(baseUrl));
  assert.equal(service.list(bob.id).connections.length, 0);
  assert.throws(() => service.update(bob.id, created.id, { enabled: false }), /不存在/);
  assert.throws(() => service.remove(bob.id, created.id), /不存在/);
  await assert.rejects(service.test(bob.id, created.id), /不存在/);
  assert.equal(service.logs(bob.id).length, 0);
});

test('SSRF policy blocks metadata and link-local, public HTTP, and rebinding DNS', async t => {
  const { service, owner } = await setup(t);
  for (const address of ['169.254.169.254', '169.254.170.2', '0.0.0.0', '224.0.0.1', '::', 'fe80::1', 'fd00:ec2::254'])
    assert.equal(connectorAddressAllowed(address, 'https:'), false, address);
  assert.equal(connectorAddressAllowed('8.8.8.8', 'https:'), true);
  assert.equal(connectorAddressAllowed('8.8.8.8', 'http:'), false);
  assert.equal(connectorAddressAllowed('192.168.1.10', 'http:'), true);
  assert.equal(connectorAddressAllowed('127.0.0.1', 'http:'), true);
  assert.throws(() => normalizeConnectorUrl('https://169.254.169.254/latest/meta-data'), /未获准/);
  assert.throws(() => service.create(owner.id,
    { kind: 'api', name: '元数据', baseUrl: 'http://169.254.169.254', authMode: 'none' }), /未获准/);
  await assert.rejects(
    probeConnector('https://example.com/user', { Authorization: 'Bearer x' },
      { resolver: async () => [{ address: '169.254.169.254', family: 4 }] }), /未获准/);
  await assert.rejects(
    probeConnector('http://example.com/user', {},
      { resolver: async () => [{ address: '93.184.216.34', family: 4 }] }), /未获准/);
});

test('webhook events are recorded with token checks, reset and disable', async t => {
  const { service, owner } = await setup(t);
  const hook = service.create(owner.id, { kind: 'webhook', name: '飞书事件', template: 'feishu' });
  assert.match(hook.hookPath, /^\/api\/connectors\/hooks\/connector_[a-f0-9]{32}$/);
  assert.ok(hook.hookToken.length >= 24);
  assert.throws(() => service.receive(hook.id, 'wrong-token', '{"a":1}'), error => error.status === 401);
  assert.throws(() => service.receive('connector_' + '0'.repeat(32), hook.hookToken, '{}'),
    error => error.status === 401);
  const received = service.receive(hook.id, hook.hookToken, '{"event":"message","text":"你好"}', '203.0.113.9 · fixture');
  assert.equal(received.received, true);
  const logs = service.logs(owner.id);
  assert.equal(logs[0].kind, 'webhook');
  assert.match(logs[0].payload, /你好/);
  assert.equal(service.list(owner.id).connections[0].status, 'connected');
  const reset = service.resetHookToken(owner.id, hook.id);
  assert.notEqual(reset.hookToken, hook.hookToken);
  assert.throws(() => service.receive(hook.id, hook.hookToken, '{}'), error => error.status === 401);
  service.update(owner.id, hook.id, { enabled: false });
  assert.throws(() => service.receive(hook.id, reset.hookToken, '{}'), error => error.status === 403);
});

test('HTTP API requires login for management and accepts token-only webhook posts cross-origin', async t => {
  const { store, service, owner, baseUrl } = await setup(t);
  const api = createApi(store, 'connector-fixture', {}, { connectors: service });
  const server = createServer(async (req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
    };
    if (!await api(req, res, new URL(req.url, 'http://localhost').pathname, json)) json(404, {});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); });
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/api/connectors')).status, 401);
  assert.equal((await fetch(base + '/api/connectors/logs')).status, 401);
  assert.equal((await fetch(base + '/api/connectors', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: owner.id }) })).status, 401);
  const hook = service.create(owner.id, { kind: 'webhook', name: '外部事件' });
  const posted = await fetch(base + hook.hookPath, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://external.example',
      'Sec-Fetch-Site': 'cross-site', 'X-Qiaozora-Hook-Token': hook.hookToken },
    body: JSON.stringify({ event: 'ping' }) });
  assert.equal(posted.status, 202);
  const denied = await fetch(base + hook.hookPath, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Qiaozora-Hook-Token': 'nope' }, body: '{}' });
  assert.equal(denied.status, 401);
  assert.equal(service.logs(owner.id)[0].kind, 'webhook');
  assert.ok(baseUrl.startsWith('http://127.0.0.1:'));
});
