import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { AdminStore } from '../src/store.js';
import { ModelRegistry } from '../src/model-registry.js';
import { ModelGateway, validateImage } from '../src/model-gateway.js';
import { generateImage } from '../src/provider-image.js';

const KEY = 'fixture-image-key-not-real';
const vault = { protect: async key => `fixture-cipher:${Buffer.from(key).toString('base64')}`,
  unprotect: async cipher => Buffer.from(cipher.split(':')[1], 'base64').toString() };
const providerInput = { name: '图像连接', preset: 'custom', protocol: 'openai', baseUrl: 'https://fixture.example/v1',
  authMode: 'bearer', enabled: true, timeoutSeconds: 30, monthlyTokenLimit: 0, revision: 0, apiKey: KEY };
const imageInput = (modelKey, extra = {}) => ({ requestId: 'image_fixture_0001', prompt: '雨夜天桥上的海报主体',
  size: '1024x1280', count: 2, modelKey, ...extra });

async function fixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'wqs-image-test-'));
  const store = new AdminStore(directory), registry = new ModelRegistry(store, vault, async () => []);
  t.after(async () => { store.close(); await rm(directory, { recursive: true, force: true }); });
  const provider = await registry.saveProvider(null, providerInput);
  return { store, registry, provider };
}

test('image models are marked separately, excluded from chat, and listed for generation', async t => {
  const { registry, provider } = await fixture(t);
  const chat = registry.addModel(provider.id, { providerRevision: provider.revision, modelId: 'chat-model', name: '对话模型' });
  const image = registry.addModel(provider.id, { providerRevision: registry.provider(provider.id).revision,
    modelId: 'image-model', name: '图像模型', image: true });
  assert.equal(image.image, true);
  const config = registry.publicConfig();
  assert.deepEqual(config.models.map(model => model.key), [chat.id]);
  assert.deepEqual(config.imageModels.map(model => model.key), [image.id]);
  assert.equal(config.catalog.find(model => model.key === image.id).availability, 'image');
  assert.throws(() => registry.resolve(image.id), /图像模型用于图像生成/);
  assert.equal(JSON.parse(registry.resolveImage(image.id).config).model, 'image-model');
  assert.throws(() => registry.resolveImage(chat.id), /尚未配置图像模型/);
  assert.ok(!JSON.stringify(config).includes(KEY));
});

test('gateway generates through the injected provider, logs usage, and deduplicates', async t => {
  const { store, registry, provider } = await fixture(t);
  const image = registry.addModel(provider.id, { providerRevision: provider.revision,
    modelId: 'image-model', name: '图像模型', image: true });
  const calls = [];
  const gateway = new ModelGateway(store, registry, '', async () => { throw Error('chat must not run'); },
    async (config, key, input) => { calls.push({ config, key, input });
      return { images: [{ b64: 'a'.repeat(200) }], usage: { promptTokens: 10, completionTokens: 0, totalTokens: 10, cachedTokens: null, reasoningTokens: null } }; });
  const result = await gateway.generateImage(imageInput(image.id));
  assert.equal(result.images.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, KEY);
  assert.equal(calls[0].config.model, 'image-model');
  const row = store.db.prepare('SELECT source, status, total_tokens FROM model_usage WHERE request_id=?').get('image_fixture_0001');
  assert.deepEqual({ ...row }, { source: 'image', status: 'success', total_tokens: 10 });
  const again = await gateway.generateImage(imageInput(image.id));
  assert.equal(again.images.length, 1);
  assert.equal(calls.length, 1);
  await assert.rejects(gateway.generateImage(imageInput(image.id, { prompt: '不同提示词' })), /同一请求编号/);
});

test('gateway reports unconfigured and invalid image requests honestly', async t => {
  const { store, registry } = await fixture(t);
  const gateway = new ModelGateway(store, registry, '', async () => ({}), async () => { throw Error('must not run'); });
  await assert.rejects(gateway.generateImage(imageInput('model_missing1')), /尚未配置图像模型/);
  assert.throws(() => validateImage(imageInput('model_x', { size: '1x1' })), /画幅/);
  assert.throws(() => validateImage(imageInput('model_x', { count: 5 })), /1–4/);
  assert.throws(() => validateImage(imageInput('model_x', { prompt: ' ' })), /提示词/);
});

test('provider image calls OpenAI-compatible images/generations and parses results', async t => {
  const seen = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      seen.push({ url: request.url, auth: request.headers.authorization, body: JSON.parse(body) });
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ data: [{ b64_json: 'b'.repeat(200), revised_prompt: '修订后的提示词' },
        { url: 'https://fixture.example/result.png' }], usage: { prompt_tokens: 12, total_tokens: 12 } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  const result = await generateImage({ baseUrl, model: 'image-model', authMode: 'bearer', timeoutSeconds: 30 },
    KEY, { prompt: '海报主体', size: '1024x1024', count: 2 });
  assert.equal(seen[0].url, '/v1/images/generations');
  assert.equal(seen[0].auth, `Bearer ${KEY}`);
  assert.deepEqual(seen[0].body, { model: 'image-model', prompt: '海报主体', n: 2, size: '1024x1024' });
  assert.equal(result.images.length, 2);
  assert.equal(result.images[0].revisedPrompt, '修订后的提示词');
  assert.equal(result.usage.totalTokens, 12);
  assert.ok(!JSON.stringify(result).includes(KEY));
});

test('provider image surfaces upstream errors without leaking the key', async t => {
  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => { response.statusCode = 401; response.end(JSON.stringify({ error: { message: KEY } })); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  await assert.rejects(generateImage({ baseUrl, model: 'image-model', authMode: 'bearer', timeoutSeconds: 30 },
    KEY, { prompt: '海报', size: '1024x1024', count: 1 }),
    error => /认证失败/.test(error.message) && !error.message.includes(KEY));
});
