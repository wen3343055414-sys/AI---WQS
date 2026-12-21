import { randomBytes, createCipheriv, createDecipheriv, createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { HttpError } from './store.js';

// 连接器：与外部软件 / 系统之间的连接通道。
// - API 连接：服务端按保存的地址与鉴权真实发起测试请求，状态落库。
// - Webhook 入站：外部系统 POST 到专属接收地址，事件真实记录。
// 密钥与插件凭据同一套处理：AES-256-GCM 加密落库，密钥文件在数据目录，
// 界面只显示掩码，接口永不回传明文（Webhook 令牌除外：它必须交给外部
// 系统填写，只对连接所属账号在登录后返回，界面默认掩码显示）。

const stamp = () => new Date().toISOString();
const fault = (code, message, status = 400) => new HttpError(status, code, message);
export const CONNECTOR_ID = /^connector_[a-f0-9]{32}$/;
const AUTH_MODES = ['none', 'bearer', 'apikey', 'basic'];
const MAX_CONNECTIONS = 50;
const MAX_LOGS = 1000;

function ipv4(address) {
  if (isIP(address) === 4) return address;
  if (!address.toLowerCase().startsWith('::ffff:')) return null;
  const tail = address.slice(7);
  if (isIP(tail) === 4) return tail;
  const words = tail.split(':');
  if (words.length !== 2 || !words.every(word => /^[a-f0-9]{1,4}$/i.test(word))) return null;
  const [a, b] = words.map(word => parseInt(word, 16));
  return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
}
function privateV4(parts) {
  const [a, b] = parts;
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}
// 地址策略参考模型 provider 校验（admin/model-settings allowedAddress）：
// 云元数据 / 链路本地（169.254/16、fe80::/10、fd00:ec2::254）、0/8、
// 组播与保留地址一律拦截。区别：连接器的核心用途是连接本机与局域网
// 软件，因此 HTTP 允许指向回环与局域网地址，公网地址必须用 HTTPS。
export function connectorAddressAllowed(address, protocol) {
  if (!isIP(address) || address.includes('%')) return false;
  const v4 = ipv4(address);
  if (v4) {
    const parts = v4.split('.').map(Number);
    if (parts[0] === 0 || parts[0] >= 224 || (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 192 && parts[1] === 0 && parts[2] === 0) ||
      (parts[0] === 198 && (parts[1] === 18 || parts[1] === 19))) return false;
    return protocol !== 'http:' || privateV4(parts);
  }
  const lower = address.toLowerCase();
  if (lower === '::' || /^(fe[89ab]|ff)/.test(lower) || lower === 'fd00:ec2::254') return false;
  return protocol !== 'http:' || lower === '::1' || /^f[cd]/.test(lower);
}
export function normalizeConnectorUrl(value) {
  if (typeof value !== 'string' || value.length > 2000 || /[\x00-\x20\x7f]/.test(value))
    throw fault('connector_url', '请填写有效的服务地址。');
  let url;
  try { url = new URL(value.trim()); } catch { throw fault('connector_url', '服务地址格式不正确。'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash ||
    [...url.searchParams.keys()].some(key => /token|secret|authorization|api.?key|^key$|^auth$|password/i.test(key)))
    throw fault('connector_url', '服务地址只支持 HTTP/HTTPS，不能包含账号、密码、锚点或凭据查询参数；凭据填写在鉴权栏。');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !connectorAddressAllowed(host, url.protocol))
    throw fault('connector_address', '此地址未获准访问：云元数据与链路本地地址被拦截，公网地址请使用 HTTPS。');
  return url.href.replace(/\/$/, '');
}
function normalizeTestPath(value) {
  if (value === undefined || value === null || value === '') return '/';
  if (typeof value !== 'string' || value.length > 500 || /[\x00-\x20\x7f\\]/.test(value) || !value.startsWith('/'))
    throw fault('connector_test_path', '测试路径需以 / 开头，例如 /user。');
  return value;
}

// 服务端真实请求：DNS 解析后逐地址校验并固定解析结果（防 DNS 重绑定），
// 重定向最多 3 次且逐跳重新校验，跨源重定向不转发鉴权头，
// 超时与响应大小有上限，只需要状态码与延迟，不回传响应体。
export async function probeConnector(target, headers = {}, { resolver = lookup, timeoutMs = 10000, maxBytes = 262144 } = {}) {
  const started = Date.now();
  let url = new URL(target);
  let currentHeaders = { ...headers };
  for (let hop = 0; hop <= 3; hop++) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let addresses;
    try {
      addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolver(host, { all: true });
    } catch { throw fault('connector_dns', '无法解析服务域名，请检查地址。', 502); }
    const permitted = addresses.filter(item => isIP(item.address) === Number(item.family) &&
      connectorAddressAllowed(item.address, url.protocol));
    const destination = permitted.find(item => item.family === 4) || permitted[0];
    if (!destination)
      throw fault('connector_address', '服务域名解析到未获准访问的网络地址（云元数据/链路本地被拦截，公网 HTTP 不允许）。');
    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (failure, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (failure) reject(failure); else resolve(value);
      };
      const request = (url.protocol === 'https:' ? https : http).request(url, {
        method: 'GET', agent: false, family: destination.family,
        headers: { Accept: 'application/json, text/plain, */*', 'User-Agent': 'QIAOZORA-Connector/1.0', ...currentHeaders },
        lookup: (_host, options, callback) => options.all
          ? callback(null, [destination]) : callback(null, destination.address, destination.family),
      }, response => {
        let size = 0;
        response.on('data', chunk => {
          size += chunk.length;
          if (size > maxBytes) response.destroy();
        });
        response.on('end', () => finish(null, { status: response.statusCode, location: response.headers.location || '' }));
        response.on('error', () => finish(null, { status: response.statusCode, location: response.headers.location || '' }));
        response.on('aborted', () => finish(null, { status: response.statusCode, location: response.headers.location || '' }));
      });
      const timer = setTimeout(() => {
        request.destroy();
        finish(fault('connector_timeout', '连接测试超时（10 秒），请检查服务是否在线。', 502));
      }, timeoutMs);
      request.on('error', error => finish(fault('connector_unavailable',
        error?.code === 'ECONNREFUSED' ? '目标服务拒绝连接，请确认服务已启动且端口正确。' :
        /certificate|tls|ssl/i.test(String(error?.code || error?.message || ''))
          ? 'HTTPS 证书校验失败，请检查目标服务证书。'
          : '无法连接目标服务，请检查地址、端口与网络。', 502)));
      request.end();
    });
    if (result.status >= 300 && result.status < 400 && result.location) {
      if (hop === 3) throw fault('connector_redirect', '目标服务重定向次数过多，请填写最终地址。', 502);
      let next;
      try { next = new URL(result.location, url); } catch { throw fault('connector_redirect', '目标服务返回了无效的重定向地址。', 502); }
      if (!['https:', 'http:'].includes(next.protocol) || next.username || next.password)
        throw fault('connector_redirect', '目标服务重定向到未获准的地址，已停止跟随。', 502);
      if (next.origin !== url.origin) currentHeaders = {};
      url = next;
      continue;
    }
    return { status: result.status, latencyMs: Date.now() - started, finalUrl: url.href };
  }
  throw fault('connector_redirect', '目标服务重定向次数过多，请填写最终地址。', 502);
}

export class ConnectorService {
  constructor(store, { resolver = lookup, timeoutMs = 10000 } = {}) {
    this.store = store; this.db = store.db; this.resolver = resolver; this.timeoutMs = timeoutMs;
    const keyFile = path.join(store.directory, 'connectors.key');
    try { writeFileSync(keyFile, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    this.key = readFileSync(keyFile);
    if (this.key.length !== 32) this.key = null;
    this.db.exec(`CREATE TABLE IF NOT EXISTS connector_connections (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL,
      kind TEXT NOT NULL, template TEXT NOT NULL DEFAULT '', base_url TEXT NOT NULL DEFAULT '',
      auth_mode TEXT NOT NULL DEFAULT 'none', auth_header TEXT NOT NULL DEFAULT '',
      credential TEXT NOT NULL DEFAULT '', test_path TEXT NOT NULL DEFAULT '/',
      enabled INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'untested',
      http_status INTEGER, latency_ms INTEGER, checked_at TEXT, last_error TEXT,
      hook_token_hash TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS connector_connections_user ON connector_connections(user_id,created_at);
      CREATE TABLE IF NOT EXISTS connector_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
        connection_id TEXT NOT NULL, connection_name TEXT NOT NULL, kind TEXT NOT NULL,
        status TEXT NOT NULL, http_status INTEGER, latency_ms INTEGER,
        detail TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS connector_logs_user ON connector_logs(user_id,id DESC);`);
  }
  protect(value, row) {
    if (!value) return '';
    if (!this.key) throw fault('connector_key', '连接器凭据文件无效，请恢复原文件后重试。', 503);
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(JSON.stringify([row.user_id, row.id])));
    const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), body: body.toString('base64') });
  }
  secret(row) {
    if (!row.credential) return '';
    try {
      const data = JSON.parse(row.credential);
      if (data.v !== 1) throw Error();
      const cipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(data.iv, 'base64'));
      cipher.setAAD(Buffer.from(JSON.stringify([row.user_id, row.id])));
      cipher.setAuthTag(Buffer.from(data.tag, 'base64'));
      return Buffer.concat([cipher.update(Buffer.from(data.body, 'base64')), cipher.final()]).toString('utf8');
    } catch { throw fault('connector_credentials', '无法读取此连接的凭据，请重新填写。', 503); }
  }
  row(userId, id) {
    if (!CONNECTOR_ID.test(id || '')) throw fault('connector_missing', '连接不存在。', 404);
    const row = this.db.prepare('SELECT * FROM connector_connections WHERE user_id=? AND id=?').get(userId, id);
    if (!row) throw fault('connector_missing', '连接不存在。', 404);
    return row;
  }
  view(row) {
    const base = {
      id: row.id, name: row.name, kind: row.kind, template: row.template,
      enabled: Boolean(row.enabled), status: row.status, httpStatus: row.http_status,
      latencyMs: row.latency_ms, checkedAt: row.checked_at, error: row.last_error || '',
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
    if (row.kind === 'webhook') {
      let token = '';
      try { token = this.secret(row); } catch { token = ''; }
      return { ...base, hookPath: '/api/connectors/hooks/' + row.id, hookToken: token };
    }
    return { ...base, baseUrl: row.base_url, authMode: row.auth_mode, authHeader: row.auth_header,
      testPath: row.test_path, hasCredential: Boolean(row.credential),
      credentialMask: row.credential ? '••••••••' : '' };
  }
  list(userId) {
    const connections = this.db.prepare(
      'SELECT * FROM connector_connections WHERE user_id=? ORDER BY created_at DESC').all(userId)
      .map(row => this.view(row));
    const stats = { total: connections.length,
      connected: connections.filter(item => item.enabled && item.status === 'connected').length,
      error: connections.filter(item => item.enabled && item.status === 'error').length,
      disabled: connections.filter(item => !item.enabled).length };
    return { connections, stats };
  }
  logs(userId, limit = 100) {
    const count = Math.min(Math.max(Number(limit) || 100, 1), 200);
    return this.db.prepare('SELECT * FROM connector_logs WHERE user_id=? ORDER BY id DESC LIMIT ?')
      .all(userId, count).map(row => ({ id: row.id, connectionId: row.connection_id,
        connectionName: row.connection_name, kind: row.kind, status: row.status,
        httpStatus: row.http_status, latencyMs: row.latency_ms, detail: row.detail,
        source: row.source, payload: row.payload, createdAt: row.created_at }));
  }
  log(row, kind, status, { httpStatus = null, latencyMs = null, detail = '', source = '', payload = '' } = {}) {
    this.db.prepare(`INSERT INTO connector_logs
      (user_id,connection_id,connection_name,kind,status,http_status,latency_ms,detail,source,payload,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(row.user_id, row.id, row.name, kind, status, httpStatus, latencyMs,
        String(detail).slice(0, 500), String(source).slice(0, 300), String(payload).slice(0, 1000), stamp());
    this.db.prepare(`DELETE FROM connector_logs WHERE user_id=? AND id NOT IN
      (SELECT id FROM connector_logs WHERE user_id=? ORDER BY id DESC LIMIT ?)`).run(row.user_id, row.user_id, MAX_LOGS);
  }
  checkedInput(input, existing = null) {
    const kind = existing ? existing.kind : input.kind;
    if (!['api', 'webhook'].includes(kind)) throw fault('connector_kind', '请选择连接类型。');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name))
      throw fault('connector_name', '请输入 1–80 字的连接名称。');
    const template = typeof input.template === 'string' ? input.template.slice(0, 40) : (existing?.template || '');
    if (kind === 'webhook') return { kind, name, template };
    const baseUrl = normalizeConnectorUrl(input.baseUrl);
    const authMode = input.authMode;
    if (!AUTH_MODES.includes(authMode)) throw fault('connector_auth', '请选择鉴权方式。');
    const authHeader = authMode === 'apikey'
      ? (typeof input.authHeader === 'string' && input.authHeader.trim() ? input.authHeader.trim() : 'X-API-Key') : '';
    if (authHeader && !/^[A-Za-z0-9-]{1,64}$/.test(authHeader))
      throw fault('connector_auth', '请求头名称只能包含字母、数字与短横线。');
    const testPath = normalizeTestPath(input.testPath);
    let credential = null; // null = 保持原凭据（编辑时留空）
    if (authMode === 'none') credential = '';
    else if (authMode === 'basic') {
      const username = typeof input.username === 'string' ? input.username.trim() : '';
      const password = typeof input.password === 'string' ? input.password : '';
      if (username || password) {
        if (!username || username.length > 200 || !password || password.length > 1000 || /[\x00-\x1f\x7f]/.test(username + password))
          throw fault('connector_auth', '请填写完整的 Basic 用户名与密码。');
        credential = JSON.stringify({ username, password });
      } else if (!existing?.credential || existing.auth_mode !== 'basic')
        throw fault('connector_auth', '请填写 Basic 用户名与密码。');
    } else {
      const value = typeof input.credential === 'string' ? input.credential.trim() : '';
      if (value) {
        if (value.length > 4096 || /[\x00-\x20\x7f]/.test(value))
          throw fault('connector_auth', '令牌不能包含空格或换行，长度不能超过 4096 个字符。');
        credential = value;
      } else if (!existing?.credential || existing.auth_mode !== authMode)
        throw fault('connector_auth', '请填写令牌；编辑已有连接时留空表示不修改。');
    }
    if (credential && !this.key) throw fault('connector_key', '连接器凭据文件无效，请恢复原文件后重试。', 503);
    return { kind, name, template, baseUrl, authMode, authHeader, testPath, credential };
  }
  create(userId, input) {
    if (this.db.prepare('SELECT COUNT(*) AS n FROM connector_connections WHERE user_id=?').get(userId).n >= MAX_CONNECTIONS)
      throw fault('connector_limit', `每个账号最多创建 ${MAX_CONNECTIONS} 个连接。`);
    const checked = this.checkedInput(input || {});
    const at = stamp();
    const row = { id: 'connector_' + randomBytes(16).toString('hex'), user_id: userId };
    let credential = '', hookHash = '';
    if (checked.kind === 'webhook') {
      const token = randomBytes(24).toString('base64url');
      credential = this.protect(token, row);
      hookHash = createHash('sha256').update(token).digest('hex');
    } else if (checked.credential) credential = this.protect(checked.credential, row);
    this.db.prepare(`INSERT INTO connector_connections
      (id,user_id,name,kind,template,base_url,auth_mode,auth_header,credential,test_path,
       enabled,status,hook_token_hash,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,1,'untested',?,?,?)`)
      .run(row.id, userId, checked.name, checked.kind, checked.template,
        checked.baseUrl || '', checked.authMode || 'none', checked.authHeader || '',
        credential, checked.testPath || '/', hookHash, at, at);
    const saved = this.row(userId, row.id);
    this.log(saved, 'created', 'success', { detail: checked.kind === 'webhook' ? '已创建 Webhook 入站连接' : '已创建 API 连接' });
    return this.view(saved);
  }
  update(userId, id, input = {}) {
    const existing = this.row(userId, id);
    if (input.enabled !== undefined && typeof input.enabled !== 'boolean')
      throw fault('connector_enabled', '启用开关无效。');
    const checked = input.name === undefined && input.baseUrl === undefined
      ? null : this.checkedInput({ ...input, kind: existing.kind }, existing);
    const credential = checked && checked.credential !== null && checked.kind === 'api'
      ? this.protect(checked.credential, existing) : existing.credential;
    this.db.prepare(`UPDATE connector_connections SET name=?,template=?,base_url=?,auth_mode=?,
      auth_header=?,credential=?,test_path=?,enabled=?,updated_at=? WHERE id=? AND user_id=?`)
      .run(checked?.name ?? existing.name, checked?.template ?? existing.template,
        checked?.baseUrl ?? existing.base_url, checked?.authMode ?? existing.auth_mode,
        checked?.authHeader ?? existing.auth_header, credential,
        checked?.testPath ?? existing.test_path,
        input.enabled === undefined ? existing.enabled : Number(input.enabled),
        stamp(), id, userId);
    const saved = this.row(userId, id);
    if (input.enabled !== undefined && Boolean(existing.enabled) !== input.enabled)
      this.log(saved, input.enabled ? 'enabled' : 'disabled', 'success',
        { detail: input.enabled ? '连接已启用' : '连接已停用' });
    return this.view(saved);
  }
  remove(userId, id) {
    const row = this.row(userId, id);
    this.db.prepare('DELETE FROM connector_connections WHERE id=? AND user_id=?').run(id, userId);
    this.log(row, 'deleted', 'success', { detail: '连接已删除' });
    return { deleted: true };
  }
  resetHookToken(userId, id) {
    const row = this.row(userId, id);
    if (row.kind !== 'webhook') throw fault('connector_kind', '只有 Webhook 连接有接收令牌。');
    const token = randomBytes(24).toString('base64url');
    this.db.prepare('UPDATE connector_connections SET credential=?,hook_token_hash=?,updated_at=? WHERE id=? AND user_id=?')
      .run(this.protect(token, row), createHash('sha256').update(token).digest('hex'), stamp(), id, userId);
    const saved = this.row(userId, id);
    this.log(saved, 'token-reset', 'success', { detail: 'Webhook 接收令牌已重置，旧令牌失效' });
    return this.view(saved);
  }
  authHeaders(row) {
    if (row.auth_mode === 'none') return {};
    const secret = this.secret(row);
    if (row.auth_mode === 'bearer') return { Authorization: 'Bearer ' + secret };
    if (row.auth_mode === 'apikey') return { [row.auth_header || 'X-API-Key']: secret };
    const { username, password } = JSON.parse(secret);
    return { Authorization: 'Basic ' + Buffer.from(username + ':' + password).toString('base64') };
  }
  async test(userId, id) {
    const row = this.row(userId, id);
    if (row.kind !== 'api') throw fault('connector_kind', 'Webhook 连接无需测试，外部系统发送事件后会在日志中显示。');
    const target = row.base_url + (row.test_path === '/' ? '' : row.test_path);
    try {
      const result = await probeConnector(target, this.authHeaders(row),
        { resolver: this.resolver, timeoutMs: this.timeoutMs });
      const ok = result.status >= 200 && result.status < 400;
      const detail = ok ? `连接正常（HTTP ${result.status}）`
        : result.status === 401 || result.status === 403
          ? `鉴权失败（HTTP ${result.status}），请检查令牌与权限`
          : `服务返回 HTTP ${result.status}，请检查测试路径`;
      this.db.prepare(`UPDATE connector_connections SET status=?,http_status=?,latency_ms=?,
        checked_at=?,last_error=?,updated_at=? WHERE id=? AND user_id=?`)
        .run(ok ? 'connected' : 'error', result.status, result.latencyMs, stamp(),
          ok ? null : detail, stamp(), id, userId);
      const saved = this.row(userId, id);
      this.log(saved, 'test', ok ? 'success' : 'error',
        { httpStatus: result.status, latencyMs: result.latencyMs, detail });
      return this.view(saved);
    } catch (error) {
      const message = error instanceof HttpError ? error.message : '连接测试未完成，请稍后重试。';
      this.db.prepare(`UPDATE connector_connections SET status='error',http_status=NULL,latency_ms=NULL,
        checked_at=?,last_error=?,updated_at=? WHERE id=? AND user_id=?`)
        .run(stamp(), message, stamp(), id, userId);
      this.log(this.row(userId, id), 'test', 'error', { detail: message });
      return this.view(this.row(userId, id));
    }
  }
  // Webhook 入站：公开入口，只认专属令牌。错误令牌与不存在的连接统一
  // 返回 401，避免枚举；停用的连接明确拒绝并记录。
  receive(id, token, rawBody, source = '') {
    const row = CONNECTOR_ID.test(id || '')
      ? this.db.prepare('SELECT * FROM connector_connections WHERE id=? AND kind=?').get(id, 'webhook') : null;
    const given = createHash('sha256').update(String(token || '')).digest();
    const expected = row?.hook_token_hash ? Buffer.from(row.hook_token_hash, 'hex') : Buffer.alloc(32);
    if (!row || !timingSafeEqual(given, expected))
      throw fault('connector_hook_token', '接收令牌无效。', 401);
    if (!row.enabled) {
      this.log(row, 'webhook', 'error', { detail: '连接已停用，事件被拒绝', source });
      throw fault('connector_disabled', '此连接已停用。', 403);
    }
    let summary = String(rawBody || '').slice(0, 1000);
    try {
      const parsed = JSON.parse(rawBody);
      summary = JSON.stringify(parsed).slice(0, 1000);
    } catch { /* 非 JSON 载荷按原文摘要记录 */ }
    const at = stamp();
    this.db.prepare(`UPDATE connector_connections SET status='connected',checked_at=?,last_error=NULL,
      updated_at=? WHERE id=?`).run(at, at, id);
    this.log(row, 'webhook', 'success',
      { detail: '收到外部系统事件', source, payload: summary });
    return { received: true, at };
  }
}
