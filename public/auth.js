import { escapeHtml as e } from "./core.js";
import { productIcon, productWordmark } from "./brand.js";

const symbols = {
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>',
  key: '<circle cx="8" cy="9" r="4"/><path d="m11 12 9 9m-3-3 3-3m-6 0 3-3"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  hidden: '<path d="m3 3 18 18M10.6 5.1A11 11 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-3.1 3.8M6 6.5A23 23 0 0 0 2 12s4 7 10 7a12 12 0 0 0 5.5-1.5"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[name]}</svg>`;
const methods = [["account", "账号密码"], ["sms", "手机验证码"], ["email", "邮箱密码"]];

const rememberedKey = "zhizuotai.auth.preferences.v1";
function readRemembered() {
  try {
    const value = JSON.parse(localStorage.getItem(rememberedKey));
    if (!value || !["account", "email"].includes(value.method)) return null;
    const name = value.method === "email" ? "email" : "account";
    return typeof value[name] === "string" && value[name].length <= (name === "email" ? 254 : 32) ? value : null;
  } catch { return null; }
}
export class AuthDialog {
  constructor({ request, onAuthenticated, onCancel }) {
    this.request = request;
    this.onAuthenticated = onAuthenticated;
    this.onCancel = onCancel;
    this.cancellable = false;
    this.switchingAccount = false;
    const remembered = readRemembered();
    this.method = remembered?.method || "account";
    this.registration = false;
    this.recovery = false;
    this.remember = Boolean(remembered);
    this.drafts = remembered ? { account: remembered.account, email: remembered.email } : {};
    this.registrationDrafts = {};
    this.remaining = 0;
    this.busy = false;
    this.element = document.createElement("dialog");
    this.element.className = "server-access";
    this.element.lang = "zh-CN";
    this.element.setAttribute("aria-labelledby", "auth-title");
    this.element.addEventListener("cancel", event => { event.preventDefault(); this.cancel(); });
    this.element.addEventListener("click", event => {
      const target = event.target.closest("[data-auth]");
      if (!target || this.busy) return;
      const action = target.dataset.auth;
      if (action === "cancel") { this.cancel(); return; }
      if (action === "method") {
        this.switchMethod(target.dataset.method);
        this.element.querySelector(`[aria-selected="true"]`)?.focus();
      }
      if (["register", "login", "recover"].includes(action)) {
        this.capture();
        this.registration = action === "register";
        this.recovery = action === "recover";
        this.render();
        this.element.querySelector("input, .auth-recovery-back, [aria-selected='true']")?.focus();
      }
      if (action === "password") {
        const input = this.element.querySelector('[name="' + target.dataset.field + '"]');
        const visible = input.type === "password";
        input.type = visible ? "text" : "password";
        target.innerHTML = icon(visible ? "hidden" : "eye");
        target.setAttribute("aria-label", visible ? "隐藏密码" : "显示密码");
        target.setAttribute("aria-pressed", String(visible));
        input.focus();
      }
      if (action === "send-code") this.sendCode();
    });
    this.element.addEventListener("keydown", event => {
      if (this.busy || !event.target.matches('[role="tab"]') || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = methods.findIndex(([key]) => key === this.method);
      const offset = event.key === "ArrowRight" ? 1 : methods.length - 1;
      const next = event.key === "Home" ? 0 : event.key === "End" ? methods.length - 1 : (index + offset) % methods.length;
      this.switchMethod(methods[next][0]);
      this.element.querySelector('[aria-selected="true"]')?.focus();
    });
    document.body.append(this.element);
  }
  open({ register = false, legacyAccount = "", smsEnabled = false, switchAccount = false, cancellable = false } = {}) {
    this.cancelState = switchAccount ? { method: this.method, remember: this.remember, drafts: { ...this.drafts }, registrationDrafts: { ...this.registrationDrafts } } : null;
    this.switchingAccount = switchAccount;
    this.cancellable = cancellable;
    if (switchAccount) {
      this.method = "account";
      this.drafts = {};
      this.registrationDrafts = {};
      this.remember = false;
    }
    this.registration = register;
    this.recovery = false;
    this.smsEnabled = smsEnabled;
    if (this.drafts.account === undefined && legacyAccount) this.drafts.account = legacyAccount;
    this.render();
    if (!this.element.open) this.element.showModal();
    (this.element.querySelector('input') || this.element.querySelector('[aria-selected="true"]'))?.focus();
  }
  close() {
    if (this.element.open) this.element.close();
    clearInterval(this.codeTimer);
    this.remaining = 0;
    this.cancellable = false;
    this.switchingAccount = false;
    this.cancelState = null;
  }
  forgetUser(user) {
    const matches = (field, value) => Boolean(user[field] && value?.toLowerCase() === user[field].toLowerCase());
    const remembered = readRemembered();
    if (remembered && matches(remembered.method, remembered[remembered.method])) {
      try { localStorage.removeItem(rememberedKey); } catch {}
      this.remember = false;
    }
    for (const fields of [this.drafts, this.registrationDrafts]) {
      for (const field of ["account", "email"]) if (matches(field, fields[field])) delete fields[field];
    }
  }
  cancel() {
    if (!this.cancellable || this.busy) return;
    if (this.cancelState) Object.assign(this, this.cancelState);
    else this.capture();
    this.close();
    this.onCancel?.();
  }
  capture() {
    const form = this.element.querySelector("form");
    if (!form) return;
    const drafts = this.registration ? this.registrationDrafts : this.drafts;
    for (const name of ["account", "email", "phone"]) {
      if (form.elements[name]) drafts[name] = form.elements[name].value;
    }
    if (form.elements.remember) this.remember = form.elements.remember.checked;
  }
  switchMethod(method) {
    if (!methods.some(([key]) => key === method)) return;
    this.capture();
    this.method = method;
    this.render();
  }
  field(name, label, placeholder, type = "text", symbol = "user") {
    const password = type === "password";
    const drafts = this.registration ? this.registrationDrafts : this.drafts;
    const autocomplete = password ? (this.registration ? "new-password" : "current-password") : name === "email" ? "email" : "username";
    return `<div class="auth-field"><label for="auth-${name}">${label}</label><div class="auth-input-wrap">${icon(symbol)}<input id="auth-${name}" name="${name}" type="${type}" autocomplete="${autocomplete}" placeholder="${placeholder}" value="${password ? "" : e(drafts[name] || "")}" maxlength="${password ? 128 : name === "email" ? 254 : 32}" ${password && this.registration ? 'minlength="10"' : ""} required />${password ? `<button type="button" class="auth-eye" data-auth="password" data-field="${name}" aria-label="显示密码" aria-pressed="false">${icon("eye")}</button>` : ""}</div></div>`;
  }
  frame(content, mode) {
    return `<section class="auth-panel auth-${mode}">
      <div class="auth-brand">${productIcon("auth-logo")}<span>${productWordmark}</span></div>
      ${this.switchingAccount ? '<button type="button" class="auth-skip" data-auth="cancel">跳过</button>' : ""}
      ${content}
      ${this.cancellable ? `<p class="auth-cancel-return"><button type="button" class="auth-text-link" data-auth="cancel">${this.switchingAccount ? "返回当前账号" : "返回首页"}</button></p>` : ""}
    </section>`;
  }
  render() {
    if (this.recovery) {
      this.element.innerHTML = this.frame(`<header class="auth-heading"><h1 id="auth-title">找回密码</h1></header>
        <div class="auth-recovery-card">${icon("lock")}<h2>自助找回暂未开放</h2><p>请联系工作台管理员重置密码。</p></div>
        <button type="button" class="auth-submit auth-recovery-back" data-auth="login"><span>返回登录</span>${icon("arrow")}</button>
        <p class="auth-switch">没有账号？ <button type="button" class="auth-text-link" data-auth="register">去注册</button></p>`, "recovery");
      return;
    }
    const register = this.registration;
    const password = () => this.field("password", "密码", register ? "至少 10 个字符" : "", "password", "lock");
    let fields;
    if (register) {
      fields = this.field("account", "账号", "") +
        '<p class="auth-field-hint">3–32 位字母、数字、下划线或短横线</p>' +
        this.field("email", "邮箱", "name@example.com", "email", "mail") + password() +
        this.field("confirm", "确认密码", "", "password", "lock");
    } else if (this.method === "sms") {
      fields = `<div class="auth-field"><label for="auth-phone">手机号</label><div class="auth-input-wrap auth-phone-wrap">${icon("phone")}<span class="auth-country">+86</span><input id="auth-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="请输入手机号" value="${e(this.drafts.phone || "")}" maxlength="11" pattern="1[3-9][0-9]{9}" required /></div></div>
        <div class="auth-field"><label for="auth-code">验证码</label><div class="auth-input-wrap auth-code-wrap">${icon("key")}<input id="auth-code" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="请输入 6 位验证码" maxlength="6" pattern="[0-9]{6}" required /><button type="button" class="auth-send-code" data-auth="send-code" ${this.remaining ? "disabled" : ""}>${this.remaining ? this.remaining + "s 后重试" : "获取验证码"}</button></div></div>`;
    } else {
      fields = this.method === "email" ? this.field("email", "邮箱", "name@example.com", "email", "mail") + password()
        : this.field("account", "账号", "", "text", "user") + password();
    }
    const heading = `<header class="auth-heading"><h1 id="auth-title">${register ? "创建你的账号" : this.switchingAccount ? "登录其他账号" : "登录"}</h1></header>`;
    const tabs = register ? "" : `<div class="auth-tabs" role="tablist" aria-label="登录方式">${methods.map(([key, label]) => `<button type="button" role="tab" id="auth-tab-${key}" aria-controls="auth-form" aria-selected="${this.method === key}" tabindex="${this.method === key ? 0 : -1}" data-auth="method" data-method="${key}">${label}</button>`).join("")}</div>`;
    const options = register || this.method === "sms" ? ""
      : `<div class="auth-login-options"><label class="auth-remember" for="auth-remember"><input id="auth-remember" name="remember" type="checkbox" ${this.remember ? "checked" : ""} />记住账号</label><button type="button" class="auth-text-link" data-auth="recover">忘记密码？</button></div>`;
    const form = `<form class="auth-form" id="auth-form" ${register ? 'aria-label="注册账号"' : `role="tabpanel" aria-labelledby="auth-tab-${this.method}"`}>
      <div class="auth-fields">${fields}</div>${options}<p class="server-auth-error" id="auth-error" role="alert" aria-live="polite"></p>
      <button type="submit" class="auth-submit"><span>${register ? "注册并登录" : "登录"}</span>${icon("arrow")}</button>
    </form>`;
    const switcher = `<p class="auth-switch">${register ? "已有账号？" : "没有账号？"} <button type="button" class="auth-text-link" data-auth="${register ? "login" : "register"}">${register ? "去登录" : "去注册"}</button></p>`;
    const smsUnavailable = !register && this.method === "sms" && !this.smsEnabled;
    const panel = smsUnavailable
      ? `<section id="auth-form" role="tabpanel" aria-labelledby="auth-tab-sms" class="auth-method-panel">
          <p>手机验证码登录暂未开通。</p>
          <button type="button" class="auth-text-link" data-auth="method" data-method="account">使用账号密码</button>
        </section>`
      : form;
    this.element.innerHTML = this.frame(heading + tabs + panel + switcher, register ? "register" : this.method);
    this.element.querySelector("form")?.addEventListener("submit", event => this.submit(event));
  }
  error(message) {
    const output = this.element.querySelector("#auth-error");
    if (output) output.textContent = message;
  }
  friendly(error) { return error.status ? error.message : "网络连接异常，请稍后重试。"; }
  async sendCode() {
    const form = this.element.querySelector("form");
    const phone = form.elements.phone?.value;
    if (!/^1[3-9][0-9]{9}$/.test(phone || "")) { this.error("请输入有效的手机号。"); return; }
    const button = form.querySelector(".auth-send-code");
    button.disabled = true;
    try {
      await this.request("/api/sms/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "+86" + phone }) });
      this.remaining = 60;
      this.codeTimer = setInterval(() => {
        this.remaining--;
        const current = this.element.querySelector(".auth-send-code");
        if (current) { current.textContent = this.remaining ? this.remaining + "s 后重试" : "获取验证码"; current.disabled = this.remaining > 0; }
        if (!this.remaining) clearInterval(this.codeTimer);
      }, 1000);
      button.textContent = "60s 后重试";
      this.error("");
    } catch (error) {
      this.error(this.friendly(error));
      if (button.isConnected) button.disabled = false;
    }
  }
  async submit(event) {
    event.preventDefault();
    if (this.busy) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (this.registration && data.password !== data.confirm) {
      this.error("两次输入的密码不一致。");
      form.elements.confirm.focus();
      return;
    }
    this.capture();
    const registration = this.registration;
    const method = this.method;
    const payload = registration ? { account: data.account.trim(), email: data.email.trim(), password: data.password }
      : method === "sms" ? { phone: "+86" + data.phone, code: data.code }
      : { method, [method === "email" ? "email" : "account"]: (data.email || data.account).trim(), password: data.password };
    const endpoint = registration ? "/api/register" : method === "sms" ? "/api/login/sms" : "/api/login";
    const button = form.querySelector('[type="submit"]');
    this.busy = true;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.querySelector("span").textContent = registration ? "正在创建账号…" : "正在登录…";
    this.error("");
    try {
      await this.request(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!registration && method !== "sms") {
        try {
          if (this.remember) {
            const name = method === "email" ? "email" : "account";
            localStorage.setItem(rememberedKey, JSON.stringify({ method, [name]: payload[name] }));
          } else localStorage.removeItem(rememberedKey);
        } catch {}
      }
      if (registration || this.cancellable) this.registrationDrafts = {};
      form.reset();
      await this.onAuthenticated();
    } catch (error) {
      this.error(this.friendly(error));
      if (!registration && error.status === 401 && form.isConnected) form.elements.password?.focus();
    } finally {
      this.busy = false;
      if (button.isConnected) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.querySelector("span").textContent = registration ? "注册并登录" : "登录";
      }
    }
  }
}
