import { apiUrl } from "./api-client.js";
import { escapeHtml as e } from "./core.js";
import { language, t } from "./locale.js";

const formats = [
  { id: "word", extension: "docx", name: "文字", create: "新建文档", icon: "file", extensions: ["docx", "doc", "odt", "rtf", "txt"] },
  { id: "cell", extension: "xlsx", name: "表格", create: "新建表格", icon: "chart", extensions: ["xlsx", "xls", "ods", "csv"] },
  { id: "slide", extension: "pptx", name: "演示", create: "新建演示", icon: "monitor", extensions: ["pptx", "ppt", "odp"] },
  { id: "pdf", extension: "pdf", name: "PDF", create: "新建 PDF", icon: "file", extensions: ["pdf"] },
];
const filters = [["all", "所有文件", "file"], ["favorite", "已收藏", "star"], ["trash", "回收站", "trash"]];
const formatOf = file => formats.find(type => type.extensions.includes(file.extension));
const fileSize = size => size < 1024 * 1024 ? Math.max(1, Math.round(size / 1024)) + " KB" : (size / (1024 * 1024)).toFixed(1) + " MB";
const displayDate = value => new Intl.DateTimeFormat(language === "en" ? "en" : "zh-CN",
  { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(new Date(value));
const pathFor = (id, action = "") => "/api/office/files/" + id + (action ? "/" + action : "");

export class OfficeHub {
  constructor({ host, dialog, getSync, icon, openDialog, closeDialog, confirmDialog, toast, assistant }) {
    Object.assign(this, { host, dialog, getSync, icon, openDialog, closeDialog, confirmDialog, toast, assistant });
    this.clear();
    for (const container of [host, dialog]) container.addEventListener("click", event => {
      const button = event.target.closest("[data-office-action]");
      if (button) void this.action(button).catch(error => this.toast(error.message, true));
    });
    host.addEventListener("input", event => {
      if (!event.target.matches("[data-office-search]")) return;
      this.query = event.target.value;
      this.paint();
    });
    host.addEventListener("change", event => {
      const target = event.target;
      if (target.matches("[data-office-upload]")) {
        const list = [...target.files];
        target.value = "";
        void this.upload(list).catch(error => this.toast(error.message, true));
      } else if (target.matches("[data-office-sort]")) {
        this.sort = target.value;
        this.paint();
      }
    });
    dialog.addEventListener("submit", event => {
      if (!event.target.matches("[data-office-form]")) return;
      event.preventDefault();
      event.stopPropagation();
      void this.submit(event.target).catch(error => this.toast(error.message, true));
    });
    window.addEventListener("focus", () => { if (this.active) void this.load(); });
  }
  clear() {
    this.files = [];
    this.scope = "all";
    this.kind = "all";
    this.sort = "updated";
    this.query = "";
    this.ready = false;
    this.editor = false;
    this.active = false;
    this.error = "";
    this.pending = null;
  }
  editorLink(file) {
    const theme = document.body.dataset.theme || "light";
    return "./office-editor.html?" + new URLSearchParams({ id: file.id, theme, lang: language });
  }
  tool(action, label, name, extra = "", style = "btn") {
    return `<button type="button" class="${style}" data-office-action="${action}" ${extra}>${name ? this.icon(name) : ""}${t(label)}</button>`;
  }
  render(id) {
    if (id === "assistant") {
      return `<div class="office-assistant">
        <a class="btn" href="#office">${this.icon("folder")}${t("返回办公文件")}</a>
        ${this.assistant()}
      </div>`;
    }
    const accept = formats.flatMap(type => type.extensions).map(ext => "." + ext).join(",");
    return `<div class="office-hub" data-office-hub>
      <header class="office-header">
        <h1 id="page-title" tabindex="-1">${t("办公")}</h1>
        <div class="office-header-tools">
          <label class="office-search">${this.icon("search")}<input type="search" aria-label="${t("搜索办公文件")}" placeholder="${t("搜索办公文件")}" value="${e(this.query)}" data-office-search></label>
          <a class="btn" href="#office/assistant">${this.icon("spark")}${t("AI 办公")}</a>
          ${this.tool("upload", "导入文件", "upload", "", "btn btn-primary")}
          <input type="file" data-office-upload accept="${accept}" multiple hidden>
        </div>
      </header>
      <nav class="office-nav" aria-label="${t("办公文件分类")}">
        ${filters.map(([key, label, image]) => this.tool("scope", label, image,
          `data-id="${key}" aria-pressed="${key === this.scope}"`, "office-nav-link")).join("")}
        <span class="office-connection" data-office-connection></span>
      </nav>
      <div class="office-content">
        <section class="office-create" aria-labelledby="office-create-title">
          <h2 id="office-create-title">${t("新建文件")}</h2>
          <div class="office-create-grid">
            ${formats.map(type => `<button type="button" class="office-create-card office-format-${type.id}"
                data-office-action="create" data-id="${type.extension}">
              <span class="office-format-icon">${this.icon(type.icon)}</span>
              <span><strong>${t(type.create)}</strong><small>.${type.extension}</small></span>${this.icon("plus")}
            </button>`).join("")}
          </div>
        </section>
        <section class="office-files" aria-labelledby="office-files-title">
          <div class="office-files-heading">
            <h2 id="office-files-title">${t(filters.find(([key]) => key === this.scope)[1])}</h2>
            <label class="office-sort"><span class="visually-hidden">${t("文件排序")}</span><select data-office-sort>
              <option value="updated" ${this.sort === "updated" ? "selected" : ""}>${t("最近修改")}</option>
              <option value="name" ${this.sort === "name" ? "selected" : ""}>${t("文件名称")}</option>
            </select></label>
          </div>
          <div class="office-type-list" role="group" aria-label="${t("文件类型")}">
            ${[["all", "全部"], ...formats.map(type => [type.id, type.name])].map(([id, label]) =>
              this.tool("filter", label, "", `data-id="${id}" aria-pressed="${id === this.kind}"`, "office-type")).join("")}
          </div>
          <div data-office-file-list aria-live="polite"></div>
        </section>
      </div>
    </div>`;
  }
  mount() {
    const active = Boolean(this.host.querySelector("[data-office-hub]"));
    const entering = active && !this.active;
    this.active = active;
    if (active) this.paint();
    if (active && (entering || !this.ready && !this.error && this.getSync()?.authenticated)) void this.load();
  }
  async load(fresh = false) {
    if (this.pending) {
      if (!fresh) return;
      await this.pending.catch(() => {});
    }
    const sync = this.getSync();
    if (!sync?.authenticated) { this.paint(); return; }
    const owner = sync.user.id;
    const request = sync.request("/api/office");
    this.pending = request;
    try {
      const result = await request;
      if (this.pending !== request || this.getSync()?.user?.id !== owner || result.userId !== owner) return;
      this.files = result.files;
      this.editor = Boolean(result.editor);
      this.ready = true;
      this.error = "";
    } catch (error) {
      if (this.pending === request) this.error = error.message;
    } finally {
      if (this.pending === request) {
        this.pending = null;
        this.paint();
      }
    }
  }
  visibleFiles() {
    const query = this.query.trim().toLocaleLowerCase();
    const files = this.files.filter(file => Boolean(file.deletedAt) === (this.scope === "trash") &&
      (this.scope !== "favorite" || file.favorite) && (this.kind === "all" || formatOf(file)?.id === this.kind) &&
      file.name.toLocaleLowerCase().includes(query));
    return this.sort === "name" ? files.sort((a, b) => a.name.localeCompare(b.name, language)) : files;
  }
  paint() {
    const list = this.host.querySelector("[data-office-file-list]");
    if (!list) return;
    const info = this.host.querySelector("[data-office-connection]");
    if (!this.ready) info.textContent = "";
    else info.textContent = t(this.editor ? "在线编辑" : "在线编辑器未连接");
    info.dataset.connected = String(this.editor);
    this.host.querySelector("#office-files-title").textContent = t(filters.find(([id]) => id === this.scope)[1]);
    this.host.querySelectorAll("[data-office-action=scope], [data-office-action=filter]").forEach(el => {
      el.setAttribute("aria-pressed", String(el.dataset.id === (el.dataset.officeAction === "scope" ? this.scope : this.kind)));
    });
    if (this.error) {
      list.innerHTML = `<div class="office-empty"><p>${e(this.error)}</p>${this.tool("refresh", "重试", "refresh")}</div>`;
      return;
    }
    if (!this.ready) {
      list.innerHTML = `<div class="office-empty">${t(this.getSync()?.authenticated ? "正在读取办公文件…" : "请先登录账号")}</div>`;
      return;
    }
    const files = this.visibleFiles();
    if (!files.length) {
      const message = this.query ? "没有匹配的办公文件" : this.scope === "trash" ? "回收站为空" : this.scope === "favorite" ? "还没有收藏文件" : "还没有办公文件";
      list.innerHTML = `<div class="office-empty">${t(message)}</div>`;
      return;
    }
    list.innerHTML = `<div class="office-file-head" aria-hidden="true"><span>${t("文件名称")}</span>
      <span>${t("最近修改")}</span><span>${t("大小")}</span><span></span></div>
      <ul class="office-file-rows">${files.map(file => this.row(file)).join("")}</ul>`;
  }
  row(file) {
    const type = formatOf(file);
    const tools = file.deletedAt
      ? this.tool("restore", "还原", "history", `data-id="${file.id}"`)
      : `<details class="row-actions office-file-menu">
          <summary class="icon-button" aria-label="${t("文件操作")} · ${e(file.name)}">${this.icon("more")}</summary>
          <div class="row-action-list">
            ${this.tool("favorite", file.favorite ? "取消收藏" : "收藏", "star", `data-id="${file.id}"`, "office-menu-item")}
            ${this.tool("rename", "重命名", "pen", `data-id="${file.id}"`, "office-menu-item")}
            ${this.tool("duplicate", "创建副本", "copy", `data-id="${file.id}"`, "office-menu-item")}
            <a class="office-menu-item" href="${apiUrl(pathFor(file.id, "download"))}" download>${this.icon("download")}${t("下载")}</a>
            ${this.tool("history", "版本记录", "history", `data-id="${file.id}"`, "office-menu-item")}
            ${this.tool("trash", "移入回收站", "trash", `data-id="${file.id}"`, "office-menu-item office-danger")}
          </div>
        </details>`;
    const name = `<span class="office-format-icon office-format-${type.id}">${this.icon(type.icon)}</span>
      <span class="office-file-name"><strong>${e(file.name)}</strong><small>${t(type.name)} · v${file.revision}</small></span>
      ${file.favorite ? this.icon("star") : ""}`;
    return `<li class="office-file-row">${file.deletedAt ? `<div class="office-file-link">${name}</div>`
      : `<a class="office-file-link" href="${e(this.editorLink(file))}" target="_blank" rel="noopener">${name}</a>`}
      <time datetime="${e(file.updatedAt)}">${e(displayDate(file.updatedAt))}</time><span class="office-file-size">${fileSize(file.size)}</span>${tools}</li>`;
  }
  request(path, input) {
    const sync = this.getSync();
    if (!sync?.authenticated) throw new Error(t("请先登录账号"));
    return input === undefined ? sync.request(path) : sync.request(path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, userId: sync.user.id }),
    });
  }
  async upload(files) {
    const sync = this.getSync(), userId = sync?.user?.id;
    if (!sync?.authenticated) throw new Error(t("请先登录账号"));
    let saved = 0;
    const errors = [];
    for (const file of files) {
      if (this.getSync()?.user?.id !== userId) return;
      try {
        await sync.request("/api/office/upload?" + new URLSearchParams({ name: file.name, userId }), {
          method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file, signal: AbortSignal.timeout(60_000),
        });
        saved++;
      } catch (error) { errors.push(file.name + " · " + error.message); }
    }
    if (this.getSync()?.user?.id !== userId) return;
    if (saved) {
      this.scope = this.kind = "all";
      this.query = "";
      const input = this.host.querySelector("[data-office-search]");
      if (input) input.value = "";
    }
    await this.load(true);
    if (errors.length) this.openDialog(t("文件导入结果"), `<div class="dialog-body"><ul>${errors.map(error => `<li>${e(error)}</li>`).join("")}</ul></div>`);
    else if (saved) this.toast(t("文件已导入"));
  }
  form(action, name, id, title) {
    this.openDialog(t(title), `<form class="dialog-body" data-office-form="${action}" data-id="${id}">
      <label for="office-name">${t("文件名称")}</label>
      <input id="office-name" class="input" name="name" maxlength="175" value="${e(name)}" required>
      <div class="dialog-actions"><button type="submit" class="btn btn-primary">${t("保存")}</button></div>
    </form>`);
    this.dialog.querySelector("#office-name").select();
  }
  async submit(form) {
    const button = form.querySelector("button[type=submit]");
    if (button.disabled) return;
    const { officeForm, id } = form.dataset;
    const name = new FormData(form).get("name");
    const userId = this.getSync()?.user?.id;
    button.disabled = true;
    try {
      const file = officeForm === "create" ? await this.request("/api/office/files", { name, extension: id })
        : await this.request(pathFor(id, "rename"), { name });
      if (this.getSync()?.user?.id !== userId) return;
      this.closeDialog();
      await this.load(true);
      if (officeForm === "create" && this.active) location.assign(this.editorLink(file));
    } finally { button.disabled = false; }
  }
  async action(button) {
    const { officeAction: action, id } = button.dataset;
    button.closest("details")?.removeAttribute("open");
    if (action === "scope") { this.scope = id; this.paint(); return; }
    if (action === "filter") { this.kind = id; this.paint(); return; }
    if (action === "refresh") { await this.load(); return; }
    if (action === "upload") { this.host.querySelector("[data-office-upload]")?.click(); return; }
    if (action === "create") {
      const type = formats.find(item => item.extension === id);
      this.form("create", t(type.create) + "." + id, id, type.create);
      return;
    }
    const file = this.files.find(entry => entry.id === id);
    if (!file) return;
    if (action === "rename") { this.form("rename", file.name, id, "重命名"); return; }
    if (action === "history") {
      const userId = this.getSync()?.user?.id;
      const result = await this.request(pathFor(id, "history"));
      if (!this.active || userId !== this.getSync()?.user?.id) return;
      this.openDialog(t("版本记录"), `<div class="dialog-body office-history"><ul>${result.versions.map(version => `<li>
        <span><strong>v${version.revision}</strong> · ${e(displayDate(version.updatedAt))}</span>
        <a class="btn" href="${apiUrl(pathFor(id, "download"))}?revision=${version.revision}" download>${this.icon("download")}${t("下载")}</a>
        ${version.revision !== file.revision ? this.tool("restore-version", "另存为文件", "copy", `data-id="${id}" data-revision="${version.revision}"`) : ""}
      </li>`).join("")}</ul></div>`);
      return;
    }
    if (action === "trash") {
      this.confirmDialog(t("移入回收站"), file.name, "移入回收站", async () => {
        await this.request(pathFor(id, "trash"), {});
        await this.load(true);
      });
      return;
    }
    if (button.disabled) return;
    button.disabled = true;
    try {
      await this.request(pathFor(id, action), action === "favorite" ? { favorite: !file.favorite } :
        action === "restore-version" ? { revision: Number(button.dataset.revision) } : {});
      if (action === "restore-version") this.closeDialog();
      await this.load(true);
    } finally { button.disabled = false; }
  }
}
