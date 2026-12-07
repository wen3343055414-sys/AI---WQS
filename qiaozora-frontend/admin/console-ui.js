export const pages = {
  overview: ['▦', '数据概览'], users: ['◉', '用户管理'], models: ['⊙', '模型管理'], logs: ['≡', 'API 调用日志'],
  orders: ['▭', '订单与套餐'], content: ['✦', '内容管理'], marketing: ['🎁', '营销中心'], tickets: ['✉', '工单客服'],
  keys: ['🔑', 'API 密钥管理'], channels: ['⇄', '上游渠道监控'], routing: ['↝', '智能路由'], risk: ['♧', '风控中心'], ops: ['⛨', '运维与安全'],
  finance: ['¥', '财务统计'], settings: ['⚙︎', '系统设置'],
};
export const groups = [
  ['总览', ['overview']],
  ['运营管理', ['users', 'models', 'logs', 'orders', 'content', 'marketing', 'tickets']],
  ['开发者与运维', ['keys', 'channels', 'routing', 'risk', 'ops']],
  ['财务与系统', ['finance', 'settings']],
];
export function navItem(key, active, count) {
  const [icon, name] = pages[key];
  return `<a class="nav-item" href="#${key}" data-go="${key}"${active === key ? ' aria-current="page"' : ''}>
    <span class="nav-icon" aria-hidden="true">${icon}</span><span>${name}</span>${count > 0 ? `<span class="nav-count${['logs', 'content', 'tickets', 'risk'].includes(key) ? ' red-count' : ''}">${num(count)}${key === 'marketing' ? ' 活动' : ''}</span>` : ''}</a>`;
}
export const money = cents => cents == null || !Number.isFinite(cents) ? '—' : new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency: 'CNY', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 0, maximumFractionDigits: 2,
}).format(cents / 100);
export const num = value => value == null ? '—' : new Intl.NumberFormat('zh-CN').format(value);
export const compact = value => value == null ? '—' : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
export const percent = value => value == null || !Number.isFinite(value) ? '—' : `${(value * 100).toFixed(1)}%`;
export const latency = value => value == null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${Math.round(value)}ms`;
export const shanghai = time => new Date((time ?? Date.now()) + 28800000).toISOString();
export const today = () => shanghai().slice(0, 10);
export function dateTime(value, mode = 'time') {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(+date)) return '—';
  const iso = shanghai(+date);
  if (mode === 'date') return iso.slice(0, 10);
  if (mode === 'clock') return iso.slice(11, 19);
  const day = iso.slice(0, 10), clock = iso.slice(11, 16);
  return day === today() ? `今天 ${clock}` : day === shanghai(Date.now() - 86400000).slice(0, 10) ? `昨天 ${clock}` : `${day} ${clock}`;
}
export function relative(value) {
  if (!value || !Number.isFinite(+new Date(value))) return '—';
  const minutes = Math.max(0, Math.floor((Date.now() - +new Date(value)) / 60000));
  return minutes === 0 ? '刚刚' : minutes < 60 ? `${minutes} 分钟前` : minutes < 1440 ? `${Math.floor(minutes / 60)} 小时前` : `${Math.floor(minutes / 1440)} 天前`;
}
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const attr = (name, value) => value === undefined || value === null ? '' : ` ${name}="${esc(value)}"`;
export const text = (value, fallback = '—') => esc(value == null || value === '' ? fallback : value);
export const sub = message => message ? `<p class="sub">${esc(message)}</p>` : '';
export const flag = (label, tone = '') => `<span class="tag ${tone}">${esc(label)}</span>`;
export const slug = id => ` data-id="${esc(id)}"`;
export const hideSecrets = email => {
  if (!email || !email.includes('@')) return '';
  const at = email.lastIndexOf('@');
  return email.slice(0, Math.min(3, at)) + '***' + email.slice(at);
};
export function btn(label, action, { id, tone = '', small = false, disabled = false, value, title } = {}) {
  return `<button class="button ${tone}${small ? ' small' : ''}" type="button" data-act="${esc(action)}"${attr('data-id', id)}${attr('data-value', value)}${attr('title', title)}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
}
export function go(label, page, { small = false, tone = '', filter, value } = {}) {
  return `<a class="button ${tone}${small ? ' small' : ''}" href="#${page}" data-go="${page}"${attr('data-filter-key', filter)}${attr('data-value', value)}>${esc(label)}</a>`;
}
export function toggle(label, action, checked, id, disabled = false) {
  return `<button class="switch" type="button" role="switch" aria-label="${esc(label)}" aria-checked="${Boolean(checked)}" data-act="${esc(action)}"${attr('data-id', id)}${disabled ? ' disabled' : ''}></button>`;
}
export function header(page, info, buttons = '') {
  return `<div class="page-head"><div><h1>${esc(pages[page][1])}</h1>${sub(info)}</div><div class="row">${buttons}</div></div>`;
}
export function card(title, content, { description = '', actions = '', extra = '' } = {}) {
  return `<section class="card ${extra}"><div class="section-head row spread"><div><h2>${title}</h2>${sub(description)}</div>${actions}</div>${content}</section>`;
}
export function metric(label, value, { detail = '', tone = '', hintTone = '', icon = '' } = {}) {
  return `<article class="card metric${detail ? ' with-detail' : ''}">${icon ? `<span class="metric-icon" aria-hidden="true">${icon}</span>` : ''}<div class="muted">${esc(label)}</div>
    <div class="metric-value ${tone}">${text(value)}</div>${detail ? `<div class="metric-detail ${hintTone || 'muted'}">${esc(detail)}</div>` : ''}</article>`;
}
export const metrics = (items, cls = '') => `<section class="metric-grid ${cls}">${items.map(([name, value, props]) => metric(name, value, props)).join('')}</section>`;
export const rows = elements => `<div class="list-body">${elements.join('')}</div>`;
export const blank = (value = '暂无记录') => `<p class="blank">${esc(value)}</p>`;
export const notice = (message, buttons = '') => `<div class="notice" role="status"><span>${esc(message)}</span>${buttons}</div>`;
export function infoRow(left, right = '', cls = '') { return `<div class="info-row ${cls}"><div>${left}</div>${right}</div>`; }
export function inputFilter(key, label, q, type = 'search') {
  return `<input data-filter="${key}" type="${type}" aria-label="${esc(label)}" placeholder="${esc(label)}" value="${esc(q[key] || '')}">`;
}
export function options(values, active) {
  return values.map(item => {
    const [value, label] = Array.isArray(item) ? item : [item, item];
    return `<option value="${esc(value)}"${String(value) === String(active ?? '') ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('');
}
export function selectFilter(key, label, values, q) {
  return `<select data-filter="${key}" aria-label="${esc(label)}">${options(values, q[key])}</select>`;
}
export function tabs(values, active, key = 'type') {
  return `<div class="tabs">${values.map(([id, label]) => `<button type="button" class="button tab" data-act="tab" data-id="${esc(key)}" data-value="${esc(id)}" aria-pressed="${id === (active || '')}">${esc(label)}</button>`).join('')}</div>`;
}
export function toolbar(elements, right = '', reset = true) {
  return `<div class="filters">${elements.join('')}${reset ? btn('↺ 重置', 'reset') : ''}${right ? `<div class="tools-right row">${right}</div>` : ''}</div>`;
}
export function actions(...items) { return `<div class="row table-actions">${items.join('')}</div>`; }
export function check(id, selected) {
  return `<input type="checkbox" aria-label="${id === 'all' ? '全选本页' : '选择本行'}" data-check="${esc(id)}"${selected ? ' checked' : ''}>`;
}
export function table(headers, data, { filters = '', footer = '', cls = '', label = '数据表', empty = '暂无记录' } = {}) {
  return `<section class="table-card">${filters}<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="${cls}"><thead><tr>
    ${headers.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${data.length
      ? data.map(cells => `<tr>${cells.map(cell => `<td>${cell ?? '—'}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${headers.length}" class="empty">${esc(empty)}</td></tr>`}</tbody></table></div>${footer}</section>`;
}
export function pager(data, summary, size = false) {
  const current = data.page || 1, pages = data.pages || 1;
  const indexes = [...new Set(pages <= 5 ? Array.from({ length: pages }, (_, i) => i + 1) : [1, Math.max(2, current - 1), current, Math.min(pages, current + 1), pages])].sort((a, b) => a - b);
  const controls = [];
  indexes.forEach((index, position) => {
    if (position && index - indexes[position - 1] > 1) controls.push('<span class="button" aria-hidden="true">…</span>');
    controls.push(`<button type="button" class="button current-page${current === index ? ' primary' : ''}" aria-label="第 ${index} 页"${current === index ? ' aria-current="page"' : ''} data-act="page" data-id="${index}">${index}</button>`);
  });
  return `<div class="footer-row row spread"><span class="sub">${esc(summary)}</span><div class="row">${btn('上一页', 'page', { id: current - 1, disabled: current <= 1 })}${controls.join('')}
    ${btn('下一页', 'page', { id: current + 1, disabled: current >= pages })}${size
      ? selectFilter('limit', '每页条数', [10, 20, 50, 100].map(n => [n, `每页 ${n} 条`]), { limit: data.limit || 10 }) : ''}</div></div>`;
}
export function bars(labels, values, paired = null, legend = '') {
  const max = Math.max(...values.map(value => Math.abs(value ?? 0)), ...(paired || []).map(value => Math.abs(value ?? 0)), 1);
  return `<div class="bars" data-columns="${labels.length}">${labels.map((label, i) => {
    const bar = (value, alt) => `<span class="bar${alt ? ' cost' : ''}" data-height="${Math.abs(value ?? 0) / max * 100}" title="${esc(legend === 'money' ? money(value) : num(value))}"></span>`;
    return `<div class="bar-item"><div class="bar-pair">${bar(values[i], false)}${paired ? bar(paired[i], true) : ''}</div><small>${esc(label)}</small></div>`;
  }).join('')}</div>`;
}
export function statusText(row) {
  if (row.status === 'success') return ['200 成功', 'green'];
  if (row.status === 'failed') return [row.httpStatus === 504 ? '504 超时' : row.httpStatus ? `${row.httpStatus} 失败` : '失败', row.httpStatus === 504 ? 'amber' : 'red'];
  if (row.status === 'running') return ['进行中', 'blue'];
  return ['已中断', ''];
}
export const orderStates = { paid: ['已支付', 'green'], pending: ['待支付', 'amber'], requested: ['退款中', 'amber'],
  approved: ['退款待打款', 'amber'], refunded: ['已退款', ''], cancelled: ['已取消', ''] };
export const tiers = ['免费版', '专业版', '团队版', '企业版'];
export const tierColors = ['', 'teal', 'amber', 'blue'];
export const contentTypes = ['智能体', '工作流', '作品', '提示词'];
export const ticketTypes = ['技术类', '退款类', '财务类', '使用类'];
export const riskKinds = ['注册限速', '免费版单日调用', '敏感词内容拦截', 'API 失败复核', '大额充值复核', '密钥短时多 IP 调用'];
export const logStates = [['', '全部状态'], ['success', '成功'], ['failed', '失败 / 超时'], ['running', '进行中'], ['interrupted', '已中断']];
export const auditNames = { setup: '初始化管理后台', login: '管理员登录', download: '下载备份',
  api_settings_save: '保存模型连接', api_connection_test: '接口探活', api_model_add: '接入模型',
  api_model_update: '更新模型', api_default_model: '更新默认模型', backup: '数据备份',
  platform_settings_save: '保存系统设置', platform_routing: '保存智能路由策略', platform_totp: '登录二次验证',
  platform_staff_invite: '邀请管理员', platform_staff_permissions: '更新管理员权限',
  platform_content_review: '内容审核', platform_overview_announce: '发布公告', platform_orders_transition: '更新订单状态',
  platform_tickets_update: '处理工单', platform_keys_issue: '新建密钥', platform_keys_revoke: '吊销密钥',
  platform_users_block: '调整用户状态', platform_users_create: '新增用户', platform_users_access: '调整额度',
  platform_marketing_publish: '新建推送', platform_marketing_coupon: '新建优惠码', platform_risk_rule: '更新风控规则',
  platform_risk_review: '复核风控事件', platform_risk_blacklist: '更新黑名单', platform_webhook_test: '发送测试消息',
  platform_password_change: '修改管理密码', platform_ops_job_retry: '重试后台任务',
  platform_ops_session_revoke: '吊销管理员会话', platform_ops_backup_verify: '校验备份完整性',
  platform_ops_backup_delete: '删除备份', platform_staff_accept: '管理员接受邀请',
};
