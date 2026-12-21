import { escapeHtml as e } from "./core.js";
import { t } from "./locale.js";
import { apiUrl } from "./api-client.js";

// 连接器：与外部软件 / 系统之间的连接通道。
// 模板只是预填目录（真实 API 地址与鉴权方式），创建并测试通过前
// 绝不显示已连接；连接、状态、日志全部来自后端真实接口。

export const connectorTemplates = [
  { id: "github", name: "GitHub", kind: "api", glyph: "code", tone: "purple",
    description: "仓库、Issue 与 Pull Request 的 REST API",
    baseUrl: "https://api.github.com", authMode: "bearer", testPath: "/user",
    hint: "填写 GitHub 个人访问令牌（Personal access token）。" },
  { id: "gitlab", name: "GitLab", kind: "api", glyph: "code", tone: "orange",
    description: "项目、合并请求与流水线 API",
    baseUrl: "https://gitlab.com/api/v4", authMode: "apikey", authHeader: "PRIVATE-TOKEN", testPath: "/user",
    hint: "填写 GitLab 个人访问令牌，自建实例可改服务地址。" },
  { id: "feishu", name: "飞书", kind: "api", glyph: "chat", tone: "blue",
    description: "飞书开放平台服务端 API",
    baseUrl: "https://open.feishu.cn/open-apis", authMode: "bearer", testPath: "/",
    hint: "填写 tenant_access_token；令牌会过期，过期后需更新。" },
  { id: "dingtalk", name: "钉钉", kind: "api", glyph: "chat", tone: "blue",
    description: "钉钉开放平台服务端 API",
    baseUrl: "https://oapi.dingtalk.com", authMode: "none", testPath: "/",
    hint: "钉钉接口以 access_token 查询参数鉴权，测试只验证地址可达。" },
  { id: "wecom", name: "企业微信", kind: "api", glyph: "users", tone: "green",
    description: "企业微信服务端 API",
    baseUrl: "https://qyapi.weixin.qq.com/cgi-bin", authMode: "none", testPath: "/",
    hint: "企业微信接口以 access_token 查询参数鉴权，测试只验证地址可达。" },
  { id: "slack", name: "Slack", kind: "api", glyph: "chat", tone: "pink",
    description: "Slack Web API（消息、频道、用户）",
    baseUrl: "https://slack.com/api", authMode: "bearer", testPath: "/auth.test",
    hint: "填写 Slack Bot User OAuth Token（xoxb- 开头）。" },
  { id: "discord", name: "Discord", kind: "api", glyph: "chat", tone: "purple",
    description: "Discord 开发者 API",
    baseUrl: "https://discord.com/api/v10", authMode: "bearer", testPath: "/users/@me",
    hint: "填写 Discord Bot Token；机器人令牌需带 Bot 前缀的场景请改用自定义连接核对。" },
  { id: "notion", name: "Notion", kind: "api", glyph: "book", tone: "blue",
    description: "Notion 页面与数据库 API",
    baseUrl: "https://api.notion.com/v1", authMode: "bearer", testPath: "/users/me",
    hint: "填写 Notion Integration Token；Notion 还要求 Notion-Version 请求头，测试可能返回 400。" },
  { id: "custom-api", name: "自定义 API", kind: "api", glyph: "globe", tone: "blue",
    description: "任意外部软件的 HTTP API，含本机与局域网服务",
    baseUrl: "", authMode: "bearer", testPath: "/",
    hint: "公网地址请用 HTTPS；本机与局域网服务可用 HTTP。" },
  { id: "webhook", name: "Webhook 入站", kind: "webhook", glyph: "rss", tone: "green",
    description: "生成专属接收地址，外部系统把事件 POST 过来",
    hint: "创建后得到接收地址与令牌，事件会真实记录到连接日志。" },
];

const statusMeta = {
  connected: ["已连接", "is-connected"],
  error: ["异常", "is-error"],
  untested: ["未测试", "is-untested"],
};
const authLabels = { none: "无鉴权", bearer: "Bearer Token", apikey: "API Key 请求头", basic: "Basic" };
const logKinds = { test: "连接测试", webhook: "Webhook 事件", created: "创建连接",
  enabled: "启用", disabled: "停用", deleted: "删除连接", "token-reset": "重置令牌" };
const dateFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai",
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dateLabel = value => value ? dateFormat.format(new Date(value)) : "—";
const templateOf = connection => connectorTemplates.find(item => item.id === connection.template);

export class ConnectorsView {
  constructor(dependencies) {
    Object.assign(this, dependencies);
    this.clear();
  }
  clear() {
    this.epoch = (this.epoch || 0) + 1;
    this.tab = "mine";
    this.connections = [];
    this.stats = { total: 0, connected: 0, error: 0, disabled: 0 };
    this.logs = [];
    this.loaded = false;
    this.loading = null;
    this.error = "";
    this.query = "";
    this.statusFilter = "";
    this.kindFilter = "";
    this.busyId = "";
  }
  usable() {
    const sync = this.getSync();
    return sync?.mode === "server" && sync.authenticated;
  }
  async load(force = false) {
    if (!this.usable() || this.loading) return this.loading;
    if (this.loaded && !force) return;
    const epoch = this.epoch, sync = this.getSync();
    this.loading = (async () => {
      try {
        const [data, logs] = await Promise.all([
          sync.request("/api/connectors"), sync.request("/api/connectors/logs?limit=100")]);
        if (epoch !== this.epoch || !this.usable()) return;
        if (!Array.isArray(data.connections) || !Array.isArray(logs.logs))
          throw new Error("连接器列表响应无效。");
        this.connections = data.connections;
        this.stats = data.stats || this.stats;
        this.logs = logs.logs;
        this.error = "";
        this.loaded = true;
      } catch (error) {
        if (epoch !== this.epoch) return;
        this.error = error.status === 404
          ? "当前服务端还没有连接器接口，请先更新工作台前后端。" : error.message;
        this.loaded = true;
      } finally {
        if (epoch === this.epoch) this.loading = null;
      }
      if (epoch === this.epoch && this.host.querySelector("[data-connectors-root]")) this.rerender();
    })();
    return this.loading;
  }
  async post(path, body = {}) {
    if (!this.usable()) throw new Error("请先登录工作台。");
    const sync = this.getSync();
    return sync.request(path, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, userId: sync.user?.id }), signal: AbortSignal.timeout(30000) });
  }
  filtered() {
    const query = this.query.trim().toLowerCase();
    return this.connections.filter(connection => {
      if (this.kindFilter && connection.kind !== this.kindFilter) return false;
      if (this.statusFilter === "disabled" && connection.enabled) return false;
      if (this.statusFilter && this.statusFilter !== "disabled" &&
        (!connection.enabled || connection.status !== this.statusFilter)) return false;
      if (!query) return true;
      return [connection.name, connection.baseUrl || "", connection.template || ""]
        .join(" ").toLowerCase().includes(query);
    });
  }
  statusBadge(connection) {
    if (!connection.enabled) return '<span class="connector-badge is-disabled">已停用</span>';
    const [label, className] = statusMeta[connection.status] || statusMeta.untested;
    return `<span class="connector-badge ${className}">${label}</span>`;
  }
  card(connection) {
    const template = templateOf(connection);
    const glyph = template?.glyph || (connection.kind === "webhook" ? "rss" : "plug");
    const tone = template?.tone || "blue";
    const busy = this.busyId === connection.id;
    const target = `data-id="${e(connection.id)}"`;
    const meta = connection.kind === "webhook"
      ? `接收地址 ${e(connection.hookPath)} · 令牌 ••••••••`
      : `${e(connection.baseUrl)} · ${authLabels[connection.authMode] || ""}${connection.hasCredential ? " · 密钥 " + e(connection.credentialMask) : ""}`;
    const checked = connection.kind === "webhook"
      ? (connection.checkedAt ? `最近事件 ${dateLabel(connection.checkedAt)}` : "尚未收到事件")
      : connection.checkedAt
        ? `最近测试 ${dateLabel(connection.checkedAt)}${connection.httpStatus ? ` · HTTP ${connection.httpStatus}` : ""}${connection.latencyMs != null ? ` · ${connection.latencyMs} ms` : ""}`
        : "尚未测试";
    return `<article class="connector-card" data-connector-id="${e(connection.id)}">
      <div class="connector-card-head">
        <span class="tile-icon tone-${tone}">${this.icon(glyph)}</span>
        <div class="connector-card-title"><h3>${e(connection.name)}</h3>
          <p>${connection.kind === "webhook" ? "Webhook 入站" : "API 连接"}${template ? " · " + e(template.name) + " 模板" : ""}</p></div>
        ${this.statusBadge(connection)}
      </div>
      <p class="connector-card-meta" title="${e(meta)}">${meta}</p>
      <p class="connector-card-checked">${checked}</p>
      ${connection.error && connection.enabled ? `<p class="connector-card-error">${e(connection.error)}</p>` : ""}
      <div class="connector-card-actions">
        ${connection.kind === "api"
          ? this.button("connector-test", busy ? "测试中…" : "测试连接", "refresh", "btn btn-tinted",
              `${target} data-connector-action="test" ${busy ? "disabled" : ""}`)
          : this.button("connector-copy-hook", "复制接收地址", "copy", "btn btn-tinted",
              `${target} data-connector-action="copy-hook"`)}
        ${this.button("connector-edit", "编辑", "pen", "btn btn-quiet", `${target} data-connector-action="edit"`)}
        ${this.button("connector-toggle", connection.enabled ? "停用" : "启用", "", "btn btn-quiet",
          `${target} data-connector-action="toggle"`)}
        ${connection.kind === "webhook"
          ? this.button("connector-reset-token", "重置令牌", "refresh", "btn btn-quiet",
              `${target} data-connector-action="reset-token"`) : ""}
        ${this.button("connector-delete", "删除", "trash", "btn btn-quiet menu-danger",
          `${target} data-connector-action="delete"`)}
      </div>
    </article>`;
  }
  listHtml() {
    if (!this.connections.length)
      return `<div class="empty connector-empty">${this.icon("plug")}<h3>还没有连接</h3>
        <p>从模板添加 GitHub、飞书等外部系统，或创建 Webhook 接收地址让外部系统把事件发过来。</p>
        ${this.button("connector-goto-add", "添加连接", "plus", "btn btn-primary", 'data-connector-action="goto-add"')}</div>`;
    const items = this.filtered();
    if (!items.length)
      return `<div class="empty connector-empty">${this.icon("search")}<h3>没有匹配的连接</h3>
        <p>换个关键词或清除筛选条件再看。</p></div>`;
    return `<div class="connector-grid">${items.map(connection => this.card(connection)).join("")}</div>`;
  }
  mineHtml() {
    return `<div class="connector-toolbar">
        <label class="connector-search">${this.icon("search")}
          <input class="input" type="search" data-connector-query placeholder="搜索连接名称或地址…"
            value="${e(this.query)}" aria-label="搜索连接" /></label>
        <select class="input" data-connector-status aria-label="按状态筛选">
          ${[["", "全部状态"], ["connected", "已连接"], ["error", "异常"], ["untested", "未测试"], ["disabled", "已停用"]]
            .map(([value, label]) => `<option value="${value}"${this.statusFilter === value ? " selected" : ""}>${label}</option>`).join("")}
        </select>
        <select class="input" data-connector-kind aria-label="按类型筛选">
          ${[["", "全部类型"], ["api", "API 连接"], ["webhook", "Webhook 入站"]]
            .map(([value, label]) => `<option value="${value}"${this.kindFilter === value ? " selected" : ""}>${label}</option>`).join("")}
        </select>
        ${this.button("connector-refresh", "刷新", "refresh", "btn", 'data-connector-action="refresh"')}
      </div>
      <div data-connector-list>${this.listHtml()}</div>`;
  }
  addHtml() {
    return `<p class="connector-note">模板只预填真实的 API 地址与鉴权方式，不代表已经连接；创建后点「测试连接」由服务端真实验证。</p>
      <div class="connector-grid connector-templates">${connectorTemplates.map(template => `
        <article class="connector-card connector-template-card">
          <div class="connector-card-head">
            <span class="tile-icon tone-${template.tone}">${this.icon(template.glyph)}</span>
            <div class="connector-card-title"><h3>${e(template.name)}</h3>
              <p>${template.kind === "webhook" ? "Webhook 入站" : "API 连接"}</p></div>
          </div>
          <p class="connector-card-meta">${e(template.description)}</p>
          ${template.baseUrl ? `<p class="connector-card-checked">${e(template.baseUrl)}</p>` : ""}
          <div class="connector-card-actions">
            ${this.button("connector-use-template", "使用模板", "arrow", "btn btn-tinted",
              `data-connector-action="use-template" data-template="${e(template.id)}"`)}
          </div>
        </article>`).join("")}</div>`;
  }
  logsHtml() {
    if (!this.logs.length)
      return `<div class="empty connector-empty">${this.icon("list")}<h3>暂无连接日志</h3>
        <p>连接测试与 Webhook 事件会在这里真实记录。</p></div>`;
    return `<div class="connector-log-list">${this.logs.map(log => `
      <article class="connector-log">
        <span class="connector-badge ${log.status === "success" ? "is-connected" : "is-error"}">
          ${log.status === "success" ? "成功" : "失败"}</span>
        <div class="connector-log-main">
          <p><strong>${e(log.connectionName)}</strong> · ${logKinds[log.kind] || e(log.kind)}
            ${log.httpStatus ? ` · HTTP ${log.httpStatus}` : ""}${log.latencyMs != null ? ` · ${log.latencyMs} ms` : ""}</p>
          ${log.detail ? `<p class="connector-log-detail">${e(log.detail)}</p>` : ""}
          ${log.payload ? `<pre class="connector-log-payload">${e(log.payload)}</pre>` : ""}
          ${log.source ? `<p class="connector-log-detail">来源 ${e(log.source)}</p>` : ""}
        </div>
        <time datetime="${e(log.createdAt)}">${dateLabel(log.createdAt)}</time>
      </article>`).join("")}</div>`;
  }
  render() {
    const usable = this.usable();
    const stats = [["全部连接", this.stats.total], ["已连接", this.stats.connected],
      ["异常", this.stats.error], ["已停用", this.stats.disabled]];
    const tabs = [["mine", "我的连接"], ["add", "添加连接"], ["logs", "连接日志"]];
    return `<div class="connector-page" data-connectors-root>
      <div class="page-intro connector-intro">
        <div><h1 tabindex="-1" id="page-title">${t("连接器")}</h1>
        <p class="connector-subtitle">与外部软件、系统之间的连接通道：调用外部 API，或接收外部系统发来的事件。</p></div>
        ${this.button("connector-add", "添加连接", "plus", "btn btn-primary",
          `data-connector-action="goto-add" ${usable ? "" : "disabled"}`)}
      </div>
      ${this.error ? `<div class="inline-alert"><div class="notice">${this.icon("info")}<span>${e(this.error)}</span></div>
        ${this.button("connector-refresh", t("重试"), "refresh", "btn", 'data-connector-action="refresh"')}</div>` : ""}
      ${!usable ? `<div class="notice">${this.icon("info")}<span>登录工作台后可以创建连接器。</span></div>`
        : !this.loaded ? '<p class="loading-line" role="status">正在读取连接…</p>' : `
      <div class="connector-stats">${stats.map(([label, value]) => `
        <article class="connector-stat"><strong>${value}</strong><span>${label}</span></article>`).join("")}
      </div>
      <div class="connector-tabs" role="tablist" aria-label="连接器">
        ${tabs.map(([id, label]) => `<button type="button" role="tab" data-connector-action="tab" data-tab="${id}"
          aria-selected="${this.tab === id}" class="connector-tab${this.tab === id ? " is-active" : ""}">${label}</button>`).join("")}
      </div>
      <section class="connector-panel">
        ${this.tab === "add" ? this.addHtml() : this.tab === "logs" ? this.logsHtml() : this.mineHtml()}
      </section>`}
    </div>`;
  }
  hookUrl(connection) {
    return new URL(apiUrl(connection.hookPath), location.href).href +
      "?token=" + encodeURIComponent(connection.hookToken || "");
  }
  editor(template = null, connection = null) {
    if (!this.usable()) throw new Error("请先登录工作台。");
    const kind = connection?.kind || template?.kind || "api";
    const value = (key, fallback = "") => e(connection?.[key] ?? template?.[key] ?? fallback);
    const authMode = connection?.authMode || template?.authMode || "bearer";
    const authField = (mode, html) => `<div data-auth-field="${mode}"${authMode === mode ? "" : " hidden"}>${html}</div>`;
    this.openDialog(connection ? "编辑连接" : "添加连接", `
      <form id="connector-form" class="dialog-body" data-kind="${kind}"
        ${connection ? `data-id="${e(connection.id)}"` : ""}>
        <input type="hidden" name="template" value="${e(connection?.template || template?.id || "")}" />
        ${connection ? "" : `<label>连接类型<select class="input" name="kind" data-connector-kind-select>
          <option value="api"${kind === "api" ? " selected" : ""}>API 连接（调用外部系统）</option>
          <option value="webhook"${kind === "webhook" ? " selected" : ""}>Webhook 入站（接收外部事件）</option>
        </select></label>`}
        <label>连接名称<input class="input" name="name" maxlength="80" required
          value="${connection ? e(connection.name) : e(template?.name || "")}" placeholder="例如 GitHub 主账号" /></label>
        <div data-kind-fields="api"${kind === "api" ? "" : " hidden"}>
          <label>服务地址<input class="input" name="baseUrl" type="url" maxlength="2000"
            value="${value("baseUrl")}" placeholder="https://api.example.com" /></label>
          <label>鉴权方式<select class="input" name="authMode" data-connector-auth-select>
            ${Object.entries(authLabels).map(([mode, label]) =>
              `<option value="${mode}"${authMode === mode ? " selected" : ""}>${label}</option>`).join("")}
          </select></label>
          ${authField("bearer", `<label>Bearer Token<input class="input" name="credential" type="password"
            maxlength="4096" autocomplete="off" spellcheck="false"
            placeholder="${connection?.hasCredential ? "已保存 " + e(connection.credentialMask) + "，留空不修改" : "填写令牌"}" /></label>`)}
          ${authField("apikey", `<label>请求头名称<input class="input" name="authHeader" maxlength="64"
            value="${value("authHeader", "X-API-Key")}" /></label>
            <label>API Key<input class="input" name="apiKey" type="password" maxlength="4096"
            autocomplete="off" spellcheck="false"
            placeholder="${connection?.hasCredential ? "已保存 " + e(connection.credentialMask) + "，留空不修改" : "填写 API Key"}" /></label>`)}
          ${authField("basic", `<label>用户名<input class="input" name="username" maxlength="200" autocomplete="off"
            placeholder="${connection?.hasCredential ? "留空不修改已保存凭据" : ""}" /></label>
            <label>密码<input class="input" name="password" type="password" maxlength="1000" autocomplete="off" /></label>`)}
          <label>测试路径<input class="input" name="testPath" maxlength="500" value="${value("testPath", "/")}"
            placeholder="/user" /></label>
          <p class="field-help">保存后点「测试连接」，服务端会真实请求「服务地址 + 测试路径」验证。
            公网地址请用 HTTPS，本机与局域网服务可用 HTTP；密钥加密保存在服务端，只显示掩码。</p>
        </div>
        <div data-kind-fields="webhook"${kind === "webhook" ? "" : " hidden"}>
          <p class="field-help">创建后生成专属接收地址与令牌。外部系统 POST 事件到该地址，
            或把令牌放在 X-Qiaozora-Hook-Token 请求头中，事件会记录到连接日志。</p>
        </div>
        ${template?.hint ? `<p class="field-help">${e(template.hint)}</p>` : ""}
        <p class="dialog-error" role="alert"></p>
        <div class="dialog-actions">${this.button("close-dialog", t("取消"), "", "btn")}
          <button class="btn btn-primary" type="submit">${connection ? t("保存") : "创建连接"}</button></div>
      </form>`);
    const form = this.dialog.querySelector("#connector-form");
    const syncFields = () => {
      const currentKind = form.elements.kind?.value || kind;
      form.querySelectorAll("[data-kind-fields]").forEach(node =>
        node.hidden = node.dataset.kindFields !== currentKind);
      const mode = form.elements.authMode?.value;
      form.querySelectorAll("[data-auth-field]").forEach(node =>
        node.hidden = node.dataset.authField !== mode);
    };
    form.addEventListener("change", syncFields);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const submit = form.querySelector('[type="submit"]');
      const data = Object.fromEntries(new FormData(form));
      if (data.apiKey) data.credential = data.apiKey;
      delete data.apiKey;
      submit.disabled = true;
      try {
        if (connection) {
          await this.post("/api/connectors/" + connection.id + "/update", data);
          this.toast("连接已保存");
        } else {
          await this.post("/api/connectors", data);
          this.toast(data.kind === "webhook" ? "Webhook 连接已创建，复制接收地址给外部系统" : "连接已创建，点测试连接验证");
          this.tab = "mine";
        }
        if (this.dialog.contains(form)) this.closeDialog();
        await this.load(true);
      } catch (error) {
        form.querySelector('[role="alert"]').textContent = error.message;
      } finally { submit.disabled = false; }
    });
  }
  async act(action, control) {
    const id = control.dataset.id;
    const connection = this.connections.find(item => item.id === id);
    if (action === "tab") {
      this.tab = control.dataset.tab;
      this.rerender();
      if (this.tab !== "add") await this.load(true);
      return;
    }
    if (action === "goto-add") { this.tab = "add"; this.rerender(); return; }
    if (action === "refresh") { await this.load(true); return; }
    if (action === "use-template") {
      this.editor(connectorTemplates.find(item => item.id === control.dataset.template));
      return;
    }
    if (!connection) return;
    if (action === "edit") { this.editor(templateOf(connection), connection); return; }
    if (action === "copy-hook") { await this.copy(this.hookUrl(connection)); return; }
    if (action === "test") {
      this.busyId = id; this.rerender();
      try {
        const result = await this.post("/api/connectors/" + id + "/test");
        const tested = result?.connection;
        this.toast(tested?.status === "connected"
          ? `连接正常（HTTP ${tested.httpStatus}，${tested.latencyMs} ms）`
          : tested?.error || "连接异常", tested?.status !== "connected");
      } finally { this.busyId = ""; await this.load(true); }
      return;
    }
    if (action === "toggle") {
      await this.post("/api/connectors/" + id + "/update", { enabled: !connection.enabled });
      this.toast(connection.enabled ? "连接已停用" : "连接已启用");
      await this.load(true);
      return;
    }
    if (action === "reset-token") {
      this.confirmDialog("重置接收令牌？", "旧令牌立即失效，外部系统需要改用新接收地址。", "重置令牌", async () => {
        const result = await this.post("/api/connectors/" + id + "/reset-token");
        await this.load(true);
        if (result?.connection) await this.copy(this.hookUrl(result.connection));
        this.toast("令牌已重置，新接收地址已复制");
      });
      return;
    }
    if (action === "delete") {
      this.confirmDialog("删除连接？", `将删除「${connection.name}」及其保存的凭据，连接日志保留。`, "删除", async () => {
        await this.post("/api/connectors/" + id + "/delete");
        this.toast("连接已删除");
        await this.load(true);
      });
    }
  }
  mount() {
    const root = this.host.querySelector("[data-connectors-root]");
    if (!root || root.dataset.bound) return;
    root.dataset.bound = "1";
    root.addEventListener("click", event => {
      const control = event.target.closest("[data-connector-action]");
      if (!control || control.disabled) return;
      void this.act(control.dataset.connectorAction, control)
        .catch(error => this.toast(error.message, true));
    });
    root.addEventListener("input", event => {
      if (!event.target.matches("[data-connector-query]")) return;
      this.query = event.target.value;
      const list = root.querySelector("[data-connector-list]");
      if (list) list.innerHTML = this.listHtml();
    });
    root.addEventListener("change", event => {
      if (event.target.matches("[data-connector-status]")) this.statusFilter = event.target.value;
      else if (event.target.matches("[data-connector-kind]")) this.kindFilter = event.target.value;
      else return;
      const list = root.querySelector("[data-connector-list]");
      if (list) list.innerHTML = this.listHtml();
    });
    void this.load();
  }
}
