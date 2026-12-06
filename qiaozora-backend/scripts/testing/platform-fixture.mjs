import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AdminStore } from '../../admin/src/store.js';
import { ModelRegistry } from '../../admin/src/model-registry.js';
import { createAdminServer } from '../../admin/src/server.js';
import { WorkspaceStore } from '../../src/store.js';
import { createApi } from '../../src/api.js';
import { ModelClient } from '../../src/model-client.js';

const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port));
});

export function sessionAt(origin) {
  let cookie = '', csrf = '';
  return async (url, payload, headers = {}) => {
    const response = await fetch(origin + url, { ...(payload === undefined ? {} : { method: 'POST', body: JSON.stringify(payload) }),
      headers: { ...(payload === undefined ? {} : { 'Content-Type': 'application/json', Origin: origin, 'X-Admin-CSRF': csrf }),
        ...(cookie ? { Cookie: cookie } : {}), ...headers } });
    const header = response.headers.get('set-cookie');
    if (header) cookie = header.split(';', 1)[0];
    const data = await response.json();
    if (data.csrf) csrf = data.csrf;
    return { status: response.status, data };
  };
}

export const fixtureProviderKey = 'fixture-provider-key-only';
export async function platformFixture({ staticOrigin, seedModel = true } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'qiaozora-platform-'));
  const token = randomBytes(32).toString('hex'), tokenFile = path.join(directory, 'bridge-token');
  await writeFile(tokenFile, token, { mode: 0o600 });
  const workspace = new WorkspaceStore(path.join(directory, 'workbench'));
  const adminStore = new AdminStore(path.join(directory, 'admin'));
  const models = new ModelRegistry(adminStore, {
    protect: async key => Buffer.from(key).toString('base64'),
    unprotect: async cipher => Buffer.from(cipher, 'base64').toString(),
  });
  let providerCalls = 0;
  const provider = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url === '/v1/models') return response.end(JSON.stringify({ data: [{ id: 'local-test-model' }] }));
    const standard = request.url === '/v1/chat/completions', keyed = request.url === '/secure/v1/chat/completions';
    const custom = request.url === '/generate' || request.url === '/generate?api-version=2024-10-21', image = request.url === '/draw';
    if (request.method !== 'POST' || ![standard, keyed, custom, image].some(Boolean)) {
      response.writeHead(404); return response.end('{}');
    }
    if (keyed && request.headers.authorization !== `Bearer ${fixtureProviderKey}` ||
        (custom || image) && request.headers['x-fixture-key'] !== fixtureProviderKey) {
      response.writeHead(401); return response.end('{}');
    }
    let input = '';
    for await (const chunk of request) input += chunk;
    const body = JSON.parse(input);
    providerCalls++;
    if (custom) return response.end(JSON.stringify({ reply: { answer: '自定义回复：' + body.prompt, model: body.engine } }));
    if (image) return response.end(JSON.stringify({ image: { base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jnykAAAAASUVORK5CYII=' } }));
    response.end(JSON.stringify({
      choices: [{ message: { content: '测试服务回复：' + body.messages.at(-1).content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    }));
  });
  let workbenchApi;
  const workbench = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const result = await workbenchApi(request, response, pathname, (status, data) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(data));
    });
    if (!result) { response.writeHead(404); response.end(); }
  });
  const [providerOrigin, workbenchOrigin] = await Promise.all([listen(provider), listen(workbench)]);
  const saved = seedModel && await models.saveProvider(null, {
    name: '本机测试渠道', baseUrl: providerOrigin + '/v1', authMode: 'none', timeoutSeconds: 5,
    preset: 'custom', protocol: 'openai', enabled: true, monthlyTokenLimit: 0, revision: 0,
  });
  const model = saved && models.addModel(saved.id, { providerRevision: saved.revision, modelId: 'local-test-model', name: '本机测试模型' });
  const { server: admin } = createAdminServer({ root: path.resolve(import.meta.dirname, '../../admin'), store: adminStore, modelSettings: models,
    settings: { port: 0, bridgeToken: token, workbenchOrigin, staticOrigin }, manager: { overview: async () => ({ backups: { files: [] } }) } });
  const adminOrigin = await listen(admin);
  const client = new ModelClient(workspace, { baseUrl: adminOrigin + '/internal/model', tokenFile });
  workbenchApi = createApi(workspace, 'local-integration', client, { platformTokenFile: tokenFile });
  return {
    adminOrigin, workbenchOrigin, providerOrigin, workspace, adminStore, provider: saved, model, providerCalls: () => providerCalls,
    async close() {
      await Promise.all([provider, workbench, admin].map(server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); })));
      workspace.close(); adminStore.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
