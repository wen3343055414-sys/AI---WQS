import { auditNames, btn, dateTime, esc, flag, groups, navItem, num, pages, relative } from './console-ui.js';
import { pageNotice, renderers } from './console-pages.js';
import { exportPage, handleBlacklist, handleReply, runControl } from './console-controls.js';
import { apiFetch, configureApi } from './api-client.js';

const byId = id => document.getElementById(id);
const dialog = byId('dialog'), login = byId('login-form'), main = byId('main'), consoleNode = byId('console');
const mobile = matchMedia('(max-width: 760px)');
const state = { page: 'overview', q: {}, data: {}, overview: {}, actor: null, selected: new Set(), ticket: null, draft: null,
  simulation: { type: '文本对话', tier: '专业版', rows: null }, paused: false };
let csrf = '', authMode = 'login', requests = 0, filterTimer = 0, toastTimer = 0, simulationTimer = 0;
let opening = null, modalSubmit = null, sidebarCollapsed = false;
const route = () => location.hash.slice(1).split('?')[0];
const hasPage = name => Boolean(state.actor?.scopes.includes(name) && Object.hasOwn(pages, name));
const invitation = () => /^#activate=([a-f0-9]{64})$/.exec(location.hash)?.[1] || '';
let theme;
try { theme = localStorage.getItem('qiaozora-admin-theme'); } catch { /* Use light when storage is unavailable. */ }
document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
// 标签页图标跟随管理端主题：浅色用浅色版，深色用原深色版。
const syncAdminFavicon = () => {
  const link = document.querySelector('link[rel~="icon"]');
  if (link) link.href = document.documentElement.dataset.theme === 'dark' ? '/favicon.svg' : '/qiaozora-light.svg';
};
syncAdminFavicon();

function sidebar(open) {
  if (mobile.matches) consoleNode.classList.toggle('sidebar-open', open);
  else {
    sidebarCollapsed = !open;
    consoleNode.classList.toggle('sidebar-collapsed', !open);
  }
  byId('sidebar').inert = !open;
  const button = consoleNode.querySelector('[data-act="sidebar"]');
  button.setAttribute('aria-expanded', String(open));
  if (open && mobile.matches) byId('navigation').querySelector('[aria-current="page"]')?.focus();
}
mobile.addEventListener('change', () => sidebar(mobile.matches ? false : !sidebarCollapsed));

function notificationText() {
  const view = state.overview;
  const broken = view.channels?.filter(item => item.status === 'failed' || item.status === 'warning') || [];
  const failures = view.pending?.errors;
  return { view, broken, failures };
}
function shell() {
  const { view, broken, failures } = notificationText();
  const counts = { ...(view.counts || {}), models: view.models, logs: failures, content: view.pending?.posts, channels: view.channels?.length };
  const markup = groups.map(([name, keys]) => {
    const visible = keys.filter(hasPage);
    return visible.length ? `<div class="sidebar-group"><div class="sidebar-label">${name}</div>${visible.map(key =>
      navItem(key, state.page, counts[key])).join('')}</div>` : '';
  }).join('');
  const nav = byId('navigation');
  if (nav.dataset.markup !== markup) {
    const scroll = nav.scrollTop, focused = nav.contains(document.activeElement) ? document.activeElement.dataset.go : '';
    nav.innerHTML = markup;
    nav.dataset.markup = markup;
    nav.scrollTop = scroll;
    if (focused) nav.querySelector(`[data-go="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  byId('breadcrumb').textContent = pages[state.page][1];
  byId('actor-name').textContent = state.actor.name;
  byId('actor-role').textContent = state.actor.owner ? '超级管理员' : '管理员';
  consoleNode.querySelector('.top-actions [data-go="settings"]').hidden = !hasPage('settings');
  consoleNode.querySelector('.brand').setAttribute('href', '#' + (hasPage('overview') ? 'overview' : state.actor.scopes[0]));
  consoleNode.querySelector('.brand').dataset.go = hasPage('overview') ? 'overview' : state.actor.scopes[0];
  consoleNode.querySelector('.bell').classList.toggle('unread', Boolean(broken.length || failures));
  const healthy = view.channels?.filter(item => item.status === 'success').length || 0;
  const status = broken.length ? `<strong>部分渠道异常</strong> · ${esc(broken.map(item => item.name).join('、'))}` :
    healthy ? `<strong class="ok">${healthy} 个渠道正常</strong>` : '';
  const version = view.version && view.version !== 'local' ? view.version.slice(0, 12) : '';
  byId('sidebar-status').innerHTML = status + (version ? `<small>版本 ${esc(version)}</small>` : '') +
    (view.backup ? `<small>上次备份 ${dateTime(view.backup.modifiedAt)}</small>` : '');
  byId('sidebar-status').hidden = !byId('sidebar-status').textContent.trim();
  const themeButton = consoleNode.querySelector('[data-act="theme"]'), dark = document.documentElement.dataset.theme === 'dark';
  themeButton.textContent = dark ? '☀️' : '🌙';
  themeButton.setAttribute('aria-label', dark ? '切换浅色模式' : '切换深色模式');
}

function showAuth(mode, message = '') {
  state.actor = null;
  state.overview = {};
  csrf = '';
  requests++;
  clearTimeout(filterTimer);
  if (dialog.open) dialog.close();
  authMode = mode;
  consoleNode.hidden = true;
  byId('login').hidden = false;
  byId('login-title').textContent = { setup: '设置管理密码', login: '登录', activate: '接受管理员邀请' }[mode];
  const status = mode === 'setup' ? '使用 10–128 个字符的独立管理密码。' : message;
  byId('login-status').textContent = status;
  byId('login-status').hidden = !status;
  byId('login-account-field').hidden = mode !== 'login';
  byId('login-confirm-field').hidden = mode === 'login';
  byId('login-invite-field').hidden = mode !== 'activate';
  byId('login-otp-field').hidden = true;
  byId('login-invite').hidden = mode === 'setup';
  byId('login-invite').textContent = mode === 'activate' ? '返回登录' : '使用管理员邀请';
  login.elements.confirmation.required = mode !== 'login';
  login.elements.invitation.required = mode === 'activate';
  login.elements.invitation.value = invitation();
  login.elements.password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  byId('login-submit').textContent = { setup: '设置密码并登录', login: '登录', activate: '设置密码并登录' }[mode];
  byId('login-submit').disabled = false;
  byId('login-error').hidden = true;
}

async function api(path, payload, publicRequest = false) {
  const response = await apiFetch(path, { ...(payload === undefined ? {} : { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-CSRF': csrf }, body: JSON.stringify(payload) }) });
  let data;
  try { data = await response.json(); }
  catch { throw new Error('服务响应无法读取，请稍后重试。'); }
  if (!response.ok) {
    const error = new Error(data.message || '操作未完成，请稍后重试。');
    Object.assign(error, { code: data.code, status: response.status });
    if (!publicRequest && response.status === 401 && state.actor) showAuth('login', '会话已过期，请重新登录。');
    throw error;
  }
  return data;
}
function queryFor(page, q) {
  const query = { ...q };
  delete query.lookup;
  if (page === 'content' && q.tab) {
    if (q.tab === 'pending') query.status = '待审核';
    else query.type = q.tab;
  }
  if (page === 'tickets' && q.tab) {
    if (q.tab === '退款类' || q.tab === '技术类') query.type = q.tab;
    else query.status = q.tab;
  }
  delete query.tab;
  return new URLSearchParams(Object.entries(query).filter(([, value]) => value != null && value !== ''));
}
function read(page, q = {}) {
  return api('/api/console/' + page + '?' + queryFor(page, q).toString());
}
async function write(page, payload, redraw = true) {
  const result = await api('/api/console/' + page, payload);
  if (redraw && page === state.page) {
    state.selected.clear();
    if (page === 'routing' && payload.action === 'save' || page === 'settings' && payload.action === 'save') state.draft = null;
    await refresh();
    if (page !== 'overview') void hydrateOverview();
  }
  return result;
}
function formatCharts() {
  for (const node of main.querySelectorAll('[data-columns]')) node.style.setProperty('--columns', node.dataset.columns);
  for (const node of main.querySelectorAll('[data-height]')) node.style.setProperty('--height', Number(node.dataset.height) + '%');
}
function render({ keepFocus = false } = {}) {
  if (!state.actor) return;
  const active = main.contains(document.activeElement) ? document.activeElement : null;
  const filter = keepFocus ? active?.dataset.filter : null;
  const checked = keepFocus ? active?.dataset.check : null;
  const start = filter && active.type === 'search' ? active.selectionStart : null;
  const end = filter && active.type === 'search' ? active.selectionEnd : null;
  const reply = main.querySelector('#ticket-reply');
  const draftReply = reply?.elements.body.value;
  main.innerHTML = pageNotice(state.data) + renderers[state.page](state);
  const newReply = main.querySelector('#ticket-reply');
  if (draftReply && newReply && newReply.dataset.id === reply.dataset.id) newReply.elements.body.value = draftReply;
  formatCharts();
  if (filter || checked) {
    const target = main.querySelector(filter ? `[data-filter="${CSS.escape(filter)}"]` : `[data-check="${CSS.escape(checked)}"]`);
    if (target) {
      target.focus({ preventScroll: true });
      if (start != null) target.setSelectionRange(start, end);
    }
  }
  document.title = pages[state.page][1] + ' · 宙桥后台管理界面';
}
async function refresh({ ticketId, onlyTicket = false, silent = false, keepFocus = false } = {}) {
  if (!state.actor) return;
  const req = ++requests, page = state.page, q = { ...state.q };
  try {
    let data = onlyTicket ? state.data : await read(page, q);
    if (req !== requests || !state.actor) return;
    if (page === 'tickets') {
      const selection = ticketId || state.ticket?.id;
      const ticket = data.rows?.find(item => item.id === selection) || data.rows?.[0];
      state.ticket = ticket ? await read('tickets', { id: ticket.id }) : null;
      if (req !== requests) return;
    }
    if (page === 'routing' && !state.draft && data.policy) state.draft = structuredClone(data.policy);
    if (page === 'settings' && !state.draft && data.settings) state.draft = { site: data.site && structuredClone(data.site), settings: structuredClone(data.settings) };
    if (page === 'overview') {
      if (state.paused && state.data.feed) data = { ...data, feed: state.data.feed };
      state.overview = data;
      shell();
    }
    state.data = data;
    const changing = main.contains(document.activeElement) && document.activeElement.matches('input,select,textarea,button,a[href]');
    if (!silent || !dialog.open && !changing) render({ keepFocus });
  } catch (error) {
    if (req !== requests || !state.actor || silent) return;
    state.data = { ...state.data, error: error.message };
    render({ keepFocus });
  }
}
async function hydrateOverview() {
  if (state.page === 'overview' || !hasPage('overview')) return;
  try {
    const data = await read('overview');
    if (state.actor && state.page !== 'overview') {
      state.overview = data;
      shell();
    }
  } catch { /* Page-level requests display errors for the activity in progress. */ }
}
async function navigate(page, q = {}, after, { replace = false } = {}) {
  if (!hasPage(page)) { toast('当前管理员没有这个页面的权限。'); return; }
  if (dialog.open) dialog.close();
  clearTimeout(filterTimer);
  clearTimeout(simulationTimer);
  state.page = page;
  state.q = q;
  state.data = {};
  state.draft = null;
  state.simulation = { type: '文本对话', tier: '专业版', rows: null };
  state.ticket = null;
  state.selected.clear();
  if (mobile.matches) sidebar(false);
  const hash = '#' + page + (q.status ? '?status=' + encodeURIComponent(q.status) : '');
  if (location.hash !== hash) history[replace ? 'replaceState' : 'pushState'](null, '', hash);
  shell();
  main.innerHTML = '<p class="sub" role="status">正在加载…</p>';
  main.scrollTop = 0;
  await refresh();
  if (state.page !== page || !state.actor) return;
  main.focus({ preventScroll: true });
  if (!state.data.error) await after?.();
}
async function enter(session) {
  state.actor = session.actor;
  csrf = session.csrf;
  byId('login').hidden = true;
  consoleNode.hidden = false;
  sidebar(!mobile.matches && !sidebarCollapsed);
  const page = hasPage(route()) ? route() : state.actor.scopes[0];
  const initial = new URLSearchParams(location.hash.split('?')[1] || '');
  await navigate(page, initial.has('status') ? { status: initial.get('status') } : {}, undefined, { replace: true });
  if (page !== 'overview') void hydrateOverview();
}
addEventListener('popstate', () => {
  if (state.actor && hasPage(route())) {
    const query = new URLSearchParams(location.hash.split('?')[1] || '');
    void navigate(route(), query.has('status') ? { status: query.get('status') } : {}, undefined, { replace: true });
  }
});
login.addEventListener('submit', async event => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(login)), mode = authMode;
  const errorNode = byId('login-error');
  errorNode.hidden = true;
  if (mode !== 'login' && fields.password !== fields.confirmation) {
    errorNode.textContent = '两次密码输入不一致。';
    errorNode.hidden = false;
    return;
  }
  const target = byId('login-submit');
  target.disabled = true;
  try {
    const result = await api('/api/' + mode, fields, true);
    login.reset();
    await enter(result);
  } catch (error) {
    errorNode.textContent = error.message;
    errorNode.hidden = false;
    if (error.code === 'admin_otp_required') {
      byId('login-otp-field').hidden = false;
      login.elements.code.focus();
    }
  } finally { target.disabled = false; }
});
byId('login-invite').addEventListener('click', () => showAuth(authMode === 'activate' ? 'login' : 'activate'));

function toast(message) {
  const node = byId('toast');
  clearTimeout(toastTimer);
  node.textContent = message;
  node.hidden = false;
  toastTimer = setTimeout(() => { node.hidden = true; }, 5000);
}
function modal(title, html, submit, { label = '保存', tone = 'primary', busyLabel = '' } = {}) {
  if (!dialog.open) opening = document.activeElement;
  modalSubmit = submit;
  dialog.innerHTML = `<form id="modal-form"><div class="dialog-head row spread"><h2 id="dialog-title">${esc(title)}</h2>
    <button type="button" class="button small" data-act="close-dialog" aria-label="关闭">×</button></div>
    <div class="dialog-body">${html}<div class="error" role="alert" hidden></div></div>
    <div class="dialog-foot row"><button type="button" class="button" data-act="close-dialog">${submit ? '取消' : '关闭'}</button>
    ${submit ? `<button class="button ${tone}" type="submit" data-busy-label="${esc(busyLabel)}">${esc(label)}</button>` : ''}</div></form>`;
  if (!dialog.open) dialog.showModal();
  (dialog.querySelector('input:not([type="checkbox"]),textarea,select') || dialog.querySelector('button')).focus();
}
function secret(title, explanation, value) {
  modal(title, `<p class="dialog-text">${esc(explanation)}</p><code class="secret">${esc(value)}</code>${btn('复制', 'copy-secret')}`);
}
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  modalSubmit = null;
  dialog.replaceChildren();
  if (opening?.isConnected) opening.focus();
  opening = null;
});
async function copy(value) {
  if (!value) return;
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value);
      toast('已复制');
      return;
    } catch { /* Fall back to selecting the visible value. */ }
  }
  modal('复制', `<input readonly aria-label="复制内容" value="${esc(value)}">`);
  dialog.querySelector('input').select();
}
function search() {
  modal('搜索页面 / 功能', '<input id="command-search" type="search" class="fill" aria-label="搜索页面或功能" placeholder="搜索页面 / 功能…" autocomplete="off"><div class="search-results" id="command-results"></div>');
  searchResults('');
}
function searchResults(term) {
  const key = term.trim().toLowerCase();
  const shortcuts = [['models', '接入模型', 'quick-model'], ['keys', '新建密钥', 'quick-key'],
    ['overview', '发布公告', 'announce'], ['marketing', '发优惠码', 'quick-coupon'], ['settings', '立即备份', 'search-backup'],
    ['ops', '操作审计', 'quick-ops'], ['ops', '管理员会话', 'quick-ops']];
  const matches = Object.entries(pages).filter(([page, [, label]]) => hasPage(page) && (page.includes(key) || label.toLowerCase().includes(key)));
  const actions = key ? shortcuts.filter(([page, name]) => hasPage(page) && name.includes(key)) : [];
  byId('command-results').innerHTML = matches.map(([page, [, label]]) =>
    `<button class="button" type="button" data-go="${page}">${label}</button>`).concat(actions.map(([, label, act]) => btn(label, act))).join('') ||
    '<p class="blank">没有匹配的页面或功能</p>';
}
function profile() {
  modal(state.actor.name, `<p class="sub">${state.actor.owner ? '超级管理员' : '管理员'}</p><div class="row section-label">
    ${state.actor.owner ? '<a class="button" href="/operations">服务器运维</a>' : ''}${btn('修改管理密码', 'password-change')}${btn('退出登录', 'logout', { tone: 'danger' })}</div>`);
}
function notifications() {
  const { view, broken, failures } = notificationText();
  const alerts = (view.notifications || []).map(item => `<div class="info-row"><span>${esc(item.body)} <small class="sub">${relative(item.at)}</small></span>${flag(item.state)}</div>`);
  if (broken.length) alerts.unshift(`<div class="info-row"><span>${esc(broken.map(item => item.name).join('、'))}</span>
    ${btn('查看渠道监控', 'notify-channels', { small: true })}</div>`);
  if (failures) alerts.unshift(`<div class="info-row"><span>${num(failures)} 条异常 API 调用</span>${btn('查看日志', 'notify-logs', { small: true })}</div>`);
  modal('通知', alerts.join('') || '<p class="blank">暂无未处理通知</p>');
}
function windowMenu() {
  modal('更多操作', `<div class="row">${btn('刷新当前页面', 'refresh')}${state.actor.owner ? '<a class="button" href="/operations">服务器运维</a>' : ''}
    ${btn('退出登录', 'logout')}</div>`);
}
function draftDirty() {
  if (!state.draft) return false;
  if (state.page === 'routing') return Boolean(state.data.policy &&
    JSON.stringify(state.draft) !== JSON.stringify(state.data.policy));
  if (state.page === 'settings') return Boolean(state.data.settings &&
    JSON.stringify(state.draft) !== JSON.stringify({ site: state.data.site, settings: state.data.settings }));
  return false;
}
function paintDraftState() {
  const target = main.querySelector('[data-draft-state]');
  if (!target) return;
  const dirty = draftDirty();
  target.textContent = dirty ? '有未保存修改' : '已保存';
  target.className = 'tag ' + (dirty ? 'amber' : 'green');
}
function updateDraft(changes, redraw = true) {
  if (!state.draft) return;
  Object.assign(state.draft, changes);
  if (redraw) render();
  retrySimulation();
}
function retrySimulation() {
  if (state.page !== 'routing' || !state.simulation.rows) return;
  clearTimeout(simulationTimer);
  simulationTimer = setTimeout(() => { void runControl(ctx, 'route-simulate').catch(error => toast(error.message)); }, 260);
}
const ctx = {
  state, api, read, write, refresh, navigate, modal, secret, toast, copy, render, updateDraft,
  row: id => state.data.rows?.find(item => String(item.id) === String(id)),
};
function applyFilter(key, value, wait = false) {
  clearTimeout(filterTimer);
  state.q[key] = value;
  if (key !== 'page') state.q.page = 1;
  if (key.startsWith('audit') && key !== 'auditPage') state.q.auditPage = 1;
  state.selected.clear();
  const local = ['models', 'channels', 'marketing'].includes(state.page) || state.page === 'finance' && key === 'q';
  const work = () => local ? render({ keepFocus: true }) : refresh({ keepFocus: true });
  if (wait) filterTimer = setTimeout(work, 180);
  else void work();
}
const localActions = {
  sidebar: node => sidebar(node.closest('.window-bar') && node.getAttribute('aria-expanded') !== 'true'),
  'close-dialog': () => dialog.close(),
  'copy-secret': () => copy(dialog.querySelector('.secret')?.textContent),
  theme: () => {
    const name = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = name;
    syncAdminFavicon();
    try { localStorage.setItem('qiaozora-admin-theme', name); } catch { /* Theme is still applied for this visit. */ }
    shell();
  },
  'window-menu': windowMenu, profile, notifications, search,
  'notify-channels': () => navigate('channels'),
  'notify-logs': () => navigate('logs', { status: 'failed' }),
  'search-backup': () => navigate('settings', {}, () => runControl(ctx, 'backup-start')),
  'quick-ops': () => navigate('ops'),
  logout: () => modal('退出登录', '<p>确定退出管理后台？</p>', async () => { await api('/api/logout', {}); showAuth('login'); }, { label: '退出登录', tone: 'danger' }),
  refresh: async () => { if (dialog.open) dialog.close(); await refresh({ keepFocus: true }); },
  'pause-feed': () => { state.paused = !state.paused; render(); if (!state.paused) return refresh(); },
  export: () => exportPage(ctx),
  tab: node => {
    if (node.dataset.id === 'tab') { delete state.q.status; delete state.q.type; }
    applyFilter(node.dataset.id, node.dataset.value);
  },
  page: node => applyFilter('page', Number(node.dataset.id)),
  reset: () => { state.q = {}; state.selected.clear(); return refresh(); },
};
document.addEventListener('click', event => {
  const link = event.target.closest('[data-go]');
  if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    const q = link.dataset.filterKey ? { [link.dataset.filterKey]: link.dataset.value } : {};
    void navigate(link.dataset.go, q).catch(error => toast(error.message));
    return;
  }
  const node = event.target.closest('[data-act]');
  if (!node || node.disabled || !state.actor) return;
  const action = node.dataset.act;
  const task = Object.hasOwn(localActions, action) ? () => localActions[action](node) : () => runControl(ctx, action, node.dataset.id);
  const wasDisabled = node.disabled;
  // Keep text and toggle controls available for keyboard-driven follow-up input.
  if (node instanceof HTMLButtonElement && node.closest('main') && !['tab', 'page', 'route-toggle', 'route-preset', 'settings-toggle'].includes(action)) node.disabled = true;
  Promise.resolve().then(task).catch(error => toast(error.message)).finally(() => { node.disabled = wasDisabled; });
});
document.addEventListener('input', event => {
  const target = event.target;
  if (target.id === 'command-search') searchResults(target.value);
  if (target.type === 'search' && target.dataset.filter) applyFilter(target.dataset.filter, target.value, true);
  if (target.dataset.site && state.draft?.site) { state.draft.site[target.dataset.site] = target.value; paintDraftState(); }
  if (target.dataset.alert && state.draft?.settings) { state.draft.settings[target.dataset.alert] = target.value; paintDraftState(); }
  if (target.dataset.weight != null && state.draft?.weights) {
    const weights = [...state.draft.weights];
    weights[Number(target.dataset.weight)] = Number(target.value);
    updateDraft({ weights }, false);
    const total = weights.reduce((a, b) => a + b, 0);
    for (const label of main.querySelectorAll('[data-weight-label]')) label.textContent = (total ? Math.round(weights[Number(label.dataset.weightLabel)] / total * 100) : 0) + '%';
    paintDraftState();
  }
});
document.addEventListener('change', event => {
  const target = event.target;
  if (target.dataset.alertClear && state.draft?.settings) { state.draft.settings.clearWebhook = target.checked; paintDraftState(); }
  if (target.dataset.filter && target.type !== 'search') applyFilter(target.dataset.filter, target.value);
  if (target.dataset.check) {
    const selection = target.dataset.check === 'all' ? (state.data.rows || []).map(row => String(row.id)) : [target.dataset.check];
    for (const id of selection) {
      if (target.checked) state.selected.add(id);
      else state.selected.delete(id);
    }
    render({ keepFocus: true });
  }
  if (target.dataset.chain != null && state.draft?.chain) { state.draft.chain[Number(target.dataset.chain)] = target.value; paintDraftState(); }
  if (target.dataset.sim) {
    state.simulation[target.dataset.sim] = target.value;
    retrySimulation();
  }
});
document.addEventListener('submit', async event => {
  if (event.target === login) return;
  const form = event.target;
  const fields = Object.fromEntries(new FormData(form));
  if (form.id === 'modal-form') {
    event.preventDefault();
    if (!modalSubmit) return;
    const submit = event.submitter || form.querySelector('[type="submit"]'), errorTarget = form.querySelector('.error');
    if (submit?.disabled) return;
    const label = submit?.textContent;
    errorTarget.hidden = true;
    if (submit) {
      submit.disabled = true;
      if (submit.dataset.busyLabel) submit.textContent = submit.dataset.busyLabel;
    }
    try {
      const next = await modalSubmit(fields);
      if (form.isConnected && dialog.open) dialog.close();
      if (typeof next === 'function') await next();
      else if (next && typeof next === 'object' && next.id) toast('已保存');
    } catch (error) {
      errorTarget.textContent = error.message;
      errorTarget.hidden = false;
    } finally {
      if (submit) { submit.disabled = false; submit.textContent = label; }
    }
  }
  if (form.id === 'ticket-reply' || form.id === 'lookup-blacklist') {
    event.preventDefault();
    try {
      if (form.id === 'ticket-reply') {
        form.elements.body.value = '';
        try { await handleReply(ctx, form.dataset.id, fields.body); }
        catch (error) { form.elements.body.value = fields.body; throw error; }
        main.querySelector('#ticket-reply input')?.focus();
      } else await handleBlacklist(ctx, fields.value, event.submitter?.value || 'query');
    } catch (error) { toast(error.message); }
  }
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && state.actor) {
    event.preventDefault();
    search();
  }
  if (event.key === 'Enter' && event.target.id === 'command-search') {
    event.preventDefault();
    byId('command-results').querySelector('button')?.click();
  }
  if (event.key === 'Escape' && mobile.matches && consoleNode.classList.contains('sidebar-open') && !dialog.open) {
    sidebar(false);
    consoleNode.querySelector('[data-act="sidebar"]').focus();
  }
});
setInterval(() => {
  if (!state.actor || document.hidden || dialog.open) return;
  if (state.page === 'overview' || state.page === 'channels' && state.data.probing ||
      (state.page === 'settings' || state.page === 'ops') && state.data.jobs?.some(item => item.status === 'running') ||
      state.page === 'models' && state.data.probing) {
    void refresh({ silent: true });
  }
}, 8000);
configureApi().then(() => api('/api/session', undefined, true)).then(session => session.authenticated && !invitation() ? enter(session) :
  showAuth(session.setupRequired ? 'setup' : invitation() ? 'activate' : 'login')).catch(error => {
  byId('login-status').textContent = error.message;
  byId('login-status').hidden = false;
});
