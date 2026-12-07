import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { HttpError } from './store.js';
import { modelRequestKey } from './model-usage.js';
import { PRODUCT_NAME } from './domain/product.js';

// Account IDs are never reused. A new account registered after closure must get a fresh model cache namespace.
export const retainsLegacyModelIds = user => user.legacy && user.id === 1;
export class ModelClient {
  constructor(store, { baseUrl = process.env.MODEL_GATEWAY_URL, tokenFile = process.env.MODEL_BRIDGE_TOKEN_FILE } = {}) {
    this.store = store; this.baseUrl = baseUrl; this.tokenFile = tokenFile; this.active = new Map();
    store.db.exec(`CREATE TABLE IF NOT EXISTS model_replies (request_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL, response TEXT NOT NULL)`);
  }
  async request(endpoint, input, { signal, onDelta, timeoutMs = 135000, maxBytes = 2_000_000 } = {}) {
    const stopped = () => new HttpError(409, 'model_cancelled', '模型生成已停止。');
    if (signal?.aborted) throw stopped();
    if (!this.baseUrl || !this.tokenFile) throw new HttpError(503, 'model_unconfigured', `请在${PRODUCT_NAME} 服务端配置模型接口。`);
    let token;
    try { token = (await readFile(this.tokenFile, 'utf8')).trim(); }
    catch { throw new HttpError(503, 'bridge_unavailable', `模型服务连接未就绪，请检查${PRODUCT_NAME} 服务端。`); }
    if (signal?.aborted) throw stopped();
    const url = new URL(this.baseUrl + endpoint);
    if (url.protocol !== 'http:' || !['host.docker.internal', '127.0.0.1', 'localhost'].includes(url.hostname) ||
      !/^[a-f0-9]{64}$/.test(token)) throw new HttpError(503, 'bridge_invalid', '模型桥接配置无效。');
    const payload = input === undefined ? null : JSON.stringify(input);
    const disconnected = () => new HttpError(503, 'bridge_unavailable', `${PRODUCT_NAME} 服务端暂时不可用，请启动服务端后重试。`);
    const invalid = () => new HttpError(502, 'bridge_response', '模型服务响应格式无效。');
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        if (error) reject(error); else resolve(value);
      };
      const cancel = () => { finish(stopped()); request.destroy(); };
      const timer = setTimeout(() => {
        finish(new HttpError(504, 'model_timeout', '模型请求超时，请稍后重试。'));
        request.destroy();
      }, timeoutMs);
      const request = http.request(url, { method: payload ? 'POST' : 'GET', headers: {
        Host: '127.0.0.1:' + url.port, 'X-Model-Bridge': token,
        Accept: onDelta ? 'application/x-ndjson' : 'application/json',
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      } }, async response => {
        const stream = response.statusCode === 200 && /^application\/x-ndjson\b/i.test(response.headers['content-type'] || '');
        const decoder = new StringDecoder('utf8'), chunks = [];
        let size = 0, buffer = '', result;
        const parse = line => {
          const frame = JSON.parse(line);
          if (frame.error) throw new HttpError(frame.error.status, frame.error.code || 'model_error', frame.error.message || '模型请求未完成。');
          if (typeof frame.delta === 'string' && !settled && !signal?.aborted) onDelta?.(frame.delta);
          if (frame.result) result = frame.result;
        };
        try {
          for await (const chunk of response) {
            size += chunk.length;
            if (size > maxBytes) throw new HttpError(502, 'bridge_response', '模型回复过大。');
            if (!stream) { chunks.push(chunk); continue; }
            buffer += decoder.write(chunk);
            let newline;
            while ((newline = buffer.indexOf('\n')) >= 0) {
              const line = buffer.slice(0, newline);
              buffer = buffer.slice(newline + 1);
              if (line.trim()) parse(line);
            }
          }
          if (stream) {
            buffer += decoder.end();
            if (buffer.trim()) parse(buffer);
            if (!result) throw invalid();
          } else {
            result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (response.statusCode !== 200)
              throw new HttpError(response.statusCode, result.code || 'model_error', result.message || '模型请求未完成。');
          }
          finish(null, result);
        } catch (error) {
          response.destroy();
          finish(error instanceof HttpError ? error : error instanceof SyntaxError ? invalid() : disconnected());
        }
      });
      request.on('error', () => finish(disconnected()));
      signal?.addEventListener('abort', cancel, { once: true });
      request.end(payload);
    });
  }
  async config() {
    try {
      this.catalog = await this.request('/config');
      return this.catalog;
    }
    catch (error) {
      const catalogStatus = error.code === 'model_unconfigured' ? 'unconfigured' : 'unavailable';
      return { ready: false, model: '', provider: '', revision: 0, timeoutSeconds: 30, message: error.message, catalogStatus };
    }
  }
  requestedModel(key) {
    const config = this.catalog;
    const modelKey = key || config?.defaultModelKey || '';
    const model = config?.models?.find(item => item.key === modelKey);
    return { modelKey, model: model?.id || model?.name || (key ? key : config?.model), provider: model?.provider || (key ? '' : config?.provider) };
  }
  clearRepliesForAccount(user) {
    const remove = this.store.db.prepare('DELETE FROM model_replies WHERE request_id=?');
    // Existing reply rows contain their original client IDs in the response, so they can be attributed without changing the rollback schema.
    const rows = this.store.db.prepare(`SELECT request_id,json_extract(response,'$.requestId') AS client_id FROM model_replies WHERE json_valid(response)`).all();
    for (const row of rows) {
      if (row.request_id === modelRequestKey(user.id, row.client_id) || (retainsLegacyModelIds(user) && row.request_id === row.client_id))
        remove.run(row.request_id);
    }
  }
  async chat(input, userId, source = 'chat', options) {
    if (!input || typeof input.requestId !== 'string' || !/^[a-zA-Z0-9_-]{12,100}$/.test(input.requestId)) throw new HttpError(400, 'invalid_chat', '对话请求编号无效。');
    if (userId !== undefined && (!Number.isSafeInteger(userId) || userId < 1)) throw new HttpError(400, 'invalid_chat', '对话账号无效。');
    // Keep the original owner's persisted request IDs compatible. New accounts
    // use independent cache and gateway IDs even when a caller reuses an ID.
    if (options?.signal?.aborted) throw new HttpError(409, 'model_cancelled', '模型生成已停止。');
    const account = userId ?? this.store.legacyId();
    if (account !== null && this.store.platform.isBlocked(account)) throw new HttpError(403, 'account_blocked', '账号已封禁。');
    const requestId = userId === undefined ? input.requestId : modelRequestKey(userId, input.requestId);
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const saved = this.store.db.prepare('SELECT fingerprint,response FROM model_replies WHERE request_id=?').get(requestId);
    if (saved) {
      if (saved.fingerprint !== fingerprint) throw new HttpError(409, 'request_conflict', '同一请求编号不能用于不同的对话。');
      return JSON.parse(saved.response);
    }
    const active = this.active.get(requestId);
    if (active) {
      if (active.fingerprint !== fingerprint) throw new HttpError(409, 'request_conflict', '对话请求编号冲突。');
      return active.promise;
    }
    if (this.active.size >= 2) throw new HttpError(429, 'chat_busy', '模型正在回复，请等待完成。');
    const started = Date.now();
    const requested = this.requestedModel(input.modelKey);
    const tier = account !== null ? this.store.platform.allowModelUse(account, options?.apiKeyId) : undefined;
    if (account !== null) this.store.transaction(() => {
      this.store.modelUsage.start(account, requestId, source, requested, started);
      this.store.platform.noteModelUse(options?.apiKeyId, requestId, started);
    });
    const promise = this.request('/chat', { ...input, requestId, ...(tier ? { tier } : {}) }, options).then(result => this.store.transaction(() => {
      if (account !== null && !this.store.db.prepare('SELECT 1 FROM users WHERE id=?').get(account))
        throw new HttpError(401, 'authentication_required', '账号已注销。');
      const reply = { ...result, requestId: input.requestId };
      this.store.db.prepare('INSERT OR IGNORE INTO model_replies VALUES (?,?,?,?)').run(requestId, fingerprint, Date.now(), JSON.stringify(reply));
      this.store.db.prepare('DELETE FROM model_replies WHERE created_at<?').run(Date.now() - 7 * 86400_000);
      if (account !== null) this.store.modelUsage.finish(account, requestId, requested, started, reply);
      return reply;
    }), error => {
      if (account !== null) {
        this.store.modelUsage.finish(account, requestId, requested, started, null, error);
        if (error?.code !== 'model_cancelled') this.store.platform.apiFailure(account);
      }
      throw error;
    }).finally(() => this.active.delete(requestId));
    this.active.set(requestId, { fingerprint, promise });
    return promise;
  }

  async generateImage(input, userId) {
    if (!input || typeof input.requestId !== 'string' || !/^[a-zA-Z0-9_-]{12,100}$/.test(input.requestId))
      throw new HttpError(400, 'invalid_image', '图像请求编号无效。');
    if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(400, 'invalid_image', '图像账号无效。');
    if (this.store.platform.isBlocked(userId)) throw new HttpError(403, 'account_blocked', '账号已封禁。');
    const requestId = modelRequestKey(userId, input.requestId);
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const active = this.active.get(requestId);
    if (active) {
      if (active.fingerprint !== fingerprint) throw new HttpError(409, 'request_conflict', '图像请求编号冲突。');
      return active.promise;
    }
    if (this.active.size >= 2) throw new HttpError(429, 'chat_busy', '模型正在处理，请等待完成。');
    const catalog = this.catalog?.imageModels || [];
    const chosen = catalog.find(item => item.key === input.modelKey);
    const requested = { modelKey: input.modelKey, model: chosen?.id || input.modelKey, provider: chosen?.provider || '' };
    const started = Date.now();
    const tier = this.store.platform.allowModelUse(userId);
    this.store.transaction(() => {
      this.store.modelUsage.start(userId, requestId, 'image', requested, started);
      this.store.platform.noteModelUse(undefined, requestId, started);
    });
    const promise = this.request('/images', { ...input, requestId, ...(tier ? { tier } : {}) },
      { timeoutMs: 300000, maxBytes: 40_000_000 }).then(result => {
      if (!this.store.db.prepare('SELECT 1 FROM users WHERE id=?').get(userId))
        throw new HttpError(401, 'authentication_required', '账号已注销。');
      const reply = { ...result, requestId: input.requestId };
      this.store.modelUsage.finish(userId, requestId, requested, started, reply);
      return reply;
    }, error => {
      this.store.modelUsage.finish(userId, requestId, requested, started, null, error);
      if (error?.code !== 'model_cancelled') this.store.platform.apiFailure(userId);
      throw error;
    }).finally(() => this.active.delete(requestId));
    this.active.set(requestId, { fingerprint, promise });
    return promise;
  }
}
