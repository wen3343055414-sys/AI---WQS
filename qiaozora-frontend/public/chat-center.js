import { t } from "./locale.js";
import { CHAT_MODES, CHAT_ROLES, escapeHtml as e, markdown } from "./core.js";

export const conversationFilters = { single: "我的单聊", group: "AI 群聊", collaborate: "协作任务" };
const statusLabels = { queued: "等待", running: "运行中", success: "已完成", failed: "失败", cancelled: "已停止", interrupted: "已中断" };
const day = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeZone: "Asia/Shanghai" });
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Shanghai" });
const date = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai" });
const time = (value, currentDay = day.format(Date.now())) => value ? `<time datetime="${e(value)}">${day.format(new Date(value)) === currentDay ?
  clock.format(new Date(value)) : date.format(new Date(value))}</time>` : "";
const showRole = role => role === "summary" ? "汇总与验收" : CHAT_ROLES[role];
const modes = { single: "chat", group: "users", collaborate: "workflow" };

export function ModelStatusIndicator(status, label = statusLabels[status]) {
  return `<span class="room-model-status" data-status="${e(status)}"><i aria-hidden="true"></i>${e(t(label))}</span>`;
}

function avatarStack(members, avatar, count = 4) {
  return members.length ? `<span class="room-avatars" aria-hidden="true">${members.slice(0, count).map(member => avatar(member.name, member.provider, member.modelKey, member.version || member.name)).join("")}</span>` : "";
}

export function ConversationList({ items, session, pending, avatar, members, icon, actions }) {
  const currentDay = day.format(Date.now());
  const row = item => {
    const chosen = (session?.id || "") === item.id;
    const mode = item.chatSetup?.mode || "single";
    const last = item.messages?.at(-1), preview = last?.demo ? item.messages.findLast(message => message.role === "user") : last;
    const excerpt = preview?.content.replace(/^#+\s+/, "").replace(/\s+/g, " ").trim();
    const unread = chosen ? 0 : item.messages?.filter(message => message.role === "assistant" && !message.demo &&
      message.createdAt > (item.chatSeen || item.updatedAt)).length || 0;
    const lastTask = pending(item.id);
    const hasStatus = lastTask && ["pending", "failed"].includes(lastTask.status);
    const avatars = item.id && avatarStack(members(item), avatar, 3);
    const link = `<a class="session-link room-session${chosen ? " active" : ""}" href="#chat${item.id ? "/" + e(item.id) : ""}"
      ${chosen ? 'aria-current="page"' : ""} title="${e(item.title)}">
      ${avatars || `<span class="chat-session-icon mode-${mode}">${icon(modes[mode])}</span>`}
      <span class="chat-session-copy"><strong>${e(item.title)}</strong><small>${e(excerpt || (item.id ? t(CHAT_MODES[mode]) : ""))}</small></span>
      <span class="room-session-meta">${time(item.updatedAt, currentDay)}
        ${unread ? `<span class="room-unread" aria-label="${unread} 条未读">${Math.min(99, unread)}</span>` :
          hasStatus ? ModelStatusIndicator(lastTask.status === "pending" ? "running" : "failed", lastTask.status === "pending" ? "待处理" : "失败") :
            item.favorite ? icon("star") : ""}</span></a>`;
    if (!item.id || mode === "collaborate") return link;
    return `<div class="room-session-entry" data-chat-session="${e(item.id)}">${link}${actions(item)}</div>`;
  };
  const pinned = items.filter(item => item.pinned);
  const rest = items.filter(item => !item.pinned);
  if (!items.length) return `<p class="chat-list-empty">${t("没有匹配的会话")}</p>`;
  return (pinned.length ? `<section class="chat-pinned-group"><h3>${t("置顶")}</h3>${pinned.map(row).join("")}</section>` : "") + rest.map(row).join("");
}

export function ConversationSidebar({ filter, list, search, button, iconButton }) {
  return `<aside class="chat-sidebar" id="chat-session-panel" aria-label="${t("聊天")}">
    <div class="chat-panel-title"><h2>${t("聊天")}</h2><div>
      ${iconButton("chat-filter", t(filter === "archived" ? "返回聊天" : "已归档"), "folder", `data-id="archived" aria-pressed="${filter === "archived"}"`)}
      ${iconButton("room-create", t("新建会话"), "plus")}
      ${button("chat-close-panel", "", "close", "icon-button chat-sessions-close", `aria-label="${t("关闭会话列表")}" title="${t("关闭会话列表")}"`)}
    </div></div>
    ${search}
    <div class="room-filters" role="group" aria-label="${t("聊天分类")}">
      ${Object.entries(conversationFilters).map(([value, name]) =>
        button("chat-filter", t(name), "", "room-filter", `data-id="${value}" aria-pressed="${filter === value}"`)).join("")}</div>
    ${filter === "archived" ? `<h3 class="room-archived-title">${t("已归档")}</h3>` : ""}
    <div class="chat-session-list" id="chat-session-list">${list}</div></aside>`;
}

export function NewChatSidebar({ currentId, sessions, projects, folded, icon, button, actions }) {
  const link = (href, title, glyph, selected = false) =>
    `<a href="${e(href)}" class="new-chat-list-link" title="${e(title)}" ${selected ? 'aria-current="page"' : ""}>
      ${icon(glyph)}<span>${e(title)}</span></a>`;
  const threads = (choices, glyph) => choices.map(session =>
    `<li class="new-chat-list-entry" data-new-chat-session="${e(session.id)}">
      ${link("#new-chat/" + encodeURIComponent(session.id), session.title, glyph, session.id === currentId)}
      ${actions(session)}
    </li>`).join("");
  const section = (id, label, list, empty = "") =>
    `<details data-new-chat-section="${id}" ${folded.has(id) ? "" : "open"}>
      <summary>${icon("chevron")}<span>${t(label)}</span></summary>${list ? `<ul>${list}</ul>` : empty}
    </details>`;
  return `<aside class="new-chat-list" id="new-chat-list" aria-label="${t("新对话列表")}">
    ${button("new-chat", t("新对话"), "plus", "btn new-chat-list-create")}
    ${section("pinned", "置顶", threads(sessions.filter(session => session.pinned), "pin"))}
    ${section("projects", "项目", projects.map(project =>
      `<li>${link("#projects/" + encodeURIComponent(project.id), project.name, "folder")}</li>`).join(""))}
    ${section("recent", "最近", threads(sessions.filter(session => !session.pinned), "chat"),
      sessions.length ? "" : `<p class="new-chat-list-empty">${t("暂无对话")}</p>`)}
  </aside>`;
}

export function ChatTitleMembers(members, mode, avatar) {
  return members.length ? `${avatarStack(members, avatar)}<span>${e(mode === "single" ? members[0].name : members.length + " 位成员")}</span>` : "";
}

export function ChatHeader({ title, mode, panel, memberExpanded, members, avatar, actions, button, icon }) {
  return `<header class="chat-header">
    <div class="chat-identity">${button("chat-open-panel", "", "sidebar-open", "icon-button chat-sessions-toggle",
      `data-id="sessions" aria-label="会话列表" title="会话列表" aria-controls="chat-session-panel" aria-expanded="${panel === "sessions"}"`)}
      <span class="chat-room-icon mode-${mode}">${icon(modes[mode])}</span>
      <div class="chat-room-copy"><h1 id="page-title" tabindex="-1" title="${e(title)}">${e(title)}</h1>
        <div class="room-title-members" id="chat-title-members">${ChatTitleMembers(members, mode, avatar)}</div></div>
    </div>
    <div class="chat-header-tools">${actions}
      ${button("chat-open-panel", "", "users", "icon-button chat-members-toggle",
        `data-id="members" aria-label="成员" title="成员" aria-controls="chat-members-panel" aria-expanded="${memberExpanded}"`)}
    </div></header>`;
}

export function AgentMemberCard({ member, step, mode, avatar, iconButton, button }) {
  const status = step?.status || (member.ready ? "ready" : "offline");
  const text = statusLabels[status] || member.statusLabel || (status === "ready" ? "已配置" : "未配置");
  return `<li class="room-member-card">
    <div class="room-member-identity">${avatar(member.name, member.provider, member.modelKey, member.version || member.name)}
      <div class="chat-member-copy"><strong title="${e(member.name)}">${e(member.name)}</strong>
        <small title="${e(member.provider)}">${e(member.provider || (member.ready ? "默认服务" : member.statusLabel || "未配置"))}</small></div>
      ${iconButton("chat-member-history", "查看 " + member.name + " 的执行记录", "history", `data-id="${e(member.modelKey || "")}"`)}
    </div>
    ${member.version ? `<span class="room-model-version" title="${e(member.version)}">${e(member.version)}</span>` : ""}
    <div class="room-member-meta">${ModelStatusIndicator(status, text)}${member.role ? `<span>${e(showRole(member.role))}</span>` : ""}</div>
    ${step?.assignment || member.assignment ? `<p class="room-assignment">${e(step?.assignment || member.assignment)}</p>` : ""}
    ${mode !== "single" ? `<div class="room-member-actions">
      ${button("chat-agent-edit", "配置", "settings", "chat-inline-action", `data-id="${e(member.modelKey)}" aria-label="配置 ${e(member.name)}"`)}
      ${button("chat-mention", "提问", "at", "chat-inline-action", `data-id="${e(member.modelKey)}" aria-label="指定 ${e(member.name)} 回复" ${member.ready ? "" : "disabled"}`)}
      ${iconButton("chat-member-remove", "移除 " + member.name, "close", `data-id="${e(member.modelKey)}"`)}
    </div>` : ""}</li>`;
}

export function AgentMemberPanel({ members, mode, run, progress, avatar, button, iconButton }) {
  const count = members.filter(member => member.ready).length;
  return `<aside class="chat-members" id="chat-members-panel" aria-label="${t("成员和协作")}"><div id="chat-members-body">
    ${AgentMemberCards({ members, mode, run, avatar, button, iconButton, count })}</div>
    <div id="chat-progress">${progress}</div></aside>`;
}

export function AgentMemberCards({ members, mode, run, avatar, button, iconButton, count = members.filter(member => member.ready).length }) {
  return `<div class="chat-panel-title"><h2>${t("成员")}${members.length ? `<span>${count}/${members.length} 已配置</span>` : ""}</h2><div>
      ${iconButton("chat-team", mode === "single" ? "选择模型" : "添加成员", "plus")}
      ${button("chat-close-panel", "", "close", "icon-button chat-members-close", 'aria-label="关闭成员" title="关闭成员"')}</div></div>
    ${members.length ? `<ul class="chat-member-list room-member-list">${members.map(member => {
      const candidates = run?.steps.filter(step => step.modelKey === member.modelKey) || [];
      const step = candidates.find(item => item.status === "running") || candidates.at(-1);
      return AgentMemberCard({ member, step, mode, avatar, iconButton, button });
    }).join("")}</ul>` : button(mode === "single" ? "connection-help" : "chat-team",
      mode === "single" ? "配置模型" : "添加成员", "plus", "chat-empty-members")}`;
}

export function CollaborationProgress(run, button) {
  if (!run) return "";
  const completed = run.steps.filter(step => step.status === "success").length;
  const title = run.mode === "collaborate" ? "协作进度" : "回复进度";
  const search = run.search === "failed" ? "联网搜索暂时不可用" : run.search === "empty" ? "没有匹配的公开资料" : run.search === "pending" ? "正在检索" : "";
  return `<section class="chat-progress room-progress"><h3>${title}<span>${completed}/${run.steps.length}</span></h3>
    ${run.mode === "collaborate" ? `<p class="room-goal" title="${e(run.goal)}">${e(run.goal)}</p>` : ""}
    <progress max="${run.steps.length}" value="${completed}" aria-label="${title}"></progress>
    ${run.planner ? `<div class="room-planner"><span>${run.planner.usedModel ? "主控拆解" : run.planner.status === "success" ? "按角色分工" : "规划任务"}</span>
      ${ModelStatusIndicator(run.planner.status)}</div>` : ""}
    <ol>${run.steps.map(step => `<li data-status="${e(step.status)}"><span class="chat-progress-mark">${step.index + 1}</span>
      <span>${e(step.assignment)}<small>${e(step.name)}</small>${step.error ? `<small class="room-error">${e(step.error)}</small>` : ""}</span>
      <span>${ModelStatusIndicator(step.status)}${["failed","cancelled","interrupted"].includes(step.status) && run.status !== "running" &&
      step.dependsOn.every(index => run.steps[index]?.status === "success") ?
        button("chat-run-retry", t("重试"), "", "chat-inline-action", `data-id="${e(run.id)}" data-step="${step.index}" aria-label="重试 ${e(step.name)}"`) : ""}</span></li>`).join("")}</ol>
    ${search ? `<p class="room-goal">${e(search)}</p>` : ""}
    ${run.references.length ? `<details class="room-references"><summary>检索来源 <span>${run.references.length}</span></summary>
      <ul>${run.references.map(item => `<li><a href="${e(item.url)}" target="_blank" rel="noopener noreferrer">${e(item.title)}</a></li>`).join("")}</ul></details>` : ""}
  </section>`;
}

function tableCells(line) { return line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll("\\|", "|")); }

export function roomMarkdown(text) {
  const lines = String(text).split("\n");
  const segments = [], plain = [];
  const flush = () => { if (plain.length) { segments.push(markdown(plain.join("\n"))); plain.length = 0; } };
  let fenced = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^```/.test(line)) fenced = !fenced;
    const header = line.includes("|") && tableCells(line);
    const separators = lines[index + 1]?.includes("|") && tableCells(lines[index + 1]);
    if (!fenced && header?.length > 1 && header.length === separators?.length && separators.every(cell => /^:?-{3,}:?$/.test(cell))) {
      flush();
      const cells = (row, tag) => row.map(value => `<${tag}${tag === "th" ? ' scope="col"' : ""}>${e(value)}</${tag}>`).join("");
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].includes("|")) {
        const values = tableCells(lines[index]);
        if (values.length !== header.length) break;
        rows.push(`<tr>${cells(values, "td")}</tr>`);
        index++;
      }
      index--;
      segments.push(`<div class="room-table-scroll" tabindex="0" role="region" aria-label="回复表格"><table><thead><tr>${cells(header, "th")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`);
    } else plain.push(line);
  }
  flush();
  return segments.join("");
}

function messageFiles(message, filePills, button) {
  return (message.attachments?.length ? `<div class="chat-files chat-files-sent" role="group" aria-label="${t("消息附件")}">${filePills(message.attachments)}</div>` : "") +
    (message.artifacts?.length ? `<div class="room-artifacts" role="group" aria-label="${t("已归档附件")}">${message.artifacts.map(file => {
      const label = /\.(?:png|jpe?g|webp|gif|avif)$/i.test(file.name) ?
        `<img loading="lazy" src="/api/materials/${e(file.id)}" alt="${e(file.name)}"><span>${e(file.name)}</span>` : `<span>${e(file.name)}</span>`;
      return button("view-material", label, label.startsWith("<img") ? "" : "file", "chat-file btn", `data-id="${e(file.id)}"`);
    }).join("")}</div>` : "") +
    (message.archiveWarning ? '<p class="metadata">部分附件未能归档。</p>' : "");
}

function messageActions(message, iconButton) {
  const id = `data-id="${e(message.id)}"`;
  return `<div class="message-actions">
    ${iconButton("copy-message", t("复制消息"), "copy", id)}
    ${iconButton("chat-quote", t("引用消息"), "chat", id)}
    ${iconButton("message-to-todo", t("添加到任务"), "list", id)}
    ${message.role === "user" ? iconButton("chat-edit-message", t("编辑消息"), "pen", id) :
      !message.demo ? iconButton("regenerate", t("重新生成"), "refresh", id) + iconButton("chat-view-reply", t("查看完整回答"), "file", id) : ""}
    ${iconButton("chat-delete-message", t("删除消息"), "trash", id)}
  </div>`;
}

export function UserMessage(message, { iconButton, button, filePills, userName }) {
  return `<article class="message user" data-message-id="${e(message.id)}"><span class="chat-user-avatar" aria-hidden="true">我</span>
    <div class="message-body"><div class="message-label"><strong data-chat-user-name>${e(userName)}</strong>${time(message.createdAt)}
      ${message.editedAt ? '<span class="message-role">已编辑</span>' : ""}</div>
      <div class="message-content">${message.mention ? `<strong class="message-mention">@${e(message.mention)}</strong> ` : ""}${e(message.content)}</div>
      ${messageFiles(message, filePills, button)}${messageActions(message, iconButton)}</div></article>`;
}

export function AgentMessage(message, { avatar, iconButton, button, filePills }) {
  const author = message.author;
  const name = author?.name || (message.demo ? "历史演示消息" : message.model);
  return `<article class="message assistant${author?.role === "summary" ? " message-summary" : ""}" data-message-id="${e(message.id)}">
    ${avatar(name, author?.provider, author?.modelKey, message.model || name)}<div class="message-body">
      <div class="message-label"><strong>${e(name)}</strong>
        ${author?.role ? `<span class="message-role">${e(showRole(author.role))}</span>` : ""}
        ${message.model && message.model !== name ? `<span class="room-message-model" title="${e(message.model)}">${e(message.model)}</span>` : ""}
        ${time(message.createdAt)}${message.finishReason === "length" ? '<span class="message-role">已达长度上限</span>' : ""}</div>
      <div class="message-content">${roomMarkdown(message.content)}</div>
      ${messageFiles(message, filePills, button)}${messageActions(message, iconButton)}</div></article>`;
}

export function MessageList(session, tools, empty) {
  if (!session?.messages.length) return empty;
  let previous;
  return session.messages.map(message => {
    const stamp = day.format(new Date(message.createdAt));
    const divider = stamp === previous ? "" : `<div class="chat-date">${e(stamp === day.format(Date.now()) ? "今天" : stamp)}</div>`;
    previous = stamp;
    return divider + (message.role === "user" ? UserMessage(message, tools) : AgentMessage(message, tools));
  }).join("");
}

export function LiveAnswers(run, avatar) {
  if (!run) return "";
  return run.steps.filter(step => step.status === "running" || step.partial || run.status === "running" && step.result).map(step =>
    `<article class="message assistant room-live" data-live-step="${step.index}">${avatar(step.name, step.provider, step.modelKey, step.model)}
      <div class="message-body"><div class="message-label"><strong>${e(step.name)}</strong>${ModelStatusIndicator(step.status)}</div>
      ${step.result ? `<div class="message-content">${roomMarkdown(step.result.content)}</div>` :
        step.partial ? `<div class="message-content room-stream-text">${e(step.partial)}</div>` : ""}
      </div></article>`).join("");
}

export function AgentSelector(button, targets, ready) {
  return button("chat-targets", targets.length ? "指定 " + targets.length + " 位" : "全体成员", "users", "room-control",
    `aria-label="选择回复成员" ${ready ? "" : "disabled"}`);
}

export function AIChatLayout({ panel, membersHidden, sidebar, header, messages, composer, members }) {
  return `<div class="chat-layout chat-center" data-panel="${e(panel)}" data-members-hidden="${membersHidden}">
    ${sidebar}<section class="chat-main" aria-label="${t("AI 对话")}">${header}${messages}<div class="chat-composer">${composer}</div></section>
    <button type="button" class="chat-panel-scrim" data-action="chat-close-panel" aria-label="关闭面板" tabindex="-1"></button>
    ${members}</div>`;
}
