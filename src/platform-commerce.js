import { randomBytes } from "node:crypto";
import { HttpError } from "./store.js";

export function requiredText(value, label, limit = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > limit || /[\x00-\x08\x0b-\x1f\x7f]/u.test(value))
    throw new HttpError(400, "invalid_field", `${label}需要 1–${limit} 个字符。`);
  return value.trim().toWellFormed();
}
export function whole(value, label, min = 0, max = 1_000_000_000) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new HttpError(400, "invalid_number", `${label}需要为 ${min}–${max} 的整数。`);
  return value;
}
export function choice(value, options, label) {
  if (!options.includes(value)) throw new HttpError(400, "invalid_option", `请选择有效的${label}。`);
  return value;
}
export const optionalText = (value, label, limit) => value ? requiredText(value, label, limit) : "";
export const rowId = () => randomBytes(12).toString("hex");
export const nowIso = () => new Date().toISOString();

export const tiers = ["免费版", "专业版", "团队版", "企业版"];
const methods = ["对公转账", "微信支付", "支付宝", "其他"];
const kinds = ["折扣", "新人", "邀请"];
function today() { return new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10); }
function day(value, label) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)
    throw new HttpError(400, "invalid_date", `${label}日期无效。`);
  return value;
}

export class PlatformCommerce {
  constructor(store) {
    this.store = store;
    this.db = store.db;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS platform_plans (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, tier TEXT NOT NULL, amount INTEGER NOT NULL,
        quota INTEGER NOT NULL, description TEXT NOT NULL, active INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_coupons (
        id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL,
        discount INTEGER NOT NULL, max_uses INTEGER NOT NULL, active INTEGER NOT NULL, created TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_campaigns (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, begins TEXT, ends TEXT,
        coupon_id TEXT REFERENCES platform_coupons(id), active INTEGER NOT NULL, created TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS platform_orders (
        id TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        account TEXT NOT NULL, plan_id TEXT NOT NULL REFERENCES platform_plans(id),
        product TEXT NOT NULL, tier TEXT NOT NULL, quota INTEGER NOT NULL, amount INTEGER NOT NULL,
        method TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('pending','paid','requested','approved','refunded','cancelled')),
        coupon_id TEXT REFERENCES platform_coupons(id), model_key TEXT, payment_ref TEXT UNIQUE, refund_ref TEXT UNIQUE, invoice_ref TEXT UNIQUE,
        created TEXT NOT NULL, paid TEXT, refunded TEXT
      );
      CREATE INDEX IF NOT EXISTS platform_order_date ON platform_orders(created DESC);
      CREATE INDEX IF NOT EXISTS platform_order_paid ON platform_orders(paid);
      CREATE INDEX IF NOT EXISTS platform_order_refunded ON platform_orders(refunded);
      CREATE INDEX IF NOT EXISTS platform_order_user ON platform_orders(user_id,created DESC);
      INSERT OR IGNORE INTO platform_plans VALUES ('free','免费版','免费版',0,0,'',1);
    `);
  }
  plans() {
    return this.db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM users u LEFT JOIN platform_users a ON a.user_id=u.id
      WHERE COALESCE(a.plan_id,'free')=p.id) AS members FROM platform_plans p ORDER BY p.amount,p.rowid`).all();
  }
  savePlan(input) {
    const { id } = input, name = requiredText(input.name, "套餐名称", 60);
    const tier = choice(input.tier, tiers, "套餐类型");
    const amount = whole(input.amount, "套餐金额（分）"), quota = whole(input.quota, "单日调用额度", 0, 1_000_000);
    const description = optionalText(input.description, "说明", 280), active = input.active ? 1 : 0;
    if (id === "free" && (amount !== 0 || tier !== "免费版" || !active))
      throw new HttpError(400, "default_plan", "默认免费版必须免费并保持启用。");
    if (id) {
      if (!this.db.prepare("UPDATE platform_plans SET name=?,tier=?,amount=?,quota=?,description=?,active=? WHERE id=?")
        .run(name, tier, amount, quota, description, active, id).changes) throw new HttpError(404, "plan_missing", "套餐不存在。");
      return { id };
    }
    const created = rowId();
    this.db.prepare("INSERT INTO platform_plans VALUES (?,?,?,?,?,?,?)").run(created, name, tier, amount, quota, description, active);
    return { id: created };
  }
  coupon(input) {
    const code = requiredText(input.code, "优惠码", 32).toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw new HttpError(400, "invalid_coupon", "优惠码需要 3–32 位字母、数字、下划线或短横线。");
    if (this.db.prepare("SELECT 1 FROM platform_coupons WHERE code=?").get(code)) throw new HttpError(409, "coupon_exists", "此优惠码已存在。");
    const id = rowId();
    this.db.prepare("INSERT INTO platform_coupons VALUES (?,?,?,?,?,?,1,?)").run(id, code, requiredText(input.name, "优惠名称", 80),
      optionalText(input.description, "说明", 280), whole(input.discount, "优惠比例", 1, 100), whole(input.maxUses, "核销上限"), nowIso());
    return { id };
  }
  campaign(input) {
    const begins = input.begins ? day(input.begins, "开始") : null, ends = input.ends ? day(input.ends, "结束") : null;
    if (begins && ends && begins > ends) throw new HttpError(400, "invalid_date", "结束日期不能早于开始日期。");
    if (input.couponId && !this.db.prepare("SELECT 1 FROM platform_coupons WHERE id=?").get(input.couponId)) throw new HttpError(404, "coupon_missing", "优惠码不存在。");
    const id = rowId();
    this.db.prepare("INSERT INTO platform_campaigns VALUES (?,?,?,?,?,?,1,?)").run(id, requiredText(input.name, "活动名称", 80),
      choice(input.kind, kinds, "活动类型"), begins, ends, input.couponId || null, nowIso());
    return { id };
  }
  toggle(type, input) {
    const table = type === "coupon" ? "platform_coupons" : "platform_campaigns";
    if (!this.db.prepare(`UPDATE ${table} SET active=? WHERE id=?`).run(input.active ? 1 : 0, input.id).changes)
      throw new HttpError(404, "entry_missing", "记录不存在。");
    return { id: input.id };
  }
  marketing() {
    const coupons = this.db.prepare(`SELECT c.*, COUNT(o.paid) AS used FROM platform_coupons c LEFT JOIN platform_orders o
      ON o.coupon_id=c.id AND o.status IN ('paid','requested','approved','refunded') GROUP BY c.id ORDER BY c.created DESC`).all();
    const campaigns = this.db.prepare(`SELECT c.*, COUNT(DISTINCT CASE WHEN o.status<>'cancelled' THEN o.user_id END) AS participants,
      COUNT(o.paid) AS orders FROM platform_campaigns c LEFT JOIN platform_orders o ON c.coupon_id=o.coupon_id
      AND substr(datetime(o.created,'+8 hours'),1,10) BETWEEN COALESCE(c.begins,'0001-01-01') AND COALESCE(c.ends,'9999-12-31')
      GROUP BY c.id ORDER BY c.created DESC`).all().map(item => ({
        ...item, status: item.ends && item.ends < today() ? "已结束" : !item.active ? "已暂停" : item.begins && item.begins > today() ? "未开始" : "进行中",
      }));
    const start = today().slice(0, 7) + '-01';
    const invitedThisMonth = this.db.prepare(`SELECT COUNT(DISTINCT o.user_id) AS n FROM platform_orders o
      JOIN users u ON u.id=o.user_id JOIN platform_campaigns c ON c.coupon_id=o.coupon_id
      WHERE c.kind='邀请' AND o.paid IS NOT NULL AND substr(datetime(u.created_at,'+8 hours'),1,10)>=?
        AND substr(datetime(o.created,'+8 hours'),1,10) BETWEEN COALESCE(c.begins,'0001-01-01') AND COALESCE(c.ends,'9999-12-31')`).get(start).n;
    return { coupons, campaigns, invitedThisMonth };
  }
  order(id) {
    const row = this.db.prepare("SELECT * FROM platform_orders WHERE id=?").get(id);
    if (!row) throw new HttpError(404, "order_missing", "订单不存在。");
    return row;
  }
  createOrder(input, userId = input.userId, { registered = false } = {}) {
    return this.store.transaction(() => {
      const user = this.db.prepare("SELECT username FROM users WHERE id=?").get(whole(userId, "用户 ID", 1));
      if (!user) throw new HttpError(404, "account_missing", "所属用户不存在。");
      const plan = this.db.prepare("SELECT * FROM platform_plans WHERE id=? AND active=1").get(input.planId);
      if (!plan) throw new HttpError(400, "plan_missing", "请选择已启用的套餐。");
      const method = registered ? choice(input.method, methods, "支付方式") : "对公转账";
      const modelKey = registered && input.modelKey ? requiredText(input.modelKey, "模型", 100) : null;
      let coupon, amount = plan.amount;
      if (input.coupon) {
        const code = requiredText(input.coupon, "优惠码", 32).toUpperCase();
        coupon = this.db.prepare(`SELECT c.* FROM platform_coupons c WHERE code=? AND active=1 AND
          (max_uses=0 OR (SELECT COUNT(*) FROM platform_orders o WHERE o.coupon_id=c.id AND o.status<>'cancelled')<max_uses)`).get(code);
        if (!coupon) throw new HttpError(409, "coupon_unavailable", "优惠码已停用、用完或不存在。");
        amount = Math.round(amount * (100 - coupon.discount) / 100);
      }
      const id = "QZ" + randomBytes(9).toString("hex").toUpperCase();
      this.db.prepare(`INSERT INTO platform_orders(id,user_id,account,plan_id,product,tier,quota,amount,method,status,coupon_id,model_key,created)
        VALUES (?,?,?,?,?,?,?,?,?,'pending',?,?,?)`).run(id, userId, user.username, plan.id, plan.name, plan.tier, plan.quota, amount, method, coupon?.id || null, modelKey, nowIso());
      const threshold = this.store.platform.threshold('大额充值复核');
      if (threshold !== null && amount > threshold)
        this.store.platform.event('大额充值复核', String(userId), '大额订单待复核 · ' + id, '中风险');
      return this.order(id);
    });
  }
  transition(input, userId = null) {
    return this.store.transaction(() => {
      const order = this.order(input.id);
      if (userId !== null && order.user_id !== userId) throw new HttpError(404, "order_missing", "订单不存在。");
      const { action } = input;
      const paths = { payment: ["pending", "paid"], refund: ["paid", "requested"], approve: ["requested", "approved"],
        refundPaid: ["approved", "refunded"], cancel: ["pending", "cancelled"] };
      if (action === "invoice") {
        if (order.status !== "paid" || order.invoice_ref || !order.amount) throw new HttpError(409, "invoice_unavailable", "只有已支付且未登记开票的付费订单可以开票。");
        this.saveReference("invoice_ref", order.id, input.reference, "发票号码");
        return this.order(order.id);
      }
      const path = paths[action];
      if (!path || order.status !== path[0]) throw new HttpError(409, "order_state_changed", "订单状态已变化，请刷新后重试。");
      const now = nowIso();
      if (action === "payment") {
        if (this.db.prepare("SELECT 1 FROM platform_risk_events WHERE kind='大额充值复核' AND description=? AND state IN ('待复核','已拦截')")
          .get('大额订单待复核 · ' + order.id)) throw new HttpError(409, 'payment_review_required', '请先在风控中心放行这笔订单。');
        if (order.amount) this.saveReference("payment_ref", order.id, input.reference, "已到账的支付流水号");
        this.db.prepare("UPDATE platform_orders SET paid=? WHERE id=?").run(now, order.id);
        if (order.user_id !== null) this.db.prepare(`INSERT INTO platform_users(user_id,plan_id,plan_order_id) VALUES(?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET plan_id=excluded.plan_id,plan_order_id=excluded.plan_order_id`).run(order.user_id, order.plan_id, order.id);
      }
      if (action === "refundPaid") {
        if (order.amount) this.saveReference("refund_ref", order.id, input.reference, "已退回的支付流水号");
        this.db.prepare("UPDATE platform_orders SET refunded=? WHERE id=?").run(now, order.id);
        if (order.user_id !== null) this.db.prepare("UPDATE platform_users SET plan_id='free',plan_order_id=NULL WHERE user_id=? AND plan_order_id=?").run(order.user_id, order.id);
      }
      this.db.prepare("UPDATE platform_orders SET status=? WHERE id=?").run(path[1], order.id);
      return this.order(order.id);
    });
  }
  saveReference(field, id, value, label) {
    const reference = requiredText(value, label, 120);
    if (this.db.prepare(`SELECT 1 FROM platform_orders WHERE ${field}=? AND id<>?`).get(reference, id))
      throw new HttpError(409, "reference_used", `${label}已关联其他订单。`);
    this.db.prepare(`UPDATE platform_orders SET ${field}=? WHERE id=?`).run(reference, id);
  }
  finance(from, to, bucketMs = 86400000) {
    const iso = time => new Date(time).toISOString(), begin = iso(from), end = iso(to);
    const rows = this.db.prepare(`SELECT paid at,amount,model_key model FROM platform_orders WHERE paid>=? AND paid<?
      UNION ALL SELECT refunded at,-amount,model_key model FROM platform_orders WHERE refunded>=? AND refunded<?`).all(begin, end, begin, end);
    const buckets = {}, byModel = {};
    let income = 0, refund = 0;
    for (const row of rows) {
      if (row.amount >= 0) income += row.amount;
      else refund -= row.amount;
      const slot = Math.floor((Date.parse(row.at) - from) / bucketMs);
      buckets[slot] = (buckets[slot] || 0) + row.amount;
      if (row.model) byModel[row.model] = (byModel[row.model] || 0) + row.amount;
    }
    return { income, refund, net: income - refund, byModel, buckets };
  }
}
