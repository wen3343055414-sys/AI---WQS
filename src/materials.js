import { createHash } from "node:crypto";

export const MATERIAL_ID = /^material_[a-f0-9]{32}$/;
export const MAX_MATERIAL_BYTES = 32 * 1024 * 1024;
const safeImages = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
const safeVideos = new Set(["video/mp4", "video/webm", "video/ogg", "video/quicktime"]);
const textTypes = new Set(["text/plain", "text/markdown", "text/csv", "application/json"]);
const documentExtensions = /\.(?:pdf|docx?|xlsx?|pptx?|od[ts]|rtf|txt|md|markdown|csv|json)$/i;
const extensionMimes = Object.freeze({
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", ogv: "video/ogg", mov: "video/quicktime",
  txt: "text/plain", md: "text/markdown", markdown: "text/markdown", csv: "text/csv", json: "application/json",
});

export function materialName(name, fallback = "文件") {
  const leaf = typeof name === "string" ? name.toWellFormed().split(/[\\/]/).at(-1) : "";
  return leaf.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 240).toWellFormed() || fallback;
}
export function materialMime(value) {
  const mime = typeof value === "string" ? value.split(";")[0].trim().toLowerCase() : "";
  return /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(mime) && mime.length <= 100 ? mime : "application/octet-stream";
}
export function storedMime(name, value) {
  const mime = materialMime(value);
  if (mime !== "application/octet-stream" && mime !== "binary/octet-stream") return mime;
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  return Object.hasOwn(extensionMimes, extension) ? extensionMimes[extension] : mime;
}
export function materialKind(name, mime) {
  if (safeImages.has(mime)) return "image";
  if (safeVideos.has(mime)) return "video";
  return textTypes.has(mime) || documentExtensions.test(name) ? "document" : "file";
}
export function previewMime(mime) {
  if (safeImages.has(mime) || safeVideos.has(mime)) return mime;
  if (textTypes.has(mime)) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}
export function materialSource(session) {
  return { sessionId: session.id, sessionTitle: session.title, simple: session.simple === true };
}

export class MaterialStore {
  constructor(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS user_materials (
      user_id INTEGER NOT NULL REFERENCES users(id), id TEXT NOT NULL,
      name TEXT NOT NULL, mime TEXT NOT NULL, kind TEXT NOT NULL,
      session_id TEXT NOT NULL, session_title TEXT NOT NULL, simple INTEGER NOT NULL,
      origin TEXT NOT NULL, created_at TEXT NOT NULL, data BLOB,
      PRIMARY KEY(user_id,id)
    );
    CREATE INDEX IF NOT EXISTS materials_by_account ON user_materials(user_id,created_at DESC);`);
    this.insert = db.prepare(`INSERT OR IGNORE INTO user_materials
      (user_id,id,name,mime,kind,session_id,session_title,simple,origin,created_at,data)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    this.find = db.prepare("SELECT id,name,mime,data IS NOT NULL AS available FROM user_materials WHERE user_id=? AND id=?");
    this.index = db.prepare(`SELECT id,name,mime,length(data) AS size,created_at AS createdAt,
      session_id AS sessionId,session_title AS sessionTitle,simple,origin
      FROM user_materials WHERE user_id=? AND data IS NOT NULL ORDER BY created_at DESC,id`);
    this.file = db.prepare("SELECT name,mime,data FROM user_materials WHERE user_id=? AND id=? AND data IS NOT NULL");
    this.remove = db.prepare("UPDATE user_materials SET data=NULL WHERE user_id=? AND id=? AND data IS NOT NULL");
  }
  id(source, key, index, origin) {
    return "material_" + createHash("sha256").update(JSON.stringify([source.sessionId, key, index, origin])).digest("hex").slice(0, 32);
  }
  save(userId, id, file, source, origin, createdAt) {
    if (!file.data?.length || file.data.length > MAX_MATERIAL_BYTES) return null;
    const name = materialName(file.name);
    const mime = storedMime(name, file.mime);
    this.insert.run(userId, id, name, mime, materialKind(name, mime), source.sessionId, source.sessionTitle,
      Number(source.simple), origin, createdAt, file.data);
    const row = this.find.get(userId, id);
    return row?.available ? { id: row.id, name: row.name } : null;
  }
  archiveUploads(userId, sessions) {
    for (const session of sessions) {
      const source = materialSource(session);
      for (const message of session.messages) {
        if (message.role !== "user" || !Array.isArray(message.attachments)) continue;
        for (const [index, attachment] of message.attachments.entries()) {
          const id = this.id(source, message.id, index, "upload");
          if (!this.find.get(userId, id)) this.save(userId, id,
            { ...attachment, data: Buffer.from(attachment.data, attachment.mime === "text/plain" ? "utf8" : "base64") },
            source, "upload", message.createdAt);
        }
      }
    }
  }
  list(userId) {
    return this.index.all(userId).map(row => {
      const mime = storedMime(row.name, row.mime);
      return { ...row, mime, kind: materialKind(row.name, mime), simple: Boolean(row.simple) };
    });
  }
  get(userId, id) {
    const file = this.file.get(userId, id);
    return file && { ...file, mime: storedMime(file.name, file.mime) };
  }
  delete(userId, id) { return Boolean(this.remove.run(userId, id).changes); }
}
