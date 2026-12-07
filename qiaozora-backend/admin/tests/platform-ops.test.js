import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AdminStore } from '../src/store.js';
import { createAdminServer } from '../src/server.js';

const root = path.resolve(import.meta.dirname, '..');
const PASSWORD = 'fixture-admin-password-2026';
const NEW_PASSWORD = 'fixture-admin-password-2027';

async function fixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ai-admin-ops-'));
  const store = new AdminStore(directory);
  const calls = [];
  const files = [
    { name: 'workspace-20261207010000.sqlite', size: 2048, modifiedAt: '2026-12-07T01:00:00.000Z' },
    { name: 'workspace-20261206010000.sqlite', size: 1024, modifiedAt: '2026-12-06T01:00:00.000Z' },
  ];
  const manager = {
    overview: async () => ({
      application: { healthy: true }, docker: { available: true }, containers: [],
      deployment: { sha: 'a'.repeat(40) }, branch: 'main',
      admin: { uptimeSeconds: 3661, memoryBytes: 1048576, revision: 'fixture' },
      backups: { files, databaseBytes: 4096 },
    }),
    action: async action => { calls.push(action); return { message: '操作完成', output: '' }; },
    verifyBackup: async name => ({ name, ok: true, detail: 'ok' }),
    deleteBackup: async name => {
      const index = files.findIndex(file => file.name === name);
      if (index < 0) throw Object.assign(new Error('备份文件不存在。'), { status: 404 });
      files.splice(index, 1);
      return { name, deleted: true };
    },
  };
  const workbenchPlatform = {
    request: async section => section === 'settings'
      ? { site: { name: '宙桥 QIAOZORA', maintenance: false, registration: true }, pushes: [] }
      : {},
  };
  const { server } = createAdminServer({ root, settings: { port: 0 }, store, manager, workbenchPlatform });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie = '', csrf = '';
    return async (url, payload, headers = {}) => {
      const response = await fetch(base + url, {
        method: payload === undefined ? 'GET' : 'POST',
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json', Origin: base, 'X-Admin-CSRF': csrf }),
          ...headers,
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      const data = await response.json().catch(() => ({}));
      if (data.csrf) csrf = data.csrf;
      return { status: response.status, data };
    };
  }
  t.after(async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  return { client, store, calls, files };
}

test('ops center requires login, serves health/audit/sessions/backups, and guards dangerous actions', async t => {
  const f = await fixture(t);
  const admin = f.client(), other = f.client(), anonymous = f.client();
  assert.equal((await anonymous('/api/console/ops')).status, 401);
  assert.equal((await anonymous('/api/console/ops', { action: 'revokeOtherSessions', confirmation: 'revoke-others' })).status, 401);
  assert.equal((await admin('/api/setup', { password: PASSWORD })).status, 200);
  assert.equal((await other('/api/login', { password: PASSWORD })).status, 200);

  const ops = await admin('/api/console/ops');
  assert.equal(ops.status, 200);
  assert.equal(ops.data.health.application.healthy, true);
  assert.equal(ops.data.config.site.maintenance, false);
  assert.equal(ops.data.backups.files.length, 2);
  assert.equal(ops.data.sessions.length, 2);
  assert.equal(ops.data.sessions.filter(session => session.current).length, 1);
  assert.ok(!JSON.stringify(ops.data).includes('csrf'));

  // Audit search is server-side and can isolate login failures.
  assert.equal((await anonymous('/api/login', { password: 'wrong-password-2026' })).status, 401);
  const failures = await admin('/api/console/ops?auditAction=login&auditResult=failed');
  assert.ok(failures.data.audit.total >= 1);
  assert.ok(failures.data.audit.rows.every(row => row.action === 'login' && row.result === 'failed'));
  const searched = await admin('/api/console/ops?auditQ=' + encodeURIComponent('管理身份校验失败'));
  assert.ok(searched.data.audit.total >= 1);

  // Session revocation needs confirmation and cannot revoke the current session.
  const current = ops.data.sessions.find(session => session.current);
  const victim = ops.data.sessions.find(session => !session.current);
  assert.equal((await admin('/api/console/ops', { action: 'revokeSession', id: victim.id })).status, 400);
  assert.equal((await admin('/api/console/ops', { action: 'revokeSession', id: current.id, confirmation: current.id })).status, 409);
  assert.equal((await admin('/api/console/ops', { action: 'revokeSession', id: victim.id, confirmation: victim.id })).status, 200);
  assert.equal((await other('/api/session')).data.authenticated, false);
  assert.ok(f.store.audits().some(row => row.action === 'platform_ops_session_revoke'));

  // Backup verify/delete are audited and confirmation-guarded.
  const name = 'workspace-20261206010000.sqlite';
  assert.equal((await admin('/api/console/ops', { action: 'deleteBackup', name })).status, 400);
  const verified = await admin('/api/console/ops', { action: 'verifyBackup', name });
  assert.equal(verified.data.ok, true);
  assert.equal((await admin('/api/console/ops', { action: 'deleteBackup', name, confirmation: name })).status, 200);
  assert.equal(f.files.length, 1);
  assert.ok(f.store.audits().some(row => row.action === 'platform_ops_backup_delete'));
});

test('failed jobs can be retried once through the guarded ops action', async t => {
  const f = await fixture(t);
  const admin = f.client();
  await admin('/api/setup', { password: PASSWORD });
  const jobId = f.store.createJob('backup');
  f.store.finishJob(jobId, 'failed', 'fixture failure');
  assert.equal((await admin('/api/console/ops', { action: 'retryJob', id: jobId })).status, 400);
  const retried = await admin('/api/console/ops', { action: 'retryJob', id: jobId, confirmation: jobId });
  assert.equal(retried.status, 200);
  for (let attempt = 0; attempt < 100 && f.store.job(retried.data.id).status === 'running'; attempt++)
    await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(f.calls, ['backup']);
  assert.equal(f.store.job(retried.data.id).status, 'success');
  // A completed job cannot be retried again.
  assert.equal((await admin('/api/console/ops', { action: 'retryJob', id: retried.data.id, confirmation: retried.data.id })).status, 409);
});

test('webhook address is masked, kept on empty save, and cleared only on request', async t => {
  const f = await fixture(t);
  const admin = f.client();
  await admin('/api/setup', { password: PASSWORD });
  const settings = await admin('/api/console/settings');
  assert.equal(settings.status, 200);
  const draft = settings.data.settings;
  const webhook = 'https://hooks.example.test/services/secret-token-value';
  const saved = await admin('/api/console/settings', {
    action: 'save',
    settings: { ...draft, webhook },
  });
  assert.equal(saved.status, 200);
  assert.ok(!JSON.stringify(saved.data).includes('secret-token-value'));
  const reread = await admin('/api/console/settings');
  assert.equal(reread.data.settings.webhook, '');
  assert.equal(reread.data.settings.webhookConfigured, true);
  assert.equal(reread.data.settings.webhookHost, 'hooks.example.test');
  // Empty webhook on the next save keeps the stored address.
  const kept = await admin('/api/console/settings', {
    action: 'save',
    settings: { ...reread.data.settings, webhook: '' },
  });
  assert.equal(kept.data.webhookConfigured, true);
  const cleared = await admin('/api/console/settings', {
    action: 'save',
    settings: { ...kept.data, webhook: '', clearWebhook: true },
  });
  assert.equal(cleared.data.webhookConfigured, false);
});

test('changing the admin password verifies the current one and revokes other sessions', async t => {
  const f = await fixture(t);
  const admin = f.client(), other = f.client(), anonymous = f.client();
  await admin('/api/setup', { password: PASSWORD });
  await other('/api/login', { password: PASSWORD });
  assert.equal((await anonymous('/api/password', { currentPassword: PASSWORD, password: NEW_PASSWORD })).status, 401);
  assert.equal((await admin('/api/password', { currentPassword: 'wrong-password-2026', password: NEW_PASSWORD })).status, 403);
  assert.equal((await admin('/api/password', { currentPassword: PASSWORD, password: 'short' })).status, 400);
  assert.equal((await admin('/api/password', { currentPassword: PASSWORD, password: NEW_PASSWORD })).status, 200);
  assert.equal((await admin('/api/session')).data.authenticated, true);
  assert.equal((await other('/api/session')).data.authenticated, false);
  assert.equal((await f.client()('/api/login', { password: PASSWORD })).status, 401);
  assert.equal((await f.client()('/api/login', { password: NEW_PASSWORD })).status, 200);
  assert.ok(f.store.audits().some(row => row.action === 'platform_password_change'));
});

test('scoped staff cannot open the ops center but can change their own password', async t => {
  const f = await fixture(t);
  const admin = f.client(), staff = f.client();
  await admin('/api/setup', { password: PASSWORD });
  const invite = await admin('/api/console/settings', {
    action: 'invite', account: 'ops-observer', name: '观察员', scopes: ['overview'],
  });
  assert.equal(invite.status, 200);
  const accepted = await staff('/api/activate', { invitation: invite.data.token, password: PASSWORD });
  assert.equal(accepted.status, 200);
  assert.ok(!accepted.data.actor.scopes.includes('ops'));
  assert.equal((await staff('/api/console/ops')).status, 403);
  assert.equal((await staff('/api/console/ops', { action: 'revokeOtherSessions', confirmation: 'revoke-others' })).status, 403);
  assert.equal((await staff('/api/password', { currentPassword: PASSWORD, password: NEW_PASSWORD })).status, 200);
  assert.equal((await f.client()('/api/login', { account: 'ops-observer', password: NEW_PASSWORD })).status, 200);
});
