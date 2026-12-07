import { HttpError } from './store.js';
import { CUSTOM_PROTOCOL } from './model-protocols.js';

const modes = ['均衡模式', '成本优先', '极速优先', '质量优先'];
const types = ['文本对话', '图像', '视频', '语音 / 音乐', '代码'];
const textTypes = new Set([types[0], '代码']);
const mediaTypes = new Set(['图像', '视频', '语音 / 音乐']);
function modelType(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 40 || /[\x00-\x1f\x7f]/.test(value))
    throw new HttpError(400, '模型类型需要 1–40 个字符。');
  return value.trim();
}
const dayMs = 86400000;
export const defaultPolicy = { mode: modes[0], weights: [30, 35, 35], chain: ['', '', '', ''], fallback: true, latency: true,
  tier: false, peak: false, enabled: false };
const numeric = (input, min, max) => typeof input === 'number' && Number.isFinite(input) && input >= min && input <= max;
const numberOrNull = (value, label) => {
  if (value === null || value === undefined || value === '') return null;
  if (numeric(value, 0, 1_000_000)) return value;
  throw new HttpError(400, `${label}需要为 0–1,000,000 的金额。`);
};
const iso = time => new Date(time).toISOString();
const dayBegin = () => Math.floor((Date.now() + 28800000) / dayMs) * dayMs - 28800000;

export class PlatformModels {
  constructor(store, registry) {
    this.store = store;
    this.db = store.db;
    this.registry = registry;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS platform_model_prices (
        id TEXT PRIMARY KEY REFERENCES ai_models(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, input REAL, output REAL, input_cost REAL, output_cost REAL, quality INTEGER,
        premium INTEGER NOT NULL, maintenance INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_channel_priority (
        id TEXT PRIMARY KEY REFERENCES ai_providers(id) ON DELETE CASCADE, priority INTEGER NOT NULL, automatic INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS platform_routing_settings (
        id INTEGER PRIMARY KEY CHECK(id=1), config TEXT NOT NULL, revision INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_route_log (
        id INTEGER PRIMARY KEY, at TEXT NOT NULL, requested TEXT NOT NULL, selected TEXT NOT NULL, reason TEXT NOT NULL
      );
    `);
    if (!this.db.prepare('PRAGMA table_info(platform_channel_priority)').all().some(column => column.name === 'automatic'))
      this.db.exec('ALTER TABLE platform_channel_priority ADD COLUMN automatic INTEGER NOT NULL DEFAULT 0');
    if (this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='model_usage'").get())
      this.db.exec('CREATE INDEX IF NOT EXISTS platform_model_health ON model_usage(model_key,started_at DESC)');
    this.db.prepare('INSERT OR IGNORE INTO platform_routing_settings VALUES(1,?,0)').run(JSON.stringify(defaultPolicy));
    this.probeBatch = null;
  }
  modelCatalog() {
    const data = this.registry.list?.() || { providers: [], models: [], presets: [], protocols: {} };
    const rates = new Map(this.db.prepare('SELECT * FROM platform_model_prices').all().map(item => [item.id, item]));
    const use = new Map(this.db.prepare(`SELECT model_key id,COUNT(*) AS calls,COUNT(CASE WHEN status='success' THEN 1 END) AS succeeded,
      AVG(latency_ms) AS latency FROM model_usage WHERE model_key IS NOT NULL AND started_at>=? GROUP BY model_key`)
      .all(iso(dayBegin())).map(row => [row.id, row]));
    const providers = new Map(data.providers.map(item => [item.id, item]));
    const publicModels = new Map((this.registry.publicConfig?.().catalog || []).map(item => [item.key, item]));
    const models = data.models.map(item => ({
      ...item, type: item.video ? '视频' : item.image ? '图像' : rates.get(item.id)?.kind || types[0], ...rates.get(item.id),
      provider: providers.get(item.providerId)?.name, availability: publicModels.get(item.id)?.availability, usage: use.get(item.id),
      imageInput: publicModels.get(item.id)?.imageInput,
    }));
    return { ...data, models, types: [...new Set([...types, ...models.map(item => item.type)])], probing: Boolean(this.probeBatch) };
  }
  edit(id, input) {
    const model = this.registry.model(id);
    if (!model) throw new HttpError(404, '模型不存在。');
    const kind = modelType(input.type), connected = model.source === 'connected';
    if (!connected && !types.includes(kind)) throw new HttpError(400, '请选择有效的模型类型。');
    const quality = input.quality === null || input.quality === undefined ? null : input.quality;
    if (quality !== null && (!Number.isInteger(quality) || !numeric(quality, 0, 100))) throw new HttpError(400, '质量评分需要为 0–100 的整数。');
    const prices = [input.input, input.output, input.inputCost, input.outputCost].map((value, i) => numberOrNull(value, ['输入单价', '输出单价', '输入成本', '输出成本'][i]));
    const live = connected || textTypes.has(kind);
    const protocol = this.registry.list?.().providers.find(provider => provider.id === model.providerId)?.protocol;
    const image = kind === '图像' && protocol === 'openai';
    this.registry.updateModel(id, { revision: input.revision, name: input.name, video: kind === '视频', image, enabled: live && Boolean(input.enabled) && !input.maintenance });
    this.db.prepare(`INSERT INTO platform_model_prices VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      kind=excluded.kind,input=excluded.input,output=excluded.output,input_cost=excluded.input_cost,output_cost=excluded.output_cost,
      quality=excluded.quality,premium=excluded.premium,maintenance=excluded.maintenance`).run(id, kind, ...prices, quality, Number(Boolean(input.premium)), Number(Boolean(input.maintenance)));
    return { id };
  }
  add(input) {
    if (!types.includes(input.type)) throw new HttpError(400, '请选择有效的模型类型。');
    const video = input.type === '视频', live = textTypes.has(input.type);
    const protocol = this.registry.list?.().providers.find(provider => provider.id === input.providerId)?.protocol;
    const image = input.type === '图像' && protocol === 'openai';
    const model = this.registry.addModel(input.providerId, { ...input, video, image, ...(live || video || image ? {} : { enabled: false }) });
    this.db.prepare('INSERT INTO platform_model_prices VALUES(?,?,NULL,NULL,NULL,NULL,NULL,0,0)').run(model.id, input.type);
    return model;
  }
  connect(input) {
    const kind = modelType(input.type);
    const useAsDefault = !mediaTypes.has(kind) && (input.protocol !== CUSTOM_PROTOCOL || input.custom?.output === 'text');
    return this.registry.connectModel({ ...input, useAsDefault, video: kind === '视频', image: kind === '图像' && (input.protocol || 'openai') === 'openai' }, id => this.db.prepare(`INSERT INTO platform_model_prices VALUES(?,?,NULL,NULL,NULL,NULL,NULL,0,0)
      ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,maintenance=0`).run(id, kind));
  }
  channels() {
    const data = this.registry.list?.() || { providers: [], models: [], presets: [], protocols: {} };
    const usage = new Map(this.db.prepare(`SELECT provider_id id,COUNT(*) calls,COUNT(CASE WHEN status='success' THEN 1 END) AS ok,AVG(latency_ms) latency
      FROM model_usage WHERE started_at>=? AND source<>'probe' GROUP BY provider_id`).all(iso(Date.now() - 3600000)).map(row => [row.id, row]));
    const priorities = new Map(this.db.prepare('SELECT * FROM platform_channel_priority').all().map(row => [row.id, row]));
    const providers = data.providers.map(item => {
      const live = usage.get(item.id), latency = live?.latency ?? item.lastTest?.latencyMs;
      const status = !item.enabled ? 'disabled' : item.lastTest?.ok === false ? (item.lastTest.state === 'warning' ? 'warning' : 'failed')
        : latency > 800 || live?.calls >= 5 && live.ok / live.calls < .95 ? 'warning' : item.lastTest?.ok || live?.ok ? 'success' : 'unknown';
      return { ...item, models: data.models.filter(model => model.providerId === item.id), live, latency, status,
        priority: priorities.get(item.id)?.priority || 1, automatic: Boolean(priorities.get(item.id)?.automatic) };
    });
    return { providers, presets: data.presets, protocols: data.protocols, probing: Boolean(this.probeBatch) };
  }
  async saveChannel(input) {
    if (!Number.isInteger(input.priority) || !numeric(input.priority, 1, 3)) throw new HttpError(400, '优先级需要为 1–3。');
    const provider = await this.registry.saveProvider(input.id || null, input);
    this.db.prepare(`INSERT INTO platform_channel_priority VALUES(?,?,?) ON CONFLICT(id) DO UPDATE
      SET priority=excluded.priority,automatic=excluded.automatic`).run(provider.id, input.priority, Number(input.automatic === true));
    return provider;
  }
  async probe(id, modelId, background = false) {
    const provider = this.registry.provider(id);
    if (!provider) throw new HttpError(404, '渠道不存在。');
    const config = JSON.parse(provider.config);
    const target = config.protocol === CUSTOM_PROTOCOL && this.db.prepare('SELECT id FROM ai_models WHERE provider_id=? AND enabled=1 ORDER BY created_at,id LIMIT 1').get(id);
    const result = target ? await this.registry.testModel(target.id) : await this.registry.testProvider(id, provider.revision, { background });
    if (!result.ok && result.state === 'failed' && (!provider.last_test || JSON.parse(provider.last_test).state !== 'failed'))
      this.onChannelFailure?.(config.name);
    return modelId && result.ok ? { ...result, ok: result.models.includes(modelId), message: result.models.includes(modelId)
      ? `接口目录已验证 ${modelId} · ${result.latencyMs}ms` : `目录没有返回 ${modelId}，可核对该账号上的模型权限。` } : result;
  }
  testModel(id) {
    const model = this.modelCatalog().models.find(item => item.id === id);
    if (!model) throw new HttpError(404, '模型不存在。');
    return model.source === 'connected' || textTypes.has(model.type) ? this.registry.testModel(id) : this.probe(model.providerId, model.modelId);
  }
  startProbe(automatic = false) {
    if (this.probeBatch) {
      if (automatic) return;
      throw new HttpError(409, '批量探活正在进行。');
    }
    const targets = this.channels().providers.filter(item => item.enabled && (item.authMode === 'none' || item.hasApiKey) &&
      (!automatic || item.automatic && item.protocol !== CUSTOM_PROTOCOL));
    if (!targets.length) {
      if (automatic) return;
      throw new HttpError(409, '请先接入可检测的渠道。');
    }
    this.probeBatch = (async () => {
      for (const item of targets) {
        try { await this.probe(item.id, undefined, automatic); }
        catch (error) { this.store.audit('platform_probe', 'failed', `${item.name} · ${error.message}`); }
      }
    })().finally(() => { this.probeBatch = null; });
    return { count: targets.length };
  }
  getPolicy() {
    const row = this.db.prepare('SELECT config,revision FROM platform_routing_settings WHERE id=1').get();
    return { ...defaultPolicy, ...JSON.parse(row.config), revision: row.revision };
  }
  savePolicy(input) {
    if (!modes.includes(input.mode) || !Array.isArray(input.weights) || input.weights.length !== 3 ||
        input.weights.some(value => !numeric(value, 0, 100)) || input.weights.every(value => !value) ||
        !Array.isArray(input.chain) || input.chain.length !== 4 ||
        input.chain.some(value => typeof value !== 'string' || value && !this.registry.model(value)) ||
        new Set(input.chain.filter(Boolean)).size !== input.chain.filter(Boolean).length ||
        ['fallback', 'latency', 'tier', 'peak', 'enabled'].some(key => typeof input[key] !== 'boolean'))
      throw new HttpError(400, '请检查权重、路由选项和故障切换链。');
    const data = { mode: input.mode, weights: input.weights, chain: input.chain, fallback: input.fallback, latency: input.latency,
      tier: input.tier, peak: input.peak, enabled: input.enabled };
    if (!Number.isInteger(input.revision) || !this.db.prepare('UPDATE platform_routing_settings SET config=?,revision=revision+1 WHERE id=1 AND revision=?')
      .run(JSON.stringify(data), input.revision).changes) throw new HttpError(409, '路由策略已在其他页面更新，请刷新后重试。');
    this.store.audit('platform_routing', 'success', '保存智能路由策略');
    return this.getPolicy();
  }
  health(id) {
    const rows = this.db.prepare(`SELECT status,latency_ms AS latency FROM model_usage
      WHERE model_key=? AND started_at>=? AND status IN ('success','failed') ORDER BY started_at DESC LIMIT 20`)
      .all(id, iso(Date.now() - 3600000));
    const recent = rows.slice(0, 3);
    const times = rows.flatMap(item => item.status === 'success' && item.latency !== null ? [item.latency] : []).sort((a, b) => a - b);
    return { consecutiveFailures: recent.length === 3 && recent.every(item => item.status === 'failed'),
      latency: times.length ? times[Math.ceil(.95 * times.length) - 1] : null,
      success: rows.length ? rows.filter(item => item.status === 'success').length / rows.length : null };
  }
  rank(policy, { type = types[0], tier = '专业版', peak = false, images = false } = {}) {
    const sum = policy.weights.reduce((a, b) => a + b, 0);
    if (!sum) return [];
    const { models } = this.modelCatalog();
    const candidates = models.filter(model => model.availability === 'available' && model.type === type && (!images || model.imageInput) &&
      (!policy.tier || tier !== '免费版' || !model.premium) && (!policy.peak || !peak || !model.premium));
    const maxCost = Math.max(0.00001, ...candidates.map(model => (model.input ?? 0) + (model.output ?? 0)));
    return candidates.map(model => {
      const health = this.health(model.id), priced = model.input != null && model.output != null;
      const cost = priced ? 1 - (model.input + model.output) / maxCost : .5;
      const speed = health.latency === null ? .5 : 1 / (1 + health.latency / 1000);
      const quality = model.quality == null ? health.success ?? .5 : model.quality / 100;
      const base = (policy.weights[0] * cost + policy.weights[1] * speed + policy.weights[2] * quality) / sum;
      const unhealthy = policy.fallback && health.consecutiveFailures;
      const score = base * (policy.latency && health.latency > 3000 ? .6 : 1);
      return { id: model.id, name: model.name, score: Math.round(score * 1000) / 10, unhealthy };
    }).filter(item => !item.unhealthy).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }
  choose({ tier, peak, images }) {
    const policy = this.getPolicy();
    if (!policy.enabled || !this.registry.publicConfig) return;
    const original = policy.chain[0] || this.registry.publicConfig().defaultModelKey;
    const rated = this.rank(policy, { tier, peak, images });
    const failed = original && this.health(original).consecutiveFailures && policy.fallback;
    const alternative = failed && policy.chain.slice(1).find(key => rated.some(item => item.id === key));
    const selected = alternative || rated[0]?.id;
    if (!selected) throw new HttpError(503, '智能路由暂无可用模型，请调整策略或渠道。');
    const reason = failed && selected !== original ? '渠道故障' : selected !== original && original &&
      policy.latency && this.health(original).latency > 3000 ? '延迟熔断' : '策略选择';
    return { original, selected, reason };
  }
  record(decision) {
    if (!decision) return;
    this.db.prepare('INSERT INTO platform_route_log(at,requested,selected,reason) VALUES(?,?,?,?)').run(iso(Date.now()), decision.original || '', decision.selected, decision.reason);
    this.db.exec('DELETE FROM platform_route_log WHERE id<(SELECT MAX(id)-20000 FROM platform_route_log)');
  }
  routing() {
    const models = this.modelCatalog().models, names = new Map(models.map(item => [item.id, item.name]));
    const stats = this.db.prepare(`SELECT COUNT(*) AS decisions,COUNT(CASE WHEN reason='渠道故障' OR reason='延迟熔断' THEN 1 END) AS switches
      FROM platform_route_log WHERE at>=?`).get(iso(dayBegin()));
    const rows = this.db.prepare("SELECT * FROM platform_route_log WHERE reason<>'策略选择' ORDER BY id DESC LIMIT 8").all()
      .map(entry => ({ ...entry, requested: names.get(entry.requested) || entry.requested, selected: names.get(entry.selected) || entry.selected }));
    return { policy: this.getPolicy(), options: models.filter(item => item.type === types[0]), stats, rows };
  }
  async switchChannel(id) {
    const channel = this.channels().providers.find(item => item.id === id);
    if (!channel) throw new HttpError(404, '渠道不存在。');
    const current = this.getPolicy();
    const alternatives = this.modelCatalog().models.filter(item => item.providerId !== id && item.availability === 'available' &&
      item.type === types[0] && !this.health(item.id).consecutiveFailures)
      .sort((a, b) => (this.db.prepare('SELECT priority FROM platform_channel_priority WHERE id=?').get(a.providerId)?.priority || 1) -
        (this.db.prepare('SELECT priority FROM platform_channel_priority WHERE id=?').get(b.providerId)?.priority || 1));
    if (!alternatives.length) throw new HttpError(409, '没有已启用的备用文本模型，请先接入备用渠道。');
    const choice = alternatives.find(item => current.chain.includes(item.id)) || alternatives[0];
    const catalog = this.registry.list();
    this.registry.setDefault(choice.id, catalog.revision);
    await this.registry.saveProvider(channel.id, { ...channel, enabled: false });
    return { model: choice.name };
  }
  finance(report) {
    const prices = new Map(this.db.prepare('SELECT id,input_cost AS input,output_cost AS output FROM platform_model_prices').all().map(item => [item.id, item]));
    const meter = item => {
      const price = prices.get(item.id);
      return price?.input != null && price.output != null && item.inputTokens != null && item.outputTokens != null ?
        (item.inputTokens * price.input + item.outputTokens * price.output) / 10 : null;
    };
    const costs = {};
    for (const item of report.trendTokens) {
      const cents = meter(item);
      if (cents !== null) costs[item.bucket] = (costs[item.bucket] || 0) + cents;
    }
    const models = report.models.map(item => {
      const income = report.byModel[item.id] ?? null, cost = meter(item);
      return { ...item, income, cost, profit: income !== null && cost !== null ? income - cost : null };
    });
    const configured = models.filter(item => item.cost !== null);
    return { ...report, models, costs, cost: configured.length ? configured.reduce((sum, item) => sum + item.cost, 0) : null,
      partialCost: configured.length !== models.length };
  }
}
