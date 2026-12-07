import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { HttpError } from "./store.js";

export const OFFICE_FILE_LIMIT = 32 * 1024 * 1024;
const ACCOUNT_LIMIT = 512 * 1024 * 1024;
const FILE_COUNT_LIMIT = 500;
const HISTORY_LIMIT = 20;
const RETENTION_MS = 90 * 86400_000;
const types = {
  docx: ["word", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xlsx: ["cell", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  pptx: ["slide", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  pdf: ["pdf", "application/pdf"],
  doc: ["word", "application/msword"], odt: ["word", "application/vnd.oasis.opendocument.text"],
  rtf: ["word", "application/rtf"], txt: ["word", "text/plain"],
  xls: ["cell", "application/vnd.ms-excel"], ods: ["cell", "application/vnd.oasis.opendocument.spreadsheet"],
  csv: ["cell", "text/csv"], ppt: ["slide", "application/vnd.ms-powerpoint"],
  odp: ["slide", "application/vnd.oasis.opendocument.presentation"],
};
const templates = { docx: "新建文档", xlsx: "新建表格", pptx: "新建演示", pdf: "新建 PDF" };
const fields = "id,name,extension,favorite,revision,created_at AS createdAt,updated_at AS updatedAt,deleted_at AS deletedAt,length(data) AS size";
const time = () => new Date().toISOString();
export const officeExtensions = Object.keys(types);
export const isOfficeTemplate = extension => Object.hasOwn(templates, extension);
export const officeFormat = extension => types[extension]?.[0];
export const officeMime = extension => types[extension]?.[1] || "application/octet-stream";

function extensionOf(name) { return name.split(".").at(-1).toLowerCase(); }
function checkedName(name) {
  const value = typeof name === "string" ? name.trim() : "";
  if (!/\.[a-z0-9]+$/i.test(value) || value.length > 180 || /[\\/:*?"<>|\x00-\x1f\x7f]/.test(value) || value.startsWith(".")) {
    throw new HttpError(400, "office_name_invalid", "请输入有效的文件名和扩展名，最多 180 个字符。");
  }
  if (!Object.hasOwn(types, extensionOf(value))) {
    throw new HttpError(415, "office_format_invalid", "此文件格式暂未支持。");
  }
  return value;
}

export function checkOfficeBytes(extension, data) {
  if (!data.length || data.length > OFFICE_FILE_LIMIT) {
    throw new HttpError(413, "office_file_size", "请选择非空且不超过 32 MB 的办公文件。");
  }
  if (extension === "pdf" && data.subarray(0, 5).toString() !== "%PDF-" ||
      ["docx", "xlsx", "pptx", "odt", "ods", "odp"].includes(extension) && (data.length < 4 || data.readUInt32LE(0) !== 0x04034b50)) {
    throw new HttpError(422, "office_file_invalid", "文件内容与扩展名不匹配。");
  }
}

export class OfficeLibrary {
  constructor(store) {
    this.store = store;
    this.db = store.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS office_files (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        extension TEXT NOT NULL,
        edit_key TEXT NOT NULL UNIQUE,
        favorite INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        data BLOB NOT NULL
      );
      CREATE INDEX IF NOT EXISTS office_by_owner ON office_files(user_id,updated_at DESC);
      CREATE TABLE IF NOT EXISTS office_revisions (
        file_id TEXT NOT NULL REFERENCES office_files(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        saved_at TEXT NOT NULL,
        data BLOB NOT NULL,
        PRIMARY KEY(file_id,version)
      );
    `);
  }
  purge() {
    this.db.prepare("DELETE FROM office_files WHERE deleted_at <= ?").run(new Date(Date.now() - RETENTION_MS).toISOString());
  }
  list(userId) {
    this.purge();
    return this.db.prepare(`SELECT ${fields} FROM office_files WHERE user_id=? ORDER BY updated_at DESC,id`).all(userId);
  }
  raw(userId, id) {
    const row = this.db.prepare("SELECT * FROM office_files WHERE user_id=? AND id=?").get(userId, id);
    if (!row) throw new HttpError(404, "office_missing", "办公文件不存在。");
    row.data = Buffer.from(row.data);
    return row;
  }
  active(userId, id) {
    const file = this.raw(userId, id);
    if (file.deleted_at) throw new HttpError(404, "office_trashed", "请先从回收站还原此文件。");
    return file;
  }
  metadata(userId, id) {
    const row = this.db.prepare(`SELECT ${fields} FROM office_files WHERE user_id=? AND id=?`).get(userId, id);
    if (!row) throw new HttpError(404, "office_missing", "办公文件不存在。");
    return row;
  }
  usage(userId) {
    const files = this.db.prepare("SELECT count(*) AS count,coalesce(sum(length(data)),0) AS bytes FROM office_files WHERE user_id=?").get(userId);
    const history = this.db.prepare(`SELECT coalesce(sum(length(r.data)),0) AS bytes FROM office_revisions r
      JOIN office_files f ON f.id=r.file_id WHERE f.user_id=?`).get(userId);
    return { files: files.count, bytes: files.bytes + history.bytes,
      maxFiles: FILE_COUNT_LIMIT, maxBytes: ACCOUNT_LIMIT };
  }
  checkQuota(userId, extra, adding = false) {
    const usage = this.usage(userId);
    if (adding && usage.files >= FILE_COUNT_LIMIT || usage.bytes + extra > ACCOUNT_LIMIT) {
      throw new HttpError(409, "office_quota", "办公空间已达 500 个文件或 512 MB 上限。");
    }
  }
  insert(userId, name, data) {
    const safeName = checkedName(name);
    const extension = extensionOf(safeName);
    checkOfficeBytes(extension, data);
    const id = randomUUID(), now = time();
    return this.store.transaction(() => {
      this.checkQuota(userId, data.length, true);
      this.db.prepare(`INSERT INTO office_files(id,user_id,name,extension,edit_key,data,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(id, userId, safeName, extension, randomUUID(), data, now, now);
      return this.metadata(userId, id);
    });
  }
  create(userId, extension, name) {
    if (!isOfficeTemplate(extension)) throw new HttpError(400, "office_template_invalid", "请选择可新建的办公文件类型。");
    const base = typeof name === "string" && name.trim() ? name.trim() : templates[extension];
    return this.insert(userId, base.toLowerCase().endsWith("." + extension) ? base : base + "." + extension,
      readFileSync(new URL("./office-templates/blank." + extension, import.meta.url)));
  }
  duplicate(userId, id) {
    const file = this.active(userId, id);
    return this.insert(userId, file.name.slice(0, -(file.extension.length + 1)).slice(0, 158) + " 副本." + file.extension, file.data);
  }
  rename(userId, id, name) {
    const file = this.active(userId, id);
    const safe = checkedName(name);
    if (extensionOf(safe) !== file.extension) throw new HttpError(400, "office_extension", "重命名时请保留原文件扩展名。");
    this.db.prepare("UPDATE office_files SET name=?,updated_at=? WHERE user_id=? AND id=?").run(safe, time(), userId, id);
    return this.metadata(userId, id);
  }
  favorite(userId, id, value) {
    this.active(userId, id);
    if (typeof value !== "boolean") throw new HttpError(400, "office_favorite", "收藏状态无效。");
    this.db.prepare("UPDATE office_files SET favorite=? WHERE user_id=? AND id=?").run(Number(value), userId, id);
    return this.metadata(userId, id);
  }
  trash(userId, id, deleted) {
    const file = this.raw(userId, id);
    if (Boolean(file.deleted_at) !== deleted) {
      this.db.prepare("UPDATE office_files SET deleted_at=?,edit_key=? WHERE user_id=? AND id=?")
        .run(deleted ? time() : null, randomUUID(), userId, id);
    }
    return this.metadata(userId, id);
  }
  history(userId, id) {
    const file = this.active(userId, id);
    const previous = this.db.prepare(`SELECT version AS revision,saved_at AS updatedAt,length(data) AS size
      FROM office_revisions WHERE file_id=? ORDER BY version DESC`).all(id);
    return [{ revision: file.revision, updatedAt: file.updated_at, size: file.data.length }, ...previous];
  }
  download(userId, id, version) {
    const file = this.active(userId, id);
    if (version !== undefined && version !== file.revision) {
      const row = this.db.prepare("SELECT data FROM office_revisions WHERE file_id=? AND version=?").get(id, version);
      if (!row) throw new HttpError(404, "office_revision_missing", "该历史版本不存在。");
      file.data = Buffer.from(row.data);
    }
    return file;
  }
  save(userId, id, key, data, final = false) {
    return this.store.transaction(() => {
      const file = this.raw(userId, id);
      if (file.deleted_at || file.edit_key !== key) return false;
      checkOfficeBytes(file.extension, data);
      if (!file.data.equals(data)) {
        this.db.prepare("INSERT INTO office_revisions(file_id,version,saved_at,data) VALUES (?,?,?,?)")
          .run(id, file.revision, file.updated_at, file.data);
        this.db.prepare("DELETE FROM office_revisions WHERE file_id=? AND version<=?").run(id, file.revision - HISTORY_LIMIT);
        this.db.prepare("UPDATE office_files SET data=?,revision=revision+1,updated_at=? WHERE id=?").run(data, time(), id);
        this.checkQuota(userId, 0);
      }
      if (final) this.db.prepare("UPDATE office_files SET edit_key=? WHERE id=?").run(randomUUID(), id);
      return true;
    });
  }
  restoreVersion(userId, id, revision) {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new HttpError(400, "office_revision_invalid", "版本号无效。");
    const file = this.download(userId, id, revision);
    const extension = file.extension;
    const base = file.name.slice(0, -(extension.length + 1)).slice(0, 145);
    return this.insert(userId, base + " · 版本 " + revision + "." + extension, file.data);
  }
}
