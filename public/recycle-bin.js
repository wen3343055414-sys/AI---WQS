import { escapeHtml as e } from "./core.js";
import { language, t } from "./locale.js";
import { RECYCLE_PAGE_SIZE, recycleSummary, visibleRecycleItems } from "./recycle-bin-core.js";

const kinds = {
  session: ["对话", "chat"],
  message: ["消息", "chat"],
  image: ["图片", "image"],
  video: ["视频", "video"],
  document: ["文档", "file"],
  file: ["文件", "folder"],
};
const listId = "#recycle-bin-list";

export class RecycleBinView {
  constructor(options) {
    Object.assign(this, options);
    this.clear();
  }

  clear() {
    this.page = 0;
    this.result = null;
    this.error = "";
    this.request = null;
    this.restoring = null;
  }

  render() {
    return this.heading("回收站", `<a class="btn" href="#settings">${this.icon("settings")}${t("返回设置")}</a>`) +
      `<p class="recycle-retention">${t("删除的项目可在 90 天内恢复，到期后自动删除。")}</p>
        <div id="recycle-bin-list" class="recycle-list" aria-live="polite">${this.content()}</div>`;
  }

  content() {
    const sync = this.getSync();
    if (sync?.mode !== "local" && !sync?.authenticated) return this.status("正在加载回收站…");
    if (this.error) return this.status("回收站加载失败", this.button("recycle-retry", t("重试"), "refresh", "btn"));
    if (!this.result) return this.status("正在加载回收站…");
    if (!this.result.items.length) return this.status("回收站为空");

    const date = new Intl.DateTimeFormat(language, {
      dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai",
    });
    const rows = this.result.items.map(item => {
      const [label, glyph] = Object.hasOwn(kinds, item.kind) ? kinds[item.kind] : kinds.file;
      const title = item.title || t(label);
      const restoring = this.restoring?.id === item.id;
      return `<li class="recycle-row">
        <span class="recycle-item-icon" aria-hidden="true">${this.icon(glyph)}</span>
        <div class="recycle-item-title">
          <strong title="${e(title)}">${e(title)}</strong>
          <span>${t(label)}${item.source ? " · " + e(item.source) : ""}</span>
        </div>
        <dl class="recycle-item-dates">
          <div><dt>${t("删除时间")}</dt><dd><time datetime="${new Date(item.deletedAt).toISOString()}">${date.format(item.deletedAt)}</time></dd></div>
          <div><dt>${t("自动删除时间")}</dt><dd><time datetime="${new Date(item.expiresAt).toISOString()}">${date.format(item.expiresAt)}</time></dd></div>
        </dl>
        ${this.button("recycle-restore", t(restoring ? "正在恢复…" : "恢复"), "refresh", "btn btn-tinted",
          `data-id="${e(item.id)}" ${this.restoring ? "disabled" : ""}`)}
      </li>`;
    }).join("");
    return `<ul class="recycle-items">${rows}</ul>${this.page || this.result.hasMore ? `
      <nav class="recycle-pages" aria-label="${t("回收站分页")}">
        ${this.button("recycle-page", t("上一页"), "", "btn", `data-id="${this.page - 1}" ${!this.page || this.restoring ? "disabled" : ""}`)}
        <span>${this.page + 1}</span>
        ${this.button("recycle-page", t("下一页"), "", "btn", `data-id="${this.page + 1}" ${!this.result.hasMore || this.restoring ? "disabled" : ""}`)}
      </nav>` : ""}`;
  }

  status(label, action = "") {
    return `<div class="recycle-status"><span>${t(label)}</span>${action}</div>`;
  }

  paint() {
    const list = this.host.querySelector(listId);
    if (list) list.innerHTML = this.content();
  }

  async load() {
    if (this.request || this.result || this.error || !this.host.querySelector(listId)) return;
    const sync = this.getSync();
    if (sync?.mode === "local") {
      const items = visibleRecycleItems(this.localItems());
      const offset = this.page * RECYCLE_PAGE_SIZE;
      if (this.page && items.length <= offset) return this.reload(0);
      this.result = { items: items.slice(offset, offset + RECYCLE_PAGE_SIZE).map(recycleSummary), hasMore: items.length > offset + RECYCLE_PAGE_SIZE };
      this.paint();
      return;
    }
    if (!sync?.authenticated) return;
    const token = this.request = {};
    const cycle = sync.authCycle, userId = sync.user.id;
    try {
      const result = await sync.request("/api/recycle-bin?page=" + this.page);
      if (this.request !== token) return;
      if (cycle !== sync.authCycle) {
        this.request = null;
        return;
      }
      if (result.userId !== userId || !Array.isArray(result.items)) throw new Error("Invalid recycle bin result");
      this.result = result;
    } catch {
      if (this.request === token && cycle === sync.authCycle) this.error = "load_failed";
    }
    if (this.request !== token) return;
    this.request = null;
    if (this.page && this.result?.items.length === 0) return this.reload(0);
    this.paint();
  }

  reload(page = this.page) {
    this.page = page;
    this.result = null;
    this.error = "";
    this.request = null;
    this.paint();
    return this.load();
  }

  async restoreItem(id) {
    const item = this.result?.items.find(item => item.id === id);
    if (!item || this.restoring) return;
    const token = this.restoring = { id };
    this.paint();
    try {
      await this.restore(item);
    } finally {
      if (this.restoring === token) {
        this.restoring = null;
        await this.reload();
        this.host.querySelector(listId)?.querySelector('[data-action="recycle-restore"]')?.focus({ preventScroll: true });
      }
    }
  }
}
