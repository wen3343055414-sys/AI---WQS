import { escapeHtml as e } from "./core.js";
import { language, t } from "./locale.js";

const profileDefaults = { displayName: "", bio: "", avatar: "", phone: "" };
const methods = { account: "账号密码", email: "邮箱密码", register: "注册登录", sms: "短信验证码" };
const operations = {
  profile: ["编辑个人资料", "资料已保存"],
  password: ["更改密码", "密码已更新，其他登录会话已退出"],
  email: ["更改邮箱", "邮箱已更新"],
  phone: ["更改手机号", "手机号已更新"],
  delete: ["注销账号"],
};

function avatarContent(name, url = "") {
  return url ? `<img src="${e(url)}" alt="" width="320" height="320">` : e(Array.from(name)[0]?.toUpperCase() || "我");
}

async function avatarImage(file) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw new Error("请选择 8 MB 内的 JPG、PNG 或 WebP 照片。");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 320;
    const size = Math.min(image.width, image.height);
    canvas.getContext("2d").drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 320, 320);
    return canvas.toDataURL("image/webp", 0.88);
  } finally { image.close(); }
}

export class AccountSettingsView {
  constructor({ app, dialog, getSync, icon, button, openDialog, closeDialog, toast, onProfile }) {
    Object.assign(this, { app, dialog, getSync, icon, button, openDialog, closeDialog, toast, onProfile });
    this.clear();
  }

  clear() {
    this.profile = null;
    this.request = null;
    this.loadError = "";
  }

  get user() {
    const sync = this.getSync();
    return sync?.authenticated ? sync.user : null;
  }

  get displayName() {
    return this.user ? this.profile?.displayName || this.user.account : "";
  }

  action(id, label, icon, style, enabled = Boolean(this.user)) {
    return this.button("account-settings", t(label), icon, style, `data-id="${id}" ${enabled ? "" : "disabled"}`);
  }

  profileContent() {
    const name = this.displayName || t("未登录");
    const intro = this.profile?.bio || t(this.user ? "未填写自我介绍" : "登录后可设置个人资料。");
    return `<div class="profile-identity"><span class="account-avatar" aria-hidden="true">${avatarContent(name, this.profile?.avatar)}</span>
      <div class="profile-identity-copy"><strong data-profile-name>${e(name)}</strong><p data-profile-bio>${e(intro)}</p></div></div>
      ${this.loadError ? `<div class="profile-load-error"><span role="status">${e(t(this.loadError))}</span>${this.action("retry", "重试", "refresh", "btn btn-quiet")}</div>` : ""}`;
  }

  profileCard(label = "个人资料") {
    return `<section class="settings-card profile-settings" aria-labelledby="profile-settings-title">
      <div class="profile-card-heading"><h2 id="profile-settings-title">${this.icon("user")}${t(label)}</h2>
        ${this.action("profile", language === "en" ? t("编辑个人资料") : "编辑资料", "pen", "btn", Boolean(this.user && this.profile))}</div>
      <div data-profile-content>${this.profileContent()}</div>
    </section>`;
  }

  securityRow(id, label, icon, value = "", attribute = "") {
    return this.action(id, `${this.icon(icon)}<span class="account-setting-label">${t(label)}</span>
      ${value ? `<span class="account-setting-value" ${attribute}>${e(value)}</span>` : ""}${this.icon("chevron")}`, "", "account-setting");
  }

  securityCard(label = "账号安全与登录") {
    const user = this.user;
    const account = user?.account || t("未登录");
    return `<section class="settings-card account-settings" data-account-management aria-labelledby="account-settings-title">
      <h2 id="account-settings-title">${this.icon("shield")}${t(label)}</h2>
      <div class="security-account"><span>${t("登录账号")}</span><strong data-current-account>${e(account)}</strong></div>
      <div class="account-security-rows" data-account-security-rows>${this.securityRows()}</div>
      <div class="settings-actions">
        <button type="button" class="btn btn-quiet" data-sync="switch-account" ${user ? "" : "disabled"}>${t("切换账号")}</button>
        <button type="button" class="btn btn-quiet" data-sync="logout" ${user ? "" : "disabled"}>${t("退出当前账号")}</button>
        ${this.action("delete", "注销账号", "", "btn btn-quiet account-delete")}
      </div>
    </section>`;
  }

  securityRows() {
    return this.securityRow("password", "更改密码", "lock") +
      this.securityRow("email", "更改邮箱", "mail", this.user?.email || t("未设置"), "data-current-email") +
      this.securityRow("phone", "更改手机号", "phone", this.profile?.phone || t("未设置"), "data-current-phone") +
      this.securityRow("sessions", "登录记录", "monitor") +
      this.securityRow("history", "历史登录记录", "history");
  }

  updateCards() {
    const profile = this.app.querySelector("[data-profile-content]");
    if (profile) {
      profile.innerHTML = this.profileContent();
      const edit = this.app.querySelector('[data-action="account-settings"][data-id="profile"]');
      edit.disabled = !this.user || !this.profile;
    }
    const rows = this.app.querySelector("[data-account-security-rows]");
    if (rows) {
      rows.querySelector("[data-current-email]").textContent = this.user?.email || t("未设置");
      rows.querySelector("[data-current-phone]").textContent = this.profile?.phone || t("未设置");
    }
    this.onProfile?.(this.displayName);
  }

  async load(force = false) {
    const sync = this.getSync();
    if (!this.user || this.request || (!force && (this.profile || this.loadError))) return;
    const cycle = sync.authCycle;
    const request = sync.request("/api/account");
    this.request = request;
    try {
      const result = await request;
      if (this.request !== request || cycle !== sync.authCycle || this.user?.id !== result.user.id) return;
      sync.user = result.user;
      this.profile = result.profile;
      this.loadError = "";
    } catch (error) {
      if (this.request !== request || cycle !== sync.authCycle) return;
      if (error.status === 401) sync.lock();
      else this.loadError = "暂时无法读取个人资料";
    } finally {
      if (this.request === request) {
        this.request = null;
        if (cycle === sync.authCycle) this.updateCards();
      }
    }
  }

  form(id, fields, label = "保存") {
    const [title] = operations[id];
    this.openDialog(t(title), `<form id="account-settings-form" class="dialog-body account-editor" data-operation="${id}" data-user-id="${this.user.id}">
      ${fields}<div class="dialog-error" role="alert"></div>
      <div class="dialog-actions">${this.button("close-dialog", t("取消"))}
        <button type="submit" class="btn ${id === "delete" ? "btn-danger" : "btn-primary"}">${t(label)}</button></div></form>`);
    return this.dialog.querySelector("#account-settings-form");
  }

  editProfile() {
    const { displayName, bio, avatar } = this.profile || profileDefaults;
    const name = displayName || this.user.account;
    const form = this.form("profile", `<div class="profile-edit-photo">
      <span class="account-avatar" data-avatar-preview aria-hidden="true">${avatarContent(name, avatar)}</span>
      <div class="profile-edit-actions"><button type="button" class="btn btn-tinted" data-pick-avatar>${this.icon("upload")}${t("上传头像")}</button>
        <button type="button" class="btn btn-quiet" data-remove-avatar ${avatar ? "" : "hidden"}>${t("移除头像")}</button></div>
      <input type="file" id="account-avatar-input" accept="image/png,image/jpeg,image/webp" aria-label="${t("头像照片")}" hidden>
      </div>
      <label>${t("用户名")}<input class="input" name="displayName" autocomplete="nickname" maxlength="40" placeholder="${e(this.user.account)}" value="${e(displayName)}"></label>
      <label>${t("自我介绍")}<textarea class="input" name="bio" maxlength="240" rows="3">${e(bio)}</textarea></label>`);
    const chooser = form.querySelector("#account-avatar-input");
    const remove = form.querySelector("[data-remove-avatar]");
    const submit = form.querySelector('button[type="submit"]');
    const feedback = form.querySelector(".dialog-error");
    let selection = 0;
    const updateAvatar = image => {
      form.dataset.avatar = image;
      form.querySelector("[data-avatar-preview]").innerHTML = avatarContent(form.elements.displayName.value.trim() || this.user.account, image);
      remove.hidden = !image;
    };
    form.querySelector("[data-pick-avatar]").addEventListener("click", () => chooser.click());
    remove.addEventListener("click", () => { selection++; feedback.textContent = ""; submit.disabled = false; updateAvatar(""); });
    chooser.addEventListener("change", async () => {
      const file = chooser.files[0];
      if (!file) return;
      chooser.value = "";
      const selected = ++selection;
      feedback.textContent = "";
      submit.disabled = true;
      try {
        const image = await avatarImage(file);
        if (form.isConnected && this.dialog.open && selected === selection) updateAvatar(image);
      } catch (error) {
        if (form.isConnected && this.dialog.open && selected === selection)
          feedback.textContent = t(error.name === "Error" ? error.message : "这张照片无法读取，请选择其他图片。");
      } finally { if (selected === selection && form.dataset.saving !== "true") submit.disabled = false; }
    });
  }

  async open(id) {
    if (!this.user) return;
    if (id === "retry") { await this.load(true); return; }
    if (id === "profile") { this.editProfile(); return; }
    if (id === "sessions" || id === "history") { await this.showRecords(id === "history"); return; }
    const current = `<label>${t("当前密码")}<input class="input" type="password" name="currentPassword" autocomplete="current-password" maxlength="128" required></label>`;
    if (id === "password") this.form(id, current + `
      <label>${t("新密码")}<input class="input" type="password" name="password" autocomplete="new-password" minlength="10" maxlength="128" required></label>
      <label>${t("确认新密码")}<input class="input" type="password" name="confirmPassword" autocomplete="new-password" minlength="10" maxlength="128" required></label>
      <p class="field-help">${t("密码需为 10–128 个字符。保存后其他会话会退出。")}</p>`);
    if (id === "email") this.form(id, `<label>${t("新邮箱")}<input class="input" type="email" name="email" autocomplete="email" maxlength="254" required></label>
      <p class="field-help">${t("保存后可用新邮箱和密码登录。")}</p>${current}`);
    if (id === "phone") this.form(id, `<label>${t("新手机号")}<input class="input" type="tel" name="phone" autocomplete="tel" maxlength="32" required></label>
      <p class="field-help">${t("手机号仅用于联系。")}</p>${current}`);
    if (id === "delete") {
      this.openDialog("确认注销账号？", `<div class="dialog-body account-delete-disclosure" lang="zh-CN">
        <p>您确定要注销当前账号吗？</p>
        <p>注销账号后，请注意以下事项：</p>
        <ul>
          <li><strong>账号与登录：</strong> 删除账号、个人资料、全部登录会话和登录记录，注销后无法再使用当前账号登录。</li>
          <li><strong>工作空间与文件：</strong> 删除对话、提示词、项目、任务、工作流等工作空间数据，以及资料、办公文件、回收站项目、自动化规则和工作流运行记录。</li>
          <li><strong>服务记录：</strong> 删除模型用量、插件连接与凭据、插件调用记录、API 密钥和当前套餐状态；当前套餐随账号删除而终止。</li>
          <li><strong>保留记录：</strong> 历史订单和工单会解除账号关联后保留，已有备份文件不会被删除；保留订单记录不代表套餐权益继续有效。</li>
        </ul>
        <p><strong>请谨慎操作，注销完成后将无法撤销。</strong></p>
        <div class="dialog-actions">
          ${this.button("close-dialog", "暂不注销", "", "btn")}
          ${this.button("account-settings", "确认注销", "", "btn btn-danger", 'data-id="delete-verify"')}
        </div>
      </div>`, "account-delete-disclosure-dialog");
      return;
    }
    if (id === "delete-verify" && this.dialog.open && this.dialog.classList.contains("account-delete-disclosure-dialog")) {
      this.closeDialog();
      if (!this.getSync().canChangeAccount("delete-account")) return;
      this.form("delete", `
      <p class="account-delete-note">${t("注销会删除账号、资料、工作空间、文件、模型用量、插件连接与 API 密钥，并退出所有会话；历史订单和工单解除账号关联后保留，已有备份文件不会被删除。此操作无法撤销。")}</p>
      ${current}<label>${t("输入「注销」确认")}<input class="input" name="confirmation" autocomplete="off" maxlength="2" required></label>`, "确认注销");
    }
  }

  async showRecords(history) {
    const sync = this.getSync(), userId = this.user.id, cycle = sync.authCycle;
    this.openDialog(t(history ? "历史登录记录" : "登录记录"),
      `<div class="dialog-body"><div class="account-records" role="status" data-login-records>${t("正在读取记录…")}</div></div>`);
    const panel = this.dialog.querySelector("[data-login-records]");
    try {
      const result = await sync.request(history ? "/api/account/login-history" : "/api/account/sessions");
      if (!panel.isConnected || !this.dialog.open || cycle !== sync.authCycle || result.userId !== userId) return;
      const dateTime = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
      const entries = result.entries.map(entry => `<li>
        <span class="account-record-icon">${this.icon("monitor")}</span><div><strong>${e(entry.device)}</strong>
        <small>${e(dateTime.format(entry.signedInAt))}${entry.method ? " · " + t(methods[entry.method] || "") : ""}</small></div>
        ${entry.current ? `<span class="account-current-session">${t("当前会话")}</span>` : ""}</li>`).join("");
      panel.innerHTML = entries ? `<ul>${entries}</ul>` : `<p>${t(history ? "成功登录后会在这里生成记录。" : "暂无有效登录会话。")}</p>`;
    } catch (error) {
      if (panel.isConnected && this.dialog.open && cycle === sync.authCycle) panel.textContent = error.message;
    }
  }

  async save(form) {
    const id = form.dataset.operation, sync = this.getSync(), userId = Number(form.dataset.userId);
    if (form.dataset.saving === "true") return;
    const { confirmPassword, ...input } = Object.fromEntries(new FormData(form));
    const errorOutput = form.querySelector(".dialog-error");
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    errorOutput.textContent = "";
    if (id === "password" && input.password !== confirmPassword) { errorOutput.textContent = t("两次输入的新密码不一致。"); return; }
    if ("avatar" in form.dataset) input.avatar = form.dataset.avatar;
    form.dataset.saving = "true";
    submit.disabled = true;
    try {
      if (this.user?.id !== userId) throw new Error("账号已切换，请重新打开设置。");
      input.userId = userId;
      if (id === "delete") { await sync.deleteAccount(input); return; }
      const cycle = sync.authCycle;
      const result = await sync.request("/api/account/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      if (this.user?.id !== userId || cycle !== sync.authCycle || (result.user?.id ?? result.userId) !== userId) return;
      if (result.profile) {
        this.request = null;
        this.profile = result.profile;
        this.loadError = "";
        sync.user = result.user;
        this.updateCards();
      }
      if (form.isConnected && this.dialog.open) this.closeDialog();
      this.toast(operations[id][1]);
    } catch (error) {
      if (form.isConnected && this.dialog.open) errorOutput.textContent = error.message;
    } finally {
      delete form.dataset.saving;
      submit.disabled = false;
    }
  }
}
