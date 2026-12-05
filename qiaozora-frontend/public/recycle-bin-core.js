import { removeSession, uid } from "./core.js";

export const RECYCLE_RETENTION_MS = 90 * 86_400_000;
export const RECYCLE_PAGE_SIZE = 50;
export const RECYCLE_ID = /^(?:trash-(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})|material_[a-f0-9]{32})$/;
const workspaceId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value);

export function validRecycleTarget(target) {
  return target && workspaceId(target.id) && (
    ["session", "document"].includes(target.type) || (target.type === "message" && workspaceId(target.sessionId))
  );
}

export function documentKind(item) {
  if (item.kind === "text" || /\.(?:pdf|docx?|xlsx?|pptx?|od[ts]|rtf)$/i.test(item.name)) return "document";
  if (/\.(?:png|jpe?g|webp|gif|avif)$/i.test(item.name)) return "image";
  if (/\.(?:mp4|m4v|webm|ogv|mov)$/i.test(item.name)) return "video";
  return "file";
}

export function activeWorkspace(state) {
  const { recycleBin, ...active } = state;
  return active;
}

export function takeRecycleItem(state, target, now = Date.now()) {
  const { type, id, sessionId } = target;
  const entry = { id: uid("trash"), kind: type, deletedAt: now, source: "" };
  if (type === "document") {
    const index = state.documents.findIndex(item => item.id === id);
    if (index < 0) return null;
    const [document] = state.documents.splice(index, 1);
    return { ...entry, kind: documentKind(document), title: document.name, payload: { type, document } };
  }

  const session = state.sessions.find(item => item.id === (type === "session" ? id : sessionId));
  if (!session) return null;
  if (type === "session") {
    const tasks = state.tasks.filter(task => task.sessionId === id);
    removeSession(state, id);
    return { ...entry, title: session.title, payload: { type, session, tasks } };
  }

  const { messages } = session;
  const index = messages.findIndex(message => message.id === id);
  if (index < 0) return null;
  const message = messages[index];
  const nextTurn = message.role === "user" ? messages.findIndex((item, i) => i > index && item.role === "user") : index + 1;
  const end = nextTurn < 0 ? messages.length : nextTurn;
  const beforeId = messages[index - 1]?.id;
  const afterId = messages[end]?.id;
  const removed = messages.splice(index, end - index);
  const ids = new Set(removed.map(item => item.id));
  const requests = new Set(removed.map(item => item.requestId).filter(Boolean));
  const tasks = state.tasks.filter(task => task.sessionId === session.id && (
    ids.has(task.userMessageId) || requests.has(task.requestId) || task.chatPlan?.steps.some(step => requests.has(step.requestId))
  ));
  const taskIds = new Set(tasks.map(task => task.id));
  state.tasks = state.tasks.filter(task => !taskIds.has(task.id));
  session.updatedAt = new Date(now).toISOString();
  const title = message.content.replace(/\s+/g, " ").trim().slice(0, 120) || message.attachments?.[0]?.name || "";
  return { ...entry, title, source: session.title, payload: { type, sessionId, messages: removed, tasks, beforeId, afterId } };
}

export function restoreRecycleItem(state, payload, now = Date.now()) {
  const { type, session, sessionId, document, messages, tasks = [], beforeId, afterId } = payload;
  if (type === "session") {
    if (state.sessions.some(item => item.id === session.id)) return "already_restored";
    state.sessions.unshift(session);
  } else if (type === "document") {
    if (state.documents.some(item => item.id === document.id)) return "already_restored";
    state.documents.unshift(document);
  } else if (type === "message") {
    const thread = state.sessions.find(item => item.id === sessionId);
    if (!thread) return "session_missing";
    const existing = new Set(thread.messages.map(item => item.id));
    if (messages.some(item => existing.has(item.id))) return "already_restored";
    const afterIndex = afterId ? thread.messages.findIndex(item => item.id === afterId) : -1;
    const beforeIndex = beforeId ? thread.messages.findIndex(item => item.id === beforeId) : -1;
    const chronologicalIndex = thread.messages.findIndex(item => item.createdAt > messages[0].createdAt);
    const index = afterIndex >= 0 ? afterIndex : beforeIndex >= 0 ? beforeIndex + 1 :
      chronologicalIndex >= 0 ? chronologicalIndex : thread.messages.length;
    thread.messages.splice(index, 0, ...messages);
    thread.updatedAt = new Date(now).toISOString();
  } else {
    return "invalid_item";
  }
  const existingTasks = new Set(state.tasks.map(item => item.id));
  state.tasks.unshift(...tasks.filter(item => !existingTasks.has(item.id)));
  return "";
}

export const restoreError = code => ({
  session_missing: "请先恢复这条消息所属的对话。",
  already_restored: "原位置已有该项目，回收站记录已保留。",
  invalid_item: "无法恢复这个项目。",
})[code] || "无法恢复这个项目。";

export function visibleRecycleItems(items, now = Date.now()) {
  return (Array.isArray(items) ? items : []).filter(item =>
    typeof item?.id === "string" && RECYCLE_ID.test(item.id) && Number.isSafeInteger(item.deletedAt) &&
    item.deletedAt > now - RECYCLE_RETENTION_MS
  );
}

export function recycleSummary({ id, kind, title, source, deletedAt }) {
  return { id, kind, title, source, deletedAt, expiresAt: deletedAt + RECYCLE_RETENTION_MS };
}
