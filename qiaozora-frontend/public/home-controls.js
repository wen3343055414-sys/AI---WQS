import { escapeHtml as e } from "./core.js";
import { language, t } from "./locale.js";
import { usageDate } from "./usage-core.js";

const spaces = { personal: "个人空间", team: "创作团队空间" };
const storagePrefix = "qiaozora.home.preferences.v1.";
const number = value => Number(value).toLocaleString(language);
const validBudget = value => Number.isSafeInteger(value) && value > 0;

export class HomeControls {
  constructor({ app, dialog, icon, button, getSync, getProfile, getNotices, render, openDialog, closeDialog, toast }) {
    Object.assign(this, { app, dialog, icon, button, getSync, getProfile, getNotices, render, openDialog, closeDialog, toast });
    this.clear();
    document.addEventListener("click", event => this.click(event));
    this.app.addEventListener("keydown", event => {
      const menu = event.target.closest("[data-home-menu][open]");
      if (!menu || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      menu.open = false;
      menu.querySelector("summary").focus();
    });
  }
  clear() {
    this.scope = "";
    this.prefs = { space: "personal", budget: null, read: [] };
    this.usage = null;
    this.checkedAt = 0;
    this.request = null;
  }
  preferences() {
    const sync = this.getSync();
    const scope = sync?.authenticated ? sync.identity : sync?.mode === "local" ? "browser" : "";
    if (scope === this.scope) return this.prefs;
    this.clear();
    this.scope = scope;
    if (!scope) return this.prefs;
    try {
      const saved = JSON.parse(localStorage.getItem(storagePrefix + scope));
      if (Object.hasOwn(spaces, saved?.space)) this.prefs.space = saved.space;
      if (validBudget(saved?.budget)) this.prefs.budget = saved.budget;
      if (Array.isArray(saved?.read)) this.prefs.read = saved.read.filter(id => typeof id === "string").slice(0, 100);
    } catch { /* Preferences remain usable in this tab. */ }
    return this.prefs;
  }
  save(values) {
    Object.assign(this.preferences(), values);
    if (this.scope) {
      try { localStorage.setItem(storagePrefix + this.scope, JSON.stringify(this.prefs)); } catch { /* Tab state still applies. */ }
    }
  }
  get space() { return this.preferences().space; }
  get spaceLabel() { return t(spaces[this.space]); }
  avatar() {
    const { name, image } = this.getProfile();
    return image ? `<img src="${e(image)}" alt="" width="40" height="40">` : e(Array.from(name)[0] || "我");
  }
  header() {
    const search = t("搜索模型、对话、智能体、模板…");
    const profile = this.getProfile();
    return `<div class="home-toolbar" data-home-toolbar="${this.space}">
      <div class="home-toolbar-actions home-toolbar-leading">
        <details class="home-dropdown home-space" name="home-toolbar-menu" data-home-menu>
          <summary class="home-tool" aria-label="${t("切换空间")}"><span class="home-space-dot"></span><strong>${this.spaceLabel}</strong>${this.icon("down")}</summary>
          <div class="home-menu home-space-menu">${Object.entries(spaces).map(([id, name]) =>
            `<button type="button" class="home-menu-item" data-home-space="${id}" aria-pressed="${id === this.space}">${t(name)}
              ${id === this.space ? this.icon("check") : ""}</button>`).join("")}</div>
        </details>
        <button type="button" class="home-tool home-toolbar-search" data-action="open-search" aria-label="${search}">
          ${this.icon("search")}<span>${search}</span><kbd aria-hidden="true">${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd></button>
      </div>
      <div class="home-toolbar-actions">
        ${this.button("help", "", "help", "home-tool home-icon-tool", `aria-label="${t("使用帮助")}" title="${t("使用帮助")}"`)}
        <details class="home-dropdown" name="home-toolbar-menu" data-home-menu data-home-notifications>
          <summary class="home-tool home-icon-tool" aria-label="${t("通知")}" title="${t("通知")}">${this.icon("bell")}
            <span class="home-unread" data-home-unread hidden></span></summary>
          <section class="home-menu home-notification-menu" aria-label="${t("通知")}" data-home-notice-list></section>
        </details>
        <details class="home-dropdown" name="home-toolbar-menu" data-home-menu>
          <summary class="home-tool home-avatar home-account-trigger" aria-label="${t("账号菜单")}" title="${t("账号菜单")}" data-home-avatar>${this.avatar()}</summary>
          <div class="home-menu home-account-menu"><header><strong data-home-name>${e(profile.name)}</strong>
            <small>${this.spaceLabel}</small></header>
            <a class="home-menu-item" href="#settings">${this.icon("user")}${t("个人资料")}</a>
            ${this.getSync()?.authenticated ? `<button class="home-menu-item" type="button" data-sync="logout">${this.icon("logout")}${t("退出当前账号")}</button>` : ""}</div>
        </details>
      </div>
    </div>`;
  }
  quota() {
    const budget = this.preferences().budget;
    const used = this.usage?.count;
    const text = used == null ? "—" : number(used);
    const quota = budget ? `${text} / ${number(budget)}` : text;
    return `<div class="home-quota-label"><span>${t("本月额度")}</span><strong>${quota} <small>Token</small></strong></div>
      ${budget && used != null ? `<progress class="home-quota-progress" max="${budget}" value="${Math.min(used, budget)}" aria-label="${t("月度预算使用进度")}"></progress>` :
        `<div class="home-quota-track"></div><small class="home-quota-caption">${t(budget ? "暂无用量数据" : "未设置预算")}</small>`}`;
  }
  sidebarQuota() {
    return `<section class="home-sidebar-quota" aria-label="${t("本月额度")}">
      <div data-home-quota>${this.quota()}</div>
      <button type="button" class="home-upgrade" data-home-budget>${this.icon("crown")}${t("升级套餐")}</button>
    </section>`;
  }
  sidebarProfile() {
    return `<a href="#settings" class="home-sidebar-account" aria-label="${t("个人资料")}">
      <span class="home-avatar" aria-hidden="true" data-home-avatar>${this.avatar()}</span>
      <span class="home-sidebar-account-copy"><strong data-home-name>${e(this.getProfile().name)}</strong><small>${this.spaceLabel}</small></span>
    </a>`;
  }
  paintProfile() {
    const profile = this.getProfile();
    for (const target of this.app.querySelectorAll("[data-home-name]")) target.textContent = profile.name;
    const avatar = this.avatar();
    for (const target of this.app.querySelectorAll("[data-home-avatar]")) {
      if (target.innerHTML !== avatar) target.innerHTML = avatar;
    }
  }
  paintNotices() {
    const host = this.app.querySelector("[data-home-notifications]");
    if (!host) return;
    const read = new Set(this.preferences().read);
    const notices = this.getNotices();
    const signature = JSON.stringify([language, notices, [...read]]);
    const panel = host.querySelector("[data-home-notice-list]");
    if (panel.dataset.signature === signature) return;
    panel.dataset.signature = signature;
    const unread = notices.filter(item => !read.has(item.id)).length;
    const badge = host.querySelector("[data-home-unread]");
    badge.hidden = !unread;
    badge.textContent = String(unread);
    host.querySelector("summary").setAttribute("aria-label", unread ? `${t("通知")} · ${unread} ${t("条未读")}` : t("通知"));
    panel.innerHTML = `<header class="home-menu-heading"><h2>${t("通知")}</h2>
      <button type="button" class="home-menu-text" data-home-read-all ${unread ? "" : "disabled"}>${t("全部已读")}</button></header>
      ${notices.length ? `<ul class="home-notice-list">${notices.map(item => {
        const body = `${this.icon(item.icon)}<span><strong>${e(item.title)}</strong><small>${e(item.description)}</small></span>
          ${read.has(item.id) ? "" : `<span class="home-notice-dot" role="img" aria-label="${t("未读")}"></span>`}`;
        const data = `data-home-notice="${e(item.id)}"`;
        return `<li>${item.href ? `<a class="home-menu-item" href="${e(item.href)}" ${data}>${body}</a>` :
          this.button("edit-todo", body, "", "home-menu-item", `${data} data-id="${e(item.todo)}"`)}</li>`;
      }).join("")}</ul>` : `<p class="home-menu-empty">${t("暂无通知")}</p>`}`;
  }
  refresh() {
    const toolbar = this.app.querySelector("[data-home-toolbar]");
    if (!toolbar) return;
    if (toolbar.dataset.homeToolbar !== this.space) { this.render(); return; }
    this.paintNotices();
    const sync = this.getSync();
    if (!sync?.authenticated || this.request) return;
    const date = usageDate(), scope = this.scope;
    if (this.usage?.month === date.slice(0, 7) && Date.now() - this.checkedAt < 30000) return;
    if (Date.now() - this.checkedAt < 10000) return;
    this.checkedAt = Date.now();
    const request = sync.request("/api/model-usage?period=month&date=" + date);
    this.request = request;
    void request.then(report => {
      if (this.request !== request || this.scope !== scope || !sync.authenticated || sync.identity !== scope) return;
      const count = report.total?.totalTokens;
      this.usage = Number.isSafeInteger(count) && count >= 0 ? { count, month: date.slice(0, 7) } : null;
    }).catch(() => {
      if (this.request === request) this.usage = null;
    }).finally(() => {
      if (this.request !== request) return;
      this.request = null;
      this.paintQuota();
    });
  }
  paintQuota() {
    for (const quota of this.app.querySelectorAll("[data-home-quota]")) quota.innerHTML = this.quota();
    const summary = this.dialog.querySelector("[data-home-budget-summary]");
    if (summary) summary.innerHTML = this.quota();
  }
  editBudget() {
    this.openDialog(t("升级套餐"), `<form class="dialog-body" data-home-budget-form>
      <p>${t("套餐由工作台管理员管理。你也可以在此设置本浏览器的月度用量预算。")}</p>
      <div class="home-budget-summary" data-home-budget-summary>${this.quota()}</div>
      <label>${t("月度 Token 预算")}<input class="input" type="number" name="budget" min="1" step="1" max="${Number.MAX_SAFE_INTEGER}"
        value="${this.preferences().budget || ""}" placeholder="${t("留空清除预算")}"></label>
      <p class="dialog-error" role="alert"></p><div class="dialog-actions">
        <a class="btn" href="#usage">${this.icon("chart")}${t("模型用量")}</a>
        <button class="btn btn-primary" type="submit">${t("保存预算")}</button></div></form>`);
    const form = this.dialog.querySelector("[data-home-budget-form]");
    form.addEventListener("submit", event => {
      event.preventDefault();
      const value = form.elements.budget.value;
      const budget = value === "" ? null : Number(value);
      if (budget !== null && !validBudget(budget)) {
        form.querySelector("[role=alert]").textContent = t("请输入有效的月度 Token 预算。");
        return;
      }
      this.save({ budget });
      this.paintQuota();
      this.closeDialog();
      this.toast(t("月度预算已保存"));
    });
  }
  click(event) {
    for (const menu of this.app.querySelectorAll("[data-home-menu][open]")) {
      if (!menu.contains(event.target) || event.target.closest(".home-menu-item")) menu.open = false;
    }
    const space = event.target.closest("[data-home-space]")?.dataset.homeSpace;
    if (Object.hasOwn(spaces, space)) {
      this.save({ space });
      this.render();
      this.app.querySelector(".home-space summary")?.focus({ preventScroll: true });
    }
    const notice = event.target.closest("[data-home-notice]")?.dataset.homeNotice;
    const all = event.target.closest("[data-home-read-all]");
    if (notice || all) {
      const ids = notice ? [notice] : this.getNotices().map(item => item.id);
      this.save({ read: [...new Set([...ids, ...this.preferences().read])].slice(0, 100) });
      this.paintNotices();
      if (all) this.app.querySelector("[data-home-notifications] summary")?.focus();
    }
    if (event.target.closest("[data-home-budget]")) this.editBudget();
  }
};
