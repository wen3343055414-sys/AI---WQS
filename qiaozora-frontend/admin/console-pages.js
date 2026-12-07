import { apiUrl } from './api-client.js';
import { actions, auditNames, bars, blank, btn, card, check, compact, contentTypes, dateTime, esc, flag, go, header, hideSecrets,
  infoRow, inputFilter, latency, logStates, metrics, money, notice, num, options, orderStates, pager, percent, relative, rows,
  selectFilter, statusText, sub, table, tabs, text, tierColors, tiers, today, toggle, toolbar } from './console-ui.js';

const exportButton = (label = '导出') => btn('⇩ ' + label, 'export');
const small = (label, action, id, tone = '') => btn(label, action, { id, tone, small: true });
const title = value => `<strong>${text(value)}</strong>`;
const code = value => `<code>${text(value)}</code>`;
const list = (values, render, empty = '暂无记录') => values?.length ? rows(values.map(render)) : blank(empty);
const since = value => value != null ? '最近使用 ' + relative(value) : '';
const sameDraft = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const draftBadge = dirty => `<span class="tag ${dirty ? 'amber' : 'green'}" data-draft-state>${dirty ? '有未保存修改' : '已保存'}</span>`;
function selectedHeader(data, selected) {
  return check('all', Boolean(data.rows?.length && data.rows.every(row => selected.has(String(row.id)))));
}
function change(value, prior) {
  if (value == null || prior == null || prior === 0) return {};
  const ratio = (value - prior) / prior;
  return { detail: `${ratio >= 0 ? '↑' : '↓'} ${percent(Math.abs(ratio))} 较昨日`, hintTone: ratio >= 0 ? 'positive' : 'negative' };
}
function auditRow(item) {
  return infoRow(`<span>${esc(auditNames[item.action] || item.detail || item.action)}</span><small class="sub">${dateTime(item.time)}${item.detail && auditNames[item.action] ? ' · ' + esc(item.detail) : ''}</small>`);
}

function overview({ data: d, q, paused }) {
  const stats = d.stats || {}, prior = d.previous || {}, pending = d.pending || {}, bad = (d.channels || []).filter(item => item.status === 'failed' || item.status === 'warning');
  const quick = [['+', '接入模型', 'quick-model'], ['📢', '发布公告', 'announce'], ['🔑', '新建密钥', 'quick-key'],
    ['🎁', '发优惠码', 'quick-coupon'], ['✉', '处理工单', 'quick-ticket'], ['⇩', '导出所选日汇总', 'export']];
  const top = (d.byModel || []).slice(0, 5);
  const shares = top.map(({ requests, name }) => [name, requests / stats.requests]);
  if (d.byModel?.length > top.length) shares.push([`其他 ${d.byModel.length - top.length} 个模型`, d.byModel.slice(5).reduce((sum, item) => sum + item.requests, 0) / stats.requests]);
  const successful = stats.requests ? stats.succeeded / stats.requests : null;
  const hours = Array.from({ length: 12 }, (_, i) => i);
  const format = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
  const displayedDate = d.date || q.date || today();
  const formattedDate = format.format(new Date(displayedDate + 'T00:00:00+08:00'));
  return header('overview', formattedDate, inputFilter('date', '日期', { date: displayedDate }, 'date') + exportButton('导出所选日汇总') +
      btn('+ 发布公告', 'announce', { tone: 'primary' })) +
    (bad.length ? `<div class="alert-line row spread"><span>⚠️ <strong>渠道异常：</strong>${esc(bad.map(item => item.name + (item.status === 'failed' ? ' 探活失败' : ' 延迟 / 波动')).join('，'))}</span>
      <div class="row">${go('查看渠道监控', 'channels', { small: true })}${go('风控中心', 'risk', { small: true })}</div></div>` : '') +
    `<div class="quick-grid">${quick.map(([icon, label, action]) => `<button class="button quick" data-act="${action}" type="button"><span aria-hidden="true">${icon}</span><span>${label}</span></button>`).join('')}</div>` +
    metrics([
      ['今日新增用户', num(d.users?.newUsers), { icon: '👥', ...change(d.users?.newUsers, prior.users) }],
      ['今日 API 调用', num(stats.requests), { icon: '⚡', ...change(stats.requests, prior.usage?.requests) }],
      ['Token 消耗（今日）', compact(stats.tokens), { icon: '◈', ...change(stats.tokens, prior.usage?.tokens) }],
      ['今日收入', money(d.revenue), { icon: '¥', ...change(d.revenue, prior.revenue) }],
    ], 'overview-metrics') +
    `<div class="grid-split stretch overview-grid section-gap">${card('调用量趋势',
      bars(hours.map(i => `${i * 2}时`), hours.map(i => d.hours?.find(item => item.bucket === i)?.requests || 0)) +
      `<div class="row sub">● 成功调用 ${num(stats.succeeded)}　平均延迟 ${latency(stats.averageMs)}　 P95 ${latency(stats.p95)}</div>`,
      { description: '按小时统计 · 全部模型', actions: flag('成功率 ' + percent(successful), 'green') })}
      ${card('待处理事项', rows([
        ['⚠️', '异常调用日志', pending.errors, '条', '去处理', 'logs', 'status', 'failed'],
        ['📝', '内容待审核', pending.posts, '条', '去审核', 'content', 'status', '待审核'],
        ['💳', '待处理退款', pending.refunds, '笔', '去处理', 'orders', 'status', 'requested'],
        ['▤', '待开票订单', pending.invoices, '笔', '查看', 'orders', 'status', 'paid'],
        ['🔑', '企业认证审核', pending.verification, '家', '查看', 'users', 'status', 'verification'],
      ].map(([icon, label, count, unit, button, page, filter, value]) =>
        infoRow(`${icon} ${esc(label)} <strong>${num(count)} ${unit}</strong>`, go(button, page, { small: true, filter, value })))), { extra: 'to-review' })}</div>
    <div class="grid-three overview-summary section-gap">
      ${card('模型调用占比', shares.length ? shares.map(([name, share], index) =>
        `<div class="share"><div class="row spread"><span>${esc(name)}</span><strong>${percent(share)}</strong></div>
        <progress class="progress" aria-label="${esc(name)}" max="1" data-color="${Math.min(index, 4)}" value="${share}"></progress></div>`).join('') : blank('暂无模型调用'), { description: '今日 Top 5' })}
      ${card('热门模型排行', list(top, (item, i) => infoRow(`<span class="positive"><strong>${i + 1}</strong></span>　${text(item.name)}<small class="sub">${num(item.requests)} 次</small>`, flag(percent(item.succeeded / item.requests), 'green'))), { description: '按调用量' })}
      ${card('最新动态', list(d.audit, auditRow))}
    </div>
    <div class="grid-split stretch overview-grid">
      ${card('<span class="live-dot" aria-hidden="true"></span>最新调用（定时刷新）', list(d.feed, item => infoRow(`<small class="sub mono">${dateTime(item.started, 'clock')}</small> ${text(item.account)} 调用 ${title(item.model)}`, flag(...statusText(item))), '暂无调用记录'),
        { extra: 'pace', actions: small(paused ? '继续' : '暂停', 'pause-feed') })}
      ${card('用户增长与留存', rows([
        ['新增用户（7天）', num(d.growth)], ['次日留存', percent(d.retention1)], ['7 日留存', percent(d.retention7)],
        ['付费转化率', percent(d.users?.users ? d.paid / d.users.users : null)], ['今日付费开通', d.upgraded == null ? '—' : `${num(d.upgraded)} 人`],
      ].map(([label, value]) => infoRow(esc(label), title(value)))), { description: '近 7 天' })}
    </div>`;
}

function users({ data: d, q, selected }) {
  const info = d.users == null ? '' : `共 ${num(d.users)} 名注册用户 · 企业用户 ${num(d.businesses)} 家 · 今日新增 ${num(d.newUsers)}`;
  const data = (d.rows || []).map(user => {
    const status = user.blocked ? flag('已封禁', 'red') : user.verified ? flag('企业认证', 'blue') :
      user.verification === 'pending' ? flag('待认证', 'amber') : flag('正常', 'green');
    return [check(user.id, selected.has(String(user.id))),
      `<div class="user-cell"><span class="user-mark" data-color="${user.id % 7}">${esc(Array.from(user.name)[0]?.toUpperCase() || '—')}</span>
      <div>${title(user.name)}<small class="sub">${text(hideSecrets(user.email) || user.account)}</small></div></div>`,
      flag(user.tier, tierColors[tiers.indexOf(user.tier)]),
      (user.quota ?? user.planQuota) ? `${num(user.quota ?? user.planQuota)} 次 / 日` : '不限额',
      num(user.calls), dateTime(user.created, 'date'), status,
      actions(small('查看', 'user-detail', user.id), small('调额度', 'user-access', user.id), small(user.blocked ? '解封' : '封禁', 'user-block', user.id, 'danger'))];
  });
  return header('users', info, exportButton('导出 Excel') + btn('+ 新增用户', 'user-create', { tone: 'primary' })) +
    table([selectedHeader(d, selected), '用户', '套餐', '日额度', '累计调用', '注册时间', '状态', '操作'], data, {
      cls: 'table-users', label: '用户列表', filters: toolbar([
        inputFilter('q', '搜索昵称 / 手机号 / 邮箱', q),
        selectFilter('status', '用户状态', [['', '全部状态'], ['0', '正常'], ['1', '已封禁'], ['verification', '企业认证待审核']], q),
        selectFilter('tier', '套餐', [['', '全部套餐'], ...tiers], q),
      ], `<small class="sub">已选 ${selected.size} 项</small>` + btn('批量封禁', 'user-batch', { tone: 'danger', disabled: !selected.size })),
      footer: pager(d, `共 ${num(d.total ?? 0)} 条`, true),
    });
}

function modelState(model) {
  return model.maintenance ? ['维护中', 'amber'] : model.availability === 'catalog-only' ? ['目录', 'blue'] : model.availability === 'needs-setup'
    ? ['待配置', 'amber'] : model.enabled && model.availability === 'available' ? ['已上架', 'green'] : ['已下架', 'red'];
}
function modelPrice(value) { return value == null ? '—' : '¥' + value.toFixed(3).replace(/(\.\d+)0{3,}$/, '$1'); }
export function filteredModels(d, q) {
  return (d.models || []).filter(item => (!q.type || item.type === q.type) &&
    (!q.status || modelState(item)[0] === q.status) && (!q.q || `${item.name} ${item.provider || ''} ${item.modelId}`.toLowerCase().includes(q.q.toLowerCase())));
}
function models({ data: d, q }) {
  const all = d.models || [], shown = filteredModels(d, q);
  const count = state => all.filter(item => modelState(item)[0] === state).length;
  const info = `${num(all.length)} 个模型 · ${num(count('已上架'))} 个已上架 · ${num(count('维护中'))} 个维护中 · ${num(count('已下架'))} 个已下架`;
  return header('models', info, btn('⚡ 批量探活', 'models-probe', { disabled: !all.length }) + btn('+ 接入新模型', 'model-add', { tone: 'primary' })) +
    tabs([['', `全部 ${num(all.length)}`], ...(d.types || ['文本对话', '图像', '视频', '语音 / 音乐', '代码']).map(type => [type, type])], q.type) +
    table(['模型', '厂商', '类型', '输入价 / 1K', '输出价 / 1K', '今日调用', '成功率', '状态', '操作'], shown.map(model => [
      title(model.name), text(model.provider), flag(model.type === '文本对话' ? '文本' : model.type), modelPrice(model.input), modelPrice(model.output),
      num(model.usage?.calls ?? 0), percent(model.usage?.calls ? model.usage.succeeded / model.usage.calls : null),
      actions(toggle(`${model.name}上架`, 'model-toggle', model.enabled, model.id, model.source !== 'connected' && !['文本对话', '代码'].includes(model.type)), flag(...modelState(model))),
      actions(small('编辑', 'model-edit', model.id), small('测速', 'model-probe', model.id)),
    ]), { cls: 'table-tight', label: '模型列表', filters: toolbar([inputFilter('q', '搜索模型名称 / 厂商', q),
      selectFilter('status', '模型状态', [['', '全部状态'], '已上架', '维护中', '已下架', '待配置', '目录'], q)]),
    footer: `<div class="footer-row row spread"><span class="sub">共 ${num(shown.length)} 个模型</span>${go('打开智能路由 →', 'routing', { small: true })}</div>` }) +
    (shown.length ? `<h2 class="section-label">卡片视图 · 重点模型</h2><div class="grid-three">${shown.slice(0, 6).map(item =>
      card(esc(item.name), `<div class="row section-label">${small('编辑价格 / 限流', 'model-edit', item.id)}${small('测试连接', 'model-probe', item.id)}</div>`,
        { actions: flag(...modelState(item)), description: `${item.provider || '—'} · ${item.type} · 今日 ${num(item.usage?.calls ?? 0)} 次调用` })).join('')}</div>` : '');
}

function logs({ data: d, q }) {
  const s = d.stats || {};
  const info = s.requests == null ? '' : `${(d.date || q.date || today()) === today() ? '今日' : d.date} ${num(s.requests)} 次调用 · 成功率 ${percent(s.requests ? s.succeeded / s.requests : null)} · 异常 ${num(s.failed)} 次 · 平均延迟 ${latency(s.averageMs)}`;
  return header('logs', info, exportButton('导出日志') + btn('↻ 刷新', 'refresh')) +
    metrics([['总调用', num(s.requests)], ['成功', num(s.succeeded), { tone: 'green' }], ['失败 / 超时', num(s.failed), { tone: 'red' }], ['Token 总消耗', compact(s.tokens)]]) +
    table(['时间', 'Request ID', '用户', '模型', 'Tokens', '耗时', '状态', '操作'], (d.rows || []).map(row => [
      dateTime(row.started, 'clock'), code(row.id), text(row.account), title(row.model), num(row.tokens), latency(row.latency), flag(...statusText(row)),
      actions(small('详情', 'log-detail', row.id), row.status === 'failed' && !row.handled ? small('处理', 'log-handle', row.id) : row.handled ? flag('已处理') : ''),
    ]), { filters: toolbar([
      inputFilter('q', '搜索 Request ID / 用户 / API Key', q),
      selectFilter('model', '模型', [['', '全部模型'], ...(d.models || []).map(item => [item.id, item.name])], q),
      selectFilter('status', '状态', logStates, q), inputFilter('date', '日期', { date: d.date || q.date || today() }, 'date'),
    ]), footer: pager(d, `共 ${num(d.total ?? 0)} 条`), label: 'API 调用日志' });
}

function orders({ data: d, q }) {
  const plans = (d.plans || []).filter(item => item.active);
  return header('orders', d.today == null ? '' : `今日订单 ${num(d.today)} 笔 · 今日收入 ${money(d.revenue)} · 待处理退款 ${num(d.refund)} 笔`,
    exportButton() + btn('+ 新建套餐 / 优惠码', 'order-new', { tone: 'primary' })) +
    (plans.length ? `<div class="grid-three section-gap">${plans.map(plan => `<article class="card plan${plan.tier === '专业版' ? ' featured' : ''}">
      <div class="row spread"><h2>${esc(plan.name)}</h2>${flag(`${num(plan.members)} ${plan.tier === '企业版' ? '家' : '人'}`, tierColors[tiers.indexOf(plan.tier)])}</div>
      <div class="plan-price">${money(plan.amount)} <span class="sub">/ 月</span></div>
      ${sub([plan.quota ? `每日 ${num(plan.quota)} 次调用` : '不限额', plan.description].filter(Boolean).join(' · '))}
      ${small('编辑套餐', 'plan-edit', plan.id)}</article>`).join('')}</div>`
      : `<div class="card section-gap">${blank('暂无已启用的套餐')}${small('新建套餐', 'plan-template', '专业版')}</div>`) +
    table(['订单号', '用户', '商品', '金额', '支付方式', '下单时间', '状态', '操作'], (d.rows || []).map(row => [
      code(row.id), text(row.account), text(row.product), title(money(row.amount)), text(row.method), dateTime(row.created), flag(...(orderStates[row.status] || [row.status])),
      actions(small('详情', 'order-detail', row.id), row.status === 'requested' ? small('批准退款', 'order-approve', row.id) :
        row.status === 'approved' ? small('登记退款', 'order-refunded', row.id) :
        row.status === 'paid' && row.amount > 0 ? small(row.invoice_ref ? '查看发票' : '开发票', row.invoice_ref ? 'order-detail' : 'order-invoice', row.id) : ''),
    ]), { label: '订单列表', filters: toolbar([
      inputFilter('q', '搜索订单号 / 用户', q),
      selectFilter('status', '订单状态', [['', '全部状态'], ...Object.entries(orderStates).map(([key, [name]]) => [key, name])], q),
      selectFilter('tier', '套餐', [['', '全部套餐'], ...tiers], q),
    ]), footer: pager(d, `共 ${num(d.total ?? 0)} 笔订单`) });
}

function content({ data: d, q, selected }) {
  const count = kind => d.counts?.find(item => item.kind === kind)?.count || 0;
  const statuses = ['待审核', '已上架', '已下架', '已驳回'];
  const columns = [selectedHeader(d, selected), '内容', '类型', '作者', '提交时间', '浏览', '状态', '操作'];
  return header('content', `智能体 ${num(count('智能体'))} 个 · 工作流模板 ${num(count('工作流'))} 个 · 作品 ${num(count('作品'))} 件 · 提示词 ${num(count('提示词'))} 条`,
    exportButton() + btn('+ 新建内容', 'content-create', { tone: 'primary' })) +
    tabs([['', '全部'], ['pending', `待审核 ${num(d.pending ?? 0)}`], ...contentTypes.map(type => [type, type])], q.tab, 'tab') +
    table(columns, (d.rows || []).map(row => [
      check(row.id, selected.has(row.id)), `<button class="quiet" data-act="content-detail" data-id="${esc(row.id)}" type="button">${title(row.title)}</button>`,
      flag(row.kind), text(row.author), dateTime(row.created), row.state === '待审核' ? '—' : num(row.views), flag(row.state, ({
        待审核: 'amber', 已上架: 'green', 已驳回: 'red',
      })[row.state] || ''),
      row.state === '待审核' ? actions(small('通过', 'content-approve', row.id, 'primary'), small('驳回', 'content-reject', row.id, 'danger')) :
        actions(small('查看', 'content-detail', row.id), row.state === '已驳回' ? '' : small(row.state === '已上架' ? '下架' : '上架', row.state === '已上架' ? 'content-down' : 'content-up', row.id)),
    ]), { label: '内容列表', filters: toolbar([inputFilter('q', '搜索标题 / 作者', q),
      selectFilter('status', '内容状态', [['', '全部状态'], ...statuses], q)], btn('批量通过', 'content-batch', { disabled: !selected.size })),
    footer: pager(d, '待审核优先排在最前') });
}

function marketing({ data: d, q }) {
  const campaigns = d.campaigns || [], coupons = d.coupons || [];
  const shown = campaigns.filter(item => !q.q || item.name.toLowerCase().includes(q.q.toLowerCase()));
  return header('marketing', '', btn('📣 新建推送', 'push') + btn('+ 新建优惠码', 'coupon-create', { tone: 'primary' })) +
    metrics([
      ['进行中活动', num(campaigns.filter(item => item.status === '进行中').length)],
      ['优惠码已核销', num(coupons.reduce((sum, item) => sum + item.used, 0))],
      ['优惠码关联订单', num(campaigns.reduce((sum, item) => sum + item.orders, 0))],
      ['邀请码付费新用户（本月）', num(d.invitedThisMonth ?? null)],
    ]) +
    `<div class="row spread section-label"><h2>优惠码</h2>${small('+ 新建活动', 'campaign-create')}</div>
      <div class="${coupons.length ? 'grid-three' : ''} section-gap">${coupons.length ? coupons.map(item =>
      `<article class="card coupon"><div class="row spread"><strong>${code(item.code)}</strong>${flag(item.active ? item.name : '已停用', item.active ? 'green' : '')}</div>
        ${item.description ? `<p>${esc(item.description)}</p>` : ''}<p class="sub">已核销 ${num(item.used)} / ${item.max_uses ? num(item.max_uses) : '不限量'}</p>
        ${actions(small('复制码', 'coupon-copy', item.id), small(item.active ? '停用' : '启用', 'coupon-toggle', item.id))}</article>`).join('') : `<div class="card">${blank('暂无优惠码')}</div>`}</div>` +
    table(['活动', '类型', '时间', '优惠码参与人数', '优惠码关联订单', '状态', '操作'], shown.map(item => [title(item.name), flag(item.kind, { 折扣: 'teal', 新人: 'blue', 邀请: 'amber' }[item.kind]),
      item.begins || item.ends ? `${text(item.begins)} ~ ${text(item.ends)}` : '长期', num(item.participants), num(item.orders), flag(item.status, item.status === '进行中' ? 'green' : ''),
      actions(small(item.status === '已结束' ? '复盘' : '数据', 'campaign-detail', item.id), item.status === '已结束' ? '' : small(item.active ? '暂停' : '恢复', 'campaign-toggle', item.id)),
    ]), { filters: toolbar([inputFilter('q', '搜索活动名称', q)]), label: '活动列表' });
}

function tickets({ data: d, q, ticket: active }) {
  const state = name => flag(name, name === '待处理' ? 'amber' : name === '处理中' ? 'blue' : 'green');
  const info = d.counts ? `待处理 ${num(d.counts.待处理 || 0)} · 今日已解决 ${num(d.solvedToday)} · 平均首次响应 ${d.average == null ? '—' : num(d.average) + ' 分钟'}` : '';
  const activeId = active?.id;
  return header('tickets', info, exportButton() + small('+ 新建工单', 'ticket-create')) +
    tabs([['', `全部 ${num(Object.values(d.counts || {}).reduce((sum, value) => sum + value, 0))}`], ...['待处理', '处理中', '已解决'].map(name =>
      [name, `${name} ${num(d.counts?.[name] || 0)}`]), ['退款类', '退款类'], ['技术类', '技术类']], q.tab, 'tab') +
    `<div class="ticket-grid"><div><div class="stack ticket-list" aria-label="工单列表">${d.rows?.length ? d.rows.map(ticket =>
      `<button class="card ticket-card" data-act="ticket-open" data-id="${esc(ticket.id)}" type="button" aria-pressed="${ticket.id === activeId}">
      <span class="row spread">${title(ticket.subject)}${flag(ticket.priority, ticket.priority === '高' ? 'red' : ticket.priority === '中' ? 'amber' : '')}</span>
      <small class="sub">${text(ticket.id)} · ${text(ticket.account)} · ${text(ticket.kind)} · ${relative(ticket.created)} · ${text(ticket.state)}</small></button>`).join('') :
      `<section class="card">${blank('暂无工单')}</section>`}</div>
      ${d.pages > 1 ? pager(d, `${num(d.total)} 个工单`) : ''}</div>
    ${active ? card(esc(active.subject), `<div class="thread">${active.messages.map(entry =>
        `<div class="bubble ${entry.author === 'admin' ? 'admin' : ''}">${esc(entry.body)}</div>`).join('')}</div>
      <form id="ticket-reply" class="row reply" data-id="${esc(active.id)}"><input class="fill" name="body" aria-label="站内回复内容" placeholder="输入站内回复内容…" maxlength="4000" required>
      <button class="button primary" type="submit">保存站内回复</button></form>
      <p class="sub">回复只显示在站内工单中，不会通过邮件或短信发送。</p><div class="row">
      ${small('✓ 标记已解决', 'ticket-resolve', active.id)}${small('转技术类', 'ticket-transfer', active.id)}${small('关联订单（转退款类）', 'ticket-link', active.id)}
      ${active.order_id ? go(active.order_id, 'orders', { filter: 'q', value: active.order_id, small: true }) : ''}</div>`,
      { extra: 'ticket-detail', description: `${active.id} · ${active.account} · ${active.kind} · ${relative(active.created)}`, actions: state(active.state) })
      : `<section class="card ticket-detail">${blank('选择工单查看会话')}</section>`}</div>`;
}

function keys({ data: d, q }) {
  return header('keys', '', btn('+ 新建密钥（代客）', 'key-create', { tone: 'primary' })) +
    metrics([['活跃密钥', num(d.active)], ['今日经密钥调用', num(d.calls)], ['已吊销（本月）', num(d.monthRevoked), { tone: 'red' }], ['疑似泄露', num(d.suspected), { tone: 'amber' }]]) +
    table(['密钥', '所属用户', '权限范围', '今日调用', '限额', '最后使用', '状态', '操作'], (d.rows || []).map(row => [
      code(row.mask), text(row.account), row.modelKey ? text(d.models?.find(model => model.id === row.modelKey)?.name || row.modelKey) : '全部文本模型',
      num(row.calls), row.dailyLimit ? `${num(row.dailyLimit)} 次 / 日` : '不限额', relative(row.lastUsed),
      flag(row.state === '疑似泄露' ? '⚠ 疑似泄露' : row.state, row.state === '启用' ? 'green' : ['已拉黑', '疑似泄露'].includes(row.state) ? 'red' : ''),
      actions(small('用量', 'key-usage', row.id), row.revoked ? '<span class="sub">已吊销</span>' : small('吊销', 'key-revoke', row.id, 'danger')),
    ]), { label: 'API 密钥列表', filters: toolbar([
      inputFilter('q', '搜索 Key 前缀 / 所属用户', q),
      selectFilter('status', '密钥状态', [['', '全部状态'], '启用', '已吊销', '已拉黑', '疑似泄露'], q),
    ]), footer: pager(d, `共 ${num(d.total ?? 0)} 条`) });
}

export const channelStates = { success: ['● 正常', 'green'], warning: ['● 波动', 'amber'], failed: ['● 故障', 'red'], disabled: ['已停用', ''], unknown: ['未探活', ''] };
function channels({ data: d, q }) {
  const items = d.providers || [], search = q.q?.toLowerCase();
  const matches = items.filter(item => !search || (item.name + ' ' + item.models.map(model => model.name).join(' ')).toLowerCase().includes(search));
  const counts = status => items.filter(item => item.status === status).length;
  return header('channels', `${num(items.length)} 个上游供应商连接${items.some(item => item.enabled && item.automatic) ? ' · 已启用的自动探活每 30 秒检查' : ''}`, btn(d.probing ? '探活中…' : '↻ 重新探活', 'channels-probe', { disabled: d.probing }) +
    btn('+ 接入新渠道', 'channel-add', { tone: 'primary' })) +
    metrics([
      ['正常渠道', num(counts('success')), { tone: 'green', icon: '🟢' }],
      ['延迟 / 波动', num(counts('warning')), { tone: 'amber', icon: '🟠' }],
      ['故障渠道', num(counts('failed')), { tone: 'red', icon: '🔴' }],
    ], 'three') +
    table(['渠道', '承载模型', '状态', '平均延迟', '成功率（1h）', '月 Token 限额', '优先级', '操作'], matches.map(item => [
      title(item.name), text(item.models.slice(0, 4).map(model => model.name).join(' / ') + (item.models.length > 4 ? ' …' : '')),
      flag(...channelStates[item.status]), latency(item.latency), percent(item.live?.calls ? item.live.ok / item.live.calls : null),
      item.monthlyTokenLimit ? `${num(item.monthlyTokenLimit)} Token / 月` : '—', `P${item.priority}`,
      actions(small('探活', 'channel-probe', item.id), small('配置', 'channel-edit', item.id), item.status === 'failed' && item.enabled ? small('一键切换', 'channel-switch', item.id) : ''),
    ]), { label: '渠道列表', filters: toolbar([inputFilter('q', '搜索渠道 / 模型', q)]) });
}

export const presets = { 均衡模式: [30, 35, 35], 成本优先: [65, 20, 15], 极速优先: [15, 70, 15], 质量优先: [15, 20, 65] };
const routeFlags = [
  ['fallback', '故障自动切换', '主模型近一小时连续失败 3 次时，后续请求按切换链分配'],
  ['latency', '延迟熔断降权', '近一小时 P95 延迟 > 3s 时降低路由权重'],
  ['tier', '按套餐分级路由', '免费版请求优先使用已配置的普通模型'],
  ['peak', '高峰限流降级', '已有请求在处理时，后续自动路由优先使用普通模型'],
];
function routing({ data: d, draft: draftState, simulation }) {
  const draft = draftState || d.policy || { weights: [30, 35, 35], mode: '均衡模式', chain: ['', '', '', ''] };
  const sum = draft.weights.reduce((a, b) => a + b, 0);
  const controls = `<div class="tabs">${Object.keys(presets).map(name => `<button class="button tab" type="button" data-act="route-preset" data-id="${name}" aria-pressed="${draft.mode === name}">${name}</button>`).join('')}</div>`;
  const weights = ['成本', '速度', '质量'].map((name, i) => `<div class="weight-row"><label class="row spread" for="weight-${i}"><span>${title(name)}
    <small class="sub">${['单价越低得分越高', '延迟越低得分越高', '综合评分，满分 100'][i]}</small></span><strong data-weight-label="${i}">${sum ? Math.round(draft.weights[i] / sum * 100) : 0}%</strong></label>
    <input id="weight-${i}" data-weight="${i}" type="range" min="0" max="100" value="${draft.weights[i]}"></div>`).join('');
  const rules = rows(routeFlags.map(([key, label, description]) => infoRow(title(label) + sub(description), toggle(label, 'route-toggle', draft[key], key))));
  const steps = draft.chain.map((model, i) => `<div class="info-row chain-step"><span class="chain-index">${i + 1}</span>
    <select aria-label="路由顺序 ${i + 1}" data-chain="${i}">${options([['', '选择模型'], ...(d.options || []).map(item => [item.id, item.name])], model)}</select>
    ${flag(['主路由', '失败 3 次', '第二备用', '最后兜底'][i], ['green', 'blue', 'blue', ''][i])}</div>`).join('');
  const dirty = Boolean(draftState && d.policy && !sameDraft(draft, d.policy));
  return header('routing', '网关按成本 / 速度 / 质量加权选模型' + (dirty ? ' · 有未保存修改，离开页面将丢失' : ''),
    draftBadge(dirty) + btn('↻ 恢复默认权重', 'route-reset') + btn('保存策略', 'route-save', { tone: 'primary', disabled: !d.policy })) +
    metrics([
      ['今日路由决策', num(d.stats?.decisions)],
      ['智能路由状态', draft.enabled ? '已启用' : '未启用'],
      ['今日自动故障切换', d.stats ? `${num(d.stats.switches)} 次` : '—'],
      ['可用文本候选', num(d.options?.filter(item => item.availability === 'available').length ?? 0)],
    ]) +
    `<div class="grid-split stretch section-gap">${card('策略权重', controls + weights + rules,
      { description: '成本、速度和质量权重按比例折算', extra: 'route-panel', actions: toggle('启用智能路由', 'route-toggle', draft.enabled, 'enabled') })}
      ${card('故障切换链 · 文本模型', rows([steps]) + '<h3 class="section-label">最近自动切换记录</h3>' +
        list(d.rows, item => infoRow(title(item.requested + ' → ' + item.selected) + sub(dateTime(item.at)), flag(item.reason, item.reason === '渠道故障' ? 'red' : 'amber'))),
        { description: '主模型连续失败时，后续请求依次切换' })}</div>` +
    card('路由试算（估算，按当前草稿权重，未保存）', `<p class="sub">分数为按价格、延迟和质量权重计算的估算值，不代表实际请求结果。</p><div class="row section-label">
      <select aria-label="请求类型" data-sim="type">${options(['文本对话', '代码'], simulation.type)}</select>
      <select aria-label="用户套餐" data-sim="tier">${options(tiers.map(tier => [tier, tier + '用户']), simulation.tier)}</select>
      ${btn('▶ 试算路由', 'route-simulate', { tone: 'primary', disabled: !d.policy })}</div>
      ${draft.enabled ? '' : '<p class="sub">智能路由未启用，试算结果不会用于真实请求。</p>'}${simulation.rows ? list(simulation.rows, item => infoRow(title(item.name), flag(`${item.score} 估算分`, 'teal')), '没有符合当前策略的可用模型') : ''}`);
}

function risk({ data: d, q }) {
  const totalBlack = (d.counts || []).reduce((sum, item) => sum + item.n, 0);
  return header('risk', '', btn('+ 新建风控规则', 'risk-rule', { tone: 'primary' })) +
    metrics([['今日拦截', num(d.blocked)], ['待复核', num(d.total), { tone: 'amber' }], ['黑名单', num(totalBlack)],
      ['启用规则', num(d.rules?.filter(item => item.active).length ?? 0)]]) +
    `<div class="grid-split">${table(['事件', '对象', '风险', '操作'], (d.rows || []).map(item => [
      title(item.description), code(item.subject), flag(item.level, item.level === '高风险' ? 'red' : 'amber'),
      actions(small('拦截 / 拉黑', 'risk-block', item.id, 'danger'), small('放行', 'risk-allow', item.id)),
    ]), { filters: `<div class="panel-title row spread"><h2>待复核事件</h2>${small('全部已读', 'risk-seen')}</div>`,
      footer: d.pages > 1 ? pager(d, `共 ${num(d.total)} 项`) : '', label: '待复核事件' })}
    <div class="stack">${card('生效中的规则', list(d.rules, item => {
      const detail = item.threshold == null ? (item.terms ? `${item.terms.split('\n').length} 个关键词` : '未配置关键词') :
        item.kind === '大额充值复核' ? `单笔 > ${money(item.threshold)}` : `阈值 ${num(item.threshold)}`;
      const hits = d.triggerCounts?.find(entry => entry.kind === item.kind)?.n ?? 0;
      return infoRow(`<button class="quiet" data-act="risk-edit" data-id="${esc(item.id)}" type="button">${title(item.name)}</button>
        <small class="sub">${esc(detail)} · 今日触发 ${num(hits)} 次</small>`, toggle(item.name, 'risk-toggle', item.active, item.id));
    }))}
    ${card('黑名单速查', `<form id="lookup-blacklist" class="row blacklist section-label"><input class="fill" name="value" aria-label="用户 / IP / 密钥" placeholder="输入用户 / IP / 密钥" value="${esc(q.lookup || '')}" required>
    <button class="button" type="submit" value="query">查询</button><button class="button danger" type="submit" value="block">拉黑</button></form>`)}</div></div>`;
}

function finance({ data: d, q }) {
  const month = d.month || q.date || today().slice(0, 7), forecasts = d.models || [];
  const fullCost = d.cost != null && !d.partialCost;
  const profits = forecasts.filter(item => item.profit != null).sort((a, b) => b.profit - a.profit).slice(0, 6);
  const labels = Array.from({ length: 7 }, (_, i) => d.trendStart ? new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(d.trendStart + 86400000 * i)) : '');
  const range = index => Array.from({ length: 7 }, (_, i) => index?.[i] || 0);
  const filtered = forecasts.filter(item => !q.q || (item.name + ' ' + item.provider).toLowerCase().includes(q.q.toLowerCase()));
  return header('finance', month.replace('-', '年') + '月', inputFilter('date', '财务月份', { date: month }, 'month') + exportButton('导出财务报表')) +
    metrics([['本月总收入', money(d.net)], ['模型调用成本', money(d.cost), d.partialCost ? { detail: '按已配置上游成本核算' } : {}],
      ['毛利润', money(fullCost && d.net != null ? d.net - d.cost : null), fullCost && d.net ? { detail: '毛利率 ' + percent((d.net - d.cost) / d.net), hintTone: 'positive' } : {}],
      ['本月已退款', money(d.refund)]]) +
    `<div class="grid-split stretch finance-grid section-gap">${card('近 7 天收入 vs 成本', bars(labels, range(d.trendIncome), range(d.costs), 'money') +
      '<div class="sub row"><span class="positive">■ 收入</span><span class="amber">■ 成本</span></div>', { description: '单位：元' })}
      ${card('各模型利润 Top 6', list(profits, (item, i) => infoRow(`${i + 1}. ${text(item.name)}`, `<strong class="${item.profit >= 0 ? 'positive' : 'negative'}">${money(item.profit)}</strong>`)), { description: '收入 − 上游成本' })}</div>` +
    table(['模型', '调用量', '用户付费收入', '上游成本', '毛利', '毛利率'], filtered.map(row => [
      title(row.name), num(row.requests), money(row.income), money(row.cost),
      `<strong class="${row.profit >= 0 ? 'positive' : 'negative'}">${money(row.profit)}</strong>`,
      percent(row.profit != null && row.income > 0 ? row.profit / row.income : null),
    ]), { filters: toolbar([inputFilter('q', '搜索模型 / 厂商', q)]), label: '模型财务明细' });
}

function settings({ data: d, draft: draftState }) {
  const draft = draftState || { site: d.site, settings: d.settings };
  const site = draft.site;
  const value = (key, label, type = 'text') => `<label>${label}<input data-site="${key}" type="${type}" value="${esc(site[key])}"></label>`;
  const setSwitch = (key, label, desc, value) => infoRow(title(label) + sub(desc), toggle(label, key === 'totp' ? 'totp' : 'settings-toggle', value, key));
  const dirty = Boolean(draftState && d.settings && !sameDraft(draft, { site: d.site, settings: d.settings }));
  return header('settings', dirty ? '有未保存修改，离开页面将丢失' : '',
    draftBadge(dirty) + btn('保存全部设置', 'settings-save', { tone: 'primary', disabled: !d.settings })) +
    `<div class="grid-settings"><div class="stack">${card('站点信息', site ? `<div class="settings-fields">
    ${value('name', '站点名称')}${value('tagline', '站点标语')}${value('email', '客服邮箱', 'email')}
    <label>网站公告<textarea data-site="announcement" maxlength="1000">${esc(site.announcement)}</textarea></label></div>` : blank('站点服务暂不可用'))}
    ${card('管理员与权限', list(d.staff, item => infoRow(title(item.name + (item.owner ? '（你）' : '')) +
      sub(item.owner ? '超级管理员 · 全部权限' : item.invited ? '待接受邀请' : item.active ? '已启用' : '已停用'),
      item.owner ? flag('当前', 'teal') : small('编辑权限', 'staff-edit', item.id))) + `<div class="section-label">${btn('+ 邀请管理员', 'staff-invite')}</div>`,
      { description: `共 ${num(d.staff?.length ?? 0)} 位管理员` })}</div>
    <div class="stack">${card('安全设置', rows([
      setSwitch('totp', '登录二次验证', '超级管理员登录使用验证器', d.totp),
      ...(site ? [setSwitch('registration', '新用户注册', '', site.registration), setSwitch('maintenance', '维护模式', '', site.maintenance)] : []),
      setSwitch('apiAlerts', 'API 异常告警', '近一小时失败率超过 2% 时推送（30 分钟内不重复）', draft.settings?.apiAlerts),
    ]))}
    ${card('操作日志（最近）', list(d.audit?.slice(0, 3), auditRow) + `<div class="section-label">${small('查看全部日志', 'audit-open')}</div>`)}
    ${card('数据备份', `<p class="sub section-label">${d.backups?.files?.length ? '上次备份 ' + dateTime(d.backups.files[0].modifiedAt) : '暂无备份记录'}</p>
      <div class="row">${btn('立即备份', 'backup-start', { disabled: d.jobs?.some(item => item.status === 'running') })}${btn('查看备份', 'backups-open')}</div>`)}
    ${card('Webhook 与告警通知', rows([
      setSwitch('channelAlerts', '渠道故障告警', '渠道探活由正常转为失败时推送', draft.settings?.channelAlerts),
      setSwitch('orderAlerts', '大额订单通知', '单笔 > ¥10,000', draft.settings?.orderAlerts),
      setSwitch('riskAlerts', '风控事件推送', '管理员执行拦截 / 拉黑时推送', draft.settings?.riskAlerts),
    ]) + `<div class="settings-fields"><label>Webhook 地址${draft.settings?.webhookConfigured ? `（已配置 · ${esc(draft.settings.webhookHost)}，留空保留）` : ''}<input data-alert="webhook" type="url" maxlength="2048" value="" placeholder="https://"></label>
      ${draft.settings?.webhookConfigured ? `<label class="check"><input type="checkbox" data-alert-clear="webhook"${draft.settings.clearWebhook ? ' checked' : ''}>清除已配置的 Webhook 地址</label>` : ''}
      ${small('发送测试消息', 'webhook-test')}</div>`)}</div></div>`;
}


const jobStates = { running: ['执行中', 'blue'], success: ['已完成', 'green'], failed: ['失败', 'red'],
  interrupted: ['已中断', 'amber'], deferred: ['已延期', 'amber'] };
const jobNames = { start: '启动工作台', stop: '停止工作台', restart: '重启工作台', update: '检查并更新版本',
  backup: '创建数据库备份', rollback: '回退上一版本', pause: '暂停自动更新', resume: '恢复自动更新' };
const bytes = value => value == null ? '—' : value >= 1073741824 ? (value / 1073741824).toFixed(2) + ' GB' :
  value >= 1048576 ? (value / 1048576).toFixed(1) + ' MB' : value >= 1024 ? (value / 1024).toFixed(1) + ' KB' : value + ' B';
const uptime = seconds => seconds == null ? '—' : seconds >= 86400 ? Math.floor(seconds / 86400) + ' 天 ' + Math.floor(seconds % 86400 / 3600) + ' 小时' :
  seconds >= 3600 ? Math.floor(seconds / 3600) + ' 小时 ' + Math.floor(seconds % 3600 / 60) + ' 分钟' : Math.max(1, Math.floor(seconds / 60)) + ' 分钟';
function ops({ data: d, q }) {
  const health = d.health || {}, config = d.config || {}, audit = d.audit || { rows: [] };
  const stateFlag = (ok, yes, no) => ok == null ? flag('未知') : flag(ok ? yes : no, ok ? 'green' : 'red');
  const healthRows = [
    ['工作台服务', stateFlag(health.application?.healthy, '正常', '异常')],
    ['Docker', stateFlag(health.dockerAvailable, '可用', '不可用')],
    ...(health.containers || []).map(item => [`容器 · ${item.service === 'backend' ? '后端' : '前端'}`, flag(item.state === 'running' ? '运行中' : item.state, item.state === 'running' ? 'green' : 'amber')]),
    ['部署版本', title(health.deployment?.sha ? health.deployment.sha.slice(0, 12) : d.version)],
    ['管理服务运行', title(uptime(health.admin?.uptimeSeconds))],
    ['管理服务内存', title(bytes(health.admin?.memoryBytes))],
    ['工作台数据库', title(bytes(health.databaseBytes))],
    ['上游渠道', title(`${num(config.channelsEnabled)} 个启用 · ${num(config.channelsFailed)} 故障 · ${num(config.channelsWarning)} 波动`)],
  ];
  const configRows = [
    ['维护模式', config.site ? flag(config.site.maintenance ? '已开启' : '未开启', config.site.maintenance ? 'amber' : 'green') : flag('未知')],
    ['新用户注册', config.site ? flag(config.site.registration ? '开放' : '关闭', config.site.registration ? 'green' : 'amber') : flag('未知')],
    ['登录二次验证', flag(config.totp ? '已启用' : '未启用', config.totp ? 'green' : 'amber')],
    ['Webhook 告警', config.webhookConfigured ? flag('已配置 · ' + config.webhookHost, 'green') : flag('未配置')],
    ['渠道密钥', title(`${num(config.channelsWithKey)} / ${num(config.channelsTotal)} 个渠道已配置`)],
  ];
  const auditRows = (audit.rows || []).map(item => [
    dateTime(item.time), title(auditNames[item.action] || item.action),
    flag({ success: '成功', failed: '失败', started: '已开始', deferred: '已延期', interrupted: '已中断' }[item.result] || item.result,
      item.result === 'success' ? 'green' : item.result === 'failed' ? 'red' : 'amber'),
    text(item.detail),
  ]);
  return header('ops', '服务健康、后台任务、操作审计、管理员会话与数据备份（超级管理员）',
    btn('↻ 刷新', 'refresh') + go('服务器运维 →', 'settings', { small: true }).replace('href="#settings" data-go="settings"', 'href="/operations"')) +
    (health.systemError ? notice('服务器状态读取失败：' + health.systemError) : '') +
    (config.siteError ? notice('站点状态读取失败：' + config.siteError) : '') +
    `<div class="grid-split stretch section-gap">${card('服务健康', rows(healthRows.map(([label, value]) => infoRow(esc(label), value))))}
      ${card('配置与安全状态', rows(configRows.map(([label, value]) => infoRow(esc(label), value))),
        { description: '密钥与 Webhook 只显示配置状态，不回显原文' })}</div>` +
    card('后台任务', (d.jobs?.length ? rows(d.jobs.map(job => infoRow(
      `${title(jobNames[job.action] || job.action)}<small class="sub">${dateTime(job.created)} · ${esc(job.message)}</small>`,
      `<span class="row">${flag(...(jobStates[job.status] || [job.status]))}${['failed', 'interrupted', 'deferred'].includes(job.status)
        ? small('重试', 'ops-job-retry', job.id) : ''}</span>`))) : blank('暂无后台任务')),
      { description: '失败、中断或延期的任务可重试；执行中的任务不能安全中断，请等待完成', extra: 'section-gap' }) +
    table(['时间', '操作', '结果', '详情'], auditRows, {
      label: '操作审计', empty: '暂无符合条件的审计记录',
      filters: `<div class="panel-title row spread"><h2>操作审计</h2><div class="row">
        ${small('登录失败记录', 'ops-audit-login-failures')}${exportButton('导出审计 CSV')}</div></div>` +
        toolbar([inputFilter('auditQ', '搜索操作 / 详情', q),
          selectFilter('auditResult', '结果', [['', '全部结果'], ['success', '成功'], ['failed', '失败'], ['started', '已开始'], ['deferred', '已延期'], ['interrupted', '已中断']], q)]),
      footer: `<div class="footer-row row spread"><span class="sub">共 ${num(audit.total ?? 0)} 条（审计保留最近 1000 条）</span>
        <div class="row">${btn('上一页', 'ops-audit-page', { id: (audit.page || 1) - 1, disabled: (audit.page || 1) <= 1 })}
        <span class="sub">第 ${num(audit.page || 1)} / ${num(audit.pages || 1)} 页</span>
        ${btn('下一页', 'ops-audit-page', { id: (audit.page || 1) + 1, disabled: (audit.page || 1) >= (audit.pages || 1) })}</div></div>`,
    }) +
    `<div class="grid-split stretch section-gap">${card('管理员会话',
      (d.sessions?.length ? rows(d.sessions.map(session => infoRow(
        `${title(session.name)}<small class="sub">${esc(session.account)} · 登录 ${dateTime(session.startedAt)} · 到期 ${dateTime(session.expiresAt)}</small>`,
        session.current ? flag('当前会话', 'teal') : small('吊销', 'ops-session-revoke', session.id, 'danger')))) : blank('暂无在线会话')) +
      `<div class="section-label">${btn('吊销其他全部会话', 'ops-session-revoke-others', { tone: 'danger', disabled: !(d.sessions || []).some(item => !item.current) })}</div>`,
      { description: '吊销后对应管理员需重新登录' })}
    ${card('数据备份',
      (d.backups?.files?.length ? rows(d.backups.files.map(file => infoRow(
        `${title(file.name)}<small class="sub">${dateTime(file.modifiedAt)} · ${bytes(file.size)}</small>`,
        `<span class="row"><a class="button small" href="${esc(apiUrl('/api/backups/' + encodeURIComponent(file.name)))}">下载</a>${small('校验', 'ops-backup-verify', file.name)}${small('删除', 'ops-backup-delete', file.name, 'danger')}</span>`)))
        : blank(d.backups?.error || '暂无备份记录')) +
      `<div class="section-label">${btn('立即备份', 'backup-start', { disabled: d.jobs?.some(item => item.status === 'running') })}</div>`,
      { description: '删除至少保留一份；恢复备份请先下载并联系维护流程' })}</div>`;
}

export const renderers = { overview, users, models, logs, orders, content, marketing, tickets, keys, channels, routing, risk, finance, settings, ops };
export const pageNotice = data => data.error ? notice(data.error, btn('重试', 'refresh', { small: true })) : '';
export const describeAudit = auditRow;
