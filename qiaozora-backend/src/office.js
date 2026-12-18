import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "./store.js";
import { OfficeLibrary, OFFICE_FILE_LIMIT, checkOfficeBytes, officeExtensions, officeFormat, officeMime, isOfficeTemplate } from "./office-library.js";

const documentId = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const fileRoute = new RegExp("^/api/office/files/(" + documentId + ")(?:/(download|editor|history|rename|favorite|duplicate|trash|restore|restore-version|convert))?$");
const bridgeRoute = new RegExp("^/api/office/bridge/(" + documentId + ")/(read|save)$");
const native = { word: "docx", cell: "xlsx", slide: "pptx", pdf: "pdf" };
const expiry = () => Math.floor(Date.now() / 1000) + 2 * 86400;

function configuredOrigin(value) {
  if (!value) return "";
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Office service addresses must be HTTP or HTTPS origins.");
  }
  return url.origin;
}

export function officeConfig(env = process.env) {
  const publicOrigin = configuredOrigin(env.QIAOZORA_OFFICE_ORIGIN);
  if (!publicOrigin) return null;
  const internalOrigin = configuredOrigin(env.QIAOZORA_OFFICE_INTERNAL_ORIGIN) || publicOrigin;
  const storageOrigin = configuredOrigin(env.QIAOZORA_OFFICE_STORAGE_ORIGIN);
  const secret = env.QIAOZORA_OFFICE_JWT_SECRET;
  if (!storageOrigin || typeof secret !== "string" || secret.length < 32) {
    throw new Error("Set the Office storage origin and a shared JWT secret of at least 32 characters.");
  }
  return { publicOrigin, internalOrigin, storageOrigin, secret };
}

const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const signature = (secret, value) => createHmac("sha256", secret).update(value).digest();
function sign(secret, payload) {
  const body = encode({ alg: "HS256", typ: "JWT" }) + "." + encode(payload);
  return body + "." + signature(secret, body).toString("base64url");
}
function verify(secret, token) {
  try {
    if (typeof token !== "string" || token.length > 24000) return null;
    const parts = token.split(".");
    if (parts.length !== 3 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return null;
    const [header, body, sig] = parts;
    const signed = Buffer.from(sig, "base64url");
    const expected = signature(secret, header + "." + body);
    if (signed.length !== expected.length || !timingSafeEqual(signed, expected)) return null;
    if (JSON.parse(Buffer.from(header, "base64url")).alg !== "HS256") return null;
    const payload = JSON.parse(Buffer.from(body, "base64url"));
    if (!payload || typeof payload !== "object" || payload.exp !== undefined &&
        (!Number.isFinite(payload.exp) || payload.exp <= Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

function bridgeAddress(config, file, action) {
  const token = sign(config.secret, { scope: "office-" + action, id: file.id, userId: file.user_id, key: file.edit_key, exp: expiry() });
  return config.storageOrigin + "/api/office/bridge/" + file.id + "/" + action + "?ticket=" + token;
}

function requireEditor(config) {
  if (!config) throw new HttpError(503, "office_editor_unavailable", "在线编辑服务尚未连接。可下载文件后在本地编辑。");
  return config;
}

function editorOptions(config, file, user, language, theme) {
  const canEdit = isOfficeTemplate(file.extension);
  const settings = {
    width: "100%", height: "100%", type: "desktop",
    documentType: officeFormat(file.extension),
    document: { fileType: file.extension, key: file.edit_key, title: file.name, url: bridgeAddress(config, file, "read"),
      permissions: { edit: canEdit, download: true, print: true, comment: canEdit, review: canEdit, fillForms: canEdit } },
    editorConfig: { mode: canEdit ? "edit" : "view", lang: language === "en" ? "en" : "zh-CN",
      callbackUrl: bridgeAddress(config, file, "save"),
      user: { id: String(user.id), name: user.account || "宙桥用户" },
      customization: { autosave: true, forcesave: true, goback: false, uiTheme: theme === "dark" ? "theme-dark" : "theme-light" } },
  };
  return { apiScript: config.publicOrigin + "/web-apps/apps/api/documents/api.js",
    config: { ...settings, token: sign(config.secret, settings) }, editable: canEdit };
}

function readUpload(request) {
  if (!/^application\/octet-stream(?:;|$)/.test(request.headers["content-type"] || "")) {
    throw new HttpError(415, "office_upload_content_type", "请上传二进制文件。");
  }
  if (Number(request.headers["content-length"]) > OFFICE_FILE_LIMIT) {
    throw new HttpError(413, "office_file_size", "办公文件不能超过 32 MB。");
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", chunk => {
      size += chunk.length;
      if (size <= OFFICE_FILE_LIMIT) chunks.push(chunk);
      else if (chunks.length) {
        chunks.length = 0;
        reject(new HttpError(413, "office_file_size", "办公文件不能超过 32 MB。"));
      }
    });
    request.on("end", () => size <= OFFICE_FILE_LIMIT
      ? resolve(Buffer.concat(chunks))
      : reject(new HttpError(413, "office_file_size", "办公文件不能超过 32 MB。")));
    request.on("aborted", () => reject(new HttpError(400, "office_upload_cancelled", "上传已中断。")));
    request.on("error", reject);
  });
}

function sendFile(request, response, file) {
  const name = encodeURIComponent(file.name).replace(/[!'()*]/g, value => "%" + value.charCodeAt(0).toString(16));
  response.writeHead(200, {
    "Content-Type": officeMime(file.extension), "Content-Length": file.data.length,
    "Content-Disposition": "attachment; filename*=UTF-8''" + name,
  });
  response.end(request.method === "HEAD" ? undefined : file.data);
}

async function editorOutput(config, value, fetchImpl) {
  let url;
  try { url = new URL(value); } catch { throw new HttpError(502, "office_result_invalid", "编辑服务未返回有效文件。"); }
  if (![config.internalOrigin, config.publicOrigin].includes(url.origin) || url.username || url.password ||
      !url.pathname.startsWith("/cache/files/")) {
    throw new HttpError(502, "office_result_invalid", "编辑服务返回的文件地址无效。");
  }
  const response = await fetchImpl(config.internalOrigin + url.pathname + url.search, {
    redirect: "error", signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok || !response.body) throw new HttpError(502, "office_result_unavailable", "无法读取编辑结果，请重试。");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value: chunk, done } = await reader.read();
      if (done) return Buffer.concat(chunks);
      size += chunk.length;
      if (size > OFFICE_FILE_LIMIT) throw new HttpError(413, "office_file_size", "编辑后的文件超过 32 MB。");
      chunks.push(chunk);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createOfficeApi(store, readJson, { library = new OfficeLibrary(store), config = officeConfig(), fetchImpl = fetch } = {}) {
  const pending = new Map();
  let editorProbe = { at: 0, connected: false };
  // Report the editor as connected only when it actually answers its
  // health check; a configured address alone is not a connection.
  const editorConnected = async () => {
    if (!config) return false;
    if (Date.now() - editorProbe.at < 5000) return editorProbe.connected;
    let connected = false;
    try {
      const response = await fetchImpl(config.internalOrigin + "/healthcheck", {
        signal: AbortSignal.timeout(2500), redirect: "error",
      });
      connected = response.ok && (await response.text()).trim() === "true";
    } catch { connected = false; }
    editorProbe = { at: Date.now(), connected };
    return connected;
  };
  // A configured editor that has not answered yet is still downloading or
  // starting (the deployer retries every minute); only a missing
  // configuration means the editor is genuinely not connected.
  const editorState = async () => !config ? "unconfigured"
    : await editorConnected() ? "connected" : "starting";
  const account = (input, user) => {
    if (input !== user.id) throw new HttpError(401, "account_changed", "账号已切换，请刷新后重试。");
  };
  const verifiedTicket = (url, id, action) => {
    const data = config && verify(config.secret, url.searchParams.get("ticket"));
    if (data?.scope !== "office-" + action || data.id !== id || !Number.isInteger(data.userId)) {
      throw new HttpError(403, "office_ticket_invalid", "办公文件授权已失效。");
    }
    return data;
  };
  async function bridge(request, response, url, json) {
    const match = bridgeRoute.exec(url.pathname);
    if (!match) return false;
    const [, id, action] = match;
    const ticket = verifiedTicket(url, id, action);
    if (action === "read" && ["GET", "HEAD"].includes(request.method)) {
      const file = library.active(ticket.userId, id);
      if (file.edit_key !== ticket.key) throw new HttpError(403, "office_ticket_invalid", "办公文件授权已失效。");
      sendFile(request, response, file);
      return true;
    }
    if (action !== "save" || request.method !== "POST") throw new HttpError(405, "office_method", "办公接口方法不受支持。");
    const body = await readJson(request, 32_000);
    const token = body.token || /^Bearer (.+)$/i.exec(request.headers.authorization || "")?.[1];
    const decoded = verify(config.secret, token);
    const notice = decoded?.payload || decoded;
    if (notice?.key !== ticket.key) throw new HttpError(403, "office_callback_invalid", "编辑服务签名无效。");
    if (notice.status === 2 || notice.status === 6) {
      const previous = pending.get(id) || Promise.resolve();
      const next = previous.catch(() => {}).then(async () => {
        const file = library.raw(ticket.userId, id);
        if (file.deleted_at || file.edit_key !== ticket.key) return;
        const data = await editorOutput(config, notice.url, fetchImpl);
        library.save(ticket.userId, id, ticket.key, data, notice.status === 2);
      });
      pending.set(id, next);
      try { await next; } finally { if (pending.get(id) === next) pending.delete(id); }
    }
    json(200, { error: 0 });
    return true;
  }
  async function convert(user, id) {
    const editor = requireEditor(config);
    const file = library.active(user.id, id);
    const outputtype = native[officeFormat(file.extension)];
    if (outputtype === file.extension) throw new HttpError(400, "office_already_native", "文件已是可编辑格式。");
    const title = file.name.slice(0, -(file.extension.length + 1)) + "." + outputtype;
    const options = { async: false, filetype: file.extension, outputtype, key: file.edit_key,
      title, url: bridgeAddress(editor, file, "read") };
    const res = await fetchImpl(editor.internalOrigin + "/converter", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json",
        Authorization: "Bearer " + sign(editor.secret, { payload: options }) },
      body: JSON.stringify({ ...options, token: sign(editor.secret, options) }),
      signal: AbortSignal.timeout(55_000), redirect: "error",
    });
    if (!res.ok) throw new HttpError(502, "office_convert_failed", "格式转换失败，请稍后重试。");
    const result = await res.json();
    if (!result.endConvert || result.error || !result.fileUrl) throw new HttpError(502, "office_convert_failed", "编辑服务未完成格式转换。");
    const data = await editorOutput(editor, result.fileUrl, fetchImpl);
    checkOfficeBytes(outputtype, data);
    return library.insert(user.id, title, data);
  }
  async function authenticated(request, response, url, json, user) {
    if (!url.pathname.startsWith("/api/office")) return false;
    const method = request.method;
    const readOnly = method === "GET" || method === "HEAD";
    if (url.pathname === "/api/office" && readOnly) {
      json(200, { files: library.list(user.id), editor: await editorConnected(), editorState: await editorState(), extensions: officeExtensions,
        maxBytes: OFFICE_FILE_LIMIT, usage: library.usage(user.id), userId: user.id });
      return true;
    }
    if (url.pathname === "/api/office/files" && method === "POST") {
      const input = await readJson(request, 4096);
      account(input.userId, user);
      json(201, library.create(user.id, input.extension, input.name));
      return true;
    }
    if (url.pathname === "/api/office/upload" && method === "POST") {
      account(Number(url.searchParams.get("userId")), user);
      json(201, library.insert(user.id, url.searchParams.get("name"), await readUpload(request)));
      return true;
    }
    const [, id, action] = fileRoute.exec(url.pathname) || [];
    if (id && readOnly) {
      if (action === "download") {
        const value = url.searchParams.get("revision");
        const revision = value === null ? undefined : Number(value);
        if (value !== null && (!Number.isSafeInteger(revision) || revision < 1)) throw new HttpError(400, "office_revision_invalid", "版本号无效。");
        sendFile(request, response, library.download(user.id, id, revision));
        return true;
      }
      if (action === "editor") {
        const info = editorOptions(requireEditor(config), library.active(user.id, id), user,
          url.searchParams.get("lang"), url.searchParams.get("theme"));
        json(200, info);
        return true;
      }
      if (action === "history") {
        json(200, { versions: library.history(user.id, id) });
        return true;
      }
      if (!action) {
        const file = library.metadata(user.id, id);
        json(200, { file, editor: await editorConnected(), editorState: await editorState(), editable: isOfficeTemplate(file.extension) });
        return true;
      }
    }
    if (id && action && method === "POST") {
      const input = await readJson(request, 4096);
      account(input.userId, user);
      let result;
      switch (action) {
        case "rename": result = library.rename(user.id, id, input.name); break;
        case "favorite": result = library.favorite(user.id, id, input.favorite); break;
        case "duplicate": result = library.duplicate(user.id, id); break;
        case "trash": result = library.trash(user.id, id, true); break;
        case "restore": result = library.trash(user.id, id, false); break;
        case "restore-version": result = library.restoreVersion(user.id, id, input.revision); break;
        case "convert": result = await convert(user, id); break;
        default: throw new HttpError(405, "office_method", "办公接口方法不受支持。");
      }
      json(200, result);
      return true;
    }
    throw new HttpError(404, "office_not_found", "办公接口不存在。");
  }
  return { bridge, authenticated };
}
