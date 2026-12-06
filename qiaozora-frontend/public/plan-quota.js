import { language, t } from "./locale.js";

const triggerSelector = "[data-plan-quota-trigger]";

export class PlanQuotaPopover {
  constructor({ app, dialog, icon, home, getSync, viewPlan }) {
    Object.assign(this, { app, dialog, icon, home, getSync, viewPlan });
    this.pinned = false;
    this.panel = document.createElement("section");
    this.panel.id = "plan-quota-popup";
    this.panel.className = "plan-quota-popup";
    this.panel.setAttribute("role", "dialog");
    this.panel.setAttribute("aria-labelledby", "plan-quota-title");
    this.panel.hidden = true;
    app.after(this.panel);

    document.addEventListener("pointerover", event => {
      if (event.pointerType !== "mouse" || !this.contains(event.target)) return;
      clearTimeout(this.closeTimer);
      if (event.target.closest(triggerSelector) && !this.contains(event.relatedTarget)) this.show();
    });
    document.addEventListener("pointerout", event => {
      if (event.pointerType !== "mouse" || this.panel.hidden || this.pinned ||
          !this.contains(event.target) || this.contains(event.relatedTarget)) return;
      this.closeTimer = setTimeout(() => {
        if (!this.panel.contains(document.activeElement)) this.close();
      }, 220);
    });
    document.addEventListener("click", event => this.click(event));
    window.addEventListener("resize", () => this.align());
    this.panel.addEventListener("focusout", event => {
      if (event.relatedTarget && !this.contains(event.relatedTarget) && !this.panel.matches(":hover")) this.close();
    });
  }

  get trigger() { return this.app.querySelector(triggerSelector); }

  contains(target) { return target instanceof Node && (this.panel.contains(target) || this.trigger?.contains(target)); }

  sidebarButton() {
    const label = t("套餐与额度");
    return `<button type="button" class="nav-link sidebar-plan-trigger" data-plan-quota-trigger aria-label="${label}"
      aria-haspopup="dialog" aria-controls="plan-quota-popup" aria-expanded="false">
      ${this.icon("crown")}<span class="sidebar-nav-label">${label}</span><span class="sidebar-disclosure">${this.icon("chevron")}</span>
    </button>`;
  }

  syncSidebar(visible) {
    if (!visible) this.close();
    else {
      this.trigger?.setAttribute("aria-expanded", String(!this.panel.hidden));
      this.align();
    }
  }

  align() {
    if (this.panel.hidden) return;
    const top = this.trigger?.getBoundingClientRect().top;
    if (top != null) this.panel.style.setProperty("--plan-quota-mobile-bottom", `${Math.ceil(innerHeight - top + 8)}px`);
  }

  show() {
    const trigger = this.trigger;
    if (!trigger || document.body.classList.contains("server-locked") || trigger.closest("[inert]") || this.dialog.open) return;
    if (!this.panel.hidden) return;
    this.panel.innerHTML = `<header class="plan-quota-header">
        <span class="plan-quota-icon">${this.icon("crown")}</span>
        <div><h2 id="plan-quota-title">${t("套餐与额度")}</h2>
          <p data-plan-quota-name aria-live="polite">${t("正在读取套餐…")}</p></div>
        <button type="button" class="plan-quota-close icon-button" data-plan-quota-close
          aria-label="${t("关闭套餐与额度")}">${this.icon("close")}</button>
      </header>
      <div class="plan-quota-metrics">
        <div class="plan-quota-daily"><span>${t("今日模型调用")}</span><strong data-plan-quota-calls>—</strong></div>
        <div class="plan-quota-monthly" data-home-quota="usage">${this.home.quota(true)}</div>
      </div>
      <footer class="plan-quota-actions">
        <a class="btn" href="#settings/plan" data-plan-quota-details>${t("查看套餐详情")}</a>
        <button type="button" class="btn btn-tinted" data-plan-quota-upgrade>${this.icon("crown")}${t("升级套餐")}</button>
      </footer>`;
    this.panel.hidden = false;
    this.syncSidebar(true);
    this.home.refreshQuota();
    void this.paintPlan();
  }

  async paintPlan() {
    const name = this.panel.querySelector("[data-plan-quota-name]");
    const calls = this.panel.querySelector("[data-plan-quota-calls]");
    const sync = this.getSync();
    if (!sync?.authenticated) { name.textContent = t("登录后可以查看工作台套餐。"); return; }
    try {
      const report = await this.home.readPlanUsage();
      if (!name.isConnected) return;
      if (!report) { name.textContent = t("暂时无法读取套餐用量。"); return; }
      const { plan, day } = report;
      name.textContent = plan.name === plan.tier ? t(plan.tier) : plan.name;
      const used = day.calls.toLocaleString(language);
      calls.textContent = `${used} / ${day.limit === null ? t("不限") : day.limit.toLocaleString(language)}`;
    } catch {
      if (name.isConnected) name.textContent = t("暂时无法读取套餐用量。");
    }
  }

  close(restoreFocus = false) {
    clearTimeout(this.closeTimer);
    this.pinned = false;
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.panel.replaceChildren();
    this.syncSidebar(true);
    if (restoreFocus) this.trigger?.focus({ preventScroll: true });
  }

  click(event) {
    const target = event.target;
    if (target.closest(triggerSelector)) {
      if (this.pinned) { this.close(true); return; }
      this.show();
      if (this.panel.hidden) return;
      this.pinned = true;
      this.panel.querySelector("[data-plan-quota-details]").focus({ preventScroll: true });
      return;
    }
    if (this.panel.hidden) return;
    if (target.closest("[data-plan-quota-close]")) this.close(true);
    else if (target.closest("[data-plan-quota-upgrade]")) {
      this.close(true);
      this.home.openPlanDialog();
    } else if (!this.panel.contains(target)) this.close();
    else if (target.closest("[data-plan-quota-details]") && !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
      event.preventDefault();
      this.close(true);
      this.viewPlan();
    }
  }

  handleKey(event, mobile) {
    if (this.panel.hidden || this.dialog.open) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      this.close(this.panel.contains(document.activeElement));
      return true;
    }
    if (!mobile || event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return false;
    const controls = [...this.panel.querySelectorAll("button, a[href]")];
    const index = controls.indexOf(document.activeElement);
    const next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
    event.preventDefault();
    controls[next].focus();
    return true;
  }
}
