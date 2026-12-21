import { HttpError, WORKSPACE_REQUEST_LIMIT } from "./store.js";
import { RECYCLE_ID } from "./domain/recycle-bin.js";
import { MAX_CHAT_REQUEST_BYTES, isReasoningEffort, validateChatImages } from "./domain/workspace.js";
import { PluginService } from "./plugins.js";
import { ConnectorService } from "./connectors.js";
import { PluginAgent } from "./plugin-agent.js";
import { MATERIAL_ID, previewMime } from "./materials.js";
import { archiveChatReply } from "./material-assets.js";
import { isWorkflowId } from "./domain/workflows.js";
import { automationRunId, WorkflowRunner } from "./workflows.js";
import { AutomationCenter, automationRuleId } from "./automation.js";
import { usageQuery } from "./domain/usage.js";
import { TaskOrchestrator } from "./chat-orchestrator.js";
import { searchReferences } from "./chat-search.js";
import { Accounts, loginDevice, PROFILE_REQUEST_LIMIT } from "./accounts.js";
import { retainsLegacyModelIds } from "./model-client.js";
import { accountPlatform, internalPlatform, publicCompletion } from "./platform-api.js";
import { platformIp } from "./platform-store.js";
import { PRODUCT_NAME } from "./domain/product.js";
import { apiBoundary, legacyPath } from "./http/boundary.js";
import { workbenchOpenApi } from "./http/contract.js";
import { createOfficeApi } from "./office.js";

const cookieToken = (request) => request.headers.cookie?.match(/(?:^|;\s*)wqs_session=([a-f0-9]{64})(?:;|$)/)?.[1] || "";
const limit = WORKSPACE_REQUEST_LIMIT;
function readJson(request, maximum = limit) {
  if (!/^application\/json(?:;|$)/i.test(request.headers["content-type"] || "")) throw new HttpError(415, "json_required", "请使用 JSON 请求。");
  return new Promise((resolve, reject) => {
    let size = 0, rejected = false;
    const chunks = [];
    request.on("data", chunk => {
      size += chunk.length;
      if (size > maximum) { if (!rejected) reject(new HttpError(413, "body_too_large", maximum === limit ? "工作空间超过 16 MB，请先导出并减少资料。" : "请求内容过大。")); rejected = true; return; }
      if (!rejected) chunks.push(chunk);
    });
    request.on("end", () => { if (rejected) return; try { const body = JSON.parse(Buffer.concat(chunks).toString("utf8")); if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("object required"); resolve(body); } catch { reject(new HttpError(400, "invalid_json", "JSON 格式无效。")); } });
    request.on("error", reject);
  });
}

function readRaw(request, maximum = 262144) {
  return new Promise((resolve, reject) => {
    let size = 0, rejected = false;
    const chunks = [];
    request.on("data", chunk => {
      size += chunk.length;
      if (size > maximum) { if (!rejected) reject(new HttpError(413, "body_too_large", "事件载荷过大。")); rejected = true; return; }
      if (!rejected) chunks.push(chunk);
    });
    request.on("end", () => { if (!rejected) resolve(Buffer.concat(chunks).toString("utf8")); });
    request.on("error", reject);
  });
}

function serveMaterial(request, response, file) {
  const url = new URL(request.url, "http://localhost");
  const forceDownload = url.searchParams.get("download") === "1";
  const mime = forceDownload ? "application/octet-stream" : previewMime(file.mime);
  const filename = encodeURIComponent(file.name).replace(/[!'()*]/g, char => "%" + char.charCodeAt(0).toString(16));
  response.setHeader("Content-Type", mime);
  response.setHeader("Content-Disposition", (mime === "application/octet-stream" ? "attachment" : "inline") +
    "; filename*=UTF-8''" + filename);
  response.setHeader("Accept-Ranges", "bytes");
  const length = file.data.length;
  let start = 0, end = length - 1, status = 200;
  const range = request.headers.range;
  if (range) {
    const bounds = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (bounds && (bounds[1] || bounds[2])) {
      start = bounds[1] ? Number(bounds[1]) : Math.max(0, length - Number(bounds[2]));
      if (bounds[1] && bounds[2]) end = Math.min(end, Number(bounds[2]));
    } else start = length;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= length) {
      response.writeHead(416, { "Content-Range": "bytes */" + length });
      response.end();
      return;
    }
    status = 206;
    response.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + length);
  }
  response.writeHead(status, { "Content-Length": end - start + 1 });
  response.end(request.method === "HEAD" ? undefined : file.data.subarray(start, end + 1));
}

export function createApi(store, version, modelClient, { plugins = new PluginService(store), connectors = new ConnectorService(store), agent = new PluginAgent(store, plugins, modelClient),
  workflows = new WorkflowRunner(store, modelClient),
  chatRooms = new TaskOrchestrator(store, modelClient), automation = new AutomationCenter(store, workflows),
  boundary = apiBoundary(), platformTokenFile = process.env.MODEL_BRIDGE_TOKEN_FILE, officeOptions,
  trustFrontendProxy = process.env.QIAOZORA_TRUST_FRONTEND_PROXY === "1" } = {}) {
  const accounts = new Accounts(store);
  const office = createOfficeApi(store, readJson, officeOptions);
  const attempts = new Map();
  function checkAttempts(key) {
    const attempt = attempts.get(key);
    if (attempt?.until <= Date.now()) attempts.delete(key);
    else if (attempt?.count >= 10) throw new HttpError(429, "rate_limited", "尝试次数过多，请 15 分钟后重试。");
  }
  function recordAttempt(key) {
    const current = attempts.get(key);
    attempts.set(key, { count: (current?.count || 0) + 1, until: Date.now() + 15 * 60_000 });
  }
  return async (request, response, path, json) => {
    if (!path.startsWith("/api/")) return false;
    const pathname = legacyPath(path);
    const method = request.method;
    const readOnly = method === "GET" || method === "HEAD";
    try {
      const { complete, status, error, message } = boundary.inspect(request, response, pathname);
      if (complete) return true;
      if (status) throw new HttpError(status, error, message);
      if (pathname === "/api/openapi.json" && readOnly) { json(200, workbenchOpenApi); return true; }
      const platform = store.platform;
      const url = new URL(request.url, "http://localhost");
      url.pathname = pathname;
      if (await office.bridge(request, response, url, json)) return true;
      if (pathname.startsWith("/api/internal/platform/")) {
        json(200, await internalPlatform(platform, request, url, readJson, platformTokenFile));
        return true;
      }
      if (pathname === "/api/health") {
        if (!readOnly) { response.setHeader("Allow", "GET, HEAD"); throw new HttpError(405, "method_not_allowed", "Method not allowed"); }
        json(200, { status: "ok", app: "AI---WQS", product: PRODUCT_NAME }); return true;
      }
      const token = cookieToken(request);
      const user = store.sessionUser(token);
      const authenticated = Boolean(user);
      const setSession = value => response.setHeader("Set-Cookie", boundary.cookie(value));
      if (pathname === "/api/status" && readOnly) {
        json(200, { mode: "server", setupRequired: !store.hasOwner(), authenticated, version, serverId: store.instanceId(), user, legacyAccount: store.legacyLoginHint(), authMethods: { account: true, email: true, sms: false }, platform: platform.publicInfo() }); return true;
      }
      const ip = platformIp(request, trustFrontendProxy);
      platform.checkNetwork(ip);
      if (pathname === "/api/logout" && method === "POST") { store.logout(token); setSession(""); json(200, { authenticated: false }); return true; }
      const hookRoute = pathname.match(/^\/api\/connectors\/hooks\/(connector_[a-f0-9]{32})$/);
      if (hookRoute && method === "POST") {
        const raw = await readRaw(request);
        const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.authorization || "")?.[1] || "";
        const hookToken = request.headers["x-qiaozora-hook-token"] || bearer || url.searchParams.get("token") || "";
        const source = [request.socket.remoteAddress || "", String(request.headers["user-agent"] || "").slice(0, 120)]
          .filter(Boolean).join(" · ");
        json(202, connectors.receive(hookRoute[1], hookToken, raw, source));
        return true;
      }

      if (platform.site().maintenance) throw new HttpError(503, "maintenance", "工作台正在维护，请稍后重试。");
      if (pathname === "/api/chat/completions" && method === "POST") {
        const controller = new AbortController();
        response.once("close", () => { if (!response.writableEnded) controller.abort(); });
        json(200, await publicCompletion(platform, modelClient, request, readJson, controller.signal, ip));
        return true;
      }
      if (readOnly && pathname === "/api/platform/content") {
        if (url.searchParams.has("id")) json(200, platform.postDetail(url.searchParams.get("id"), true));
        else {
          url.searchParams.set("status", "已上架");
          const { rows, total, page, pages } = platform.content(url.searchParams);
          json(200, { rows, total, page, pages });
        }
        return true;
      }
      if (["/api/sms/send", "/api/login/sms"].includes(pathname) && method === "POST") {
        await readJson(request);
        throw new HttpError(503, "sms_unavailable", "手机验证码登录暂未开通，请使用账号或邮箱登录。");
      }
      if (["/api/setup", "/api/register", "/api/login"].includes(pathname) && method === "POST") {
        const key = (request.socket.remoteAddress || "local") + (pathname === "/api/register" ? ":register" : ":login");
        checkAttempts(key);
        const body = await readJson(request);
        let signedIn, methodLabel = "register";
        if (pathname === "/api/setup") signedIn = store.setup(body.password);
        else if (pathname === "/api/register") {
          platform.checkRegistration(ip);
          recordAttempt(key);
          signedIn = store.register(body);
        } else {
          if (body.method && !["account", "email"].includes(body.method)) throw new HttpError(400, "invalid_method", "请选择可用的登录方式。");
          const loginMethod = body.method === "email" || body.email !== undefined ? "email" : "account";
          const identifier = loginMethod === "email" ? body.email : body.account;
          methodLabel = loginMethod;
          if (body.method && typeof identifier !== "string") throw new HttpError(400, "missing_identifier", "请输入账号或邮箱。");
          signedIn = store.authenticateUser(identifier, body.password, loginMethod);
          if (!signedIn) {
            recordAttempt(key);
            throw new HttpError(401, "invalid_credentials", "账号或密码不正确。");
          }
        }
        if (pathname !== "/api/register") attempts.delete(key);
        setSession(store.createSession(signedIn.id, { method: methodLabel, device: loginDevice(request.headers["user-agent"]) }));
        json(pathname === "/api/register" ? 201 : 200, { authenticated: true, user: signedIn });
        return true;
      }
      if (!authenticated) throw new HttpError(401, "authentication_required", "请先登录账号。");
      if (await office.authenticated(request, response, url, json, user)) return true;
      if (pathname.startsWith("/api/platform/")) {
        const body = method === "POST" ? await readJson(request, 24000) : undefined;
        json(200, accountPlatform(platform, user, request, url, body));
        return true;
      }
      if (readOnly && pathname === "/api/account") { json(200, accounts.details(user)); return true; }
      if (readOnly && ["/api/account/sessions", "/api/account/login-history"].includes(pathname)) {
        json(200, accounts.loginRecords(user, token, pathname.endsWith("/login-history"))); return true;
      }
      const accountChange = method === "PUT" && /^\/api\/account\/(profile|password|email|phone)$/.exec(pathname)?.[1];
      const closingAccount = method === "DELETE" && pathname === "/api/account";
      if (accountChange || closingAccount) {
        const input = await readJson(request, accountChange === "profile" ? PROFILE_REQUEST_LIMIT : 4096);
        if (input.userId !== user.id || store.sessionUser(token)?.id !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
        if (accountChange === "profile") { json(200, accounts.saveProfile(user, input)); return true; }
        const key = "account-security:" + user.id;
        checkAttempts(key);
        try {
          if (accountChange === "password") json(200, accounts.changePassword(user, token, input));
          else if (accountChange === "email") json(200, accounts.changeEmail(user, input));
          else if (accountChange === "phone") json(200, accounts.changePhone(user, input));
          else {
            accounts.deleteAccount(user, input, () => modelClient?.clearRepliesForAccount?.(user));
            setSession("");
            json(200, { deleted: true, setupRequired: !store.hasOwner() });
          }
          attempts.delete(key);
        } catch (error) {
          if (error.code === "wrong_current_password") recordAttempt(key);
          throw error;
        }
        return true;
      }
      const chatRunRoute = pathname.match(/^\/api\/chat-runs\/(task[-_][A-Za-z0-9_-]{6,90})(?:\/(events|stop))?$/);
      if (chatRunRoute) {
        const [, id, action] = chatRunRoute;
        if (action === "events" && method === "GET") {
          chatRooms.subscribe(user.id, id, response, () => store.sessionUser(token)?.id === user.id);
          return true;
        }
        if (!action && readOnly) { json(200, chatRooms.get(user.id, id)); return true; }
        if (method === "POST" && action !== "events") {
          const input = await readJson(request, 1024);
          if (input.userId !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
          json(action === "stop" ? 200 : 202, action === "stop" ? chatRooms.stop(user.id, id) : chatRooms.start(user, id));
          return true;
        }
      }
      if (pathname === "/api/automation" && readOnly) {
        const query = new URL(request.url, "http://localhost").searchParams;
        const page = Number(query.get("page") ?? 0);
        if (!Number.isInteger(page) || page < 0 || page > 1_000_000) throw new HttpError(400, "invalid_page", "页码无效。");
        const filters = { page, status: (query.get("status") || "").slice(0, 30),
          source: (query.get("source") || "").slice(0, 30), search: (query.get("search") || "").slice(0, 100) };
        json(200, { ...automation.list(user.id, filters), userId: user.id });
        return true;
      }
      const automationRun = pathname.match(/^\/api\/automation\/runs\/([^/]+)$/)?.[1];
      if (readOnly && automationRunId(automationRun)) {
        const run = workflows.runRecord(user.id, automationRun);
        if (!run) throw new HttpError(404, "workflow_run_missing", "执行记录不存在。");
        json(200, { run, userId: user.id });
        return true;
      }
      const automationRule = pathname.match(/^\/api\/automation\/rules\/([^/]+)(\/run)?$/);
      if (method === "POST" && (pathname === "/api/automation/rules" || automationRuleId(automationRule?.[1]))) {
        const id = automationRule?.[1];
        const input = await readJson(request, 24000);
        if (input?.userId !== user.id || store.sessionUser(token)?.id !== user.id) {
          throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
        }
        if (id && automationRule[2]) {
          json(202, { runId: automation.runNow(user.id, id), userId: user.id });
        } else if (id && input.remove === true) {
          automation.remove(user.id, id);
          json(200, { userId: user.id });
        } else {
          json(id ? 200 : 201, { rule: automation.update(user.id, id, input), userId: user.id });
        }
        return true;
      }
      const workflowRoute = pathname.match(/^\/api\/workflows\/([^/]+)\/run(?:\/(stop))?$/);
      if (workflowRoute && isWorkflowId(workflowRoute[1])) {
        const [, id, action] = workflowRoute;
        if (!action && readOnly) {
          json(200, { run: workflows.latest(user.id, id), userId: user.id });
          return true;
        }
        if (method === "POST") {
          const input = await readJson(request, 1024);
          if (input.userId !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
          const run = action === "stop" ? workflows.stop(user.id, id, input.runId) :
            await workflows.start(user.id, id, input.requestId, input.revision);
          json(200, { run, userId: user.id });
          return true;
        }
      }
      const recycleRestore = pathname.match(/^\/api\/recycle-bin\/([^/]+)\/restore$/)?.[1];
      if (pathname === "/api/recycle-bin" && readOnly) {
        const page = Number(new URL(request.url, "http://localhost").searchParams.get("page") ?? 0);
        if (!Number.isSafeInteger(page) || page < 0 || page > 1_000_000) throw new HttpError(400, "invalid_page", "页码无效。");
        json(200, { ...store.recycleBin.list(user.id, page), userId: user.id });
        return true;
      }
      if (method === "POST" && (pathname === "/api/recycle-bin" || RECYCLE_ID.test(recycleRestore || ""))) {
        const input = await readJson(request, 2048);
        if (input.userId !== user.id || store.sessionUser(token)?.id !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
        const snapshot = recycleRestore ? store.restoreRecycledItem(user.id, input.baseRevision, recycleRestore) :
          store.recycleWorkspaceItem(user.id, input.baseRevision, input.target);
        json(200, { ...snapshot, userId: user.id });
        return true;
      }
      if (pathname === "/api/materials" && readOnly) {
        json(200, { items: store.listMaterials(user.id), userId: user.id });
        return true;
      }
      const materialId = pathname.match(/^\/api\/materials\/([^/]+)$/)?.[1];
      if (MATERIAL_ID.test(materialId || "")) {
        if (readOnly) {
          const file = store.materials.get(user.id, materialId);
          if (!file) throw new HttpError(404, "material_missing", "资料已删除或不存在。");
          serveMaterial(request, response, file);
          return true;
        }
        if (method === "DELETE") {
          const input = await readJson(request, 512);
          if (input.userId !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
          if (store.sessionUser(token)?.id !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
          if (!store.recycleMaterial(user.id, materialId)) throw new HttpError(404, "material_missing", "资料已删除或不存在。");
          json(200, { deleted: true });
          return true;
        }
      }
      const pluginBody = async () => {
        const input = await readJson(request, 128_000);
        if (input.userId !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
        return input;
      };
      if (pathname === "/api/plugins" && readOnly) {
        json(200, { connections: plugins.list(user.id), history: plugins.history(user.id) }); return true;
      }
      if (pathname === "/api/plugins/connect" && method === "POST") {
        json(201, await plugins.connect(user.id, await pluginBody())); return true;
      }
      const pluginRoute = pathname.match(/^\/api\/plugins\/(plugin_[a-f0-9]{32})(?:\/(refresh|configure|disconnect|call))?$/);
      if (pluginRoute) {
        const [, id, action] = pluginRoute;
        if (!action && readOnly) { json(200, plugins.detail(user.id, id)); return true; }
        if (method === "POST" && action) {
          const input = await pluginBody();
          const value = action === "refresh" ? await plugins.refresh(user.id, id) :
            action === "configure" ? plugins.configure(user.id, id, input) :
            action === "disconnect" ? plugins.disconnect(user.id, id) :
            await plugins.invoke(user.id, id, input.toolName, input.arguments, input.requestId, input.revision);
          json(200, value); return true;
        }
      }
      const runRoute = pathname.match(/^\/api\/plugin-runs\/(agent_[a-f0-9]{32})(?:\/(decide))?$/);
      if (runRoute) {
        const [, id, action] = runRoute;
        if (!action && readOnly) { json(200, agent.state(agent.owned(user.id, id))); return true; }
        if (action === "decide" && method === "POST") {
          const operation = agent.decide(user.id, id, await pluginBody());
          // Execution continues in the persisted run; the browser polls status,
          // so slow external tools cannot force a duplicate POST after timeout.
          operation.catch(() => {});
          const completed = await Promise.race([operation, new Promise(resolve => setTimeout(() => resolve(null), 20))]);
          json(200, completed || agent.state(agent.owned(user.id, id))); return true;
        }
      }
      if (pathname === "/api/connectors" && readOnly) {
        json(200, { ...connectors.list(user.id), userId: user.id }); return true;
      }
      if (pathname === "/api/connectors/logs" && readOnly) {
        json(200, { logs: connectors.logs(user.id, url.searchParams.get("limit")), userId: user.id }); return true;
      }
      if (pathname === "/api/connectors" && method === "POST") {
        json(201, { connection: connectors.create(user.id, await pluginBody()), userId: user.id }); return true;
      }
      const connectorRoute = pathname.match(/^\/api\/connectors\/(connector_[a-f0-9]{32})\/(test|update|delete|reset-token)$/);
      if (connectorRoute && method === "POST") {
        const [, id, action] = connectorRoute;
        const input = await pluginBody();
        const value = action === "test" ? await connectors.test(user.id, id) :
          action === "update" ? connectors.update(user.id, id, input) :
          action === "reset-token" ? connectors.resetHookToken(user.id, id) :
          connectors.remove(user.id, id);
        json(200, { connection: value, userId: user.id }); return true;
      }
      if (pathname === "/api/images/generations" && method === "POST") {
        const input = await readJson(request, 32768);
        if (input.userId !== user.id || store.sessionUser(token)?.id !== user.id)
          throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
        const sizes = ["1024x1024", "1024x1280", "1280x1024", "1024x1792", "1792x1024"];
        if (typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 8000 ||
          !sizes.includes(input.size) || !Number.isInteger(input.count) || input.count < 1 || input.count > 4 ||
          typeof input.modelKey !== "string" || !/^model_[A-Za-z0-9_-]{1,64}$/.test(input.modelKey))
          throw new HttpError(400, "invalid_image", "请填写提示词并选择图像模型、画幅和生成数量。");
        await modelClient.config();
        json(200, await modelClient.generateImage({ requestId: input.requestId, prompt: input.prompt.trim(),
          size: input.size, count: input.count, modelKey: input.modelKey }, user.id));
        return true;
      }
      if (pathname === "/api/model-usage" && readOnly) {
        const now = Date.now();
        const filters = usageQuery(new URL(request.url, "http://localhost").searchParams, now);
        if (!filters) throw new HttpError(400, "invalid_model_usage", "请选择有效的周期、日期或筛选条件。");
        json(200, store.modelUsage.report(user.id, filters, now));
        return true;
      }
      if (pathname === "/api/model-config" && method === "GET") { json(200, await modelClient.config()); return true; }
      const avatarKey = /^\/api\/model-avatars\/(model_[A-Za-z0-9_-]{1,64})$/.exec(pathname)?.[1];
      if (avatarKey && readOnly) {
        const { image } = await modelClient.request("/avatars/" + avatarKey);
        const bytes = Buffer.from(image, "base64");
        response.writeHead(200, { "Content-Type": "image/webp", "Content-Length": bytes.length });
        response.end(method === "HEAD" ? undefined : bytes);
        return true;
      }
      if (pathname === "/api/chat" && method === "POST") {
        const input = await readJson(request, MAX_CHAT_REQUEST_BYTES);
        const imageMessages = Array.isArray(input.messages) ? input.messages.filter(message => message?.images !== undefined) : [];
        if (imageMessages.length && (imageMessages.length !== 1 || imageMessages[0] !== input.messages.at(-1) ||
          imageMessages[0].role !== "user" || !validateChatImages(imageMessages[0].images)))
          throw new HttpError(400, "invalid_images", "图片附件格式或数量无效。");
        if (!imageMessages.length && Buffer.byteLength(JSON.stringify(input)) > 600_000)
          throw new HttpError(413, 'chat_too_large', '对话请求过大，请新建对话。');
        if ((input.userId !== undefined && input.userId !== user.id) || (input.userId === undefined && !user.legacy)) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
        if (input.tools !== undefined) throw new HttpError(400, "invalid_chat", "工具定义由服务端提供，请选择已连接插件。");
        if (input.reasoningEffort !== undefined && !isReasoningEffort(input.reasoningEffort))
          throw new HttpError(400, "invalid_chat", "推理强度无效。");
        if (input.pluginIds !== undefined && (!Array.isArray(input.pluginIds) || input.pluginIds.length > 4 ||
          new Set(input.pluginIds).size !== input.pluginIds.length || input.pluginIds.some(id => typeof id !== "string" || !/^plugin_[a-f0-9]{32}$/.test(id))))
          throw new HttpError(400, "invalid_chat", "插件选择无效。");
        const chat = { requestId: input.requestId, assistant: input.assistant, messages: input.messages,
          ...(input.modelKey !== undefined ? { modelKey: input.modelKey } : {}),
          ...(input.deep === true ? { deep: true } : {}),
          ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
          ...(input.pluginIds?.length ? { pluginIds: input.pluginIds } : {}) };
        const source = store.chatMaterialSource(user.id, chat.requestId);
        const result = chat.pluginIds?.length ? await agent.start(user.id, chat, source,
          input.web === true && source && !source.simple ? async () => {
            const { state } = store.read(user.id);
            const task = state.tasks.find(item => item.requestId === chat.requestId && item.sessionId === source.sessionId);
            const message = state.sessions.find(item => item.id === source.sessionId)?.messages.find(item => item.id === task?.userMessageId);
            return task?.roomOptions?.web && message ? searchReferences(message.content, new AbortController().signal).catch(() => []) : [];
          } : undefined) :
          await archiveChatReply(store, user.id, source, await modelClient.chat(chat, retainsLegacyModelIds(user) ? undefined : user.id, source?.simple ? "new-chat" : "chat"));
        json(200, result);
        return true;
      }
      if (pathname === "/api/workspace" && readOnly) { json(200, { ...store.read(user.id), userId: user.id }); return true; }
      if (pathname === "/api/workspace" && method === "PUT") {
        const body = await readJson(request);
        if ((body.userId !== undefined && body.userId !== user.id) || (body.userId === undefined && !user.legacy)) throw new HttpError(401, "account_changed", "账号已切换，请重新登录。");
        json(200, store.save(body.state, body.baseRevision, user.id, automation.workspaceHook(user.id))); return true;
      }
      throw new HttpError(404, "not_found", "接口不存在。");
    } catch (error) {
      if (error instanceof HttpError) {
        const detail = pathname === "/api/chat/completions" ? { error: { code: error.code, message: error.message } } : { error: error.code, message: error.message, ...error.extra };
        if (!response.destroyed) json(error.status, detail);
      }
      else { console.error("API error:", error.name); json(500, { error: "server_error", message: "服务器暂时无法完成操作，已有修改仍保留在当前页面。" }); }
      return true;
    }
  };
}
