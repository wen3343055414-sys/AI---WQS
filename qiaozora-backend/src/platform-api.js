import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { HttpError } from "./store.js";

const views = {
  overview: (store, q) => store.overview(q),
  users: (store, q) => store.users(q),
  logs: (store, q) => store.logList(q),
  orders: (store, q) => store.orders(q),
  content: (store, q) => store.content(q),
  marketing: store => store.commerce.marketing(),
  tickets: (store, q) => q.has("id") ? store.ticket(q.get("id")) : store.tickets(q),
  keys: (store, q) => store.keys(q),
  risk: (store, q) => store.risk(q),
  finance: (store, q) => store.finance(q),
  settings: store => ({ site: store.site(), pushes: store.pushes() }),
};
const changes = {
  overview: { announce: (store, input) => store.publish({ ...input, announcement: true }) },
  users: { create: (store, input) => store.createUser(input), access: (store, input) => store.setUserAccess(input),
    block: (store, input) => store.blockUsers(input), detail: (store, input) => ({ ...store.user(input.id), verificationDetails: store.verification(input.id) }),
    verification: (store, input) => store.reviewVerification(input) },
  logs: { handle: (store, input) => store.handleLog(input.id) },
  orders: { plan: (store, input) => store.commerce.savePlan(input), create: (store, input) => store.commerce.createOrder(input, input.userId, { registered: true }),
    transition: (store, input) => store.commerce.transition({ ...input, action: input.operation }) },
  content: { create: (store, input) => store.post(input), detail: (store, input) => store.postDetail(input.id),
    review: (store, input) => store.review({ ...input, action: input.operation }) },
  marketing: { coupon: (store, input) => store.commerce.coupon(input), campaign: (store, input) => store.commerce.campaign(input),
    couponStatus: (store, input) => store.commerce.toggle("coupon", input), campaignStatus: (store, input) => store.commerce.toggle("campaign", input),
    publish: (store, input) => store.publish(input) },
  tickets: { create: (store, input) => store.createTicket(input), update: (store, input) => store.updateTicket({ ...input, action: input.operation }) },
  keys: { issue: (store, input) => store.issueKey(input), revoke: (store, input) => store.revokeKey(input.id),
    usage: (store, input) => store.keyUsage(input.id) },
  risk: { rule: (store, input) => store.rule(input), blacklist: (store, input) => store.blacklist({ ...input, action: input.operation }),
    review: (store, input) => store.reviewRisk({ ...input, action: input.operation }) },
  settings: { save: (store, input) => store.saveSite(input) },
};
async function authorize(request, tokenFile) {
  const incoming = request.headers["x-platform-bridge"];
  if (!tokenFile || typeof incoming !== "string" || !/^[a-f0-9]{64}$/.test(incoming) || request.headers.origin || request.headers["sec-fetch-site"])
    throw new HttpError(403, "platform_forbidden", "管理通道认证失败。");
  const raw = (await readFile(tokenFile, "utf8").catch(() => "")).trim();
  if (!/^[a-f0-9]{64}$/.test(raw)) throw new HttpError(503, "platform_unavailable", "管理通道未配置。");
  const expected = createHmac("sha256", raw).update("qiaozora-platform-admin").digest();
  if (!timingSafeEqual(expected, Buffer.from(incoming, "hex"))) throw new HttpError(403, "platform_forbidden", "管理通道认证失败。");
}

export async function internalPlatform(store, request, url, readJson, tokenFile) {
  await authorize(request, tokenFile);
  const resource = url.pathname.slice("/api/internal/platform/".length);
  if (request.method === "GET" && Object.hasOwn(views, resource)) return views[resource](store, url.searchParams);
  if (request.method === "POST" && Object.hasOwn(changes, resource)) {
    const input = await readJson(request, 30000);
    if (typeof input.action === "string" && Object.hasOwn(changes[resource], input.action)) return changes[resource][input.action](store, input);
  }
  throw new HttpError(404, "platform_route", "后台业务操作不存在。");
}

export async function publicCompletion(platform, modelClient, request, readJson, signal, ip) {
  const key = platform.keyFromAuthorization(request.headers.authorization);
  const input = await readJson(request, 600000);
  if (input.stream === true || input.tools != null || input.n != null && input.n !== 1 || !Array.isArray(input.messages) ||
      !input.messages.length || input.messages.some(message => !["user", "assistant", "system"].includes(message?.role) ||
        typeof message.content !== "string") || (input.model !== undefined && typeof input.model !== "string")) {
    throw new HttpError(400, "invalid_completion", "此接口支持单个非流式文本回复，请提供有效的 messages。");
  }
  const providers = await modelClient.config();
  const candidates = providers.models || [];
  const exact = candidates.find(item => item.key === input.model);
  const named = candidates.filter(item => item.id === input.model);
  if (!exact && named.length > 1) throw new HttpError(400, "ambiguous_model", "模型 ID 对应多个连接，请填写唯一的模型编号。");
  const selected = input.model ? exact || named[0] : candidates.find(item => item.key === (key.modelKey || providers.defaultModelKey));
  if (!selected || key.modelKey && key.modelKey !== selected.key) throw new HttpError(403, "model_scope", "该模型不可用或超出密钥权限。");
  platform.checkKeyLocation(key.id, ip);
  // The bridge's built-in instructions remain the system message. Caller
  // instructions are provided as text within that caller's conversation.
  const messages = input.messages.map(({ role, content }) => ({ role: role === "system" ? "user" : role, content }));
  const requestId = "api_" + randomUUID();
  const result = await modelClient.chat({ requestId, assistant: "general", modelKey: selected.key, messages }, key.userId, "external-api", { apiKeyId: key.id, signal });
  const usage = result.usage && { prompt_tokens: result.usage.promptTokens, completion_tokens: result.usage.completionTokens, total_tokens: result.usage.totalTokens };
  return { id: requestId, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: result.model || selected.id,
    choices: [{ index: 0, message: { role: "assistant", content: result.reply ?? result.content }, finish_reason: result.finishReason || "stop" }],
    ...(usage ? { usage } : {}) };
}

export function accountPlatform(platform, user, request, url, input) {
  const path = url.pathname, method = request.method;
  if (path === '/api/platform/verification') {
    if (method === 'GET') return { verification: platform.verification(user.id) };
    if (method === 'POST') return platform.requestVerification(user.id, input);
  }
  if (path === "/api/platform/plans" && method === "GET") return platform.commerce.plans().filter(plan => plan.active);
  if (path === "/api/platform/plan-usage" && method === "GET") return platform.planUsage(user.id);
  if (path === "/api/platform/orders") {
    if (method === "GET") return platform.db.prepare(`SELECT id,product,amount,method,status,created,paid,refunded,invoice_ref
      FROM platform_orders WHERE user_id=? ORDER BY created DESC LIMIT 100`).all(user.id);
    if (method === "POST") return platform.commerce.createOrder(input, user.id);
  }
  if (path === "/api/platform/order-status" && method === "POST" && ["refund", "cancel"].includes(input.action))
    return platform.commerce.transition(input, user.id);
  if (path === "/api/platform/submit" && method === "POST") return platform.post(input, user);
  if (path === "/api/platform/tickets" && method === "GET") {
    if (url.searchParams.has("id")) return platform.ticket(url.searchParams.get("id"), user.id);
    return platform.db.prepare("SELECT id,subject,kind,priority,state,created,updated FROM platform_tickets WHERE user_id=? ORDER BY updated DESC LIMIT 100").all(user.id);
  }
  if (path === "/api/platform/tickets" && method === "POST") {
    if (input.action === "reply") return platform.updateTicket(input, user.id);
    if (input.action === "create") return platform.createTicket(input, user.id);
  }
  throw new HttpError(404, "platform_route", "此业务接口不存在。");
}
