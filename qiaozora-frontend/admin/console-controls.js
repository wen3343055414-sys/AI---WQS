import { auditNames, btn, contentTypes, dateTime, esc, flag, hideSecrets, latency, money, num, options, orderStates, pages, riskKinds,
  statusText, text, ticketTypes, today } from './console-ui.js';
import { describeAudit, presets } from './console-pages.js';
import { apiUrl } from './api-client.js';

const field = (name, label, { value = '', choices, type = 'text', required = true, min, max, step, hint, lines, list, length } = {}) => {
  const constraints = [required ? ' required' : '', min != null ? ` min="${min}"` : '', max != null ? ` max="${max}"` : '', step != null ? ` step="${step}"` : ''].join('');
  const inputOptions = constraints + (length ? ` maxlength="${length}"` : '') + (hint ? ` placeholder="${esc(hint)}"` : '');
  const controlLabel = ` aria-label="${esc(label)}"`;
  const input = choices ? `<select name="${name}"${controlLabel}${constraints}>${options(choices, value)}</select>` : lines
    ? `<textarea rows="${lines}" name="${name}"${controlLabel}${inputOptions}>${esc(value)}</textarea>`
    : `<input name="${name}" type="${type}" value="${esc(value)}"${inputOptions}${list ? ` list="${list}"` : ''}${type === 'password' ? name === 'apiKey' ? ' autocomplete="new-password" maxlength="4096"' : ' autocomplete="new-password" minlength="10" maxlength="128"' : ''}>`;
  return `<label>${esc(label)}${input}</label>`;
};
const check = (name, label, checked = false) => `<label class="check"><input type="checkbox" name="${name}" value="yes"${checked ? ' checked' : ''}>${esc(label)}</label>`;
const numeric = (name, label, value, { min = 0, max = 1_000_000, step = 1, required = true, hint } = {}) =>
  field(name, label, { value, type: 'number', min, max, step, required, hint });
const nullable = (form, key) => form[key] === '' ? null : Number(form[key]);
const value = (form, key) => form[key] === 'yes';
const details = fields => `<dl class="details">${fields.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${text(value)}</dd>`).join('')}</dl>`;
const write = (ctx, section, action, payload = {}, refresh = true) => ctx.write(section, { ...payload, action }, refresh);
const fields = (...values) => `<div class="fields">${values.join('')}</div>`;
const note = (content, tone = '') => `<p class="dialog-text ${tone}">${esc(content)}</p>`;
const planOptions = plans => plans?.map(plan => [plan.id, plan.name]) || [];
const providers = d => d.providers?.map(item => [item.id, item.name]) || [];
const orders = ['对公转账', '微信支付', '支付宝', '其他'];
const requireChoice = values => [['', '请选择'], ...values];
const CUSTOM_PROTOCOL = 'custom-json';
const suggestions = (id, entries) => `<datalist id="${id}">${options([...new Set(entries)])}</datalist>`;
const typeInput = (value, types) => field('type', '类型', { value, length: 40, list: 'model-types' }) + suggestions('model-types', types);
const confirm = (ctx, title, message, run, danger = false) => ctx.modal(title, note(message), run, { label: '确认', tone: danger ? 'danger' : 'primary' });
const detailAction = (ctx, name, section, action, id, render) => write(ctx, section, action, { id }, false).then(row => ctx.modal(name, render(row)));

function adapterFields(custom = {}) {
  return `<fieldset class="fields adapter-fields" hidden disabled><legend>自定义接口映射</legend>
    ${field('requestTemplate', '请求体模板', { lines: 4, length: 6000,
      value: JSON.stringify(custom.request ?? { model: '{{model}}', messages: '{{messages}}' }, null, 2) })}
    <small class="sub">可在 JSON 值中使用 {{model}}、{{messages}}、{{prompt}}、{{maxTokens}}。</small>
    ${field('responsePath', '响应字段', { value: custom.responsePath ?? '/choices/0/message/content', length: 260, required: false, hint: '/result/text' })}
    ${field('responseOutput', '响应格式', { value: custom.output || 'text', choices: [['text', '文本'], ['url', '媒体下载链接'], ['base64', 'Base64 媒体']] })}
    ${field('responseMime', '媒体 MIME 类型', { value: custom.mime, length: 90, required: false, hint: 'image/png' })}
    ${field('keyHeader', '密钥请求头', { value: custom.keyHeader || 'Authorization', length: 63 })}
    ${field('keyPrefix', '密钥前缀', { value: custom.keyPrefix ?? 'Bearer', length: 24, required: false })}
  </fieldset>`;
}
function connectionInput({ requestTemplate, responsePath, responseOutput, responseMime, keyHeader, keyPrefix, ...form }) {
  if (form.protocol !== CUSTOM_PROTOCOL) return form;
  let request;
  try { request = JSON.parse(requestTemplate); }
  catch { throw new Error('请求体模板需要为有效的 JSON。'); }
  return { ...form, custom: { request, responsePath: responsePath.trim(), output: responseOutput, mime: responseMime?.trim(),
    keyHeader: keyHeader.trim(), keyPrefix: keyPrefix.trim() } };
}
function bindAdapter(dialog) {
  const protocol = dialog.querySelector('[name="protocol"]');
  const adapter = dialog.querySelector('.adapter-fields');
  const output = adapter.querySelector('[name="responseOutput"]');
  const mime = adapter.querySelector('[name="responseMime"]');
  const address = dialog.querySelector('[name="baseUrl"]');
  const automatic = dialog.querySelector('[name="automatic"]');
  function update() {
    const custom = protocol.value === CUSTOM_PROTOCOL, media = output.value !== 'text';
    adapter.hidden = adapter.disabled = !custom;
    mime.closest('label').hidden = !media;
    mime.required = media;
    mime.disabled = !media;
    address.placeholder = custom ? 'https://api.example.com/inference' : 'https://api.example.com/v1';
    if (automatic) {
      automatic.disabled = custom;
      automatic.closest('label').hidden = custom;
    }
  }
  protocol.addEventListener('change', update);
  output.addEventListener('change', update);
  update();
  return update;
}

function userForm(ctx, id) {
  const item = ctx.row(id);
  const defaults = planOptions(ctx.state.data.plans?.filter(plan => plan.active || plan.id === item?.planId));
  if (!item) return ctx.modal('新增用户', fields(field('account', '账号'), field('email', '邮箱', { type: 'email' }),
    field('name', '昵称', { required: false }), field('password', '初始密码', { type: 'password' }),
    field('planId', '套餐', { choices: defaults, value: 'free' }), numeric('quota', '单日调用额度', '', { required: false, hint: '留空使用套餐额度' })),
  form => write(ctx, 'users', 'create', { ...form, quota: nullable(form, 'quota') }), { label: '新增用户' });
  return ctx.modal('调额度', fields(field('planId', '套餐', { choices: defaults, value: item.planId }),
    numeric('quota', '单日调用额度', item.quota ?? '', { required: false, hint: '留空使用套餐额度，0 为不限额' })),
  form => write(ctx, 'users', 'access', { id: Number(id), planId: form.planId, quota: nullable(form, 'quota') }));
}

function providerForm(ctx, id) {
  const data = ctx.state.data, item = id ? data.providers?.find(row => row.id === id) : null;
  const presetList = (data.presets || []).map(preset => [preset.id, preset.name || preset.id]);
  const protocolList = Object.entries(data.protocols || {});
  ctx.modal(item ? '配置渠道' : '接入新渠道', fields(field('preset', '服务商模板', { choices: requireChoice(presetList), value: item?.preset || 'custom' }),
    field('name', '渠道名称', { value: item?.name }), field('baseUrl', '接口地址', { value: item?.baseUrl, type: 'url', length: 1000 }),
    field('protocol', '接口协议', { choices: protocolList, value: item?.protocol || 'openai' }),
    field('authMode', '认证方式', { choices: [['bearer', 'API Key'], ['none', '无需认证']], value: item?.authMode || 'bearer' }),
    field('apiKey', 'API Key', { required: false, type: 'password', hint: item?.hasApiKey ? '留空保留已保存的密钥' : '' }),
    item?.hasApiKey ? check('clearKey', '清除原密钥') : '',
    numeric('timeoutSeconds', '超时（秒）', item?.timeoutSeconds ?? 30, { min: 5, max: 120 }),
    numeric('monthlyTokenLimit', '月 Token 限额', item?.monthlyTokenLimit ?? 0, { max: 1_000_000_000_000, hint: '0 为不限额' }),
    field('priority', '优先级', { choices: [[1, 'P1'], [2, 'P2'], [3, 'P3']], value: item?.priority || 1 }),
    adapterFields(item?.custom), check('enabled', '启用此渠道', item?.enabled ?? true), check('automatic', '每 30 秒自动探活', item?.automatic)),
  form => write(ctx, 'channels', 'save', {
    ...connectionInput(form),
    id, revision: item?.revision ?? 0, timeoutSeconds: Number(form.timeoutSeconds),
    monthlyTokenLimit: Number(form.monthlyTokenLimit), priority: Number(form.priority), enabled: value(form, 'enabled'), automatic: value(form, 'automatic'), clearKey: value(form, 'clearKey') }));
  const dialog = document.getElementById('dialog'), select = dialog.querySelector('[name="preset"]');
  const updateAdapter = bindAdapter(dialog);
  select?.addEventListener('change', () => {
    const preset = data.presets.find(entry => entry.id === select.value);
    if (!preset) return;
    for (const [key, val] of [['baseUrl', preset.baseUrl], ['protocol', preset.protocol], ['name', preset.name], ['authMode', preset.authMode]]) {
      if (val) dialog.querySelector(`[name="${key}"]`).value = val;
    }
    updateAdapter();
  });
}

function modelForm(ctx, id) {
  const d = ctx.state.data, types = d.types || ['文本对话'], model = d.models?.find(item => item.id === id);
  if (!model) {
    if (!ctx.state.actor.scopes.includes('channels')) {
      if (!d.providers?.length) return ctx.modal('接入新模型', note('添加模型需要已接入的上游渠道。'));
      return ctx.modal('接入新模型', fields(field('providerId', '厂商', { choices: requireChoice(providers(d)) }), field('modelId', '模型 ID', { length: 200 }),
        field('name', '显示名称', { required: false, length: 100 }), field('type', '类型', { choices: types.slice(0, 5), value: types[0] })),
      form => write(ctx, 'models', 'add', { ...form, providerRevision: d.providers.find(item => item.id === form.providerId).revision }));
    }
    const protocolList = Object.entries(d.protocols || {});
    ctx.modal('服务商API接入设置', fields(
      field('provider', '厂商', { length: 50, list: 'provider-names' }),
      suggestions('provider-names', [...(d.providers || []).map(item => item.name), ...(d.presets || []).filter(item => item.baseUrl).map(item => item.name)]),
      field('modelId', '模型 ID', { length: 200 }), field('name', '显示名称', { required: false, length: 100 }),
      field('protocol', '接口协议', { choices: protocolList, value: 'openai' }),
      field('baseUrl', '接口地址', { type: 'url', length: 1000 }),
      field('apiKey', 'API 密钥', { type: 'password', required: false, hint: '已有渠道继续使用原密钥，无需认证可留空' }),
      typeInput(types[0], types), adapterFields()), async form => {
      const { provider, modelId, name, protocol, baseUrl, apiKey, type, custom } = connectionInput(form);
      await write(ctx, 'models', 'connect', { provider: provider.trim(), modelId: modelId.trim(), name: name.trim(),
        protocol, baseUrl: baseUrl.trim(), apiKey: apiKey.trim(), type: type.trim(), custom });
      return () => ctx.toast('模型已验证并上架，可在工作台选择');
    }, { busyLabel: '正在验证接口…' });
    bindAdapter(document.getElementById('dialog'));
    return;
  }
  return ctx.modal('编辑价格 / 限流', fields(field('name', '显示名称', { value: model.name }),
    model.source === 'connected' ? typeInput(model.type, types) : field('type', '类型', { choices: types.slice(0, 5), value: model.type }),
    numeric('input', '输入价 / 1K（元）', model.input ?? '', { step: 0.000001, required: false }),
    numeric('output', '输出价 / 1K（元）', model.output ?? '', { step: 0.000001, required: false }),
    numeric('inputCost', '上游输入成本 / 1K（元）', model.input_cost ?? '', { step: 0.000001, required: false }),
    numeric('outputCost', '上游输出成本 / 1K（元）', model.output_cost ?? '', { step: 0.000001, required: false }),
    numeric('quality', '路由质量评分', model.quality ?? '', { required: false, max: 100 }),
    check('enabled', '上架模型', model.enabled), check('premium', '标记为旗舰模型', model.premium), check('maintenance', '维护中', model.maintenance)),
  form => write(ctx, 'models', 'edit', { ...form, id: model.id, revision: model.revision, input: nullable(form, 'input'),
    output: nullable(form, 'output'), inputCost: nullable(form, 'inputCost'), outputCost: nullable(form, 'outputCost'),
    quality: nullable(form, 'quality'), enabled: value(form, 'enabled'), premium: value(form, 'premium'), maintenance: value(form, 'maintenance') }));
}

function planForm(ctx, id, newTier = '专业版') {
  const item = ctx.state.data.plans?.find(plan => plan.id === id);
  ctx.modal(item ? '编辑套餐' : '新建套餐', fields(field('name', '套餐名称', { value: item?.name ?? (newTier === '专业版' ? '专业版 Pro' : newTier) }),
    field('tier', '套餐类型', { choices: ['免费版', '专业版', '团队版', '企业版'], value: item?.tier || newTier }),
    numeric('amount', '每月金额（元）', item ? item.amount / 100 : '', { step: .01 }),
    numeric('quota', '每日调用额度', item?.quota ?? 0, { hint: '0 为不限额' }),
    field('description', '套餐说明', { value: item?.description, required: false, lines: 2 }),
    check('active', '启用套餐', item?.active ?? true)),
  form => write(ctx, 'orders', 'plan', { ...form, id, amount: Math.round(Number(form.amount) * 100), quota: Number(form.quota), active: value(form, 'active') }));
}

function orderNew(ctx) {
  const plans = ctx.state.data.plans || [];
  ctx.modal('新建套餐 / 优惠码', `<div class="row">${btn('+ 新建套餐', 'plan-add')}${btn('+ 新建优惠码', 'quick-coupon')}${btn('+ 登记订单', 'order-create')}</div>
    ${plans.length ? `<div class="search-results">${plans.map(plan => btn('编辑套餐 · ' + plan.name + (plan.active ? '' : '（已停用）'), 'plan-edit', { id: plan.id })).join('')}</div>` : ''}`);
}
function orderCreate(ctx) {
  const data = ctx.state.data;
  ctx.modal('登记订单', fields(numeric('userId', '用户 ID', '', { min: 1, max: 1_000_000_000 }),
    field('planId', '套餐', { choices: requireChoice(planOptions(data.plans?.filter(item => item.active))) }),
    field('method', '支付方式', { choices: orders, value: orders[0] }),
    field('coupon', '优惠码', { required: false }),
    field('modelKey', '关联模型', { choices: [['', '按套餐统计'], ...(data.models || []).map(item => [item.id, item.name])], required: false })),
  form => write(ctx, 'orders', 'create', { ...form, userId: Number(form.userId) }), { label: '登记订单' });
}
function orderDetail(ctx, id) {
  const row = ctx.row(id);
  if (!row) return;
  const state = orderStates[row.status]?.[0];
  const shortcuts = row.status === 'pending' ? btn('登记到账', 'order-payment', { id, tone: 'primary' }) + btn('取消订单', 'order-cancel', { id, tone: 'danger' })
    : row.status === 'paid' ? btn('登记退款申请', 'order-refund', { id }) + (row.amount && !row.invoice_ref ? btn('开发票', 'order-invoice', { id }) : '')
      : row.status === 'requested' ? btn('批准退款', 'order-approve', { id }) : row.status === 'approved' ? btn('登记退款', 'order-refunded', { id }) : '';
  ctx.modal('订单详情', details([['订单号', row.id], ['用户', row.account], ['商品', row.product], ['金额', money(row.amount)],
    ['支付方式', row.method], ['状态', state], ['下单时间', dateTime(row.created)], ['支付流水', row.payment_ref], ['退款流水', row.refund_ref], ['发票号码', row.invoice_ref]]) +
    (shortcuts ? `<div class="row section-label">${shortcuts}</div>` : ''));
}
function orderTransition(ctx, id, operation) {
  const row = ctx.row(id);
  const actions = { payment: ['登记到账', '已到账支付流水号'], invoice: ['登记发票', '已开具发票号码'], refundPaid: ['登记实际退款', '已退款支付流水号'],
    approve: ['批准退款', ''], refund: ['登记退款申请', ''], cancel: ['取消订单', ''] };
  const [title, reference] = actions[operation];
  const run = form => write(ctx, 'orders', 'transition', { id, operation, reference: form.reference });
  if (reference && (row?.amount !== 0 || operation === 'invoice')) return ctx.modal(title, fields(field('reference', reference)), run);
  return confirm(ctx, title, `${title} ${id}`, run, operation === 'cancel');
}
function publication(ctx, announce) {
  ctx.modal(announce ? '发布公告' : '新建推送', fields(field('title', '标题'), field('body', '内容', { lines: 4 })),
    form => write(ctx, announce ? 'overview' : 'marketing', announce ? 'announce' : 'publish', form), { label: announce ? '发布公告' : '发送推送' });
}
function couponForm(ctx) {
  ctx.modal('新建优惠码', fields(field('code', '优惠码'), field('name', '优惠名称'),
    numeric('discount', '优惠比例（%）', '', { min: 1, max: 100 }), numeric('maxUses', '核销上限', 0, { hint: '0 为不限量' }),
    field('description', '说明', { required: false })), form => write(ctx, 'marketing', 'coupon', {
    ...form, discount: Number(form.discount), maxUses: Number(form.maxUses),
  }), { label: '新建优惠码' });
}
function campaignForm(ctx) {
  ctx.modal('新建活动', fields(field('name', '活动名称'), field('kind', '类型', { choices: ['折扣', '新人', '邀请'], value: '折扣' }),
    field('begins', '开始日期', { type: 'date', required: false }), field('ends', '结束日期', { type: 'date', required: false }),
    field('couponId', '关联优惠码', { choices: [['', '无'], ...(ctx.state.data.coupons || []).map(item => [item.id, item.code])], required: false })),
  form => write(ctx, 'marketing', 'campaign', form), { label: '新建活动' });
}
function keyForm(ctx) {
  const models = ctx.state.data.models || [];
  ctx.modal('新建密钥（代客）', fields(numeric('userId', '所属用户 ID', '', { min: 1, max: 1_000_000_000 }), field('name', '密钥名称'),
    field('modelKey', '权限范围', { choices: [['', '全部文本模型'], ...models.map(item => [item.id, item.name])], required: false }),
    numeric('dailyLimit', '单日限额（次）', 0, { hint: '0 为不限额' })), async form => {
    const created = await write(ctx, 'keys', 'issue', { ...form, userId: Number(form.userId), dailyLimit: Number(form.dailyLimit) });
    return () => ctx.secret('API 密钥已创建', '请保存完整密钥。关闭后仅可查看掩码。', created.secret);
  }, { label: '创建密钥' });
}

function ticketForm(ctx) {
  ctx.modal('新建工单', fields(numeric('userId', '用户 ID', '', { min: 1, max: 1_000_000_000 }), field('subject', '问题标题'),
    field('kind', '工单类型', { choices: ticketTypes, value: ticketTypes[0] }), field('priority', '优先级', { choices: ['高', '中', '低'], value: '中' }),
    field('body', '问题内容', { lines: 4 })), async form => {
    const result = await write(ctx, 'tickets', 'create', { ...form, userId: Number(form.userId) }, false);
    await ctx.refresh({ ticketId: result.id });
  }, { label: '创建工单' });
}

function riskForm(ctx, existing = null) {
  const kind = existing?.kind || riskKinds[0];
  ctx.modal(existing ? '编辑风控规则' : '新建风控规则', fields(field('kind', '规则类型', { choices: riskKinds, value: kind }),
    field('name', '规则名称', { value: existing?.name, required: false }),
    numeric('threshold', '阈值（大额充值规则以分为单位）', existing?.threshold ?? (existing ? '' : 5), { required: false, min: 1, max: 1_000_000_000 }),
    field('terms', '拦截关键词（每行一条）', { value: existing?.terms, required: false, lines: 3 }),
    check('active', '启用规则', existing ? existing.active : true)), form => write(ctx, 'risk', 'rule', {
    ...form, id: existing?.id, threshold: nullable(form, 'threshold'), active: value(form, 'active'),
  }));
}

function staffForm(ctx, existing = null) {
  const editable = Object.entries(pages).filter(([key]) => !['settings', 'ops'].includes(key));
  const permissions = `<fieldset class="field-set"><legend>页面权限</legend>${editable.map(([key, [, label]]) => check(key, label, existing?.scopes.includes(key))).join('')}</fieldset>`;
  const controls = existing ? [permissions, check('active', '启用管理员', existing.active)] : [
    field('account', '管理员登录账号'), field('name', '管理员名称'), permissions,
  ];
  ctx.modal(existing ? '编辑权限' : '邀请管理员', fields(...controls), async form => {
    const scopes = editable.filter(([key]) => value(form, key)).map(([key]) => key);
    if (existing) return write(ctx, 'settings', 'permissions', { id: existing.id, active: value(form, 'active'), scopes });
    const issue = await write(ctx, 'settings', 'invite', { ...form, scopes });
    return () => ctx.secret('管理员邀请', '邀请有效期 48 小时。将此链接交给受邀的管理员。', location.origin + '/#activate=' + issue.token);
  }, { label: existing ? '保存权限' : '生成邀请' });
}
async function totp(ctx) {
  if (ctx.state.data.totp) {
    ctx.modal('关闭登录二次验证', fields(field('code', '验证器验证码')), form => write(ctx, 'settings', 'totp', { enabled: false, code: form.code }));
    return;
  }
  const result = await write(ctx, 'settings', 'totpBegin', {}, false);
  ctx.modal('登录二次验证', note('在验证器中手动添加基于时间的账户，输入以下密钥，再填写六位验证码。') +
    `<code class="secret">${esc(result.secret)}</code>` + fields(field('code', '验证码')),
  form => write(ctx, 'settings', 'totp', { enabled: true, code: form.code }), { label: '启用二次验证' });
}

const operations = {
  'quick-model': ctx => ctx.navigate('models', {}, () => modelForm(ctx)),
  'quick-key': ctx => ctx.navigate('keys', {}, () => keyForm(ctx)),
  'quick-coupon': ctx => ctx.navigate('marketing', {}, () => couponForm(ctx)),
  'quick-ticket': ctx => ctx.navigate('tickets'),
  announce: ctx => publication(ctx, true),
  'user-create': ctx => userForm(ctx),
  'user-access': (ctx, id) => userForm(ctx, id),
  'user-detail': (ctx, id) => detailAction(ctx, '用户详情', 'users', 'detail', Number(id), row => {
    const verification = row.verificationDetails;
    return details([
      ['用户 ID', row.id], ['昵称', row.name], ['账号', row.account], ['邮箱', row.email], ['手机号', row.phone], ['套餐', row.tier],
      ['额度', (row.quota ?? row.planQuota) || '不限额'], ['累计调用', row.calls], ['注册时间', dateTime(row.created, 'date')], ['状态', row.blocked ? '已封禁' : '正常'],
      ...(verification ? [['企业名称', verification.organization], ['登记编号', verification.reference],
        ['企业认证', { verified: '已认证', pending: '待审核', rejected: '已驳回' }[verification.state]], ['审核意见', verification.note]] : []),
    ]) + (verification?.state === 'pending' ? `<div class="row section-label">
      ${btn('通过认证', 'verification-approve', { id })}${btn('驳回认证', 'verification-reject', { id, tone: 'danger' })}</div>` : '');
  }),
  'verification-approve': (ctx, id) => confirm(ctx, '通过企业认证', '确认申请信息已经核对。',
    () => write(ctx, 'users', 'verification', { id: Number(id), state: 'verified' })),
  'verification-reject': (ctx, id) => ctx.modal('驳回企业认证', fields(field('note', '驳回原因', { lines: 3 })),
    form => write(ctx, 'users', 'verification', { id: Number(id), state: 'rejected', note: form.note }), { label: '驳回', tone: 'danger' }),
  'user-block': (ctx, id) => {
    const user = ctx.row(id), blocked = !user.blocked;
    return confirm(ctx, blocked ? '封禁用户' : '解封用户', `${user.name}（${user.account}）`, () => write(ctx, 'users', 'block', { ids: [Number(id)], blocked }), blocked);
  },
  'user-batch': ctx => confirm(ctx, '批量封禁', `封禁已选的 ${ctx.state.selected.size} 个用户？`,
    () => write(ctx, 'users', 'block', { ids: [...ctx.state.selected].map(Number), blocked: true }), true),
  'model-add': ctx => modelForm(ctx),
  'model-edit': (ctx, id) => modelForm(ctx, id),
  'model-toggle': (ctx, id) => {
    const model = ctx.state.data.models.find(item => item.id === id);
    return write(ctx, 'models', 'edit', { ...model, inputCost: model.input_cost, outputCost: model.output_cost,
      enabled: !model.enabled, maintenance: false }).then(() => ctx.toast(model.enabled ? '模型已下架' : '模型设置已保存'));
  },
  'model-probe': async (ctx, id) => {
    const result = await write(ctx, 'models', 'probe', { id });
    ctx.modal('测试连接', note(result.message));
  },
  'models-probe': async ctx => {
    const result = await write(ctx, 'models', 'probeAll');
    ctx.toast(`已开始探活 ${result.count} 个渠道`);
  },
  'log-detail': (ctx, id) => {
    const row = ctx.row(id);
    if (!row) return;
    ctx.modal('调用详情', details([['Request ID', row.id], ['时间', dateTime(row.started)], ['用户', row.account], ['模型', row.model], ['厂商', row.provider],
      ['Tokens', num(row.tokens)], ['耗时', latency(row.latency)], ['状态', statusText(row)[0]], ['来源', row.source], ['密钥', row.apiKey], ['处理时间', dateTime(row.handled)]]));
  },
  'log-handle': (ctx, id) => confirm(ctx, '处理异常调用', `将 ${id} 标记为已处理。`, () => write(ctx, 'logs', 'handle', { id })),
  'order-new': ctx => orderNew(ctx),
  'order-create': ctx => orderCreate(ctx),
  'order-detail': (ctx, id) => orderDetail(ctx, id),
  'order-payment': (ctx, id) => orderTransition(ctx, id, 'payment'),
  'order-refund': (ctx, id) => orderTransition(ctx, id, 'refund'),
  'order-approve': (ctx, id) => orderTransition(ctx, id, 'approve'),
  'order-refunded': (ctx, id) => orderTransition(ctx, id, 'refundPaid'),
  'order-invoice': (ctx, id) => orderTransition(ctx, id, 'invoice'),
  'order-cancel': (ctx, id) => orderTransition(ctx, id, 'cancel'),
  'plan-add': ctx => planForm(ctx),
  'plan-template': (ctx, tier) => planForm(ctx, undefined, tier),
  'plan-edit': (ctx, id) => planForm(ctx, id),
  'content-create': ctx => ctx.modal('新建内容', fields(field('title', '内容标题'), field('kind', '类型', { choices: contentTypes, value: contentTypes[0] }),
    field('author', '作者', { required: false }), field('body', '内容', { lines: 5 })), form => write(ctx, 'content', 'create', form), { label: '提交审核' }),
  'content-detail': (ctx, id) => detailAction(ctx, '内容详情', 'content', 'detail', id, row =>
    details([['内容', row.title], ['类型', row.kind], ['作者', row.author], ['状态', row.state], ['浏览', row.views], ['审核意见', row.note]]) +
    `<div class="section-label">${note(row.body)}</div>`),
  'content-approve': (ctx, id) => write(ctx, 'content', 'review', { ids: [id], operation: 'approve' }),
  'content-batch': ctx => confirm(ctx, '批量通过', `通过已选的 ${ctx.state.selected.size} 条待审核内容？`,
    () => write(ctx, 'content', 'review', { ids: [...ctx.state.selected], operation: 'approve' })),
  'content-reject': (ctx, id) => ctx.modal('驳回内容', fields(field('reason', '驳回原因', { lines: 3 })),
    form => write(ctx, 'content', 'review', { ids: [id], operation: 'reject', reason: form.reason }), { label: '驳回', tone: 'danger' }),
  'content-down': (ctx, id) => write(ctx, 'content', 'review', { ids: [id], operation: 'down' }),
  'content-up': (ctx, id) => write(ctx, 'content', 'review', { ids: [id], operation: 'up' }),
  push: ctx => publication(ctx, false),
  'coupon-create': ctx => couponForm(ctx),
  'coupon-copy': (ctx, id) => ctx.copy(ctx.state.data.coupons.find(item => item.id === id).code),
  'coupon-toggle': (ctx, id) => write(ctx, 'marketing', 'couponStatus', { id, active: !ctx.state.data.coupons.find(item => item.id === id).active }),
  'campaign-create': ctx => campaignForm(ctx),
  'campaign-toggle': (ctx, id) => write(ctx, 'marketing', 'campaignStatus', { id, active: !ctx.state.data.campaigns.find(item => item.id === id).active }),
  'campaign-detail': (ctx, id) => {
    const item = ctx.state.data.campaigns.find(row => row.id === id);
    ctx.modal(item.status === '已结束' ? '活动复盘' : '活动数据', details([['活动', item.name], ['类型', item.kind], ['状态', item.status],
      ['开始日期', item.begins], ['结束日期', item.ends], ['参与人数', num(item.participants)], ['带来订单', num(item.orders)]]));
  },
  'ticket-create': ctx => ticketForm(ctx),
  'ticket-open': (ctx, id) => ctx.refresh({ ticketId: id, onlyTicket: true }),
  'ticket-resolve': (ctx, id) => write(ctx, 'tickets', 'update', { id, operation: 'resolve' }),
  'ticket-transfer': (ctx, id) => write(ctx, 'tickets', 'update', { id, operation: 'transfer' }),
  'ticket-link': (ctx, id) => ctx.modal('关联订单退款', fields(field('orderId', '订单号')),
    form => write(ctx, 'tickets', 'update', { id, operation: 'link', orderId: form.orderId })),
  'key-create': ctx => keyForm(ctx),
  'key-usage': (ctx, id) => detailAction(ctx, '密钥用量', 'keys', 'usage', id, row =>
    details([['密钥', row.mask], ['名称', row.name], ['今日调用', num(row.today)], ['累计调用', num(row.calls)],
      ['Token 用量', num(row.tokens)], ['日限额', row.dailyLimit || '不限额'], ['最后使用', dateTime(row.lastUsed)]])),
  'key-revoke': (ctx, id) => confirm(ctx, '吊销密钥', '吊销后该密钥无法发起新的 API 请求。', () => write(ctx, 'keys', 'revoke', { id }), true),
  'channel-add': ctx => providerForm(ctx),
  'channel-edit': (ctx, id) => providerForm(ctx, id),
  'channel-probe': async (ctx, id) => {
    const result = await write(ctx, 'channels', 'probe', { id });
    ctx.modal('渠道探活', note(result.message));
  },
  'channels-probe': async ctx => {
    const result = await write(ctx, 'channels', 'probeAll');
    ctx.toast(`已开始探活 ${result.count} 个渠道`);
  },
  'channel-switch': (ctx, id) => confirm(ctx, '一键切换', '停用故障渠道，将工作台默认模型切换到可用备用渠道。', async () => {
    const result = await write(ctx, 'channels', 'switch', { id });
    ctx.toast('已切换到 ' + result.model);
  }),
  'route-preset': (ctx, mode) => ctx.updateDraft({ mode, weights: [...presets[mode]] }),
  'route-reset': ctx => ctx.updateDraft({ mode: '均衡模式', weights: [...presets.均衡模式] }),
  'route-toggle': (ctx, id) => ctx.updateDraft({ [id]: !ctx.state.draft[id] }),
  'route-save': async ctx => {
    await write(ctx, 'routing', 'save', ctx.state.draft);
    ctx.toast('路由策略已保存');
  },
  'route-simulate': async ctx => {
    const result = await write(ctx, 'routing', 'simulate', { policy: ctx.state.draft, ...ctx.state.simulation }, false);
    ctx.state.simulation.rows = result.rows;
    ctx.render();
  },
  'risk-rule': ctx => riskForm(ctx),
  'risk-edit': (ctx, id) => riskForm(ctx, ctx.state.data.rules.find(item => item.id === id)),
  'risk-toggle': (ctx, id) => {
    const rule = ctx.state.data.rules.find(item => item.id === id);
    if (rule.kind === '敏感词内容拦截' && !rule.terms) return riskForm(ctx, rule);
    return write(ctx, 'risk', 'rule', { ...rule, active: !rule.active });
  },
  'risk-seen': ctx => write(ctx, 'risk', 'review', { operation: 'seen' }),
  'risk-block': (ctx, id) => confirm(ctx, '拦截 / 拉黑', '拦截并将事件对象加入黑名单？若事件对象是用户账号，将同时封禁该账号并注销其全部登录会话。',
    () => write(ctx, 'risk', 'review', { id, operation: 'block' }), true),
  'risk-allow': (ctx, id) => write(ctx, 'risk', 'review', { id, operation: 'allow' }),
  'risk-unblock': (ctx, id) => confirm(ctx, '移出黑名单', '恢复该对象的访问权限？',
    () => write(ctx, 'risk', 'blacklist', { value: id, operation: 'unblock' }), true),
  'settings-save': async ctx => {
    const dialog = document.querySelector('#main');
    const bad = [...dialog.querySelectorAll('input')].find(input => !input.checkValidity());
    if (bad) return bad.reportValidity();
    await write(ctx, 'settings', 'save', ctx.state.draft);
    ctx.toast('系统设置已保存');
  },
  'settings-toggle': (ctx, id) => {
    const draft = ctx.state.draft, block = ['registration', 'maintenance'].includes(id) ? 'site' : 'settings';
    ctx.updateDraft({ [block]: { ...draft[block], [id]: !draft[block][id] } });
  },
  'staff-invite': ctx => staffForm(ctx),
  'staff-edit': (ctx, id) => staffForm(ctx, ctx.state.data.staff.find(item => item.id === id)),
  totp,
  'audit-open': ctx => ctx.state.actor.scopes.includes('ops') ? ctx.navigate('ops') : ctx.modal('全部操作日志', ctx.state.data.audit?.map(describeAudit).join('') || note('暂无操作日志')),
  'backup-start': ctx => confirm(ctx, '立即备份', '为工作台数据库创建一致性快照。', async () => {
    const job = await ctx.api('/api/actions', { action: 'backup', confirmation: 'backup' });
    ctx.toast(job.message);
    await ctx.refresh();
  }),
  'backups-open': ctx => {
    const { backups, jobs } = ctx.state.data;
    const files = backups?.files || [];
    ctx.modal('数据备份', (jobs || []).filter(item => item.action === 'backup').slice(0, 3).map(item =>
      `<p class="dialog-text">${dateTime(item.created)} · ${text(item.message)}</p>`).join('') +
      (files.length ? files.map(item => `<div class="info-row"><span>${esc(item.name)}<small class="sub">${dateTime(item.modifiedAt)}</small></span>
      <a class="button small" href="${esc(apiUrl('/api/backups/' + encodeURIComponent(item.name)))}">下载</a></div>`).join('') : note(backups?.error || '暂无备份记录')));
  },
  'ops-job-retry': (ctx, id) => confirm(ctx, '重试后台任务', '重新执行这项失败、中断或延期的任务？', async () => {
    const result = await write(ctx, 'ops', 'retryJob', { id, confirmation: id });
    ctx.toast(result.message);
  }),
  'ops-session-revoke': (ctx, id) => confirm(ctx, '吊销管理员会话', '吊销后该管理员需要重新登录。', () =>
    write(ctx, 'ops', 'revokeSession', { id, confirmation: id }), true),
  'ops-session-revoke-others': ctx => confirm(ctx, '吊销其他全部会话', '除当前会话外，其他管理员会话将全部失效。', async () => {
    const result = await write(ctx, 'ops', 'revokeOtherSessions', { confirmation: 'revoke-others' });
    ctx.toast(`已吊销 ${result.removed} 个会话`);
  }, true),
  'ops-backup-verify': async (ctx, name) => {
    const result = await write(ctx, 'ops', 'verifyBackup', { name }, false);
    ctx.modal('备份校验', note(result.ok ? `完整性校验通过：${name}` : `完整性校验未通过：${result.detail || name}`));
    await ctx.refresh();
  },
  'ops-backup-delete': (ctx, name) => confirm(ctx, '删除备份', `删除备份 ${name}？此操作不可恢复，系统会至少保留一份备份。`, () =>
    write(ctx, 'ops', 'deleteBackup', { name, confirmation: name }), true),
  'ops-audit-page': (ctx, page) => { ctx.state.q.auditPage = Number(page); return ctx.refresh(); },
  'ops-audit-login-failures': ctx => { ctx.state.q = { auditAction: 'login', auditResult: 'failed' }; return ctx.refresh(); },
  'password-change': ctx => ctx.modal('修改管理密码', fields(
    field('currentPassword', '当前密码', { type: 'password' }),
    field('password', '新密码', { type: 'password' }),
    field('confirmation', '确认新密码', { type: 'password' }),
    field('code', '二次验证验证码（已启用时填写）', { required: false, length: 6 })),
  async form => {
    if (form.password !== form.confirmation) throw new Error('两次新密码输入不一致。');
    await ctx.api('/api/password', { currentPassword: form.currentPassword, password: form.password, code: form.code || undefined });
    return () => ctx.toast('管理密码已修改，其他会话已吊销');
  }, { label: '修改密码' }),
  'webhook-test': ctx => confirm(ctx, '发送测试消息', '向已保存的 Webhook 地址发送一条测试消息。', async () => {
    await write(ctx, 'settings', 'testWebhook', {}, false);
    ctx.toast('Webhook 已接收测试消息');
  }),
};

export async function runControl(ctx, action, id) {
  if (Object.hasOwn(operations, action)) await operations[action](ctx, id);
  else ctx.toast('此操作不可用，请刷新页面后重试。');
}
export async function handleReply(ctx, id, body) {
  await write(ctx, 'tickets', 'update', { id, operation: 'reply', body });
}
export async function handleBlacklist(ctx, term, operation) {
  ctx.state.q.lookup = term;
  if (operation === 'block') return confirm(ctx, '拉黑对象', `将 ${term} 加入黑名单？`,
    () => write(ctx, 'risk', 'blacklist', { value: term, operation }), true);
  const result = await write(ctx, 'risk', 'blacklist', { value: term, operation: 'query' }, false);
  ctx.modal('黑名单查询', details([['对象', result.account || result.value], ['类型', { ip: 'IP', user: '用户', key: 'API 密钥' }[result.kind]],
    ['状态', result.blocked ? '已拉黑' : '正常']]) + (result.blocked ? `<div class="section-label">${btn('移出黑名单', 'risk-unblock', { id: term })}</div>` : ''));
}

const safeCell = value => /^[\s\u0000]*[=+\-@\t\r]/.test(String(value ?? '')) ? "'" + value : value ?? '';
const csvBlob = data => new Blob(['\ufeff', data.map(row => row.map(value => '"' + String(safeCell(value)).replaceAll('"', '""') + '"').join(',')).join('\r\n')],
  { type: 'text/csv;charset=utf-8' });

function zip(files) {
  const utf = new TextEncoder(), chunks = [], directory = [];
  const header = (size, signature) => { const data = new DataView(new ArrayBuffer(size)); data.setUint32(0, signature, true); return data; };
  let offset = 0, records = 0;
  for (const [name, value] of Object.entries(files)) {
    const entry = utf.encode(name), data = utf.encode(value);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = header(30, 0x04034b50), central = header(46, 0x02014b50);
    local.setUint16(4, 20, true); local.setUint32(14, crc, true); local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true); local.setUint16(26, entry.length, true);
    central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true); central.setUint32(24, data.length, true); central.setUint16(28, entry.length, true);
    central.setUint32(42, offset, true);
    chunks.push(local.buffer, entry, data);
    directory.push(central.buffer, entry);
    records += 46 + entry.length;
    offset += 30 + entry.length + data.length;
  }
  const end = header(22, 0x06054b50);
  end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, records, true); end.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function workbook(data) {
  const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const namespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const xml = value => esc(String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').toWellFormed());
  const sheet = data.map(row => '<row>' + row.map(value => `<c t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`).join('') + '</row>').join('');
  return zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${namespace}" xmlns:r="${relationships}"><sheets><sheet name="用户管理" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relationships}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${namespace}"><sheetData>${sheet}</sheetData></worksheet>`,
  });
}

const exports = {
  users: [['用户 ID', '用户', '账号', '邮箱', '套餐', '日额度', '累计调用', '注册时间', '状态'],
    row => [row.id, row.name, row.account, hideSecrets(row.email), row.tier, row.quota ?? row.planQuota, row.calls, dateTime(row.created, 'date'), row.blocked ? '已封禁' : '正常']],
  logs: [['时间', 'Request ID', '用户', '模型', 'Tokens', '耗时', '状态'],
    row => [dateTime(row.started, 'time'), row.id, row.account, row.model, row.tokens, latency(row.latency), statusText(row)[0]]],
  orders: [['订单号', '用户', '商品', '金额（元）', '支付方式', '下单时间', '状态'],
    row => [row.id, row.account, row.product, row.amount / 100, row.method, dateTime(row.created), orderStates[row.status]?.[0]]],
  content: [['内容', '类型', '作者', '提交时间', '浏览', '状态'],
    row => [row.title, row.kind, row.author, dateTime(row.created), row.views, row.state]],
  tickets: [['工单号', '标题', '用户', '分类', '优先级', '状态', '创建时间'],
    row => [row.id, row.subject, row.account, row.kind, row.priority, row.state, dateTime(row.created)]],
};
export async function exportPage(ctx) {
  const { page, data, q } = ctx.state;
  if (data.error) throw new Error(data.error);
  let records;
  if (page === 'overview') {
    records = [['日期', '新增用户', 'API 调用', '成功', '失败', 'Token 消耗', '净收入（元）'],
      [data.date, data.users?.newUsers, data.stats?.requests, data.stats?.succeeded, data.stats?.failed, data.stats?.tokens, data.revenue / 100]];
  } else if (page === 'finance') {
    records = [['月份', '模型', '调用量', '用户付费收入（元）', '上游成本（元）', '毛利（元）'],
      ...(data.models || []).filter(item => !q.q || (item.name + ' ' + item.provider).toLowerCase().includes(q.q.toLowerCase()))
        .map(item => [data.month, item.name, item.requests, ...[item.income, item.cost, item.profit].map(value => value == null ? '' : (value / 100).toFixed(2))])];
  } else if (page === 'ops') {
    const report = await ctx.read('ops', { auditQ: q.auditQ || '', auditResult: q.auditResult || '',
      auditAction: q.auditAction || '', auditLimit: 1000 });
    records = [['时间', '操作', '结果', '详情'],
      ...report.audit.rows.map(row => [dateTime(row.time), auditNames[row.action] || row.action, row.result, row.detail])];
  } else if (Object.hasOwn(exports, page)) {
    const [head, project] = exports[page];
    records = [head];
    let report;
    let number = 1;
    do {
      report = await ctx.read(page, { ...q, limit: 100, page: number });
      records.push(...report.rows.map(project));
      number++;
    } while (number <= report.pages);
  } else return;
  const blob = page === 'users' ? workbook(records) : csvBlob(records);
  const download = document.createElement('a'), url = URL.createObjectURL(blob);
  download.href = url;
  download.download = `${pages[page][1]}-${data.date || data.month || today()}.${page === 'users' ? 'xlsx' : 'csv'}`;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  ctx.toast('已导出');
}
