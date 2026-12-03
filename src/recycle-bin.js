import { RECYCLE_PAGE_SIZE, RECYCLE_RETENTION_MS, recycleSummary } from "../public/recycle-bin-core.js";
import { materialKind, storedMime } from "./materials.js";

export class RecycleBin {
  constructor(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS recycle_bin (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, source TEXT NOT NULL,
      deleted_at INTEGER NOT NULL, payload TEXT, data BLOB, mime TEXT,
      session_id TEXT, simple INTEGER, origin TEXT, created_at TEXT,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS recycle_by_user ON recycle_bin(user_id, deleted_at DESC, id);
    CREATE INDEX IF NOT EXISTS recycle_by_expiry ON recycle_bin(deleted_at);`);
    this.expire = db.prepare("DELETE FROM recycle_bin WHERE deleted_at<=?");
    this.index = db.prepare(`SELECT id,kind,title,source,mime,deleted_at AS deletedAt FROM recycle_bin
      WHERE user_id=? AND deleted_at>? ORDER BY deleted_at DESC,id LIMIT ? OFFSET ?`);
    this.find = db.prepare("SELECT payload,session_id AS sessionId FROM recycle_bin WHERE user_id=? AND id=? AND deleted_at>?");
    this.remove = db.prepare("DELETE FROM recycle_bin WHERE user_id=? AND id=?");
    this.insert = db.prepare("INSERT INTO recycle_bin (user_id,id,kind,title,source,deleted_at,payload,session_id) VALUES (?,?,?,?,?,?,?,?)");
    this.copyMaterial = db.prepare(`INSERT INTO recycle_bin
      (user_id,id,kind,title,source,deleted_at,data,mime,session_id,simple,origin,created_at)
      SELECT user_id,id,kind,name,session_title,?,data,mime,session_id,simple,origin,created_at
      FROM user_materials WHERE user_id=? AND id=? AND data IS NOT NULL`);
    this.replaceMaterial = db.prepare(`INSERT INTO user_materials
      (user_id,id,kind,name,session_title,data,mime,session_id,simple,origin,created_at)
      SELECT user_id,id,kind,title,source,data,mime,session_id,simple,origin,created_at
      FROM recycle_bin WHERE user_id=? AND id=? AND data IS NOT NULL
      ON CONFLICT(user_id,id) DO UPDATE SET data=excluded.data WHERE user_materials.data IS NULL`);
  }

  purge(now = Date.now()) { return this.expire.run(now - RECYCLE_RETENTION_MS).changes; }
  list(userId, page, now = Date.now()) {
    const rows = this.index.all(userId, now - RECYCLE_RETENTION_MS, RECYCLE_PAGE_SIZE + 1, page * RECYCLE_PAGE_SIZE);
    const items = rows.slice(0, RECYCLE_PAGE_SIZE).map(row => recycleSummary({
      ...row, kind: row.mime ? materialKind(row.title, storedMime(row.title, row.mime)) : row.kind,
    }));
    return { items, hasMore: rows.length > RECYCLE_PAGE_SIZE };
  }
  get(userId, id, now) { return this.find.get(userId, id, now - RECYCLE_RETENTION_MS); }
  delete(userId, id) { this.remove.run(userId, id); }
  save(userId, entry, sessionId) {
    this.insert.run(userId, entry.id, entry.kind, entry.title, entry.source, entry.deletedAt, JSON.stringify(entry.payload), sessionId);
  }
  saveMaterial(userId, id, now) { return Boolean(this.copyMaterial.run(now, userId, id).changes); }
  restoreMaterial(userId, id) { return Boolean(this.replaceMaterial.run(userId, id).changes); }
}
