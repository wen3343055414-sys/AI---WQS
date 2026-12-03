import { escapeHtml as e } from "./core.js";
import { language, t } from "./locale.js";

const computerActions = [
  { title: "任务", description: "查看待办、截止日期和已完成任务。", href: "#todo", icon: "list", tone: "green" },
  { title: "自动化", description: "配置节点、运行工作流并查看执行结果。", href: "#workflows", icon: "workflow", tone: "cyan" },
  { title: "数据备份", description: "将当前工作空间导出为 JSON 文件。", action: "export-all", icon: "download", tone: "blue" },
];

const localServices = [
  { page: "services", title: "服务管理", description: "在管理端查看前端和后端服务状态。", icon: "monitor", tone: "blue" },
  { page: "logs", title: "运行日志", description: "查看工作台和本机管理服务的日志。", icon: "file", tone: "purple" },
  { page: "deployment", title: "版本与更新", description: "检查已部署版本和更新进度。", icon: "refresh", tone: "green" },
];

const moreGroups = [
  { id: "tools", title: "效率工具", items: [
    { title: "提示词库", description: "查找、收藏和复用提示词模板。", href: "#prompts", icon: "layers", tone: "purple" },
    { title: "信息收集与分析", description: "查看订阅、提醒和分析简报。", href: "#intelligence", icon: "globe", tone: "cyan" },
    { title: "插件", description: "连接外部服务并管理可用工具。", href: "#plugins", icon: "puzzle", tone: "green" },
  ] },
  { id: "support", title: "设置与帮助", items: [
    { title: "电脑操作中心", description: "查看连接状态、同步进度和工作台操作。", href: "#computer", icon: "monitor", tone: "blue" },
    { title: "设置", description: "管理账号、外观和工作区数据。", href: "#settings", icon: "settings", tone: "purple" },
    { title: "使用帮助", description: "查看常用操作和键盘快捷键。", action: "help", icon: "help", tone: "cyan" },
  ] },
];

function utilityCard(item, icon) {
  const title = e(t(item.title));
  const content = `<span class="tile-icon home-tone-${item.tone}">${icon(item.icon)}</span>
    <span class="utility-card-copy"><strong>${title}</strong><span>${e(t(item.description))}</span></span>
    ${icon(item.external ? "external" : "arrow")}`;
  const attributes = `class="utility-card" aria-label="${title}"`;
  return item.href
    ? `<a ${attributes} href="${e(item.href)}"${item.external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${content}</a>`
    : `<button type="button" ${attributes} data-action="${e(item.action)}">${content}</button>`;
}

function utilitySection(id, title, items, icon) {
  return `<section class="utility-section" aria-labelledby="${id}">
    <h2 id="${id}">${e(t(title))}</h2>
    <div class="utility-grid">${items.map(item => utilityCard(item, icon)).join("")}</div>
  </section>`;
}

export function computerPage({ heading, icon, button, adminUrl }) {
  const nativeLinks = localServices.map(item => ({ ...item, href: adminUrl(item.page), external: true })).filter(item => item.href);
  return `<div class="utility-page computer-center">
    ${heading("电脑操作中心")}
    <section class="computer-status" aria-labelledby="computer-status-title">
      <header class="computer-status-header">
        <span class="tile-icon home-tone-blue">${icon("monitor")}</span>
        <div class="computer-status-copy">
          <h2 id="computer-status-title">${t("工作台连接")}</h2>
          <p id="computer-check-result" role="status"></p>
        </div>
        ${button("computer-check", t("检查连接"), "refresh", "btn btn-primary")}
      </header>
      <dl class="computer-status-details">
        <div><dt>${t("运行环境")}</dt><dd id="computer-environment">—</dd></div>
        <div><dt>${t("当前版本")}</dt><dd><code data-server-version>—</code></dd></div>
        <div><dt>${t("数据同步")}</dt><dd id="computer-sync">—</dd></div>
      </dl>
    </section>
    ${utilitySection("computer-actions-title", "工作台操作", computerActions, icon)}
    ${nativeLinks.length ? utilitySection("computer-services-title", "本机服务", nativeLinks, icon) : ""}
  </div>`;
}

const checkLabels = {
  checking: "正在检查连接…",
  reachable: "工作台服务可达",
  local: "工作区保存在此浏览器",
  unreachable: "暂时无法连接工作台服务",
};

export function updateComputerStatus(host, sync, check) {
  const panel = host.querySelector(".computer-status");
  if (!panel) return;
  const environment = sync.mode === "server" ? "服务器模式" : sync.mode === "local" ? "浏览器模式" : "正在连接";
  const result = check ? t(checkLabels[check.state]) : t("尚未检查");
  const time = check?.time ? new Intl.DateTimeFormat(language, { timeStyle: "medium", timeZone: "Asia/Shanghai" }).format(check.time) : "";
  const live = panel.querySelector("#computer-check-result");
  const message = time ? `${result} · ${time}` : result;
  if (live.textContent !== message) live.textContent = message;
  live.dataset.state = check?.state || "";
  panel.querySelector("#computer-environment").textContent = t(environment);
  panel.querySelector("#computer-sync").textContent = t(sync.label);
  panel.querySelector('[data-action="computer-check"]').disabled = check?.state === "checking";
}

export function moreResults(query, icon) {
  const term = query.trim().toLocaleLowerCase(language);
  const sections = moreGroups.flatMap(({ id, title, items }) => {
    const matches = items.filter(item => [title, item.title, item.description]
      .some(value => [value, t(value)].some(text => text.toLocaleLowerCase(language).includes(term))));
    return matches.length ? [utilitySection("more-" + id, title, matches, icon)] : [];
  });
  return sections.join("") || `<p class="utility-empty" role="status">${t("没有匹配的功能")}</p>`;
}
