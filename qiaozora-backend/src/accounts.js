import { createInitialState } from "./domain/workspace.js";
import { emailValid, HttpError, LOGIN_HISTORY_LIMIT, passwordRecord, SESSION_LIFETIME, sessionHash } from "./store.js";

const avatarLimit = 512 * 1024;
export const PROFILE_REQUEST_LIMIT = 720 * 1024;

function profileText(value, maximum, label, multiline = false) {
  const forbidden = multiline ? /[\x00-\x08\x0b-\x1f\x7f]/u : /[\x00-\x1f\x7f]/u;
  const text = multiline && typeof value === "string" ? value.replace(/\r\n?/g, "\n") : value;
  if (typeof text !== "string" || forbidden.test(text) || text.trim().length > maximum)
    throw new HttpError(400, "invalid_profile", `${label}最多 ${maximum} 个字符。`);
  return text.trim();
}

function avatarValue(value) {
  if (value === "") return value;
  const match = typeof value === "string" && /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (match) {
    const [, type, encoded] = match;
    const data = Buffer.from(encoded, "base64");
    const signature = type === "png" ? data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
      : type === "jpeg" ? data.subarray(0, 3).toString("hex") === "ffd8ff" && data.subarray(-2).toString("hex") === "ffd9"
      : data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
    if (signature && data.length > 16 && data.length <= avatarLimit && data.toString("base64") === encoded) return value;
  }
  throw new HttpError(400, "invalid_avatar", "请选择有效的 JPG、PNG 或 WebP 头像，处理后的文件需在 512 KB 内。");
}

export function loginDevice(userAgent = "") {
  const os = /Android/.test(userAgent) ? "Android" : /iPhone|iPad|iPod/.test(userAgent) ? "iOS" :
    /Windows/.test(userAgent) ? "Windows" : /Macintosh/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : "";
  const browser = /Edg(?:A|iOS)?\//.test(userAgent) ? "Edge" : /Chrome|Chromium|CriOS/.test(userAgent) ? "Chrome" :
    /Firefox|FxiOS/.test(userAgent) ? "Firefox" : /Safari/.test(userAgent) ? "Safari" : "";
  return [browser, os].filter(Boolean).join(" · ") || "未知设备";
}

export class Accounts {
  constructor(store) {
    this.store = store;
    this.db = store.db;
  }

  details(user) {
    const profile = this.db.prepare("SELECT display_name AS displayName,bio,avatar,phone FROM account_profiles WHERE user_id=?").get(user.id);
    return { user, profile: profile || { displayName: "", bio: "", avatar: "", phone: "" } };
  }

  saveProfile(user, { displayName, bio, avatar }) {
    const name = profileText(displayName, 40, "用户名");
    const intro = profileText(bio, 240, "自我介绍", true);
    const image = avatar === undefined ? null : avatarValue(avatar);
    this.db.prepare(`INSERT INTO account_profiles (user_id,display_name,bio,avatar) VALUES (?,?,?,COALESCE(?,''))
      ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,avatar=COALESCE(?,account_profiles.avatar)`)
      .run(user.id, name, intro, image, image);
    return this.details(user);
  }

  loginRecords(user, token, history) {
    const current = sessionHash(token);
    if (history) {
      const entries = this.db.prepare(`SELECT signed_in_at AS signedInAt,method,device,token_hash=? AS current
        FROM account_logins WHERE user_id=? ORDER BY id DESC LIMIT ?`).all(current, user.id, LOGIN_HISTORY_LIMIT);
      return { userId: user.id, entries };
    }
    const entries = this.db.prepare(`WITH live AS (
        SELECT token_hash,expires_at FROM user_sessions WHERE user_id=? AND expires_at>?
        UNION
        SELECT token_hash,expires_at FROM sessions WHERE ?=1 AND expires_at>?
      ) SELECT COALESCE(l.signed_in_at,live.expires_at-?) AS signedInAt,live.expires_at AS expiresAt,
        COALESCE(l.method,'') AS method,COALESCE(l.device,'未知设备') AS device,live.token_hash=? AS current
      FROM live LEFT JOIN account_logins l ON l.token_hash=live.token_hash AND l.user_id=?
      ORDER BY current DESC,signedInAt DESC`).all(user.id, Date.now(), Number(user.legacy), Date.now(), SESSION_LIFETIME, current, user.id);
    return { userId: user.id, entries };
  }

  requirePassword(user, value) {
    if (!this.store.verifyUserPassword(user.id, value)) throw new HttpError(403, "wrong_current_password", "当前密码不正确。");
  }

  changePassword(user, token, input) {
    return this.store.transaction(() => {
      this.requirePassword(user, input.currentPassword);
      if (input.password === input.currentPassword) throw new HttpError(400, "same_password", "请输入与当前密码不同的新密码。");
      const { salt, hash } = passwordRecord(input.password);
      const current = sessionHash(token);
      this.db.prepare("UPDATE users SET salt=?,hash=? WHERE id=?").run(salt, hash, user.id);
      this.db.prepare("DELETE FROM user_sessions WHERE user_id=? AND token_hash<>?").run(user.id, current);
      if (user.legacy) {
        this.db.prepare("UPDATE owner SET salt=?,hash=? WHERE id=1").run(salt, hash);
        this.db.prepare("DELETE FROM sessions WHERE token_hash<>?").run(current);
      }
      return { userId: user.id };
    });
  }

  changeEmail(user, input) {
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    if (!emailValid(email)) throw new HttpError(400, "invalid_email", "请输入有效的邮箱地址。");
    return this.store.transaction(() => {
      this.requirePassword(user, input.currentPassword);
      if (this.db.prepare("SELECT 1 FROM users WHERE email=? AND id<>?").get(email, user.id))
        throw new HttpError(409, "email_exists", "此邮箱已用于其他账号。");
      this.db.prepare("UPDATE users SET email=? WHERE id=?").run(email, user.id);
      return this.details({ ...user, email });
    });
  }

  changePhone(user, input) {
    const phone = typeof input.phone === "string" && input.phone.length <= 32 ? input.phone.trim().replace(/[ ()-]/g, "") : "";
    if (!/^\+?[1-9]\d{6,14}$/.test(phone)) throw new HttpError(400, "invalid_phone", "请输入有效的手机号，可带国际区号。");
    return this.store.transaction(() => {
      this.requirePassword(user, input.currentPassword);
      this.db.prepare(`INSERT INTO account_profiles (user_id,phone) VALUES (?,?)
        ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone`).run(user.id, phone);
      return this.details(user);
    });
  }

  deleteAccount(user, input, clearReplies) {
    if (input.confirmation !== "注销") throw new HttpError(400, "confirm_closure", "请输入「注销」确认操作。");
    this.store.transaction(() => {
      this.requirePassword(user, input.currentPassword);
      clearReplies();
      this.db.prepare("DELETE FROM user_sessions WHERE user_id=?").run(user.id);
      this.db.prepare("DELETE FROM user_workspaces WHERE user_id=?").run(user.id);
      this.db.prepare("DELETE FROM user_materials WHERE user_id=?").run(user.id);
      this.db.prepare("DELETE FROM workflow_runs WHERE user_id=?").run(user.id);
      this.db.prepare("DELETE FROM workbench_model_usage WHERE user_id=?").run(user.id);
      this.db.prepare("DELETE FROM plugin_runs WHERE user_id=?").run(user.id);
      this.db.prepare("DELETE FROM plugin_invocations WHERE user_id=?").run(user.id);
      this.db.prepare("DELETE FROM plugin_connections WHERE user_id=?").run(user.id);
      // 信息收集与分析已移除；旧数据库可能仍留有 intel_* 表，注销时仅在表存在时清理该账号数据。
      const legacyIntel = new Set(this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'intel_%'").all().map(row => row.name));
      for (const table of ["intel_saved", "intel_muted", "intel_alerts", "intel_rules", "intel_briefs", "intel_readers"])
        if (legacyIntel.has(table)) this.db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(user.id);
      if (legacyIntel.has("intel_entries") && legacyIntel.has("intel_sources"))
        this.db.prepare("DELETE FROM intel_entries WHERE source_id IN (SELECT id FROM intel_sources WHERE user_id=?)").run(user.id);
      if (legacyIntel.has("intel_sources"))
        this.db.prepare("DELETE FROM intel_sources WHERE user_id=?").run(user.id);
      if (user.legacy) {
        this.db.exec("DELETE FROM auth_legacy WHERE id=1; DELETE FROM owner WHERE id=1; DELETE FROM sessions;");
        this.db.prepare("UPDATE workspace SET body=?,revision=revision+1,updated_at=? WHERE id=1")
          .run(JSON.stringify(createInitialState()), new Date().toISOString());
      }
      this.db.prepare("DELETE FROM users WHERE id=?").run(user.id);
    });
    this.store.materialBackfilled.delete(user.id);
  }
}
