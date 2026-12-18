import { apiUrl } from "./api-client.js";
import { escapeHtml as e } from "./core.js";
import { language, t } from "./locale.js";

const formats = [
  { id: "word", extension: "docx", name: "文字", create: "新建文档", icon: "file", extensions: ["docx", "doc", "odt", "rtf", "txt"] },
  { id: "cell", extension: "xlsx", name: "表格", create: "新建表格", icon: "chart", extensions: ["xlsx", "xls", "ods", "csv"] },
  { id: "slide", extension: "pptx", name: "演示", create: "新建演示", icon: "monitor", extensions: ["pptx", "ppt", "odp"] },
  { id: "pdf", extension: "pdf", name: "PDF", create: "新建 PDF", icon: "file", extensions: ["pdf"] },
];
const scopes = [
  ["recent", "最近使用", "history"],
  ["all", "全部文件", "folder"],
  ...formats.map(type => [type.id, type.name, type.icon]),
  ["favorite", "已收藏", "star"],
  ["trash", "回收站", "trash"],
];
const VIEW_KEY = "zhizuotai.office.view.v1";
const formatOf = file => formats.find(type => type.extensions.includes(file.extension));
const fileSize = size => size < 1024 ? size + " B"
  : size < 1024 * 1024 ? Math.max(1, Math.round(size / 1024)) + " KB"
  : size < 1024 * 1024 * 1024 ? (size / (1024 * 1024)).toFixed(1) + " MB"
  : (size / (1024 * 1024 * 1024)).toFixed(2) + " GB";
const displayDate = value => new Intl.DateTimeFormat(language === "en" ? "en" : "zh-CN",
  { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" }).format(new Date(value));
const pathFor = (id, action = "") => "/api/office/files/" + id + (action ? "/" + action : "");
const storedView = () => {
  try { return localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list"; }
  catch { return "list"; }
};

export class OfficeHub {
  constructor({ host, dialog, getSync, icon, openDialog, closeDialog, confirmDialog, toast }) {
    Object.assign(this, { host, dialog, getSync, icon, openDialog, closeDialog, confirmDialog, toast });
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
      } else if (target.matches("[data-office-select]")) {
        if (target.checked) this.selected.add(target.dataset.officeSelect);
        else this.selected.delete(target.dataset.officeSelect);
        this.paintBatch();
      } else if (target.matches("[data-office-select-all]")) {
        const files = this.visibleFiles();
        if (target.checked) files.forEach(file => this.selected.add(file.id));
        else files.forEach(file => this.selected.delete(file.id));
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
    for (const type of ["dragenter", "dragover", "dragleave", "drop"]) {
      host.addEventListener(type, event => this.drag(event));
    }
  }
  clear() {
    this.files = [];
    this.scope = "recent";
    this.sort = "updated";
    this.view = storedView();
    this.query = "";
    this.selected = new Set();
    this.usage = null;
    this.ready = false;
    this.editor = false;
    this.editorState = "unconfigured";
    this.active = false;
    this.error = "";
    this.pending = null;
    this.dragDepth = 0;
  }
  editorLink(file) {
    // 办公编辑器只有深 / 浅两套：玻璃主题（深底）映射为 dark。
    const theme = document.body.dataset.theme === "light" ? "light" : "dark";
    return "./office-editor.html?" + new URLSearchParams({ id: file.id, theme, lang: language });
  }
  tool(action, label, name, extra = "", style = "btn") {
    return `<button type="button" class="${style}" data-office-action="${action}" ${extra}>${name ? this.icon(name) : ""}${t(label)}</button>`;
  }
  render() {
    const accept = formats.flatMap(type => type.extensions).map(ext => "." + ext).join(",");
    return `<div class="office-hub" data-office-hub>
      <header class="office-header">
        <div class="office-header-title">
          <h1 id="page-title" tabindex="-1">${t("办公")}</h1>
          <p>${t("文字、表格、演示与 PDF 文件")}</p>
        </div>
        <div class="office-header-tools">
          <label class="office-search">${this.icon("search")}<input type="search" aria-label="${t("搜索办公文件")}" placeholder="${t("搜索办公文件")}" value="${e(this.query)}" data-office-search></label>
          ${this.tool("refresh", "刷新", "refresh")}
          ${this.tool("upload", "导入文件", "upload", "", "btn btn-primary")}
          <input type="file" data-office-upload accept="${accept}" multiple hidden>
        </div>
      </header>
      <nav class="office-nav" aria-label="${t("办公文件分类")}">
        <div class="office-nav-create">
          <h2>${t("新建文件")}</h2>
          <div class="office-create-grid">
            ${formats.map(type => `<button type="button" class="office-create-card office-format-${type.id}"
                data-office-action="create" data-id="${type.extension}">
              <span class="office-format-icon">${this.icon(type.icon)}</span>
              <span><strong>${t(type.create)}</strong><small>.${type.extension}</small></span>${this.icon("plus")}
            </button>`).join("")}
          </div>
        </div>
        <div class="office-nav-list">
          ${scopes.map(([key, label, image]) => `<button type="button" class="office-nav-link"
              data-office-action="scope" data-id="${key}" aria-pressed="${key === this.scope}">
            ${this.icon(image)}<span>${t(label)}</span><span class="office-nav-count" data-office-count="${key}"></span>
          </button>`).join("")}
        </div>
        <div class="office-nav-foot">
          <div class="office-storage">
            <div class="office-storage-head"><span>${t("存储空间")}</span><span data-office-usage></span></div>
            <div class="office-storage-bar" aria-hidden="true"><span data-office-usage-bar></span></div>
          </div>
          <span class="office-connection" data-office-connection></span>
        </div>
      </nav>
      <div class="office-content">
        <section class="office-recent" data-office-recent aria-labelledby="office-recent-title" hidden>
          <h2 id="office-recent-title">${t("最近使用")}</h2>
          <div class="office-recent-grid" data-office-recent-list></div>
        </section>
        <section class="office-files" aria-labelledby="office-files-title">
          <div class="office-files-heading">
            <h2 id="office-files-title"></h2>
            <div class="office-files-tools">
              <label class="office-sort"><span class="visually-hidden">${t("文件排序")}</span><select data-office-sort>
                <option value="updated" ${this.sort === "updated" ? "selected" : ""}>${t("最近修改")}</option>
                <option value="name" ${this.sort === "name" ? "selected" : ""}>${t("文件名称")}</option>
                <option value="size" ${this.sort === "size" ? "selected" : ""}>${t("大小")}</option>
                <option value="type" ${this.sort === "type" ? "selected" : ""}>${t("文件类型")}</option>
              </select></label>
              <div class="office-view-toggle" role="group" aria-label="${t("视图方式")}">
                <button type="button" data-office-action="view" data-id="list" aria-pressed="${this.view === "list"}"
                  aria-label="${t("列表视图")}" title="${t("列表视图")}">${this.icon("list")}</button>
                <button type="button" data-office-action="view" data-id="grid" aria-pressed="${this.view === "grid"}"
                  aria-label="${t("网格视图")}" title="${t("网格视图")}">${this.icon("grid")}</button>
              </div>
            </div>
          </div>
          <div class="office-batch" data-office-batch hidden></div>
          <div data-office-file-list aria-live="polite"></div>
        </section>
        <p class="office-drop-hint">${t("将文件拖到此处即可导入，支持文字、表格、演示与 PDF 格式。")}</p>
      </div>
      <div class="office-drop-overlay" data-office-drop hidden>
        <div>${this.icon("upload")}<strong>${t("松开鼠标导入文件")}</strong></div>
      </div>
    </div>`;
  }
  mount() {
    const active = Boolean(this.host.querySelector("[data-office-hub]"));
    const entering = active && !this.active;
    this.active = active;
    if (!active) this.dragDepth = 0;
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
      this.editorState = result.editorState || (this.editor ? "connected" : "unconfigured");
      this.usage = result.usage || null;
      this.ready = true;
      this.error = "";
      const known = new Set(this.files.map(file => file.id));
      this.selected = new Set([...this.selected].filter(id => known.has(id)));
    } catch (error) {
      if (this.pending === request) this.error = error.message;
    } finally {
      if (this.pending === request) {
        this.pending = null;
        this.paint();
      }
    }
  }
  counts() {
    const active = this.files.filter(file => !file.deletedAt);
    return {
      recent: active.length,
      all: active.length,
      ...Object.fromEntries(formats.map(type =>
        [type.id, active.filter(file => formatOf(file)?.id === type.id).length])),
      favorite: active.filter(file => file.favorite).length,
      trash: this.files.length - active.length,
    };
  }
  visibleFiles() {
    const query = this.query.trim().toLocaleLowerCase();
    const files = this.files.filter(file => {
      if (this.scope === "trash") { if (!file.deletedAt) return false; }
      else if (file.deletedAt) return false;
      if (this.scope === "favorite" && !file.favorite) return false;
      if (formats.some(type => type.id === this.scope) && formatOf(file)?.id !== this.scope) return false;
      return file.name.toLocaleLowerCase().includes(query);
    });
    const by = {
      updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      name: (a, b) => a.name.localeCompare(b.name, language),
      size: (a, b) => b.size - a.size,
      type: (a, b) => a.extension.localeCompare(b.extension) || a.name.localeCompare(b.name, language),
    };
    return files.sort(by[this.sort] || by.updated);
  }
  recentFiles() {
    return this.files.filter(file => !file.deletedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8);
  }
  paint() {
    const list = this.host.querySelector("[data-office-file-list]");
    if (!list) return;
    const info = this.host.querySelector("[data-office-connection]");
    info.textContent = this.ready ? t(this.editor ? "在线编辑" : this.editorState === "starting" ? "在线编辑器启动中，首次需下载请稍候" : "在线编辑器未连接") : "";
    info.dataset.connected = String(this.editor);
    const counts = this.counts();
    this.host.querySelectorAll("[data-office-count]").forEach(el => {
      el.textContent = this.ready ? String(counts[el.dataset.officeCount] ?? "") : "";
    });
    const usage = this.host.querySelector("[data-office-usage]");
    const bar = this.host.querySelector("[data-office-usage-bar]");
    if (this.ready && this.usage) {
      usage.textContent = `${fileSize(this.usage.bytes)} / ${fileSize(this.usage.maxBytes)} · ${this.usage.files} / ${this.usage.maxFiles} ${t("个文件")}`;
      bar.style.width = Math.min(100, this.usage.maxBytes ? this.usage.bytes / this.usage.maxBytes * 100 : 0) + "%";
    } else if (this.ready) {
      const bytes = this.files.reduce((sum, file) => sum + file.size, 0);
      usage.textContent = `${fileSize(bytes)} · ${this.files.length} ${t("个文件")}`;
      bar.style.width = "0%";
    } else {
      usage.textContent = "";
      bar.style.width = "0%";
    }
    this.host.querySelector("#office-files-title").textContent =
      t(scopes.find(([id]) => id === this.scope)[1]);
    this.host.querySelectorAll("[data-office-action=scope]").forEach(el =>
      el.setAttribute("aria-pressed", String(el.dataset.id === this.scope)));
    this.host.querySelectorAll("[data-office-action=view]").forEach(el =>
      el.setAttribute("aria-pressed", String(el.dataset.id === this.view)));
    const recent = this.host.querySelector("[data-office-recent]");
    const recentFiles = this.scope === "recent" && !this.query.trim() && this.ready && !this.error
      ? this.recentFiles() : [];
    recent.hidden = !recentFiles.length;
    if (recentFiles.length) {
      this.host.querySelector("[data-office-recent-list]").innerHTML =
        recentFiles.map(file => this.recentCard(file)).join("");
    }
    if (this.error) {
      list.innerHTML = `<div class="office-empty"><p>${e(this.error)}</p>${this.tool("refresh", "重试", "refresh")}</div>`;
      this.paintBatch();
      return;
    }
    if (!this.ready) {
      list.innerHTML = `<div class="office-empty">${t(this.getSync()?.authenticated ? "正在读取办公文件…" : "请先登录账号")}</div>`;
      this.paintBatch();
      return;
    }
    const files = this.visibleFiles();
    if (!files.length) {
      list.innerHTML = `<div class="office-empty">${this.emptyState()}</div>`;
      this.paintBatch();
      return;
    }
    const allSelected = files.every(file => this.selected.has(file.id));
    if (this.view === "grid") {
      list.innerHTML = `<div class="office-grid-head">
          <label class="office-select-all"><input type="checkbox" data-office-select-all ${allSelected ? "checked" : ""}>
          <span>${t("全选")}</span></label><span>${files.length} ${t("个文件")}</span></div>
        <ul class="office-file-grid">${files.map(file => this.card(file)).join("")}</ul>`;
    } else {
      list.innerHTML = `<div class="office-file-head">
          <label class="office-select-all"><input type="checkbox" data-office-select-all ${allSelected ? "checked" : ""}
            aria-label="${t("全选")}"></label>
          <span>${t("文件名称")}</span><span>${t("最近修改")}</span><span>${t("大小")}</span><span></span></div>
        <ul class="office-file-rows">${files.map(file => this.row(file)).join("")}</ul>`;
    }
    this.paintBatch();
  }
  emptyState() {
    if (this.query.trim()) {
      return `<p>${t("没有匹配的办公文件")}</p>${this.tool("clear-search", "清除搜索", "search")}`;
    }
    if (this.scope === "trash") return `<p>${t("回收站为空")}</p>`;
    if (this.scope === "favorite") {
      return `<p>${t("还没有收藏文件")}</p>${this.tool("scope", "查看全部文件", "folder", `data-id="all"`)}`;
    }
    return `<p>${t("还没有办公文件")}</p>
      <div class="office-empty-actions">
        ${formats.map(type => this.tool("create", type.create, type.icon, `data-id="${type.extension}"`)).join("")}
        ${this.tool("upload", "导入文件", "upload", "", "btn btn-primary")}
      </div>`;
  }
  paintBatch() {
    const bar = this.host.querySelector("[data-office-batch]");
    if (!bar) return;
    const chosen = this.files.filter(file => this.selected.has(file.id));
    bar.hidden = !chosen.length;
    if (!chosen.length) { bar.innerHTML = ""; return; }
    const inTrash = this.scope === "trash";
    bar.innerHTML = `<span>${t("已选")} ${chosen.length} ${t("个文件")}</span>
      ${inTrash ? this.tool("batch-restore", "批量还原", "history")
        : `${this.tool("batch-favorite", "批量收藏", "star")}
           ${this.tool("batch-download", "批量下载", "download")}
           ${this.tool("batch-trash", "批量移入回收站", "trash", "", "btn office-danger")}`}
      ${this.tool("clear-selection", "取消选择", "close")}`;
  }
  fileMeta(file) {
    const type = formatOf(file);
    return `${t(type.name)} · .${file.extension} · v${file.revision}`;
  }
  fileName(file) {
    const type = formatOf(file);
    return `<span class="office-format-icon office-format-${type.id}">${this.icon(type.icon)}</span>
      <span class="office-file-name"><strong>${e(file.name)}</strong><small>${e(this.fileMeta(file))}</small></span>
      ${file.favorite ? this.icon("star") : ""}`;
  }
  fileTools(file) {
    if (file.deletedAt) {
      return this.tool("restore", "还原", "history", `data-id="${file.id}"`);
    }
    return `<details class="row-actions office-file-menu">
      <summary class="icon-button" aria-label="${t("文件操作")} · ${e(file.name)}">${this.icon("more")}</summary>
      <div class="row-action-list">
        <a class="office-menu-item" href="${e(this.editorLink(file))}" target="_blank" rel="noopener">${this.icon("external")}${t("打开编辑")}</a>
        <a class="office-menu-item" href="${apiUrl(pathFor(file.id, "download"))}" download>${this.icon("download")}${t("下载")}</a>
        ${this.tool("favorite", file.favorite ? "取消收藏" : "收藏", "star", `data-id="${file.id}"`, "office-menu-item")}
        ${this.tool("rename", "重命名", "pen", `data-id="${file.id}"`, "office-menu-item")}
        ${this.tool("duplicate", "创建副本", "copy", `data-id="${file.id}"`, "office-menu-item")}
        ${this.tool("history", "版本记录", "history", `data-id="${file.id}"`, "office-menu-item")}
        ${this.tool("trash", "移入回收站", "trash", `data-id="${file.id}"`, "office-menu-item office-danger")}
      </div>
    </details>`;
  }
  selectBox(file) {
    return `<input type="checkbox" class="office-select" data-office-select="${file.id}"
      ${this.selected.has(file.id) ? "checked" : ""} aria-label="${t("选择文件")} · ${e(file.name)}">`;
  }
  row(file) {
    const name = this.fileName(file);
    return `<li class="office-file-row">${this.selectBox(file)}
      ${file.deletedAt ? `<div class="office-file-link">${name}</div>`
        : `<a class="office-file-link" href="${e(this.editorLink(file))}" target="_blank" rel="noopener">${name}</a>`}
      <time datetime="${e(file.updatedAt)}">${e(displayDate(file.updatedAt))}</time>
      <span class="office-file-size">${fileSize(file.size)}</span>${this.fileTools(file)}</li>`;
  }
  card(file) {
    const type = formatOf(file);
    const body = `<span class="office-card-icon office-format-${type.id}">${this.icon(type.icon)}</span>
      <strong>${e(file.name)}</strong><small>${e(this.fileMeta(file))}</small>
      <small>${e(displayDate(file.updatedAt))} · ${fileSize(file.size)}</small>`;
    return `<li class="office-file-card">${this.selectBox(file)}
      ${file.deletedAt ? `<div class="office-card-link">${body}</div>`
        : `<a class="office-card-link" href="${e(this.editorLink(file))}" target="_blank" rel="noopener">${body}</a>`}
      ${file.favorite ? `<span class="office-card-star">${this.icon("star")}</span>` : ""}
      <div class="office-card-tools">${this.fileTools(file)}</div></li>`;
  }
  recentCard(file) {
    const type = formatOf(file);
    return `<a class="office-recent-card office-format-${type.id}" href="${e(this.editorLink(file))}" target="_blank" rel="noopener">
      <span class="office-format-icon">${this.icon(type.icon)}</span>
      <span class="office-file-name"><strong>${e(file.name)}</strong>
      <small>${e(displayDate(file.updatedAt))} · ${fileSize(file.size)}</small></span>
      ${file.favorite ? this.icon("star") : ""}</a>`;
  }
  drag(event) {
    if (!this.host.querySelector("[data-office-hub]")) return;
    if (![...(event.dataTransfer?.types || [])].includes("Files")) return;
    event.preventDefault();
    const overlay = this.host.querySelector("[data-office-drop]");
    if (event.type === "dragenter") this.dragDepth++;
    if (event.type === "dragleave") this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (event.type === "drop") {
      this.dragDepth = 0;
      if (overlay) overlay.hidden = true;
      const files = [...event.dataTransfer.files];
      if (files.length) void this.upload(files).catch(error => this.toast(error.message, true));
      return;
    }
    if (overlay) overlay.hidden = this.dragDepth === 0;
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
      this.scope = "all";
      this.query = "";
      this.selected.clear();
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
  async batch(actionName, run) {
    const chosen = this.files.filter(file => this.selected.has(file.id));
    if (!chosen.length) return;
    const userId = this.getSync()?.user?.id;
    let done = 0;
    const errors = [];
    for (const file of chosen) {
      if (this.getSync()?.user?.id !== userId) return;
      try { await run(file); done++; }
      catch (error) { errors.push(file.name + " · " + error.message); }
    }
    if (this.getSync()?.user?.id !== userId) return;
    this.selected.clear();
    await this.load(true);
    if (errors.length) {
      this.openDialog(t(actionName), `<div class="dialog-body"><ul>${errors.map(error => `<li>${e(error)}</li>`).join("")}</ul></div>`);
    } else if (done) {
      this.toast(`${t(actionName)}：${done} ${t("个文件")}`);
    }
  }
  async action(button) {
    const { officeAction: action, id } = button.dataset;
    button.closest("details")?.removeAttribute("open");
    if (action === "scope") { this.scope = id; this.selected.clear(); this.paint(); return; }
    if (action === "view") {
      this.view = id === "grid" ? "grid" : "list";
      try { localStorage.setItem(VIEW_KEY, this.view); } catch { /* View still applies for this session. */ }
      this.paint();
      return;
    }
    if (action === "clear-search") {
      this.query = "";
      const input = this.host.querySelector("[data-office-search]");
      if (input) { input.value = ""; input.focus(); }
      this.paint();
      return;
    }
    if (action === "clear-selection") { this.selected.clear(); this.paint(); return; }
    if (action === "refresh") { this.error = ""; await this.load(true); return; }
    if (action === "upload") { this.host.querySelector("[data-office-upload]")?.click(); return; }
    if (action === "create") {
      const type = formats.find(item => item.extension === id);
      this.form("create", t(type.create) + "." + id, id, type.create);
      return;
    }
    if (action === "batch-favorite") {
      await this.batch("批量收藏", file => this.request(pathFor(file.id, "favorite"), { favorite: true }));
      return;
    }
    if (action === "batch-restore") {
      await this.batch("批量还原", file => this.request(pathFor(file.id, "restore"), {}));
      return;
    }
    if (action === "batch-download") {
      const chosen = this.files.filter(file => this.selected.has(file.id) && !file.deletedAt);
      for (const file of chosen) {
        const link = document.createElement("a");
        link.href = apiUrl(pathFor(file.id, "download"));
        link.download = file.name;
        document.body.append(link);
        link.click();
        link.remove();
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      if (chosen.length) this.toast(`${t("批量下载")}：${chosen.length} ${t("个文件")}`);
      return;
    }
    if (action === "batch-trash") {
      const chosen = this.files.filter(file => this.selected.has(file.id));
      this.confirmDialog(t("批量移入回收站"),
        `${t("已选")} ${chosen.length} ${t("个文件")}`, "移入回收站",
        () => this.batch("批量移入回收站", file => this.request(pathFor(file.id, "trash"), {})));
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
        <span><strong>v${version.revision}</strong> · ${e(displayDate(version.updatedAt))} · ${fileSize(version.size)}</span>
        <a class="btn" href="${apiUrl(pathFor(id, "download"))}?revision=${version.revision}" download>${this.icon("download")}${t("下载")}</a>
        ${version.revision !== file.revision ? this.tool("restore-version", "另存为文件", "copy", `data-id="${id}" data-revision="${version.revision}"`) : ""}
      </li>`).join("")}</ul></div>`);
      return;
    }
    if (action === "trash") {
      this.confirmDialog(t("移入回收站"), file.name, "移入回收站", async () => {
        await this.request(pathFor(id, "trash"), {});
        this.selected.delete(id);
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
