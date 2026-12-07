import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const timestamp = () => new Date().toISOString();
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export class AdminStore {
  constructor(directory) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path.join(directory, 'admin.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), salt TEXT NOT NULL, hash TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS platform_staff_sessions (hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL, member TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS platform_staff_sessions_member ON platform_staff_sessions(member);
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, time TEXT NOT NULL, action TEXT NOT NULL, result TEXT NOT NULL, detail TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, action TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL, finished TEXT, message TEXT NOT NULL, output TEXT NOT NULL);
      UPDATE jobs SET status='interrupted', finished=datetime('now'), message='管理服务重启，操作结果请以当前服务状态为准。' WHERE status='running';
    `);
    if (this.db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'member')) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec(`INSERT OR IGNORE INTO platform_staff_sessions SELECT hash,csrf,expires,member FROM sessions WHERE member IS NOT NULL;
          DELETE FROM sessions WHERE member IS NOT NULL;
          ALTER TABLE sessions DROP COLUMN member;`);
        this.db.exec('COMMIT');
      } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    }
  }
  hasOwner() { return Boolean(this.db.prepare('SELECT 1 FROM owner WHERE id=1').get()); }
  async setup(password) {
    if (typeof password !== 'string' || password.length < 10 || password.length > 128)
      throw new HttpError(400, '请设置 10–128 个字符的管理密码。');
    if (this.hasOwner()) throw new HttpError(409, '管理后台已初始化，请登录。');
    const salt = randomBytes(16).toString('hex');
    const hash = (await derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })).toString('hex');
    if (!this.db.prepare('INSERT OR IGNORE INTO owner VALUES (1, ?, ?)').run(salt, hash).changes)
      throw new HttpError(409, '管理后台已初始化，请登录。');
    this.audit('setup', 'success', '已设置独立管理密码');
  }
  async checkPassword(password) {
    if (typeof password !== 'string' || password.length > 128) return false;
    const owner = this.db.prepare('SELECT salt, hash FROM owner WHERE id=1').get();
    if (!owner) return false;
    const candidate = await derive(password, owner.salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(candidate, Buffer.from(owner.hash, 'hex'));
  }
  createSession(member = null) {
    const now = Date.now();
    this.db.prepare('DELETE FROM sessions WHERE expires < ?').run(now);
    this.db.prepare('DELETE FROM platform_staff_sessions WHERE expires < ?').run(now);
    const token = randomBytes(32).toString('hex');
    const csrf = randomBytes(24).toString('hex');
    const session = [digest(token), csrf, now + 8 * 3600_000];
    // Previous releases recognize every row in sessions as an owner session.
    if (member === null) this.db.prepare('INSERT INTO sessions(hash,csrf,expires) VALUES (?,?,?)').run(...session);
    else this.db.prepare('INSERT INTO platform_staff_sessions(hash,csrf,expires,member) VALUES (?,?,?,?)').run(...session, member);
    return { token, csrf };
  }
  session(token) {
    if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
    const args = [digest(token), Date.now()];
    return this.db.prepare('SELECT csrf,NULL AS member FROM sessions WHERE hash=? AND expires>?').get(...args) ||
      this.db.prepare('SELECT csrf,member FROM platform_staff_sessions WHERE hash=? AND expires>?').get(...args) || null;
  }
  logout(token) {
    if (!token) return;
    const hash = digest(token);
    this.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash);
    this.db.prepare('DELETE FROM platform_staff_sessions WHERE hash=?').run(hash);
  }
  audit(action, result, detail = '') {
    this.db.prepare('INSERT INTO audit(time, action, result, detail) VALUES (?, ?, ?, ?)').run(timestamp(), action, result, String(detail).slice(0, 1500));
    this.db.exec('DELETE FROM audit WHERE id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT 1000)');
  }
  audits() { return this.db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 40').all(); }
  auditSearch({ q = '', result = '', action = '', page = 1, limit = 20 } = {}) {
    const term = String(q).slice(0, 200), size = Math.min(1000, Math.max(1, Number(limit) || 20));
    const current = Math.max(1, Number(page) || 1);
    const where = `WHERE (?='' OR instr(lower(action),lower(?)) OR instr(lower(detail),lower(?)) OR instr(lower(result),lower(?)))
      AND (?='' OR result=?) AND (?='' OR action=?)`;
    const args = [term, term, term, term, result, result, action, action];
    const total = this.db.prepare(`SELECT COUNT(*) AS n FROM audit ${where}`).get(...args).n;
    const rows = this.db.prepare(`SELECT * FROM audit ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...args, size, (current - 1) * size);
    return { rows, total, page: current, pages: Math.max(1, Math.ceil(total / size)), limit: size };
  }
  sessionRows(currentToken) {
    const now = Date.now(), current = currentToken ? digest(currentToken) : '';
    const ownerRows = this.db.prepare('SELECT hash,expires FROM sessions WHERE expires>?').all(now)
      .map(row => ({ ...row, member: null }));
    const staffRows = this.db.prepare('SELECT hash,expires,member FROM platform_staff_sessions WHERE expires>?').all(now);
    return [...ownerRows, ...staffRows].map(row => ({
      id: row.hash.slice(0, 16), member: row.member, current: row.hash === current,
      // Sessions have a fixed 8-hour lifetime, so the start time is exact.
      startedAt: new Date(row.expires - 8 * 3600_000).toISOString(),
      expiresAt: new Date(row.expires).toISOString(),
    })).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
  revokeSession(id, currentToken) {
    if (!/^[a-f0-9]{16}$/.test(id || '')) throw new HttpError(400, '会话标识无效。');
    if (currentToken && digest(currentToken).startsWith(id)) throw new HttpError(409, '不能吊销当前会话，请使用退出登录。');
    const matches = ['sessions', 'platform_staff_sessions']
      .flatMap(table => this.db.prepare(`SELECT hash FROM ${table} WHERE substr(hash,1,16)=?`).all(id).map(row => [table, row.hash]));
    if (!matches.length) throw new HttpError(404, '会话不存在或已过期。');
    if (matches.length > 1) throw new HttpError(409, '会话标识不唯一，请刷新后重试。');
    const [[table, hash]] = matches;
    this.db.prepare(`DELETE FROM ${table} WHERE hash=?`).run(hash);
    return { id };
  }
  revokeOtherSessions(currentToken) {
    const current = digest(currentToken || '');
    const removed = this.db.prepare('DELETE FROM sessions WHERE hash<>?').run(current).changes +
      this.db.prepare('DELETE FROM platform_staff_sessions WHERE hash<>?').run(current).changes;
    return { removed: Number(removed) };
  }
  job(id) { return this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id) || null; }
  createJob(action) {
    if (this.db.prepare("SELECT 1 FROM jobs WHERE status='running'").get()) throw new HttpError(409, '已有操作正在执行，请等待完成。');
    const id = randomBytes(12).toString('hex');
    this.db.prepare('INSERT INTO jobs VALUES (?, ?, ?, ?, NULL, ?, ?)').run(id, action, 'running', timestamp(), '正在执行…', '');
    this.db.exec('DELETE FROM jobs WHERE id NOT IN (SELECT id FROM jobs ORDER BY created DESC LIMIT 100)');
    this.audit(action, 'started');
    return id;
  }
  finishJob(id, status, message, output = '') {
    const job = this.db.prepare('SELECT action FROM jobs WHERE id=?').get(id);
    this.db.prepare('UPDATE jobs SET status=?, finished=?, message=?, output=? WHERE id=?').run(status, timestamp(), message, String(output).slice(-24000), id);
    this.audit(job.action, status, message);
  }
  jobs(limit = 12) { return this.db.prepare('SELECT * FROM jobs ORDER BY created DESC LIMIT ?').all(Math.min(100, Math.max(1, limit))); }
  close() { this.db.close(); }
}
