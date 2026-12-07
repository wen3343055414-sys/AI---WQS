import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './store.js';

const scryptAsync = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const compact = buffer => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let output = '', value = 0, bits = 0;
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; output += alphabet[(value >> bits) & 31]; }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
};
export const memberScopes = ['overview', 'users', 'models', 'logs', 'orders', 'content', 'marketing', 'tickets', 'keys', 'channels', 'routing', 'risk', 'finance'];
const badAccount = () => new HttpError(400, '请填写有效的管理员账号。');
const passwordValid = password => typeof password === 'string' && password.length >= 10 && password.length <= 128;
const owner = { id: 'owner', account: 'admin', name: '管理员', owner: true, scopes: [...memberScopes, 'settings', 'ops'] };

function totp(secret, step) {
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', Buffer.from(secret, 'hex')).update(time).digest();
  const value = digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff;
  return Buffer.from(String(value % 1_000_000).padStart(6, '0'));
}
function matchStep(secret, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const step = Math.floor(Date.now() / 30000), input = Buffer.from(code);
  return [step, step - 1, step + 1].find(value => timingSafeEqual(totp(secret, value), input)) ?? null;
}

export class PlatformAccess {
  constructor(store) {
    this.store = store;
    this.db = store.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS platform_staff (
        id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
        scopes TEXT NOT NULL, salt TEXT, hash TEXT, invite_hash TEXT, invite_expires INTEGER, enabled INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_owner_totp (
        id INTEGER PRIMARY KEY CHECK(id=1), secret TEXT, pending TEXT, until INTEGER, last_step INTEGER
      );
      INSERT OR IGNORE INTO platform_owner_totp (id) VALUES(1);
    `);
  }
  actor(member) {
    if (member === null) return owner;
    const record = this.db.prepare('SELECT * FROM platform_staff WHERE id=? AND enabled=1').get(member);
    return record ? this.public(record) : null;
  }
  public(row) {
    return { id: row.id, account: row.account, name: row.name, scopes: JSON.parse(row.scopes), owner: false,
      active: row.enabled === 1, invited: !row.hash, expires: row.invite_expires };
  }
  members() {
    return [owner, ...this.db.prepare('SELECT * FROM platform_staff ORDER BY rowid').all().map(row => this.public(row))];
  }
  issue(input) {
    const account = typeof input.account === 'string' ? input.account.trim().toLowerCase() : '';
    if (!/^[a-z0-9][a-z0-9_.@-]{2,79}$/.test(account) || account === 'admin' || account === 'owner') throw badAccount();
    if (this.db.prepare('SELECT 1 FROM platform_staff WHERE account=?').get(account)) throw new HttpError(409, '管理员账号已存在。');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 50) throw new HttpError(400, '请输入 1–50 个字符的管理员名称。');
    const id = randomBytes(12).toString('hex'), token = randomBytes(32).toString('hex'), expires = Date.now() + 48 * 3600000;
    this.db.prepare('INSERT INTO platform_staff VALUES(?,?,?,?,NULL,NULL,?,?,1)').run(id, account, name, this.scopeValue(input.scopes), digest(token), expires);
    this.store.audit('platform_staff_invite', 'success', name);
    return { id, account, token, expires };
  }
  scopeValue(value) {
    if (!Array.isArray(value) || !value.length || value.some(scope => !memberScopes.includes(scope))) throw new HttpError(400, '请至少选择一项有效权限。');
    return JSON.stringify([...new Set(value)]);
  }
  edit(input) {
    if (typeof input.id !== 'string' || typeof input.active !== 'boolean') throw new HttpError(400, '权限配置无效。');
    if (!this.db.prepare('UPDATE platform_staff SET scopes=?,enabled=? WHERE id=?').run(this.scopeValue(input.scopes), Number(input.active), input.id).changes)
      throw new HttpError(404, '管理员不存在。');
    if (!input.active) this.db.prepare('DELETE FROM platform_staff_sessions WHERE member=?').run(input.id);
    this.store.audit('platform_staff_permissions', 'success', '更新管理员权限');
    return { id: input.id };
  }
  async accept(input) {
    if (!/^[a-f0-9]{64}$/.test(input.invitation || '') || !passwordValid(input.password))
      throw new HttpError(400, '邀请无效或密码不足 10 个字符。');
    const hash = digest(input.invitation), issued = this.db.prepare(`SELECT * FROM platform_staff
      WHERE invite_hash=? AND invite_expires>? AND enabled=1 AND hash IS NULL`).get(hash, Date.now());
    if (!issued) throw new HttpError(409, '邀请已使用、过期或停用。');
    const salt = randomBytes(16).toString('hex'), key = await this.key(input.password, salt);
    if (!this.db.prepare('UPDATE platform_staff SET salt=?,hash=?,invite_hash=NULL,invite_expires=NULL WHERE id=? AND invite_hash=? AND enabled=1 AND invite_expires>?')
      .run(salt, key.toString('hex'), issued.id, hash, Date.now()).changes) throw new HttpError(409, '邀请已使用、过期或停用。');
    this.store.audit('platform_staff_accept', 'success', issued.name);
    return this.public(issued);
  }
  key(password, salt) { return scryptAsync(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 }); }
  async authenticate(input) {
    const account = typeof input.account === 'string' ? input.account.trim().toLowerCase() : '';
    if (!account || account === 'admin') {
      if (!(await this.store.checkPassword(input.password))) return null;
      const settings = this.db.prepare('SELECT secret,last_step FROM platform_owner_totp WHERE id=1').get();
      if (settings.secret) {
        const step = matchStep(settings.secret, input.code);
        if (step === null || !this.db.prepare('UPDATE platform_owner_totp SET last_step=? WHERE id=1 AND secret=? AND (last_step IS NULL OR last_step<?)')
          .run(step, settings.secret, step).changes) {
          const error = new HttpError(401, '请输入验证器中当前有效的六位验证码。');
          error.code = 'admin_otp_required';
          throw error;
        }
      }
      return owner;
    }
    if (!passwordValid(input.password) || account.length > 80) return null;
    const row = this.db.prepare('SELECT * FROM platform_staff WHERE account=? AND hash IS NOT NULL AND enabled=1').get(account);
    const candidate = await this.key(input.password, row?.salt || 'invalid');
    return row && timingSafeEqual(candidate, Buffer.from(row.hash, 'hex')) ? this.public(row) : null;
  }
  async changePassword(actor, token, input) {
    if (!passwordValid(input.password)) throw new HttpError(400, '新密码需要 10–128 个字符。');
    if (input.password === input.currentPassword) throw new HttpError(400, '新密码不能与当前密码相同。');
    if (actor.owner) {
      if (!(await this.store.checkPassword(input.currentPassword))) throw new HttpError(403, '当前密码不正确。');
      const salt = randomBytes(16).toString('hex'), hash = (await this.key(input.password, salt)).toString('hex');
      const settings = this.db.prepare('SELECT secret,last_step FROM platform_owner_totp WHERE id=1').get();
      if (settings.secret) {
        const step = matchStep(settings.secret, input.code);
        if (step === null || step <= (settings.last_step ?? -1))
          throw new HttpError(401, '请输入验证器中当前有效的六位验证码。');
        this.db.prepare('UPDATE platform_owner_totp SET last_step=? WHERE id=1').run(step);
      }
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.prepare('UPDATE owner SET salt=?,hash=? WHERE id=1').run(salt, hash);
        this.db.prepare('DELETE FROM sessions WHERE hash<>?').run(digest(token));
        this.store.audit('platform_password_change', 'success', '超级管理员修改管理密码，其他会话已吊销');
        this.db.exec('COMMIT');
      } catch (error) { this.db.exec('ROLLBACK'); throw error; }
      return { ok: true };
    }
    const row = this.db.prepare('SELECT * FROM platform_staff WHERE id=? AND hash IS NOT NULL AND enabled=1').get(actor.id);
    if (!row || !passwordValid(input.currentPassword) ||
        !timingSafeEqual(await this.key(input.currentPassword, row.salt), Buffer.from(row.hash, 'hex')))
      throw new HttpError(403, '当前密码不正确。');
    const salt = randomBytes(16).toString('hex'), hash = (await this.key(input.password, salt)).toString('hex');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('UPDATE platform_staff SET salt=?,hash=? WHERE id=?').run(salt, hash, actor.id);
      this.db.prepare('DELETE FROM platform_staff_sessions WHERE member=? AND hash<>?').run(actor.id, digest(token));
      this.store.audit('platform_password_change', 'success', actor.name + ' 修改管理密码，其他会话已吊销');
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    return { ok: true };
  }
  totpEnabled() { return Boolean(this.db.prepare('SELECT secret FROM platform_owner_totp WHERE id=1').get().secret); }
  totpBegin() {
    if (this.totpEnabled()) throw new HttpError(409, '登录二次验证已启用。');
    const secret = randomBytes(20);
    this.db.prepare('UPDATE platform_owner_totp SET pending=?,until=? WHERE id=1').run(secret.toString('hex'), Date.now() + 10 * 60000);
    return { secret: compact(secret) };
  }
  totpSave(input, token) {
    const row = this.db.prepare('SELECT * FROM platform_owner_totp WHERE id=1').get();
    const enabled = input.enabled === true, secret = enabled ? row.pending : row.secret;
    if (!secret || enabled && (row.secret || row.until <= Date.now())) throw new HttpError(409, '验证设置已失效，请重新开始。');
    const step = matchStep(secret, input.code);
    if (step === null || !enabled && row.last_step !== null && step <= row.last_step)
      throw new HttpError(400, '验证码无效，请使用验证器中的新验证码。');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('UPDATE platform_owner_totp SET secret=?,pending=NULL,until=NULL,last_step=? WHERE id=1').run(enabled ? secret : null, enabled ? step : null);
      this.db.prepare('DELETE FROM sessions WHERE hash<>?').run(digest(token));
      this.store.audit('platform_totp', 'success', enabled ? '开启登录二次验证' : '关闭登录二次验证');
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    return { enabled };
  }
}
