import { createHmac } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { BlockList } from 'node:net';
import { HttpError } from './store.js';

const remoteSections = ['overview', 'users', 'logs', 'orders', 'content', 'marketing', 'tickets', 'keys', 'risk', 'finance', 'settings'];
const alertDefaults = { apiAlerts: true, channelAlerts: false, orderAlerts: false, riskAlerts: false, webhook: '' };
const privateNetworks = new BlockList();
for (const [ip, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) privateNetworks.addSubnet(ip, prefix);
const publicIpv6 = new BlockList();
publicIpv6.addSubnet('2000::', 3, 'ipv6');
function parseWebhook(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new HttpError(400, 'Webhook 地址无效。');
  if (!value) return null;
  let url;
  try { url = new URL(value); } catch { throw new HttpError(400, 'Webhook 地址无效。'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.port && url.port !== '443')
    throw new HttpError(400, '请输入使用 HTTPS 的 Webhook 地址。');
  return url;
}
async function deliverWebhook(value, message) {
  const url = parseWebhook(value);
  if (!url) throw new HttpError(409, '请先保存 Webhook 地址。');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const signal = AbortSignal.timeout(6500);
  let records;
  try {
    records = isIP(host) ? [{ address: host, family: isIP(host) }] :
      await Promise.race([lookup(host, { all: true }), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))]);
  } catch { throw new HttpError(502, 'Webhook 域名解析失败。'); }
  const candidate = records.find(item => item.family === 4 ? !privateNetworks.check(item.address) :
    publicIpv6.check(item.address, 'ipv6') && !privateNetworks.check(item.address, 'ipv6'));
  if (!candidate) throw new HttpError(400, 'Webhook 必须指向公网 HTTPS 地址。');
  const payload = JSON.stringify({ msgtype: 'text', text: { content: message } });
  return new Promise((resolve, reject) => {
    const outbound = httpsRequest(url, { method: 'POST', agent: false, signal, family: candidate.family,
      lookup: (_name, options, answer) => options.all ? answer(null, [candidate]) : answer(null, candidate.address, candidate.family),
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } }, response => {
      let size = 0, text = '';
      response.on('data', chunk => {
        size += chunk.length;
        if (size <= 65536) text += chunk.toString('utf8');
        else response.destroy(new Error('response limit'));
      });
      response.on('error', () => reject(new HttpError(502, 'Webhook 响应未完成。')));
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) return reject(new HttpError(502, `Webhook 返回 HTTP ${response.statusCode}。`));
        let reported;
        try { reported = JSON.parse(text); } catch { /* Some receivers return plain text. */ }
        if (reported?.errcode != null && reported.errcode !== 0) return reject(new HttpError(502, 'Webhook 接收方拒绝了此消息。'));
        resolve({ delivered: true });
      });
    });
    outbound.on('error', () => reject(new HttpError(502, 'Webhook 连接失败或超时。')));
    outbound.end(payload);
  });
}

export class WorkbenchPlatform {
  constructor(origin, token, transport = fetch) {
    this.origin = origin;
    this.transport = transport;
    if (/^[a-f0-9]{64}$/.test(token || '')) this.token = createHmac('sha256', token).update('qiaozora-platform-admin').digest('hex');
    if (origin && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)) throw new Error('后台工作台连接必须使用本机地址。');
  }
  async request(section, q, input) {
    if (!this.origin || !this.token) throw new HttpError(503, '工作台管理通道未就绪。');
    if (!remoteSections.includes(section)) throw new HttpError(404, '后台业务不存在。');
    let response, value;
    try {
      response = await this.transport(new URL('/api/internal/platform/' + section + (q?.size ? '?' + q.toString() : ''), this.origin), {
        method: input === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(6500),
        headers: { 'X-Platform-Bridge': this.token, ...(input === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      });
      value = await response.json();
    } catch { throw new HttpError(503, '暂时无法连接工作台，请检查服务状态。'); }
    if (response.status === 403 && value.error === 'platform_forbidden' || response.status === 404 && value.error === 'not_found')
      throw new HttpError(503, '工作台管理通道未就绪，请检查运行版本。');
    if (!response.ok) throw new HttpError(response.status, value.message || '工作台操作未完成。');
    return value;
  }
}

export class PlatformConsole {
  constructor(store, workbench, models, manager, access, version) {
    Object.assign(this, { store, db: store.db, workbench, models, manager, access, version });
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS console_alert_settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS console_alerts (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL);
    `);
    this.db.prepare('INSERT OR IGNORE INTO console_alert_settings VALUES(1,?,0)').run(JSON.stringify(alertDefaults));
    this.models.onChannelFailure = name => this.fireAlert('channelAlerts', '渠道探活失败 · ' + name);
  }
  alerts() {
    const row = this.db.prepare('SELECT data,revision FROM console_alert_settings WHERE id=1').get();
    return { ...alertDefaults, ...JSON.parse(row.data), revision: row.revision };
  }
  publicAlerts() {
    const { webhook, ...rest } = this.alerts();
    let webhookHost = '';
    try { webhookHost = webhook ? new URL(webhook).host : ''; } catch { webhookHost = ''; }
    // The stored address often embeds a secret token; never echo it back.
    return { ...rest, webhook: '', webhookConfigured: Boolean(webhook), webhookHost };
  }
  async readSystem() {
    try { return await this.manager.overview(); }
    catch { return null; }
  }
  async read(section, q, token) {
    if (section === 'ops') return this.readOps(q, token);
    if (section === 'models') return this.models.modelCatalog();
    if (section === 'channels') return this.models.channels();
    if (section === 'routing') return this.models.routing();
    if (section === 'settings') {
      const [source, system] = await Promise.allSettled([this.workbench.request(section), this.readSystem()]);
      return { ...(source.status === 'fulfilled' ? source.value : { error: source.reason.message }),
        settings: this.publicAlerts(), totp: this.access.totpEnabled(), staff: this.access.members(),
        audit: this.store.audits(), backups: system.value?.backups, jobs: this.store.jobs() };
    }
    if (section === 'overview') {
      const [source, system] = await Promise.allSettled([this.workbench.request(section, q), this.readSystem()]);
      return { ...(source.status === 'fulfilled' ? source.value : { error: source.reason.message }),
        channels: this.models.channels().providers.map(({ id, name, status, latency }) => ({ id, name, status, latency })),
        models: this.models.modelCatalog().models.length, audit: this.store.audits().slice(0, 6),
        backup: system.value?.backups?.files?.[0] || null, version: this.version,
        notifications: this.db.prepare('SELECT kind,body,at,state FROM console_alerts ORDER BY id DESC LIMIT 8').all() };
    }
    const result = await this.workbench.request(section, q);
    if (section === 'finance') return this.models.finance(result);
    if (section === 'keys') return { ...result, models: this.models.modelCatalog().models.filter(model => model.availability === 'available').map(({ id, name }) => ({ id, name })) };
    if (section === 'orders') return { ...result, models: this.models.modelCatalog().models.map(({ id, name }) => ({ id, name })) };
    return result;
  }
  async write(section, input, actor, token) {
    const { action } = input;
    if (section === 'ops') return this.writeOps(input, actor, token);
    if (section === 'models') {
      if (action === 'edit') return this.models.edit(input.id, input);
      if (action === 'add') return this.models.add(input);
      if (action === 'connect') {
        if (!actor.scopes.includes('channels')) throw new HttpError(403, '接入服务商 API 需要上游渠道管理权限。');
        return this.models.connect(input);
      }
      if (action === 'probeAll') return this.models.startProbe();
      if (action === 'probe') return this.models.testModel(input.id);
    } else if (section === 'channels') {
      if (action === 'save') return this.models.saveChannel(input);
      if (action === 'probeAll') return this.models.startProbe();
      if (action === 'switch') return this.models.switchChannel(input.id);
      if (action === 'probe') return this.models.probe(input.id);
    } else if (section === 'routing') {
      if (action === 'save') return this.models.savePolicy(input);
      if (action === 'simulate') {
        const weights = input.policy?.weights;
        if (!Array.isArray(weights) || weights.length !== 3 || weights.some(value => !Number.isFinite(value) || value < 0 || value > 100))
          throw new HttpError(400, '策略权重无效。');
        const type = typeof input.type === 'string' ? input.type : '文本对话', tier = typeof input.tier === 'string' ? input.tier : '专业版';
        return { rows: this.models.rank(input.policy, { type, tier }) };
      }
    } else if (section === 'settings') {
      if (action === 'save') return this.saveSettings(input);
      if (action === 'invite') return this.access.issue(input);
      if (action === 'permissions') return this.access.edit(input);
      if (action === 'totpBegin') return this.access.totpBegin();
      if (action === 'totp') return this.access.totpSave(input, token);
      if (action === 'testWebhook') {
        const result = await deliverWebhook(this.alerts().webhook, '宙桥后台 Webhook 测试消息');
        this.store.audit('platform_webhook_test', 'success', 'Webhook 已接收测试消息');
        return result;
      }
    } else if (remoteSections.includes(section)) {
      if (section === 'keys' && action === 'issue' && input.modelKey && !this.models.modelCatalog().models.some(model => model.id === input.modelKey && model.availability === 'available'))
        throw new HttpError(400, '请选择可调用的文本模型。');
      const result = await this.workbench.request(section, null, input);
      const audit = action !== 'detail' && action !== 'usage' && input.operation !== 'query';
      if (audit) this.store.audit(`platform_${section}_${action}`, 'success', actor.name + (result.id ? ' · ' + result.id : ''));
      if (section === 'orders' && action === 'transition' && input.operation === 'payment' && result.amount > 1_000_000)
        this.fireAlert('orderAlerts', `大额订单已登记收款 · ${result.id}`);
      if (section === 'risk' && action === 'review' && input.operation === 'block') this.fireAlert('riskAlerts', '一项风险事件已执行拦截');
      return result;
    }
    throw new HttpError(404, '后台操作不存在。');
  }
  async readOps(q, token) {
    const [system, site] = await Promise.allSettled([this.readSystem(), this.workbench.request('settings')]);
    const overview = system.status === 'fulfilled' ? system.value : null;
    const channels = this.models.channels().providers;
    const alerts = this.publicAlerts();
    const members = new Map(this.access.members().map(member => [member.id, member]));
    const audit = this.store.auditSearch({
      q: q.get('auditQ') || '', result: q.get('auditResult') || '', action: q.get('auditAction') || '',
      page: q.get('auditPage') || 1, limit: q.get('auditLimit') || 20,
    });
    return {
      version: this.version,
      health: {
        application: overview?.application || null,
        dockerAvailable: overview?.docker?.available ?? null,
        dockerError: overview?.docker?.error || null,
        containers: (overview?.containers || []).map(({ service, state, status, image }) => ({ service, state, status, image })),
        deployment: overview?.deployment?.sha ? { sha: overview.deployment.sha, branch: overview.branch } : null,
        admin: overview?.admin ? { uptimeSeconds: overview.admin.uptimeSeconds, memoryBytes: overview.admin.memoryBytes, revision: overview.admin.revision } : null,
        host: overview?.host || null,
        databaseBytes: overview?.backups?.databaseBytes ?? null,
        scheduler: overview?.scheduler || null,
        systemError: system.status === 'rejected' ? system.reason.message : overview ? null : '服务器状态暂不可用。',
      },
      config: {
        site: site.status === 'fulfilled' ? { maintenance: site.value.site?.maintenance ?? null, registration: site.value.site?.registration ?? null } : null,
        siteError: site.status === 'rejected' ? site.reason.message : null,
        totp: this.access.totpEnabled(),
        webhookConfigured: alerts.webhookConfigured, webhookHost: alerts.webhookHost,
        channelsTotal: channels.length,
        channelsWithKey: channels.filter(item => item.hasApiKey).length,
        channelsEnabled: channels.filter(item => item.enabled).length,
        channelsFailed: channels.filter(item => item.status === 'failed').length,
        channelsWarning: channels.filter(item => item.status === 'warning').length,
      },
      jobs: this.store.jobs(20),
      audit,
      sessions: this.store.sessionRows(token).map(session => ({
        ...session,
        name: session.member === null ? '管理员（超级管理员）' : members.get(session.member)?.name || '已停用管理员',
        account: session.member === null ? 'admin' : members.get(session.member)?.account || '',
      })),
      backups: overview?.backups || { files: [], error: '服务器状态暂不可用。' },
    };
  }
  async writeOps(input, actor, token) {
    const { action } = input;
    if (action === 'retryJob') {
      const job = this.store.job(input.id);
      if (!job) throw new HttpError(404, '任务不存在。');
      if (!['failed', 'interrupted', 'deferred'].includes(job.status))
        throw new HttpError(409, '只有失败、中断或延期的任务可以重试。');
      if (input.confirmation !== job.id) throw new HttpError(400, '请在确认窗口确认重试。');
      const id = this.store.createJob(job.action);
      this.store.audit('platform_ops_job_retry', 'started', actor.name + ' 重试任务 ' + job.action);
      Promise.resolve().then(() => this.manager.action(job.action))
        .then(result => this.store.finishJob(id, result.status === 'deferred' ? 'deferred' : 'success', result.message, result.output))
        .catch(error => this.store.finishJob(id, 'failed', error.message, error.output));
      return { id, message: '已重新开始执行。' };
    }
    if (action === 'revokeSession') {
      if (input.confirmation !== input.id) throw new HttpError(400, '请在确认窗口确认吊销。');
      const result = this.store.revokeSession(input.id, token);
      this.store.audit('platform_ops_session_revoke', 'success', actor.name + ' 吊销管理员会话 ' + input.id);
      return result;
    }
    if (action === 'revokeOtherSessions') {
      if (input.confirmation !== 'revoke-others') throw new HttpError(400, '请在确认窗口确认吊销。');
      const result = this.store.revokeOtherSessions(token);
      this.store.audit('platform_ops_session_revoke', 'success', actor.name + ' 吊销其他全部会话，共 ' + result.removed + ' 个');
      return result;
    }
    if (action === 'verifyBackup') {
      if (typeof this.manager.verifyBackup !== 'function') throw new HttpError(503, '当前部署不支持备份校验。');
      const result = await this.manager.verifyBackup(input.name);
      this.store.audit('platform_ops_backup_verify', result.ok ? 'success' : 'failed', input.name + ' · ' + result.detail);
      return result;
    }
    if (action === 'deleteBackup') {
      if (input.confirmation !== input.name) throw new HttpError(400, '请在确认窗口确认删除。');
      if (typeof this.manager.deleteBackup !== 'function') throw new HttpError(503, '当前部署不支持删除备份。');
      const result = await this.manager.deleteBackup(input.name);
      this.store.audit('platform_ops_backup_delete', 'success', actor.name + ' 删除备份 ' + input.name);
      return result;
    }
    throw new HttpError(404, '后台操作不存在。');
  }
  async saveSettings(input) {
    const current = this.alerts(), next = {};
    if (this.saving || !input.settings || current.revision !== input.settings.revision) throw new HttpError(409, '设置已变化，请刷新后重试。');
    for (const key of ['apiAlerts', 'channelAlerts', 'orderAlerts', 'riskAlerts']) {
      if (typeof input.settings[key] !== 'boolean') throw new HttpError(400, '告警设置无效。');
      next[key] = input.settings[key];
    }
    const supplied = typeof input.settings.webhook === 'string' ? input.settings.webhook.trim() : '';
    next.webhook = input.settings.clearWebhook === true ? '' :
      supplied ? parseWebhook(supplied).href : current.webhook;
    this.saving = true;
    try {
      if (input.site) await this.workbench.request('settings', null, { ...input.site, action: 'save' });
      this.db.prepare('UPDATE console_alert_settings SET data=?,revision=revision+1 WHERE id=1').run(JSON.stringify(next));
      this.store.audit('platform_settings_save', 'success', '保存系统设置');
      return this.publicAlerts();
    } finally {
      this.saving = false;
    }
  }
  fireAlert(kind, body) {
    const state = this.alerts();
    if (!state[kind]) return;
    const at = new Date().toISOString();
    const id = this.db.prepare('INSERT INTO console_alerts(kind,body,at,state) VALUES (?,?,?,?)')
      .run(kind, body, at, state.webhook ? '待发送' : '站内').lastInsertRowid;
    this.db.exec('DELETE FROM console_alerts WHERE id<(SELECT MAX(id)-1000 FROM console_alerts)');
    const finish = result => this.db.prepare('UPDATE console_alerts SET state=? WHERE id=?').run(result, id);
    if (state.webhook) void deliverWebhook(state.webhook, body).then(() => finish('已发送'), () => finish('发送失败')).catch(() => {});
  }
  observeApiRate() {
    const now = Date.now(), hourStart = new Date(now - 3600000).toISOString();
    if (!this.alerts().apiAlerts || this.db.prepare("SELECT 1 FROM console_alerts WHERE kind='apiAlerts' AND at>=?")
      .get(new Date(now - 1800000).toISOString())) return;
    const result = this.db.prepare(`SELECT COUNT(*) AS requests,COUNT(CASE WHEN status='failed' THEN 1 END) AS failed
      FROM model_usage WHERE started_at>=? AND status IN ('success','failed')`).get(hourStart);
    if (result.requests && result.failed / result.requests > .02)
      this.fireAlert('apiAlerts', `近一小时 API 失败率 ${(result.failed / result.requests * 100).toFixed(1)}% · ${result.failed}/${result.requests} 次调用`);
  }
}
