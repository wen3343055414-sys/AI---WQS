import { escapeHtml as e } from "./core.js";
import { language, t } from "./locale.js";
import { usageDate } from "./usage-core.js";

const spaces = { personal: "个人空间", team: "创作团队空间" };
const storagePrefix = "qiaozora.home.preferences.v1.";
const number = value => Number(value).toLocaleString(language);
const price = cents => new Intl.NumberFormat(language, { style: "currency", currency: "CNY" }).format(cents / 100);
const orderStates = { pending: "待处理", paid: "已支付", requested: "退款申请中", approved: "退款审核通过",
  refunded: "已退款", cancelled: "已取消" };
const noticeKinds = { announcement: "网站公告", version: "版本更新提醒", due: "任务到期提醒", failed: "对话失败提醒" };
const validBudget = value => Number.isSafeInteger(value) && value > 0;

export class HomeControls {
  constructor({ app, dialog, icon, button, getSync, getProfile, getNotices, render, openDialog, closeDialog, toast }) {
    Object.assign(this, { app, dialog, icon, button, getSync, getProfile, getNotices, render, openDialog, closeDialog, toast });
    this.clear();
    document.addEventListener("click", event => this.click(event));
    this.app.addEventListener("change", event => {
      const kind = event.target.dataset.noticePreference;
      if (!Object.hasOwn(noticeKinds, kind)) return;
      const muted = new Set(this.preferences().muted);
      if (event.target.checked) muted.delete(kind);
      else muted.add(kind);
      this.save({ muted: [...muted] });
      this.paintNotices();
    });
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
    this.prefs = { space: "personal", budget: null, read: [], muted: [] };
    this.usage = null;
    this.checkedAt = 0;
    this.request = null;
    this.planReport = null;
    this.planCheckedAt = 0;
    this.planRequest = null;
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
      if (Array.isArray(saved?.muted)) this.prefs.muted = Object.keys(noticeKinds).filter(kind => saved.muted.includes(kind));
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
  quota(showUsage = false) {
    const budget = this.preferences().budget;
    const used = this.usage?.month === usageDate().slice(0, 7) ? this.usage.count : null;
    const text = used == null ? "—" : number(used);
    const quota = budget ? `${text} / ${number(budget)}` : text;
    const label = showUsage ? (budget ? "本月用量 / 预算" : "本月已用") : "本月额度";
    return `<div class="home-quota-label"><span>${t(label)}</span><strong>${quota} <small>Token</small></strong></div>
      ${budget && used != null ? `<progress class="home-quota-progress" max="${budget}" value="${Math.min(used, budget)}" aria-label="${t("月度预算使用进度")}"></progress>` :
        `<div class="home-quota-track"></div><small class="home-quota-caption">${t(budget ? "暂无用量数据" : "未设置预算")}</small>`}`;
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
  noticePreferences() {
    const { muted } = this.preferences();
    return Object.entries(noticeKinds).map(([kind, label]) => `<label class="settings-notice-option">
      <span>${t(label)}</span><input type="checkbox" data-notice-preference="${kind}" ${muted.includes(kind) ? "" : "checked"}>
    </label>`).join("");
  }
  visibleNotices() {
    const { muted } = this.preferences();
    return this.getNotices().filter(item => !muted.includes(item.id.split(":", 1)[0])).slice(0, 12);
  }
  noticeMarkup(notices, read, title, unread) {
    return `<header class="home-menu-heading"><h2 tabindex="-1">${t(title)}</h2>
      <button type="button" class="home-menu-text" data-home-read-all ${unread ? "" : "disabled"}>${t("全部已读")}</button></header>
      ${notices.length ? `<ul class="home-notice-list">${notices.map(item => {
        const body = `${this.icon(item.icon)}<span><strong>${e(item.title)}</strong><small>${e(item.description)}</small></span>
          ${read.has(item.id) ? "" : `<span class="home-notice-dot" role="img" aria-label="${t("未读")}"></span>`}`;
        const data = `data-home-notice="${e(item.id)}"`;
        const control = item.href ? `<a class="home-menu-item" href="${e(item.href)}" ${data}>${body}</a>` :
          this.button(item.todo ? "edit-todo" : "home-announcement", body, "", "home-menu-item",
            item.todo ? `${data} data-id="${e(item.todo)}"` : data);
        return `<li>${control}</li>`;
      }).join("")}</ul>` : `<p class="home-menu-empty">${t("暂无通知")}</p>`}`;
  }
  paintNotices() {
    const panels = this.app.querySelectorAll("[data-home-notice-list]");
    if (!panels.length) return;
    const read = new Set(this.preferences().read);
    const notices = this.visibleNotices();
    const signature = JSON.stringify([language, notices, [...read]]);
    const unread = notices.filter(item => !read.has(item.id)).length;
    for (const panel of panels) {
      if (panel.dataset.signature === signature) continue;
      panel.dataset.signature = signature;
      const host = panel.closest("[data-home-notifications]");
      if (host) {
        const badge = host.querySelector("[data-home-unread]");
        badge.hidden = !unread;
        badge.textContent = String(unread);
        host.querySelector("summary").setAttribute("aria-label", unread ? `${t("通知")} · ${unread} ${t("条未读")}` : t("通知"));
      }
      panel.innerHTML = this.noticeMarkup(notices, read, host ? "通知" : "通知列表", unread);
    }
  }
  refresh() {
    const toolbar = this.app.querySelector("[data-home-toolbar]");
    if (toolbar && toolbar.dataset.homeToolbar !== this.space) { this.render(); return; }
    this.paintNotices();
    this.refreshQuota();
  }
  refreshQuota() {
    const sync = this.getSync();
    if (!sync?.authenticated || !document.querySelector("[data-home-quota], [data-home-budget-summary]")) return;
    this.preferences();
    if (this.request) return;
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
    for (const quota of document.querySelectorAll("[data-home-quota]")) quota.innerHTML = this.quota(quota.dataset.homeQuota === "usage");
    const summary = this.dialog.querySelector("[data-home-budget-summary]");
    if (summary) summary.innerHTML = this.quota();
  }
  async readPlanUsage(force = false) {
    const sync = this.getSync();
    this.preferences();
    if (!sync?.authenticated) return null;
    if (this.planRequest) return this.planRequest;
    if (!force && this.planReport?.day?.date === usageDate() && Date.now() - this.planCheckedAt < 15000) return this.planReport;
    const cycle = sync.authCycle;
    const request = sync.request("/api/platform/plan-usage").then(report => {
      if (this.planRequest !== request || !sync.authenticated || sync.authCycle !== cycle) return null;
      this.planCheckedAt = Date.now();
      return this.planReport = report;
    }).finally(() => {
      if (this.planRequest === request) this.planRequest = null;
    });
    this.planRequest = request;
    return request;
  }
  openPlanDialog() {
    this.openDialog(t("升级套餐"), `<div class="dialog-body home-plan-dialog">
      <section data-home-plans aria-live="polite"><p class="home-plan-status">${t("正在读取套餐…")}</p></section>
      <form class="home-budget-form" data-home-budget-form>
      <h3>${t("本月用量预算")}</h3>
      <p class="home-plan-status">${t("此预算用于本浏览器的 Token 用量跟踪。")}</p>
      <div class="home-budget-summary" data-home-budget-summary>${this.quota()}</div>
      <label>${t("月度 Token 预算")}<input class="input" type="number" name="budget" min="1" step="1" max="${Number.MAX_SAFE_INTEGER}"
        value="${this.preferences().budget || ""}" placeholder="${t("留空清除预算")}"></label>
      <p class="dialog-error" role="alert"></p><div class="dialog-actions">
        <a class="btn" href="#usage">${this.icon("chart")}${t("模型用量")}</a>
        <button class="btn btn-primary" type="submit">${t("保存预算")}</button></div></form></div>`, "home-plan-modal");
    this.refreshQuota();
    void this.loadPlans(this.dialog.querySelector("[data-home-plans]"));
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
  async loadPlans(panel) {
    const sync = this.getSync();
    if (!sync?.authenticated) {
      panel.innerHTML = `<p class="home-plan-status">${t("登录后可以查看工作台套餐。")}</p>`;
      return;
    }
    const cycle = sync.authCycle;
    const active = () => panel.isConnected && this.dialog.open && sync.authenticated && sync.authCycle === cycle;
    try {
      const [plans, orders] = await Promise.all([sync.request("/api/platform/plans"), sync.request("/api/platform/orders")]);
      if (!active()) return;
      const pending = new Set(orders.filter(order => order.status === "pending").map(order => order.product));
      panel.innerHTML = `<h3>${t("可用套餐")}</h3>
        <form data-home-plan-form>
          <div class="home-plan-options">${plans.map(plan => {
            const status = plan.id === "free" ? t("基础套餐") : pending.has(plan.name) ? t("已有待处理订单") : "";
            const tag = status ? "div" : "label";
            return `<${tag} class="home-plan-option">
              ${status ? "" : `<input type="radio" name="planId" value="${e(plan.id)}" required>`}
              <span><strong>${e(plan.name)}</strong><small>${t("每日调用额度")} · ${plan.quota ? number(plan.quota) : t("不限")}</small>
              ${plan.description ? `<small>${e(plan.description)}</small>` : ""}</span>
              <span class="home-plan-value"><strong>${price(plan.amount)}</strong>${status ? `<small>${status}</small>` : ""}</span>
            </${tag}>`;
          }).join("") || `<p class="home-plan-status">${t("暂无已启用的套餐")}</p>`}</div>
          ${plans.some(plan => plan.id !== "free" && !pending.has(plan.name)) ? `<div class="home-plan-order">
            <p class="home-plan-status">${t("提交后由工作台管理员确认订单。")}</p>
            <button type="submit" class="btn btn-primary">${t("提交升级订单")}</button></div>` : ""}
          <p class="dialog-error" role="alert"></p>
        </form>
        ${orders.length ? `<div class="home-order-list"><h3>${t("最近订单")}</h3><ul>${orders.slice(0, 4).map(order =>
          `<li><span><strong>${e(order.product)}</strong><small>${e(order.id)}</small></span>
            <span>${e(t(orderStates[order.status] || order.status))} · ${price(order.amount)}</span></li>`).join("")}</ul></div>` : ""}`;
      const form = panel.querySelector("[data-home-plan-form]");
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const control = form.querySelector('[type="submit"]');
        const planId = new FormData(form).get("planId");
        if (!control || control.disabled || !planId || !active()) return;
        control.disabled = true;
        try {
          await sync.request("/api/platform/orders", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ planId }) });
          if (!active()) return;
          this.toast(t("升级订单已提交"));
          await this.loadPlans(panel);
        } catch (error) {
          if (active()) form.querySelector("[role=alert]").textContent = error.message;
        } finally { control.disabled = false; }
      });
    } catch {
      if (active()) panel.innerHTML = `<p class="home-plan-status" role="status">${t("暂时无法读取套餐，请稍后再试。")}</p>`;
    }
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
      const panel = event.target.closest("[data-home-notice-list]");
      const ids = notice ? [notice] : this.visibleNotices().map(item => item.id);
      this.save({ read: [...new Set([...ids, ...this.preferences().read])].slice(0, 100) });
      this.paintNotices();
      const summary = panel?.closest("[data-home-notifications]")?.querySelector("summary");
      const item = notice && [...panel.querySelectorAll("[data-home-notice]")].find(control => control.dataset.homeNotice === notice);
      (summary || item || panel?.querySelector("h2"))?.focus({ preventScroll: true });
      const announcement = notice && this.getNotices().find(item => item.id === notice && item.body);
      if (announcement) this.openDialog(announcement.title, `<div class="dialog-body"><p class="home-notice-body">${e(announcement.body)}</p></div>`);
    }
    if (event.target.closest("[data-home-budget]")) this.openPlanDialog();
  }
};
