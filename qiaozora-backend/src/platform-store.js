import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { HttpError, emailValid } from "./store.js";
import { PlatformCommerce, choice, nowIso, optionalText, requiredText, rowId, tiers, whole } from "./platform-commerce.js";

const dayMs = 86400000, offset = 8 * 3600000;
const today = () => new Date(Date.now() + offset).toISOString().slice(0, 10);
const dayStart = value => Date.parse(value + "T00:00:00+08:00");
const id = value => requiredText(value, "记录编号", 128);
const contentKinds = ["智能体", "工作流", "作品", "提示词"];
const ticketKinds = ["技术类", "退款类", "财务类", "使用类"];
const reviewKinds = ["注册限速", "免费版单日调用", "敏感词内容拦截", "API 失败复核", "大额充值复核", "密钥短时多 IP 调用"];
const siteDefaults = { name: "宙桥 QIAOZORA", tagline: "", email: "", announcement: "", announcementAt: "", registration: true, maintenance: false };
const userJoin = `FROM users u LEFT JOIN account_profiles a ON a.user_id=u.id LEFT JOIN platform_users s ON s.user_id=u.id
  LEFT JOIN platform_plans p ON p.id=COALESCE(s.plan_id,'free') LEFT JOIN platform_verifications v ON v.user_id=u.id`;
const userFields = `u.id,u.username AS account,COALESCE(NULLIF(a.display_name,''),u.username) AS name,u.email,
  a.phone,u.created_at AS created,COALESCE(s.blocked,0) AS blocked,COALESCE(p.tier,'免费版') AS tier,s.daily_limit AS quota,
  p.id AS planId,COALESCE(p.quota,0) AS planQuota,COALESCE(v.state='verified',0) AS verified,v.state AS verification`;
const activityFields = `COUNT(*) AS requests, COALESCE(SUM(status='success'),0) AS succeeded, COALESCE(SUM(status='failed'),0) AS failed,
  SUM(total_tokens) AS tokens, ROUND(AVG(CASE WHEN status='success' THEN latency_ms END)) AS averageMs`;
const keyHash = token => createHash("sha256").update(token).digest("hex");
const conflict = message => new HttpError(409, "state_changed", message);
function notFound(label) { throw new HttpError(404, "not_found", `${label}不存在。`); }
function inQuery(q, field) { return q.get(field)?.trim().slice(0, 254) || ""; }
function pageOf(db, from, args, fields, sort, q, size = 10) {
  const limit = [8, 10, 20, 50, 100].includes(Number(q.get("limit"))) ? Number(q.get("limit")) : size;
  const total = db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args).n;
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(pages, Math.trunc(Number(q.get("page"))) || 1));
  const rows = db.prepare(`SELECT ${fields} ${from} ORDER BY ${sort} LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  return { rows, total, pages, page, limit };
}
function rangeFor(q, period) {
  const value = inQuery(q, "date") || (period === "month" ? today().slice(0, 7) : today());
  const month = period === "month";
  const date = month ? value + "-01" : value;
  const start = dayStart(date);
  if (date.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(start) ||
      new Date(start + offset).toISOString().slice(0, 10) !== date)
    throw new HttpError(400, "invalid_date", "日期格式无效。");
  const end = month ? dayStart(new Date(Date.parse(date) + 32 * dayMs).toISOString().slice(0, 7) + "-01") : start + dayMs;
  return { start, end, value };
}
export function platformIp(request, trustFrontend = false) {
  const forwarded = request.headers["x-qiaozora-client-ip"];
  const raw = trustFrontend && typeof forwarded === "string" && isIP(forwarded) ? forwarded : request.socket.remoteAddress || "";
  return raw.replace(/^::ffff:(?=\d)/i, "").toLowerCase();
}

export class PlatformStore {
  constructor(store) {
    this.store = store;
    this.db = store.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS platform_users (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, blocked INTEGER NOT NULL DEFAULT 0,
        daily_limit INTEGER, plan_id TEXT NOT NULL DEFAULT 'free', plan_order_id TEXT
      );
      CREATE TABLE IF NOT EXISTS platform_site (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS platform_verifications (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, organization TEXT NOT NULL,
        reference TEXT NOT NULL, state TEXT NOT NULL, note TEXT NOT NULL, updated TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_posts (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, author TEXT NOT NULL,
        body TEXT NOT NULL, state TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
        views INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_pushes (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS platform_tickets (
        id TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, account TEXT NOT NULL,
        subject TEXT NOT NULL, kind TEXT NOT NULL, priority TEXT NOT NULL, state TEXT NOT NULL,
        order_id TEXT, created TEXT NOT NULL, updated TEXT NOT NULL, solved TEXT
      );
      CREATE TABLE IF NOT EXISTS platform_messages (
        id INTEGER PRIMARY KEY, ticket_id TEXT NOT NULL REFERENCES platform_tickets(id), author TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_keys (
        id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL, digest TEXT NOT NULL UNIQUE, mask TEXT NOT NULL, model_key TEXT NOT NULL,
        daily_limit INTEGER NOT NULL, revoked TEXT, created TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_key_calls (
        request_id TEXT PRIMARY KEY, key_id TEXT NOT NULL REFERENCES platform_keys(id) ON DELETE CASCADE, started INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_key_location (
        key_id TEXT PRIMARY KEY REFERENCES platform_keys(id) ON DELETE CASCADE, ip TEXT NOT NULL, checked INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS platform_calls_key ON platform_key_calls(key_id,started);
      CREATE TABLE IF NOT EXISTS platform_risk_rules (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, threshold INTEGER, terms TEXT NOT NULL, active INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_risk_events (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, description TEXT NOT NULL,
        level TEXT NOT NULL, state TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS platform_risk_events_date ON platform_risk_events(created);
      CREATE TABLE IF NOT EXISTS platform_blacklist (
        kind TEXT NOT NULL, value TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY(kind,value)
      );
      CREATE TABLE IF NOT EXISTS platform_log_actions (request_id TEXT PRIMARY KEY, handled TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS platform_usage_date ON workbench_model_usage(started_at DESC,request_id);
    `);
    this.db.prepare("INSERT OR IGNORE INTO platform_site VALUES(1,?,0)").run(JSON.stringify(siteDefaults));
    for (const [key, kind, threshold] of [["registration", reviewKinds[0], 5], ["free", reviewKinds[1], 50], ["content", reviewKinds[2], null],
      ["api", reviewKinds[3], 3], ["payment", reviewKinds[4], 500000], ["key-origin", reviewKinds[5], 5]]) {
      this.db.prepare("INSERT OR IGNORE INTO platform_risk_rules VALUES (?,?,?,?,'',0)").run(key, kind, kind, threshold);
    }
    this.commerce = new PlatformCommerce(store);
    this.registrations = new Map();
  }
  user(id) {
    whole(id, "用户 ID", 1);
    const row = this.db.prepare(`SELECT ${userFields},(SELECT COUNT(*) FROM workbench_model_usage WHERE user_id=u.id) AS calls ${userJoin} WHERE u.id=?`).get(id);
    if (!row) notFound("用户");
    return row;
  }
  users(q) {
    const search = inQuery(q, "q"), tier = inQuery(q, "tier"), state = inQuery(q, "status");
    const rows = pageOf(this.db, `${userJoin} WHERE (instr(lower(u.username),lower(?)) OR instr(lower(COALESCE(u.email,'')),lower(?))
      OR instr(lower(COALESCE(a.display_name,'')),lower(?)) OR instr(COALESCE(a.phone,''),?))
      AND (?='' OR p.tier=?) AND (?='' OR ?='verification' AND v.state='pending' OR ? IN ('0','1') AND COALESCE(s.blocked,0)=?)`,
      [search, search, search, search, tier, tier, state, state, state, Number(state) || 0], `${userFields},
      (SELECT COUNT(*) FROM workbench_model_usage WHERE user_id=u.id) AS calls`, "u.id DESC", q);
    return { ...rows, ...this.userStats(dayStart(today())), plans: this.commerce.plans() };
  }
  userStats(start) {
    return this.db.prepare(`SELECT COUNT(*) AS users, COALESCE(SUM(p.tier='企业版'),0) AS businesses,
      COALESCE(SUM(u.created_at>=? AND u.created_at<?),0) AS newUsers ${userJoin}`)
      .get(new Date(start).toISOString(), new Date(start + dayMs).toISOString());
  }
  verification(userId) {
    this.user(userId);
    return this.db.prepare('SELECT organization,reference,state,note,updated FROM platform_verifications WHERE user_id=?').get(userId) || null;
  }
  requestVerification(userId, input) {
    const current = this.verification(userId);
    if (current && current.state !== 'rejected') throw conflict('当前已有认证申请。');
    const organization = requiredText(input.organization, '企业名称', 120), reference = requiredText(input.reference, '企业登记编号', 80);
    this.db.prepare(`INSERT INTO platform_verifications VALUES(?,?,?,'pending','',?) ON CONFLICT(user_id)
      DO UPDATE SET organization=excluded.organization,reference=excluded.reference,state='pending',note='',updated=excluded.updated`)
      .run(userId, organization, reference, nowIso());
    return this.verification(userId);
  }
  reviewVerification(input) {
    const userId = whole(input.id, '用户 ID', 1);
    const state = choice(input.state, ['verified', 'rejected'], '认证状态');
    const note = state === 'rejected' ? requiredText(input.note, '驳回原因', 500) : '';
    if (!this.db.prepare("UPDATE platform_verifications SET state=?,note=?,updated=? WHERE user_id=? AND state='pending'")
      .run(state, note, nowIso(), userId).changes) throw conflict('认证申请已处理，请刷新后重试。');
    return { id: userId };
  }
  isBlocked(userId) { return this.db.prepare("SELECT blocked FROM platform_users WHERE user_id=?").get(userId)?.blocked === 1; }
  createUser(input) {
    const name = optionalText(input.name, "昵称", 40);
    return this.store.register(input, false, userId => {
      if (name) this.db.prepare("INSERT INTO account_profiles(user_id,display_name) VALUES (?,?)").run(userId, name);
      this.setUserAccess({ id: userId, quota: input.quota, planId: input.planId });
    });
  }
  setUserAccess(input) {
    const user = this.user(input.id), quota = input.quota == null ? null : whole(input.quota, "单日调用额度", 0, 1_000_000);
    const plan = this.db.prepare("SELECT id,active FROM platform_plans WHERE id=?").get(input.planId || user.planId);
    if (!plan || (!plan.active && plan.id !== user.planId)) throw new HttpError(400, "invalid_plan", "请选择已启用的套餐。");
    this.db.prepare(`INSERT INTO platform_users(user_id,daily_limit,plan_id) VALUES(?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET daily_limit=excluded.daily_limit,plan_id=excluded.plan_id,
        plan_order_id=CASE WHEN plan_id=excluded.plan_id THEN plan_order_id ELSE NULL END`).run(user.id, quota, plan.id);
    return this.user(user.id);
  }
  blockUsers(input) {
    const ids = input.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 || typeof input.blocked !== "boolean")
      throw new HttpError(400, "invalid_users", "请选择 1–100 个用户。");
    return this.store.transaction(() => {
      for (const id of new Set(ids)) this.blockUser(id, input.blocked);
      return { count: new Set(ids).size };
    });
  }
  blockUser(id, blocked) {
    const user = this.user(id);
    this.db.prepare(`INSERT INTO platform_users(user_id,blocked) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET blocked=excluded.blocked`).run(id, Number(blocked));
    if (blocked) {
      this.db.prepare("DELETE FROM user_sessions WHERE user_id=?").run(id);
      if (id === this.store.legacyId()) this.db.exec("DELETE FROM sessions");
    }
    return user;
  }
  site() {
    const row = this.db.prepare("SELECT body,revision FROM platform_site WHERE id=1").get();
    return { ...siteDefaults, ...JSON.parse(row.body), revision: row.revision };
  }
  saveSite(input) {
    const name = requiredText(input.name, "站点名称", 80), email = optionalText(input.email, "客服邮箱", 254);
    if (email && !emailValid(email)) throw new HttpError(400, "invalid_email", "请输入有效的客服邮箱。");
    if (typeof input.registration !== "boolean" || typeof input.maintenance !== "boolean")
      throw new HttpError(400, "invalid_config", "站点开关配置无效。");
    const previous = this.site(), announcement = optionalText(input.announcement, "网站公告", 1000);
    const value = { name, email, tagline: optionalText(input.tagline, "站点标语", 120), announcement,
      announcementAt: previous.announcement === announcement ? previous.announcementAt : nowIso(),
      registration: input.registration, maintenance: input.maintenance };
    if (!this.db.prepare("UPDATE platform_site SET body=?,revision=revision+1 WHERE id=1 AND revision=?")
      .run(JSON.stringify(value), whole(input.revision, "当前版本")).changes) throw conflict("站点设置已更新，请刷新后重试。");
    return this.site();
  }
  publish(input) {
    const title = requiredText(input.title, "标题", 80), body = requiredText(input.body, "内容", 1000), key = rowId();
    return this.store.transaction(() => {
      this.db.prepare("INSERT INTO platform_pushes VALUES (?,?,?,?)").run(key, title, body, nowIso());
      if (input.announcement === true) {
        const current = this.site();
        this.saveSite({ ...current, announcement: body });
      }
      return { id: key };
    });
  }
  pushes() {
    return this.db.prepare("SELECT id,title,body,created FROM platform_pushes ORDER BY created DESC,id DESC LIMIT 10").all();
  }
  publicInfo() {
    const { name, tagline, email, announcement, announcementAt, registration, maintenance } = this.site();
    const latest = this.pushes()[0];
    const push = latest && (latest.created > announcementAt || latest.body === announcement) ? latest : null;
    return { name, tagline, email, announcement, registration, maintenance, push };
  }
  content(q) {
    const search = inQuery(q, "q"), type = inQuery(q, "type"), status = inQuery(q, "status");
    const items = pageOf(this.db, `FROM platform_posts WHERE (instr(lower(title),lower(?)) OR instr(lower(author),lower(?)))
      AND (?='' OR kind=?) AND (?='' OR state=?)`, [search, search, type, type, status, status],
      "id,title,kind,author,state,views,created,updated", "CASE WHEN state='待审核' THEN 0 ELSE 1 END,created DESC,id DESC", q, 8);
    const counts = this.db.prepare("SELECT kind,COUNT(*) AS count FROM platform_posts GROUP BY kind").all();
    return { ...items, counts, pending: this.db.prepare("SELECT COUNT(*) AS n FROM platform_posts WHERE state='待审核'").get().n };
  }
  post(input, author) {
    const title = requiredText(input.title, "内容标题", 120), kind = choice(input.kind, contentKinds, "内容类型");
    const body = requiredText(input.body, "内容", 12000);
    const subject = typeof author === "object" ? String(author.id) : "";
    const rules = this.db.prepare("SELECT terms FROM platform_risk_rules WHERE active=1 AND kind=?").all("敏感词内容拦截");
    const content = (title + "\n" + body).toLowerCase();
    if (rules.some(rule => rule.terms.split(/\r?\n/).some(term => term && content.includes(term.toLowerCase())))) {
      this.event("敏感词内容拦截", subject || "管理提交", "内容命中平台规则", "中风险", "已拦截");
      throw new HttpError(400, "content_blocked", "提交内容命中内容审核规则。");
    }
    const key = rowId(), now = nowIso();
    const name = typeof author === "object" ? this.user(author.id).name : (optionalText(input.author, "作者", 80) || "管理员");
    this.db.prepare(`INSERT INTO platform_posts(id,title,kind,author,body,state,created,updated) VALUES(?,?,?,?,?,'待审核',?,?)`)
      .run(key, title, kind, name, body, now, now);
    return { id: key };
  }
  postDetail(key, published = false) {
    const row = this.db.prepare("SELECT * FROM platform_posts WHERE id=?").get(id(key));
    if (!row || published && row.state !== "已上架") notFound("内容");
    if (!published) return row;
    this.db.prepare("UPDATE platform_posts SET views=views+1 WHERE id=?").run(row.id);
    const { title, kind, author, body, created } = row;
    return { id: row.id, title, kind, author, body, created };
  }
  review(input) {
    const { ids, action } = input;
    const transitions = { approve: ["待审核", "已上架"], reject: ["待审核", "已驳回"], down: ["已上架", "已下架"], up: ["已下架", "已上架"] };
    if (!Object.hasOwn(transitions, action) || !Array.isArray(ids) || !ids.length || ids.length > 100)
      throw new HttpError(400, "invalid_content_action", "请选择有效的内容和审核操作。");
    const [before, after] = transitions[action];
    const reason = action === "reject" ? requiredText(input.reason, "驳回原因", 500) : "";
    return this.store.transaction(() => {
      for (const key of new Set(ids)) {
        if (!this.db.prepare("UPDATE platform_posts SET state=?,note=?,updated=? WHERE id=? AND state=?")
          .run(after, reason, nowIso(), id(key), before).changes) throw conflict("选中的内容状态已变化，请刷新后重试。");
      }
      return { count: new Set(ids).size };
    });
  }
  orders(q) {
    const search = inQuery(q, "q"), status = inQuery(q, "status"), tier = inQuery(q, "tier");
    const rows = pageOf(this.db, `FROM platform_orders WHERE (instr(lower(id),lower(?)) OR instr(lower(account),lower(?)))
      AND (?='' OR status=?) AND (?='' OR tier=?)`, [search, search, status, status, tier, tier], "*", "created DESC,id DESC", q, 8);
    const start = dayStart(today()), daily = this.commerce.finance(start, start + dayMs);
    return { ...rows, plans: this.commerce.plans(), revenue: daily.net,
      today: this.db.prepare("SELECT COUNT(*) AS n FROM platform_orders WHERE created>=?").get(new Date(start).toISOString()).n,
      refund: this.db.prepare("SELECT COUNT(*) AS n FROM platform_orders WHERE status IN('requested','approved')").get().n,
      invoices: this.db.prepare("SELECT COUNT(*) AS n FROM platform_orders WHERE status='paid' AND amount>0 AND invoice_ref IS NULL").get().n };
  }
  tickets(q) {
    const search = inQuery(q, "q"), status = inQuery(q, "status"), kind = inQuery(q, "type");
    const rows = pageOf(this.db, `FROM platform_tickets WHERE (instr(lower(subject),lower(?)) OR instr(lower(account),lower(?)) OR instr(lower(id),lower(?)))
      AND (?='' OR state=?) AND (?='' OR kind=?)`, [search, search, search, status, status, kind, kind], "*", "updated DESC,id DESC", q, 20);
    const counts = Object.fromEntries(this.db.prepare("SELECT state,COUNT(*) AS n FROM platform_tickets GROUP BY state").all().map(row => [row.state, row.n]));
    const solvedToday = this.db.prepare("SELECT COUNT(*) AS n FROM platform_tickets WHERE solved>=? AND state='已解决'").get(new Date(dayStart(today())).toISOString()).n;
    const average = this.db.prepare(`SELECT ROUND(AVG((unixepoch(m.created)-unixepoch(t.created))/60.0)) AS n FROM platform_tickets t
      JOIN platform_messages m ON m.id=(SELECT MIN(id) FROM platform_messages WHERE ticket_id=t.id AND author='admin')`).get().n;
    return { ...rows, counts, solvedToday, average };
  }
  ticket(key, userId = null) {
    const ticket = this.db.prepare("SELECT * FROM platform_tickets WHERE id=?").get(id(key));
    if (!ticket || userId !== null && ticket.user_id !== userId) notFound("工单");
    return { ...ticket, messages: this.db.prepare("SELECT author,body,created FROM platform_messages WHERE ticket_id=? ORDER BY id").all(ticket.id) };
  }
  createTicket(input, userId = input.userId) {
    const user = this.user(whole(userId, "用户 ID", 1)), now = nowIso(), key = "TK-" + rowId().slice(0, 12).toUpperCase();
    return this.store.transaction(() => {
      this.db.prepare(`INSERT INTO platform_tickets(id,user_id,account,subject,kind,priority,state,created,updated)
        VALUES(?,?,?,?,?,?,'待处理',?,?)`).run(key, user.id, user.name, requiredText(input.subject, "问题标题", 120), choice(input.kind, ticketKinds, "工单类型"),
        choice(input.priority || "中", ["高", "中", "低"], "优先级"), now, now);
      this.db.prepare("INSERT INTO platform_messages(ticket_id,author,body,created) VALUES (?,'user',?,?)")
        .run(key, requiredText(input.body, "问题内容", 4000), now);
      return { id: key };
    });
  }
  updateTicket(input, userId = null) {
    return this.store.transaction(() => {
      const current = this.ticket(input.id, userId), now = nowIso();
      if (input.action === "reply") {
        this.db.prepare("INSERT INTO platform_messages(ticket_id,author,body,created) VALUES (?,?,?,?)")
          .run(current.id, userId === null ? "admin" : "user", requiredText(input.body, "回复", 4000), now);
        const state = userId === null && current.state === "待处理" ? "处理中" : userId !== null && current.state === "已解决" ? "待处理" : current.state;
        this.db.prepare("UPDATE platform_tickets SET state=?,updated=?,solved=CASE WHEN ?='已解决' THEN solved ELSE NULL END WHERE id=?")
          .run(state, now, state, current.id);
      } else if (input.action === "resolve") {
        this.db.prepare("UPDATE platform_tickets SET state='已解决',solved=COALESCE(solved,?),updated=? WHERE id=?").run(now, now, current.id);
      } else if (input.action === "transfer") {
        this.db.prepare("UPDATE platform_tickets SET state='处理中',kind='技术类',updated=?,solved=NULL WHERE id=?").run(now, current.id);
      } else if (input.action === "link") {
        const order = this.commerce.order(id(input.orderId));
        if (order.user_id === null || order.user_id !== current.user_id) throw conflict("订单与工单所属用户不一致。");
        this.db.prepare("UPDATE platform_tickets SET order_id=?,kind='退款类',updated=? WHERE id=?").run(order.id, now, current.id);
      } else throw new HttpError(400, "invalid_ticket_action", "不支持此工单操作。");
      return this.ticket(current.id, userId);
    });
  }
  keys(q) {
    const search = inQuery(q, "q"), status = inQuery(q, "status"), start = dayStart(today());
    const fields = `k.id,k.name,k.mask,k.model_key AS modelKey,k.daily_limit AS dailyLimit,k.revoked,k.created,u.username AS account,
      CASE WHEN k.revoked IS NOT NULL THEN '已吊销' WHEN EXISTS (SELECT 1 FROM platform_blacklist WHERE kind='key' AND value=k.id) THEN '已拉黑'
        WHEN EXISTS(SELECT 1 FROM platform_risk_events WHERE kind='密钥短时多 IP 调用' AND state='待复核' AND subject=k.id) THEN '疑似泄露' ELSE '启用' END AS state,
      (SELECT COUNT(*) FROM platform_key_calls WHERE key_id=k.id AND started>=?) AS calls,
      (SELECT MAX(started) FROM platform_key_calls WHERE key_id=k.id) AS lastUsed`;
    const scoped = `FROM (SELECT ${fields} FROM platform_keys k JOIN users u ON u.id=k.user_id) WHERE
      (instr(lower(mask),lower(?)) OR instr(lower(account),lower(?)) OR instr(lower(name),lower(?))) AND (?='' OR state=?)`;
    const counts = this.db.prepare(`SELECT COALESCE(SUM(revoked IS NULL AND NOT EXISTS(SELECT 1 FROM platform_blacklist WHERE kind='key' AND value=k.id)),0) AS active,
      COALESCE(SUM(revoked>=?),0) AS monthRevoked FROM platform_keys k`).get(new Date(dayStart(today().slice(0, 7) + "-01")).toISOString());
    return { ...pageOf(this.db, scoped, [start, search, search, search, status, status], "*", "created DESC,id DESC", q), ...counts,
      calls: this.db.prepare("SELECT COUNT(*) AS n FROM platform_key_calls WHERE started>=?").get(start).n,
      suspected: this.db.prepare(`SELECT COUNT(DISTINCT r.subject) AS n FROM platform_risk_events r JOIN platform_keys k ON k.id=r.subject
        WHERE r.kind='密钥短时多 IP 调用' AND r.state='待复核' AND k.revoked IS NULL`).get().n };
  }
  issueKey(input) {
    const user = this.user(whole(input.userId, "所属用户 ID", 1));
    if (user.blocked) throw conflict("请先解除该用户封禁。");
    const key = rowId(), secret = "sk-qz-" + randomBytes(32).toString("hex"), mask = secret.slice(0, 14) + "⋯" + secret.slice(-4);
    const model = optionalText(input.modelKey, "模型", 100);
    if (model && !/^model_[a-zA-Z0-9_-]+$/.test(model)) throw new HttpError(400, "invalid_model", "请选择有效的模型。");
    this.db.prepare("INSERT INTO platform_keys VALUES (?,?,?,?,?,?,?,NULL,?)").run(key, user.id,
      requiredText(input.name, "密钥名称", 80), keyHash(secret), mask, model, whole(input.dailyLimit, "每日限额", 0, 1_000_000), nowIso());
    return { id: key, secret, mask };
  }
  keyUsage(key) {
    const row = this.db.prepare(`SELECT k.id,k.name,k.mask,k.daily_limit AS dailyLimit,k.revoked,
      COUNT(c.request_id) AS calls,COUNT(CASE WHEN c.started>=? THEN 1 END) AS today,SUM(l.total_tokens) AS tokens,MAX(c.started) AS lastUsed
      FROM platform_keys k LEFT JOIN platform_key_calls c ON c.key_id=k.id LEFT JOIN workbench_model_usage l ON l.request_id=c.request_id AND l.user_id=k.user_id
      WHERE k.id=? GROUP BY k.id`).get(dayStart(today()), id(key));
    if (!row) notFound("密钥");
    return row;
  }
  revokeKey(key) {
    if (!this.db.prepare("UPDATE platform_keys SET revoked=COALESCE(revoked,?) WHERE id=?").run(nowIso(), id(key)).changes) notFound("密钥");
    return { id: key };
  }
  keyFromAuthorization(value) {
    const match = typeof value === "string" && /^Bearer (sk-qz-[a-f0-9]{64})$/i.exec(value);
    const key = match && this.db.prepare(`SELECT id,user_id AS userId,model_key AS modelKey,daily_limit AS dailyLimit FROM platform_keys WHERE digest=? AND revoked IS NULL
      AND NOT EXISTS(SELECT 1 FROM platform_blacklist WHERE kind='key' AND value=platform_keys.id)`).get(keyHash(match[1]));
    if (!key || this.isBlocked(key.userId)) throw new HttpError(401, "invalid_api_key", "API 密钥无效或已停用。");
    return key;
  }
  planQuota(plan, user) {
    const scope = user.quota ?? plan.quota;
    const policy = plan.tier === "免费版" ? this.threshold("免费版单日调用") : null;
    const rate = Math.min(scope || Infinity, policy ?? Infinity);
    return {
      effectiveQuota: Number.isFinite(rate) ? rate : null,
      quotaSource: !Number.isFinite(rate) ? "unlimited" :
        policy !== null && policy <= (scope || Infinity) ? "free-policy" :
        user.quota ? "account" : "plan",
    };
  }
  accountPlans(account) {
    const user = this.user(account);
    return this.commerce.plans().filter(plan => plan.active).map(({ members, ...plan }) => ({
      ...plan, current: plan.id === user.planId, ...this.planQuota(plan, user),
    }));
  }
  dailyModelLimit(user) {
    const scope = user.quota ?? user.planQuota;
    const policy = user.tier === "免费版" ? this.threshold("免费版单日调用") : null;
    return { rate: Math.min(scope || Infinity, policy ?? Infinity), policy };
  }
  dailyModelCalls(account, start) {
    return this.db.prepare("SELECT COUNT(*) AS n FROM workbench_model_usage WHERE user_id=? AND started_at>=?").get(account, start).n;
  }
  planUsage(account) {
    const user = this.user(account), date = today();
    const plan = this.db.prepare("SELECT name FROM platform_plans WHERE id=?").get(user.planId);
    const { rate } = this.dailyModelLimit(user);
    return {
      plan: { id: user.planId, name: plan?.name || user.tier, tier: user.tier },
      day: { date, calls: this.dailyModelCalls(account, dayStart(date)), limit: Number.isFinite(rate) ? rate : null },
    };
  }
  allowModelUse(account, apiKey) {
    const user = this.user(account);
    if (user.blocked) throw new HttpError(403, "account_blocked", "账号已封禁。");
    const start = dayStart(today());
    const { rate, policy } = this.dailyModelLimit(user);
    if (Number.isFinite(rate) && this.dailyModelCalls(account, start) >= rate) {
      if (policy !== null) this.event("免费版单日调用", String(account), "账号超出单日模型调用额度", "中风险", "已拦截", dayMs);
      throw new HttpError(429, "daily_limit", "已达到账号单日模型调用额度。");
    }
    if (!apiKey) return user.tier;
    const key = this.db.prepare(`SELECT daily_limit FROM platform_keys WHERE id=? AND user_id=? AND revoked IS NULL
      AND NOT EXISTS(SELECT 1 FROM platform_blacklist WHERE kind='key' AND value=platform_keys.id)`).get(apiKey, account);
    if (!key) throw new HttpError(401, "invalid_api_key", "API 密钥无效或已停用。");
    if (key.daily_limit && this.db.prepare("SELECT COUNT(*) AS n FROM platform_key_calls WHERE key_id=? AND started>=?").get(apiKey, start).n >= key.daily_limit)
      throw new HttpError(429, "key_daily_limit", "已达到此密钥的单日调用额度。");
    return user.tier;
  }
  noteModelUse(key, requestId, started) {
    if (key) this.db.prepare("INSERT OR IGNORE INTO platform_key_calls VALUES(?,?,?)").run(requestId, key, started);
  }
  checkKeyLocation(key, ip) {
    const minutes = this.threshold('密钥短时多 IP 调用');
    if (minutes === null || !ip || !isIP(ip)) return;
    const current = this.db.prepare('SELECT ip,checked FROM platform_key_location WHERE key_id=?').get(key);
    if (current && current.ip !== ip && Date.now() - current.checked < minutes * 60000)
      this.event('密钥短时多 IP 调用', key, 'API 密钥短时间内经多个 IP 调用', '高风险', '待复核', minutes * 60000);
    this.db.prepare(`INSERT INTO platform_key_location VALUES(?,?,?) ON CONFLICT(key_id)
      DO UPDATE SET ip=excluded.ip,checked=excluded.checked`).run(key, ip, Date.now());
  }
  logList(q) {
    const { start, end, value } = rangeFor(q, "day");
    const search = inQuery(q, "q"), model = inQuery(q, "model"), status = inQuery(q, "status");
    const from = `FROM workbench_model_usage l JOIN users u ON u.id=l.user_id LEFT JOIN account_profiles a ON a.user_id=u.id
      LEFT JOIN platform_log_actions r ON r.request_id=l.request_id LEFT JOIN platform_key_calls k ON k.request_id=l.request_id
      LEFT JOIN platform_keys p ON p.id=k.key_id WHERE l.started_at>=? AND l.started_at<?
      AND (instr(lower(l.request_id),lower(?)) OR instr(lower(u.username),lower(?)) OR instr(lower(COALESCE(a.display_name,'')),lower(?)) OR instr(lower(COALESCE(p.mask,'')),lower(?)))
      AND (?='' OR COALESCE(l.model_key,l.model_id)=?) AND (?='' OR l.status=?)`;
    const fields = `l.request_id AS id,l.started_at AS started,l.model,l.model_key AS modelKey,l.provider,
      COALESCE(NULLIF(a.display_name,''),u.username) AS account,l.total_tokens AS tokens,l.latency_ms AS latency,
      l.status,l.http_status AS httpStatus,l.source,r.handled,p.mask AS apiKey`;
    const table = pageOf(this.db, from, [start, end, search, search, search, search, model, model, status, status], fields, "l.started_at DESC,l.request_id DESC", q);
    const models = this.db.prepare(`SELECT COALESCE(model_key,model_id) id,MAX(model) name FROM workbench_model_usage
      WHERE started_at>=? AND started_at<? GROUP BY id ORDER BY name`).all(start, end);
    return { ...table, date: value, stats: this.usage(start, end).stats, models };
  }
  handleLog(key) {
    if (!this.db.prepare("SELECT 1 FROM workbench_model_usage WHERE request_id=? AND status='failed'").get(id(key))) notFound("异常请求");
    this.db.prepare("INSERT OR IGNORE INTO platform_log_actions VALUES (?,?)").run(key, nowIso());
    return { id: key };
  }
  usage(start, end, bucketMs = 7200000) {
    const scope = "FROM workbench_model_usage WHERE started_at>=? AND started_at<?";
    const stats = this.db.prepare(`SELECT ${activityFields} ${scope}`).get(start, end);
    const samples = this.db.prepare(`SELECT COUNT(latency_ms) AS n ${scope} AND status='success'`).get(start, end).n;
    const p95 = samples ? this.db.prepare(`SELECT latency_ms AS ms ${scope} AND status='success' AND latency_ms IS NOT NULL ORDER BY latency_ms LIMIT 1 OFFSET ?`)
      .get(start, end, Math.ceil(samples * .95) - 1).ms : null;
    const byModel = this.db.prepare(`SELECT COALESCE(model_key,model_id) AS id,MAX(model) AS name,MAX(provider) AS provider,
      ${activityFields},SUM(input_tokens) AS inputTokens,SUM(output_tokens) AS outputTokens ${scope} GROUP BY id ORDER BY requests DESC,name`).all(start, end);
    const hours = this.db.prepare(`SELECT CAST((started_at-?)/? AS INTEGER) AS bucket,COUNT(*) AS requests,COUNT(CASE WHEN status='success' THEN 1 END) AS succeeded
      ${scope} GROUP BY bucket`).all(start, bucketMs, start, end);
    return { stats: { ...stats, p95 }, byModel, hours };
  }
  overview(q) {
    const { start, end, value } = rangeFor(q, "day"), at = new Date(start).toISOString();
    const previous = start - dayMs, window = start - 6 * dayMs;
    const growth = this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE created_at>=? AND created_at<?").get(new Date(window).toISOString(), new Date(end).toISOString()).n;
    const retention = days => {
      const base = start - days * dayMs;
      const group = this.db.prepare(`SELECT COUNT(*) count,COUNT(CASE WHEN EXISTS(SELECT 1 FROM account_logins l WHERE l.user_id=u.id
        AND l.signed_in_at>=? AND l.signed_in_at<?) THEN 1 END) held FROM users u WHERE created_at>=? AND created_at<?`)
        .get(start, end, new Date(base).toISOString(), new Date(base + dayMs).toISOString());
      return group.count ? group.held / group.count : null;
    };
    const feed = this.db.prepare(`SELECT l.request_id AS id,l.started_at AS started,COALESCE(NULLIF(a.display_name,''),u.username) AS account,
      l.model,l.status,l.http_status AS httpStatus FROM workbench_model_usage l JOIN users u ON u.id=l.user_id
      LEFT JOIN account_profiles a ON a.user_id=u.id WHERE l.started_at>=? AND l.started_at<? ORDER BY l.started_at DESC LIMIT 6`).all(start, end);
    const orders = this.orders(new URLSearchParams());
    return { date: value, ...this.usage(start, end), previous: { usage: this.usage(previous, start).stats, users: this.userStats(previous).newUsers,
      revenue: this.commerce.finance(previous, start).net }, users: this.userStats(start), feed,
      pending: { errors: this.db.prepare(`SELECT COUNT(*) AS n FROM workbench_model_usage l WHERE l.started_at>=? AND l.started_at<?
        AND l.status='failed' AND NOT EXISTS (SELECT 1 FROM platform_log_actions r WHERE r.request_id=l.request_id)`).get(start, end).n,
        posts: this.db.prepare("SELECT COUNT(*) AS n FROM platform_posts WHERE state='待审核'").get().n,
        refunds: orders.refund, invoices: orders.invoices,
        verification: this.db.prepare("SELECT COUNT(*) AS n FROM platform_verifications WHERE state='pending'").get().n },
      revenue: this.commerce.finance(start, end).net, growth, retention1: retention(1), retention7: retention(7),
      paid: this.db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM platform_orders WHERE status='paid' AND amount>0").get().n,
      upgraded: this.db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM platform_orders WHERE paid>=? AND paid<? AND tier<>'免费版' AND status='paid'").get(at, new Date(end).toISOString()).n,
      counts: { users: this.userStats(start).users, tickets: this.db.prepare("SELECT COUNT(*) AS n FROM platform_tickets WHERE state='待处理'").get().n,
        marketing: this.commerce.marketing().campaigns.filter(item => item.status === "进行中").length,
        risk: this.db.prepare("SELECT COUNT(*) AS n FROM platform_risk_events WHERE state='待复核' AND seen=0").get().n },
    };
  }
  finance(q) {
    const { start, end, value } = rangeFor(q, "month");
    const trendStart = dayStart(today()) - dayMs * 6, trendEnd = trendStart + 7 * dayMs;
    const trend = this.commerce.finance(trendStart, trendEnd);
    const usage = this.usage(start, end, dayMs);
    const trendTokens = this.db.prepare(`SELECT CAST((started_at-?)/? AS INTEGER) AS bucket,model_key AS id,SUM(input_tokens) inputTokens,
      SUM(output_tokens) outputTokens FROM workbench_model_usage WHERE started_at>=? AND started_at<? AND model_key IS NOT NULL
      GROUP BY bucket,id`).all(trendStart, dayMs, trendStart, trendEnd);
    return { month: value, ...this.commerce.finance(start, end), models: usage.byModel, trendStart, trendIncome: trend.buckets, trendTokens };
  }
  threshold(kind) {
    return this.db.prepare("SELECT MIN(threshold) AS n FROM platform_risk_rules WHERE kind=? AND active=1").get(kind).n;
  }
  checkRegistration(ip) {
    if (!this.site().registration) throw new HttpError(403, "registration_closed", "新用户注册已关闭。");
    const limit = this.threshold("注册限速");
    if (limit === null || !ip) return;
    const now = Date.now();
    for (const [key, entry] of this.registrations) {
      if (entry.until <= now) this.registrations.delete(key);
    }
    if (this.registrations.size >= 10000 && !this.registrations.has(ip)) throw new HttpError(429, "registration_busy", "注册请求过多，请稍后重试。");
    const entry = this.registrations.get(ip) || { count: 0, until: now + 60000 };
    if (entry.count >= limit) {
      this.event("注册限速", ip, "同一来源注册请求达到限制", "高风险", "已拦截", 60000);
      throw new HttpError(429, "registration_limit", "同一来源注册请求过多，请稍后重试。");
    }
    entry.count++;
    this.registrations.set(ip, entry);
  }
  checkNetwork(ip) {
    if (ip && this.db.prepare("SELECT 1 FROM platform_blacklist WHERE kind='ip' AND value=?").get(ip))
      throw new HttpError(403, "ip_blocked", "此网络地址已被限制。");
  }
  event(kind, subject, description, level, state = "待复核", dedupe = 0) {
    if (dedupe && this.db.prepare("SELECT 1 FROM platform_risk_events WHERE kind=? AND subject=? AND created>?")
      .get(kind, subject, new Date(Date.now() - dedupe).toISOString())) return;
    this.db.prepare("INSERT INTO platform_risk_events(id,kind,subject,description,level,state,created) VALUES (?,?,?,?,?,?,?)")
      .run(rowId(), kind, subject, description, level, state, nowIso());
  }
  apiFailure(account) {
    const limit = this.threshold("API 失败复核");
    if (limit !== null && this.db.prepare("SELECT COUNT(*) AS n FROM workbench_model_usage WHERE user_id=? AND status='failed' AND started_at>=?")
      .get(account, Date.now() - 60000).n >= limit) this.event("API 失败复核", String(account), "同一账号一分钟内多次调用失败", "中风险", "待复核", 60000);
  }
  risk(q) {
    const rows = pageOf(this.db, "FROM platform_risk_events WHERE state='待复核'", [], "*", "created DESC,id DESC", q);
    const counts = this.db.prepare("SELECT kind,COUNT(*) AS n FROM platform_blacklist GROUP BY kind").all();
    return { ...rows, counts, rules: this.db.prepare("SELECT * FROM platform_risk_rules ORDER BY rowid").all(),
      blocked: this.db.prepare("SELECT COUNT(*) AS n FROM platform_risk_events WHERE state='已拦截' AND created>=?")
        .get(new Date(dayStart(today())).toISOString()).n,
      triggerCounts: this.db.prepare("SELECT kind,COUNT(*) AS n FROM platform_risk_events WHERE created>=? GROUP BY kind")
        .all(new Date(dayStart(today())).toISOString()),
      reviewCounts: this.db.prepare("SELECT kind,COUNT(*) AS n FROM platform_risk_events WHERE state='待复核' GROUP BY kind").all() };
  }
  rule(input) {
    const kind = choice(input.kind, reviewKinds, "规则类型"), name = requiredText(input.name || kind, "规则名称", 100);
    const terms = kind === "敏感词内容拦截" ? optionalText(input.terms, "关键词", 4000).split(/\r?\n/).map(term => term.trim()).filter(Boolean).join("\n") : "";
    if (kind === "敏感词内容拦截" && input.active && !terms) throw new HttpError(400, "missing_terms", "请先配置拦截关键词。");
    const threshold = kind === "敏感词内容拦截" ? null : whole(input.threshold, "阈值", 1);
    const key = input.id ? id(input.id) : rowId();
    this.db.prepare(`INSERT INTO platform_risk_rules VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE
      SET name=excluded.name,kind=excluded.kind,threshold=excluded.threshold,terms=excluded.terms,active=excluded.active`)
      .run(key, name, kind, threshold, terms, input.active ? 1 : 0);
    return { id: key };
  }
  target(raw, preferred) {
    const term = requiredText(raw, "查询对象", 254), value = term.replace(/^::ffff:(?=\d)/i, "").toLowerCase();
    if (!preferred && isIP(value) && !/^\d+$/.test(value)) return { kind: "ip", value };
    const key = !preferred && this.db.prepare("SELECT id FROM platform_keys WHERE id=? OR mask=?").get(term, term);
    if (key) return { kind: "key", value: key.id };
    const row = /^\d+$/.test(value) ? this.db.prepare("SELECT id,username FROM users WHERE id=?").get(Number(value)) :
      this.db.prepare("SELECT id,username FROM users WHERE username=? COLLATE NOCASE OR email=? COLLATE NOCASE").get(term, term);
    if (row) return { kind: "user", value: String(row.id), account: row.username };
    notFound("用户、IP 或密钥");
  }
  blacklist(input) {
    const target = this.target(input.value);
    if (input.action === "query") return { ...target, blocked: target.kind === "user" ? this.isBlocked(Number(target.value)) :
      Boolean(this.db.prepare("SELECT 1 FROM platform_blacklist WHERE kind=? AND value=?").get(target.kind, target.value)) };
    return this.store.transaction(() => this.applyBlock(target, input.action !== "unblock"));
  }
  applyBlock(target, blocked) {
    if (target.kind === "user") this.blockUser(Number(target.value), blocked);
    if (blocked) this.db.prepare("INSERT OR IGNORE INTO platform_blacklist VALUES(?,?,?)").run(target.kind, target.value, nowIso());
    else this.db.prepare("DELETE FROM platform_blacklist WHERE kind=? AND value=?").run(target.kind, target.value);
    return { ...target, blocked };
  }
  reviewRisk(input) {
    if (input.action === "seen") return { count: this.db.prepare("UPDATE platform_risk_events SET seen=1 WHERE state='待复核'").run().changes };
    return this.store.transaction(() => {
      const row = this.db.prepare("SELECT * FROM platform_risk_events WHERE id=? AND state='待复核'").get(id(input.id));
      if (!row) throw conflict("事件已处理，请刷新后重试。");
      if (input.action === "block") this.applyBlock(this.target(row.subject, row.kind !== "注册限速" && row.kind !== '密钥短时多 IP 调用'), true);
      else if (input.action !== "allow") throw new HttpError(400, "invalid_risk_action", "不支持此复核操作。");
      this.db.prepare("UPDATE platform_risk_events SET state=?,seen=1 WHERE id=?").run(input.action === "block" ? "已拦截" : "已放行", row.id);
      return { id: row.id };
    });
  }
}
