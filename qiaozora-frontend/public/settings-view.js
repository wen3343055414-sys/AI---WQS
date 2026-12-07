import { escapeHtml as e } from "./core.js";
import { LANGUAGES, language, t } from "./locale.js";

const groups = [
  ["账号", [
    ["profile", "个人资料", "user"],
    ["security", "账号安全与登录", "shield"],
  ]],
  ["偏好设置", [
    ["appearance", "外观", "sun"],
    ["language", "语言选择", "languages"],
    ["notifications", "通知", "bell"],
  ]],
  ["数据与用量", [
    ["data", "数据管理", "layers"],
    ["plan", "套餐使用情况", "crown"],
  ]],
  ["帮助与更新", [
    ["help", "使用帮助", "help"],
    ["version", "版本与更新", "refresh"],
  ]],
];
const sections = new Map(groups.flatMap(([, items]) => items).map(([id, label]) => [id, label]));
const themes = [["light", "浅色"], ["dark", "深色"], ["glass", "玻璃"], ["system", "系统"]];
const backupInput = '<input type="file" id="backup-input" accept="application/json,.json" hidden />';
const number = value => value.toLocaleString(language);

export class SettingsView {
  constructor({ app, getSync, account, home, icon, button, heading, localAdminUrl }) {
    Object.assign(this, { app, getSync, account, home, icon, button, heading, localAdminUrl });
  }

  label(id) { return sections.get(id) || "设置"; }

  navigation(current) {
    const section = current === null || sections.has(current) ? current : "";
    const link = (id, label, icon) => {
      const active = section === id;
      return `<a class="nav-link${active ? " active" : ""}" href="#settings${id ? "/" + id : ""}" data-settings-section
        ${active ? 'aria-current="page"' : ""}>${this.icon(icon)}<span class="sidebar-nav-label">${t(label)}</span></a>`;
    };
    return `<nav class="page-sidebar-nav settings-navigation" aria-label="${t("设置分类")}">
      <div class="settings-navigation-top">${link("", "设置总览", "settings")}
        <button type="button" class="icon-button settings-sidebar-close" data-action="close-page-sidebar"
          aria-label="${t("关闭设置侧栏")}">${this.icon("close")}</button></div>
      ${groups.map(([label, items], index) => `<section class="settings-nav-group" aria-labelledby="settings-group-${index}">
        <h2 id="settings-group-${index}">${t(label)}</h2>
        ${items.map(item => link(...item)).join("")}
      </section>`).join("")}
    </nav>`;
  }

  render(id, theme) {
    const menu = `<button type="button" class="btn settings-section-menu" data-page-sidebar-trigger="settings"
      aria-controls="settings-sidebar" aria-expanded="false">${this.icon("menu")}${t("设置分类")}</button>`;
    if (!sections.has(id)) return this.heading("设置", menu) + `<div class="settings-grid">
      ${this.account.profileCard()}${this.account.securityCard()}${this.appearance(theme)}${this.language()}
      ${this.dataOverview()}${this.version()}
      <section class="settings-card help-settings"><h2>${this.icon("help")}${t("使用帮助")}</h2>
        <div class="settings-actions">${this.button("help", t("打开使用帮助"), "arrow")}</div></section>
    </div>`;
    const views = {
      profile: () => this.account.profileCard("头像与简介"),
      security: () => this.account.securityCard("登录与账号操作"),
      appearance: () => this.appearance(theme, "界面主题"),
      language: () => this.language("界面语言"),
      data: () => this.data(),
      notifications: () => this.notifications(),
      plan: () => this.plan(),
      help: () => this.help(),
      version: () => this.version("版本信息"),
    };
    return `<div class="settings-detail"><a class="settings-overview-link" href="#settings">${t("设置总览")}</a>
      ${this.heading(this.label(id), menu)}<div class="settings-detail-panels">${views[id]()}</div></div>`;
  }

  appearance(theme, label = "外观与偏好") {
    const choices = themes.map(([id, name]) => this.button("theme",
      `<span class="theme-preview" aria-hidden="true"></span><span>${t(name)}</span>${this.icon("check")}`,
      "", "theme-choice", `data-id="${id}" aria-pressed="${theme === id}"`)).join("");
    const title = label === "外观与偏好" ? `<strong id="theme-label">${t("界面主题")}</strong>` : "";
    return `<section class="settings-card settings-appearance" aria-labelledby="appearance-settings-title">
      <h2 id="appearance-settings-title">${this.icon("sun")}${t(label)}</h2>
      <div class="setting-row theme-setting">${title}
        <div class="theme-options" role="group" aria-label="${t("界面主题")}">${choices}</div>
      </div>
    </section>`;
  }

  language(label = "常规设置") {
    return `<section class="settings-card settings-general" aria-labelledby="general-settings-title">
      <h2 id="general-settings-title">${this.icon("languages")}${t(label)}</h2>
      <div class="setting-row">
        <label for="interface-language">${t("选择语言")}</label>
        <select id="interface-language" class="input">${Object.entries(LANGUAGES).map(([id, name]) =>
          `<option value="${id}" lang="${id}" ${language === id ? "selected" : ""}>${name}</option>`).join("")}</select>
      </div>
    </section>`;
  }

  backupActions() {
    return this.button("export-all", t("工作空间备份"), "download", "btn btn-tinted") +
      this.button("import-backup", t("恢复工作空间备份"), "upload");
  }

  dataOverview() {
    return `<section class="settings-card data-settings" aria-labelledby="data-settings-title">
      <h2 id="data-settings-title">${this.icon("download")}${t("数据管理")}</h2>
      <div class="settings-actions">
        <a class="btn" href="#tasks">${this.icon("history")}${t("历史对话")}</a>
        <a class="btn" href="#knowledge">${this.icon("book")}${t("资料空间")}</a>${this.backupActions()}
      </div>
      <div class="data-settings-footer"><a class="btn" href="#recycle-bin">${this.icon("trash")}${t("回收站")}</a></div>
      ${backupInput}
    </section>`;
  }

  data() {
    const entries = [
      ["tasks", "历史对话", "查找与导出已保存的会话。", "history"],
      ["knowledge", "资料空间", "查看和管理工作空间里的文件。", "book"],
      ["recycle-bin", "回收站", "恢复仍在保留期内的已删除项目。", "trash"],
    ];
    return `<section class="settings-card" aria-labelledby="workspace-data-title">
      <h2 id="workspace-data-title">${this.icon("layers")}${t("工作空间数据")}</h2>
      <div class="settings-link-list">${entries.map(([page, label, description, icon]) => `<a class="settings-link-row" href="#${page}">
        ${this.icon(icon)}<span><strong>${t(label)}</strong><small>${t(description)}</small></span>${this.icon("chevron")}</a>`).join("")}</div>
    </section><section class="settings-card" aria-labelledby="backup-settings-title">
      <h2 id="backup-settings-title">${this.icon("download")}${t("备份与恢复")}</h2>
      <p>${t("下载工作空间的 JSON 备份，或上传备份并确认恢复。备份不含回收站、账号、套餐、订单、用量、插件凭据、办公文件和资料原文件。")}</p>
      <div class="settings-actions">${this.backupActions()}</div>${backupInput}
    </section>`;
  }

  notifications() {
    return `<section class="settings-card settings-inbox" data-home-notice-list aria-label="${t("通知列表")}"></section>
      <section class="settings-card" aria-labelledby="notice-preferences-title">
        <h2 id="notice-preferences-title">${this.icon("bell")}${t("通知偏好")}</h2>
        <p>${t("选择在此浏览器的首页和设置中显示哪些通知。")}</p>
        <div class="settings-notice-options">${this.home.noticePreferences()}</div>
      </section>`;
  }

  plan() {
    return `<section class="settings-card settings-plan" aria-labelledby="plan-settings-title">
      <div class="settings-card-heading"><h2 id="plan-settings-title">${this.icon("crown")}${t("当前套餐")}</h2>
        <button type="button" class="btn btn-tinted" data-home-budget>${this.icon("crown")}${t("升级套餐")}</button></div>
      <div data-settings-plan-usage aria-live="polite"><p class="settings-status">${t("正在读取套餐…")}</p></div>
    </section><section class="settings-card settings-monthly-usage" aria-labelledby="monthly-usage-title">
      <div class="settings-card-heading"><h2 id="monthly-usage-title">${this.icon("chart")}${t("本月 Token 用量")}</h2>
        <a class="btn" href="#usage">${this.icon("arrow")}${t("模型用量")}</a></div>
      <div data-home-quota="usage">${this.home.quota(true)}</div>
    </section>`;
  }

  async loadPlanUsage(retry = false) {
    const panel = this.app.querySelector("[data-settings-plan-usage]");
    if (!panel || panel.dataset.state === "loading" || (panel.dataset.state && !retry)) return;
    const sync = this.getSync();
    if (!sync?.authenticated) {
      panel.innerHTML = `<p class="settings-status">${t("登录后可以查看工作台套餐。")}</p>`;
      return;
    }
    const cycle = sync.authCycle;
    const active = () => panel.isConnected && sync.authenticated && sync.authCycle === cycle;
    panel.dataset.state = "loading";
    panel.innerHTML = `<p class="settings-status">${t("正在读取套餐…")}</p>`;
    try {
      const report = await this.home.readPlanUsage(retry);
      if (!active() || !report) return;
      const { plan, day } = report;
      const limit = day.limit;
      const count = number(day.calls);
      const tier = t(plan.tier);
      const name = plan.name === plan.tier ? tier : plan.name;
      panel.innerHTML = `<div class="settings-plan-summary"><strong>${e(name)}</strong>
        ${name === tier ? "" : `<span class="settings-plan-tier">${e(tier)}</span>`}</div>
        <div class="settings-usage-heading"><span>${t("今日模型调用")}</span><time datetime="${e(day.date)}">${e(day.date)} · ${t("北京时间")}</time></div>
        <div class="settings-usage-value"><strong>${count}</strong><span>${limit === null ? t("不限") : `/ ${number(limit)}`}</span></div>
        ${limit > 0 ? `<progress class="home-quota-progress" max="${limit}" value="${Math.min(day.calls, limit)}" aria-label="${t("每日调用额度")}"></progress>` : ""}
        <div class="settings-usage-footer">${limit === null ? "" : `<span>${t("今日剩余调用")} <strong>${number(Math.max(0, limit - day.calls))}</strong></span>`}
          ${this.button("refresh-plan-usage", t("刷新用量"), "refresh", "btn btn-quiet")}</div>`;
      panel.dataset.state = "loaded";
    } catch {
      if (!active()) return;
      panel.dataset.state = "failed";
      panel.innerHTML = `<p class="settings-status" role="status">${t("暂时无法读取套餐用量。")}</p>
        ${this.button("refresh-plan-usage", t("重试"), "refresh", "btn")}`;
    } finally {
      if (panel.dataset.state === "loading") delete panel.dataset.state;
      if (retry && active()) panel.querySelector("button")?.focus({ preventScroll: true });
    }
  }

  help() {
    const guides = [
      ["发起新对话", "选择模型并发送消息。工作台会自动保存会话，方便稍后继续。", "new-chat", "新对话"],
      ["连接模型", "在模型广场查看已接入的模型，并通过接入设置管理服务商。", "models", "模型广场"],
      ["管理任务与资料", "在任务中记录待办，在资料空间查找对话生成的文件。", "knowledge", "资料空间"],
      ["查看模型用量", "在模型用量查看调用次数、Token、成功率与请求明细。", "usage", "模型用量"],
    ];
    return `<section class="settings-card" aria-labelledby="settings-guide-title">
      <h2 id="settings-guide-title">${this.icon("book")}${t("快速入门")}</h2>
      <div class="settings-link-list">${guides.map(([title, detail, page, label]) => `<details class="settings-help-topic">
        <summary>${t(title)}${this.icon("down")}</summary>
        <p>${t(detail)}</p><a class="btn btn-quiet" href="#${page}">${t(label)}${this.icon("arrow")}</a>
      </details>`).join("")}</div>
    </section><section class="settings-card" aria-labelledby="settings-shortcuts-title">
      <h2 id="settings-shortcuts-title">${this.icon("search")}${t("键盘快捷键")}</h2>
      <div class="setting-row"><span>${t("搜索工作空间")}</span><kbd>Ctrl / ⌘ + K</kbd></div>
      <div class="setting-row"><span>${t("关闭弹窗")}</span><kbd>Esc</kbd></div>
    </section>`;
  }

  version(label = "版本与更新") {
    const updateUrl = this.localAdminUrl("deployment");
    return `<section class="settings-card settings-version" aria-labelledby="version-settings-title">
      <h2 id="version-settings-title">${this.icon("refresh")}${t(label)}</h2>
      <div class="setting-row"><strong>${t("当前版本")}</strong><code data-server-version>${e(this.getSync()?.versionText ?? "—")}</code></div>
      <div class="setting-row"><strong>${t("更新版本")}</strong>
        ${updateUrl ? `<a class="btn" href="${e(updateUrl)}" target="_blank" rel="noopener noreferrer">${this.icon("external")}${t("检查更新")}</a>` :
          this.button("check-version", t("检查版本"), "refresh")}
      </div>
    </section>`;
  }
}
