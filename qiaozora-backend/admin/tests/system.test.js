import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { SystemManager, redact, tail } from '../src/system.js';

async function fixture(t, runner) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'admin-system-test-'));
  const deploy = path.join(root, 'deployment'); await mkdir(deploy);
  await writeFile(path.join(deploy, 'config.json'), JSON.stringify({ project: 'ai-wqs-server', docker: 'docker-fixture.exe', context: 'desktop-linux', python: 'python-fixture.exe', port: 65534, branch: 'development', repository: 'example/workbench' }));
  await writeFile(path.join(deploy, 'current.json'), JSON.stringify({ sha: 'a'.repeat(40) }));
  t.after(() => rm(root, { recursive: true, force: true }));
  return new SystemManager(root, { deploymentRoot: deploy, port: 3100, schtasks: 'schtasks-fixture.exe' }, runner);
}
test('container discovery scopes by exact project and excludes unrelated containers', async t => {
  let captured;
  const manager = await fixture(t, async (exe, args, options) => {
    captured = { exe, args, options };
    return { stdout: [
      { Names: 'ai-wqs-server-backend-1', ID: 'abc123', Image: 'backend:version', State: 'running', Status: 'healthy' },
      { Names: 'ai-wqs-server-office-docs-1', ID: 'def456', Image: 'onlyoffice/documentserver:9.4.0', State: 'running', Status: 'healthy' },
      { Names: 'unrelated-service', ID: 'bad123', State: 'running' },
    ].map(JSON.stringify).join('\n'), stderr: '' };
  });
  const containers = await manager.containers();
  assert.equal(containers.length, 2); assert.equal(containers[0].service, 'backend'); assert.equal(containers[1].service, 'office');
  assert.ok(captured.args.includes('label=com.docker.compose.project=ai-wqs-server'));
  assert.equal(captured.options.shell, undefined); assert.equal(captured.options.windowsHide, true);
});
test('unrecognized operations and log sources never launch a command', async t => {
  let called = false;
  const manager = await fixture(t, async () => { called = true; });
  await assert.rejects(manager.action('docker rm -f something'), /不支持/);
  await assert.rejects(manager.logs('../../credentials', 100), /未知/);
  await assert.rejects(manager.downloadBackup('../../owner.sqlite'), /无效/);
  assert.equal(called, false);
});
test('backup inspection while stopped uses only the existing application image and a read-only volume', async t => {
  let command;
  const manager = await fixture(t, async (exe, args) => { command = args; return { stdout: '{"files":[],"databaseBytes":4096}', stderr: '' }; });
  const data = await manager.backups([], { sha: 'a'.repeat(40) });
  assert.equal(data.databaseBytes, 4096);
  assert.ok(command.includes('--pull=never')); assert.ok(command.includes('--read-only'));
  assert.ok(command.includes('none')); assert.ok(command.includes('type=volume,source=ai-wqs-server_workspace-data,target=/data,readonly'));
});
test('Docker outages leave the independent manager report and task state accessible', async t => {
  const manager = await fixture(t, async (exe) => {
    if (exe === 'docker-fixture.exe') throw new Error('engine offline');
    return { stdout: '{"exists":true,"enabled":true}', stderr: '' };
  });
  const data = await manager.overview();
  assert.equal(data.docker.available, false); assert.equal(data.scheduler.enabled, true);
  assert.equal(data.admin.port, 3100); assert.ok(data.host.memoryTotal > 0);
});
test('concurrent status refreshes share one collection', async t => {
  const manager = await fixture(t, async () => { throw Error('unused'); });
  let count = 0;
  manager.collect = async () => { count++; await new Promise(resolve => setTimeout(resolve, 20)); return { value: 1 }; };
  const [one, two] = await Promise.all([manager.overview(), manager.overview()]);
  assert.equal(count, 1); assert.deepEqual(one, two);
});

test('matching GitHub cooldown is visible without exposing the raw network cache', async t => {
  const manager = await fixture(t, async () => { throw Error('fixture offline'); });
  const retryAt = Math.floor(Date.now() / 1000) + 3600;
  const file = path.join(manager.deploymentRoot, 'github-network.json');
  const state = { repository: 'example/workbench', branch: 'development', retryAt, privateField: 'fixture-private-value' };
  await writeFile(file, JSON.stringify(state));
  const data = await manager.collect();
  assert.deepEqual(data.updateCheck, { state: 'deferred', retryAt: new Date(retryAt * 1000).toISOString() });
  assert.ok(!JSON.stringify(data).includes('fixture-private-value'));
  for (const change of [{ branch: 'other' }, { repository: 'other/project' }, { retryAt: 1 }, { retryAt: 'invalid' }, { retryAt: 1e20 }]) {
    await writeFile(file, JSON.stringify({ ...state, ...change }));
    assert.deepEqual((await manager.collect()).updateCheck, { state: 'ready' });
  }
  await writeFile(file, 'invalid json');
  assert.deepEqual((await manager.collect()).updateCheck, { state: 'unknown' });
});

test('deferred updater result reaches the job layer and diagnostic output stays redacted', async t => {
  const manager = await fixture(t, async () => ({ stdout: JSON.stringify({ ok: true, status: 'deferred', message: '等待 GitHub 恢复' }), stderr: 'api_key=fixture-secret' }));
  const result = await manager.action('update');
  assert.equal(result.status, 'deferred');
  assert.equal(result.message, '等待 GitHub 恢复');
  assert.ok(!result.output.includes('fixture-secret'));
});
test('log tail bounds output and hides assigned credentials', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'admin-log-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'fixture.log');
  await writeFile(file, 'old\npassword=fixture-secret\nlast line');
  const result = await tail(file, 2);
  assert.ok(!result.includes('old')); assert.ok(!result.includes('fixture-secret'));
  assert.match(redact('api_key=fake-token'), /已隐藏/);
});

test('office editor state is reported from the deployment marker', async t => {
  const manager = await fixture(t, async exe => {
    if (exe === 'docker-fixture.exe') throw new Error('engine offline');
    return { stdout: '{"exists":true,"enabled":true}', stderr: '' };
  });
  await writeFile(path.join(manager.deploymentRoot, 'office-state.json'),
    JSON.stringify({ sha: 'a'.repeat(40), port: 8880, state: 'failed', updatedAt: '2026-12-18T12:03:07Z', error: 'pull failed api_key=fixture-secret' }));
  const data = await manager.overview();
  assert.equal(data.office.state, 'failed');
  assert.ok(!data.office.error.includes('fixture-secret'));
});
test('timed-out management action reports the reason instead of the raw command line', async t => {
  const manager = await fixture(t, async () => {
    const error = new Error('Command failed: python-fixture.exe C:\\very\\long\\path\\control.py update');
    error.killed = true; error.signal = 'SIGTERM';
    error.stdout = ''; error.stderr = 'Office editor starting\npull still running';
    throw error;
  });
  await assert.rejects(manager.action('update'), error => {
    assert.match(error.message, /执行超时（18 分钟）/);
    assert.match(error.message, /pull still running/);
    assert.ok(!error.message.includes('Command failed'));
    return true;
  });
});
