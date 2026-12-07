import { apiFetch, apiUrl } from "./api-client.js";
import { setUiLanguage, t } from "./locale.js";
import { syncProductFavicon } from "./brand.js";

const params = new URLSearchParams(location.search);
const id = params.get("id") || "";
const language = params.get("lang") === "en" ? "en" : "zh-CN";
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.body.dataset.theme = theme;
syncProductFavicon(theme);
document.documentElement.lang = language;
setUiLanguage(language);
for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
const title = document.querySelector("#office-editor-title");
const message = document.querySelector("#office-editor-message");
const status = document.querySelector("#office-editor-status");
const host = document.querySelector("#office-editor-host");
const download = document.querySelector("#office-editor-download");
const convert = document.querySelector("#office-convert");
const base = "/api/office/files/" + id;
let editor;

async function request(path, options) {
  const res = await apiFetch(path, { signal: AbortSignal.timeout(65_000), ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || t("暂时无法打开办公文件。"));
  return data;
}

function showMessage(text) {
  message.hidden = false;
  message.textContent = text;
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    const timer = setTimeout(() => {
      script.remove();
      reject(new Error(t("编辑器连接超时，请刷新后重试。")));
    }, 20_000);
    script.addEventListener("load", () => { clearTimeout(timer); resolve(); }, { once: true });
    script.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error(t("暂时无法连接在线编辑器。")));
    }, { once: true });
    document.head.append(script);
  });
}

async function start() {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error(t("办公文件不存在。"));
  showMessage(t("正在读取办公文件…"));
  const { file, editor: available, editable } = await request(base);
  title.textContent = file.name;
  document.title = file.name + " · 宙桥 QIAOZORA";
  if (file.deletedAt) throw new Error(t("请先从回收站还原此文件。"));
  download.href = apiUrl(base + "/download");
  download.hidden = false;
  if (!available) {
    showMessage(t("在线编辑服务尚未连接。可以下载文件并在本地编辑。"));
    return;
  }
  convert.hidden = editable;
  const data = await request(base + "/editor?" + new URLSearchParams({ lang: language, theme }));
  showMessage(t("正在启动在线编辑器…"));
  await loadScript(data.apiScript);
  if (!window.DocsAPI?.DocEditor) throw new Error(t("暂时无法连接在线编辑器。"));
  host.hidden = false;
  message.hidden = true;
  editor = new window.DocsAPI.DocEditor("office-docs", {
    ...data.config,
    events: {
      onDocumentReady() { status.textContent = t(editable ? "在线编辑" : "预览模式"); },
      onDocumentStateChange(event) { status.textContent = t(event.data ? "有待保存的更改" : "编辑器已同步"); },
      onError() { status.textContent = t("在线编辑器遇到问题，请刷新后重试。"); },
    },
  });
  if (!editable) convert.addEventListener("click", async () => {
    convert.disabled = true;
    status.textContent = t("正在转换…");
    try {
      const { user } = await request("/api/status");
      const file = await request(base + "/convert", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user?.id }) });
      params.set("id", file.id);
      location.replace("./office-editor.html?" + params);
    } catch (error) {
      status.textContent = error.message;
      convert.disabled = false;
    }
  });
}
window.addEventListener("pagehide", event => { if (!event.persisted) editor?.destroyEditor(); });
start().catch(error => {
  host.hidden = true;
  showMessage(error.message);
});
