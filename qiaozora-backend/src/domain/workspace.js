import { validateWorkflows } from "./workflows.js";
const LANGUAGES = new Set(["zh-CN", "en"]);
export const isReasoningEffort = value => ["low", "medium", "high", "max"].includes(value);

export const CATEGORIES = ["写作", "营销", "编程", "办公", "学习"];
const MAX_PROMPT_PROJECTS = 100;
export const MAX_PROMPT_PROJECT_NAME = 60;
export const MAX_PROMPT_PROJECT_DESCRIPTION = 200;
export const INTEL_TOPICS = {
  technology: "AI 与技术",
  policy: "政策与采购",
  markets: "经济与市场",
  research: "研究与产品",
  world: "全球要闻",
};
export const MODELS = {
  general: "通用助手",
  writing: "写作助手",
  coding: "编程助手",
};
export const CHAT_MODES = { single: "单聊", group: "群聊", collaborate: "协作" };
export const CHAT_ROLES = {
  analysis: "分析",
  planning: "策划",
  review: "审校",
  writing: "写作",
  research: "研究",
  implementation: "实现",
};
export const MAX_CHAT_MEMBERS = 6;
export const BUILTIN_TOOLS = [
  { id: "workspace-search", title: "工作空间搜索", description: "快速查找任务、提示词、历史对话和知识资料。", icon: "search", tone: "purple" },
  { id: "text-stats", title: "文本统计", description: "实时查看字符、非空字符、行数与段落数。", icon: "chart", tone: "blue" },
  { id: "data-export", title: "数据导出", description: "将当前账号的工作空间保存为 JSON 备份。", icon: "download", tone: "green" },
];
export const MAX_FILE_SIZE = 1024 * 1024;
export const MAX_CHAT_ATTACHMENTS = 4;
export const MAX_CHAT_IMAGE_DATA = 240_000;
export const MAX_CHAT_FILE_TEXT = 20_000;
export const MAX_CHAT_ATTACHMENT_DATA = 4_000_000;
export const MAX_CHAT_REQUEST_BYTES = 2_000_000;
const maxChatFileTextPerMessage = 28_000;
const chatImagePrefixes = { "image/png": "iVBORw0KGgo", "image/jpeg": "/9j/", "image/webp": "UklGR" };
export const MAX_DOCUMENT_CHARS = 1_500_000;
const prompts = [
  {
    id: "prompt-weekly",
    title: "一份清晰的工作周报",
    category: "办公",
    icon: "briefcase",
    description: "把零散的工作记录，整理成有重点、有进展的周报。",
    content:
      "你是一位善于梳理信息的工作助理。请根据我的工作记录，整理一份简洁的周报。\n\n请分为：本周完成、关键成果、遇到的问题、下周计划。保留具体数据，不要编造工作成果；信息不足时指出需要补充的内容。\n\n我的工作记录：",
    favorite: true,
  },
  {
    id: "prompt-copy",
    title: "让产品文案更有吸引力",
    category: "营销",
    icon: "megaphone",
    description: "找到用户关心的价值，写出自然、有说服力的产品介绍。",
    content:
      "你是一位产品文案编辑。请为以下产品写 3 个不同角度的介绍，分别突出使用场景、用户收益和独特价值。避免夸大承诺与空泛形容词。\n\n产品：\n目标用户：\n主要功能：\n语气与字数：",
    favorite: true,
  },
  {
    id: "prompt-learn",
    title: "把复杂概念讲明白",
    category: "学习",
    icon: "book",
    description: "从一个生活中的例子开始，循序渐进理解新知识。",
    content:
      "请像一位耐心的老师，解释下面的概念。先用一句话概括，再给出一个生活中的类比，最后说明原理、常见误区和一个练习题。根据我的基础调整深度。\n\n概念：\n我的基础：",
    favorite: true,
  },
  {
    id: "prompt-article",
    title: "从想法到文章大纲",
    category: "写作",
    icon: "pen",
    description: "理顺文章结构，找到一个值得展开的切入点。",
    content:
      "请帮我把以下想法整理成文章大纲。先明确目标读者和核心论点，再给出标题建议、开头、3–5 个主要段落和结尾。列出需要查证的事实，不要编造引用。\n\n想法：\n目标读者：\n预计字数：",
    favorite: false,
  },
  {
    id: "prompt-code",
    title: "代码审查好搭档",
    category: "编程",
    icon: "code",
    description: "关注正确性、可维护性与边界情况，给出具体修改建议。",
    content:
      "请审查下面的代码，按严重程度列出可能影响正确性、安全性和可维护性的问题。给出问题位置、触发条件和最小修改建议。若无法确认，请明确说明。\n\n运行环境：\n预期行为：\n代码：",
    favorite: false,
  },
  {
    id: "prompt-meeting",
    title: "会议纪要与行动清单",
    category: "办公",
    icon: "list",
    description: "记录关键决策，把讨论整理成可执行的下一步。",
    content:
      "请整理以下会议记录，输出会议主题、关键讨论、已确认决策和行动清单。行动清单包含任务、负责人和截止时间；未提及的信息标注为待确认，不要推测。\n\n会议记录：",
    favorite: false,
  },
];
export const uid = (prefix = "item") =>
  `${prefix}-${globalThis.crypto.randomUUID?.() ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("")}`;
export function createInitialState() {
  return {
    version: 1,
    prompts: structuredClone(prompts),
    promptProjects: [],
    workflows: [],
    sessions: [],
    documents: [],
    tasks: [],
    todos: [],
    settings: { theme: "light", model: "general", enabledTools: BUILTIN_TOOLS.map(tool => tool.id) },
  };
}
const isText = (v, max = 50_000) => typeof v === "string" && v.length <= max;
const isTime = (v) =>
  isText(v, 24) &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
const isCalendarDate = (value) =>
  typeof value === "string" && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;
const isId = (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
const isModelKey = (v) => typeof v === "string" && /^model_[A-Za-z0-9_-]{1,64}$/.test(v);
const isChatRole = role => typeof role === "string" && Object.hasOwn(CHAT_ROLES, role);
const historyScopes = ["shared", "own", "latest"];
const validAgentProfile = profile =>
  (profile.alias === undefined || isText(profile.alias, 60)) &&
  (profile.instruction === undefined || isText(profile.instruction, 800)) &&
  (profile.assignment === undefined || isText(profile.assignment, 200)) &&
  (profile.history === undefined || historyScopes.includes(profile.history)) &&
  (profile.share === undefined || typeof profile.share === "boolean");
export const chatProfile = (config = {}) => ({
  alias: config.alias || "", instruction: config.instruction || "", assignment: config.assignment || "",
  history: config.history || "shared", share: config.share !== false,
});
const uniqueIds = (items) =>
  items.every((item) => item && typeof item === "object") &&
  new Set(items.map((item) => item.id)).size === items.length;
const projectNameKey = name => name.trim().toLowerCase();
export function validateChatSetup(setup) {
  return Boolean(setup && typeof setup.mode === "string" && Object.hasOwn(CHAT_MODES, setup.mode) && Array.isArray(setup.members) &&
    setup.members.length <= MAX_CHAT_MEMBERS &&
    setup.members.every(member => member && isModelKey(member.modelKey) && isChatRole(member.role) && validAgentProfile(member)) &&
    (setup.singleKey === undefined || setup.singleKey === "" || isModelKey(setup.singleKey)) &&
    new Set(setup.members.map(member => member.modelKey)).size === setup.members.length &&
    (setup.members.length ? setup.members.some(member => member.modelKey === setup.leadKey) : setup.leadKey === ""));
}
const isChatAuthor = author => author && isModelKey(author.modelKey) && isText(author.name, 200) && Boolean(author.name) &&
  isText(author.provider, 200) && validAgentProfile(author) &&
  (author.role === "" || author.role === "summary" || isChatRole(author.role));
function validChatPlan(plan) {
  if (!plan || !["group", "collaborate"].includes(plan.mode) || !Array.isArray(plan.steps) ||
    !plan.steps.length || plan.steps.length > MAX_CHAT_MEMBERS + 1 || !plan.steps.every(step =>
      isChatAuthor(step) && isId(step.requestId) && ["pending", "failed", "success"].includes(step.status) &&
      (step.status === "success" ? isId(step.messageId) : step.messageId === undefined) &&
      (step.error === undefined || isText(step.error, 500)))) return false;
  const work = plan.mode === "collaborate" ? plan.steps.slice(0, -1) : plan.steps;
  return work.length <= MAX_CHAT_MEMBERS && new Set(work.map(step => step.modelKey)).size === work.length &&
    (plan.mode === "group" ? work.every(step => step.role === "") :
      work.length >= 2 && work.every(step => isChatRole(step.role)) &&
      plan.steps.at(-1).role === "summary" && work.some(step => step.modelKey === plan.steps.at(-1).modelKey));
}
export function validateChatImages(images) {
  return Array.isArray(images) && images.length > 0 && images.length <= MAX_CHAT_ATTACHMENTS &&
    images.every(image => image && Object.hasOwn(chatImagePrefixes, image.mime) && isText(image.data, MAX_CHAT_IMAGE_DATA) &&
      image.data.startsWith(chatImagePrefixes[image.mime]) && image.data.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(image.data));
}
export function validateChatAttachments(files) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_CHAT_ATTACHMENTS) return false;
  let fileText = 0;
  for (const file of files) {
    if (!file || !isText(file.name, 160) || !file.name.trim() || /[\x00-\x1f\x7f]/.test(file.name)) return false;
    if (file.mime === "text/plain") {
      if (!isText(file.data, MAX_CHAT_FILE_TEXT) || !file.data.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(file.data)) return false;
      fileText += file.data.length;
    } else if (!validateChatImages([file])) return false;
  }
  return fileText <= maxChatFileTextPerMessage;
}
export const chatFileSize = files => files?.reduce((size, file) => size + file.data.length, 0) || 0;
export function validArtifacts(files) {
  return Array.isArray(files) && files.length <= 104 && files.every(file =>
    file && /^material_[a-f0-9]{32}$/.test(file.id) && isText(file.name, 240) && file.name.trim());
}
export function validateState(value) {
  if (!value || value.version !== 1 || !value.settings) return false;
  if (
    !["light", "dark", "system"].includes(value.settings.theme) ||
    (value.settings.language !== undefined &&
      (typeof value.settings.language !== "string" || !LANGUAGES.has(value.settings.language))) ||
    !Object.hasOwn(MODELS, value.settings.model) ||
    (value.settings.reasoningEffort !== undefined && !isReasoningEffort(value.settings.reasoningEffort)) ||
    (value.settings.modelKey !== undefined && value.settings.modelKey !== '' && !isModelKey(value.settings.modelKey))
  )
    return false;
  if (value.settings.enabledTools !== undefined && (
    !Array.isArray(value.settings.enabledTools) ||
    value.settings.enabledTools.length > BUILTIN_TOOLS.length ||
    new Set(value.settings.enabledTools).size !== value.settings.enabledTools.length ||
    !value.settings.enabledTools.every(id => BUILTIN_TOOLS.some(tool => tool.id === id))
  )) return false;
  // Optional additive fields keep pre-feature workspaces and backups readable.
  if (value.workflows !== undefined && !validateWorkflows(value.workflows)) return false;
  if (value.todos !== undefined && (
    !Array.isArray(value.todos) || value.todos.length > 1000 || !uniqueIds(value.todos) ||
    !value.todos.every(todo => isId(todo.id) && isText(todo.title, 100) && Boolean(todo.title.trim()) &&
      isText(todo.notes, 2000) && typeof todo.done === "boolean" &&
      isTime(todo.createdAt) && isTime(todo.updatedAt) &&
      (todo.dueDate === undefined || isCalendarDate(todo.dueDate)) &&
      (todo.sourceSessionId === undefined || isId(todo.sourceSessionId)))
  )) return false;
  if (
    !["prompts", "sessions", "documents", "tasks"].every(
      (k) =>
        Array.isArray(value[k]) &&
        value[k].length <= 1000 &&
        uniqueIds(value[k]),
    )
  )
    return false;
  const projects = value.promptProjects === undefined ? [] : value.promptProjects;
  if (!Array.isArray(projects) || projects.length > MAX_PROMPT_PROJECTS || !uniqueIds(projects) ||
      !projects.every(project => isId(project.id) && project.id.startsWith("project-") &&
        isText(project.name, MAX_PROMPT_PROJECT_NAME) && Boolean(project.name.trim()) &&
        isText(project.description, MAX_PROMPT_PROJECT_DESCRIPTION)) ||
      new Set(projects.map(project => projectNameKey(project.name))).size !== projects.length) return false;
  const projectIds = new Set(projects.map(project => project.id));
  if (
    !value.prompts.every(
      (p) =>
        isId(p.id) &&
        isText(p.title, 80) &&
        isText(p.description, 200) &&
        isText(p.content, 20_000) &&
        CATEGORIES.includes(p.category) &&
        typeof p.favorite === "boolean" &&
        (p.projectIds === undefined || (Array.isArray(p.projectIds) && p.projectIds.length <= projectIds.size &&
          new Set(p.projectIds).size === p.projectIds.length && p.projectIds.every(id => projectIds.has(id)))),
    )
  )
    return false;
  let attachmentSize = 0;
  if (
    !value.sessions.every(
      (s) =>
        isId(s.id) &&
        isText(s.title, 80) &&
        isTime(s.createdAt) &&
        isTime(s.updatedAt) &&
        (s.pinned === undefined || typeof s.pinned === "boolean") &&
        (s.favorite === undefined || typeof s.favorite === "boolean") &&
        (s.archived === undefined || typeof s.archived === "boolean") &&
        (s.chatSeen === undefined || isTime(s.chatSeen)) &&
        (s.simple === undefined || typeof s.simple === "boolean") &&
        (s.chatSetup === undefined || validateChatSetup(s.chatSetup)) &&
        Array.isArray(s.messages) &&
        s.messages.length <= 2000 &&
        uniqueIds(s.messages) &&
        s.messages.every(
          (m) =>
            isId(m.id) &&
            ["user", "assistant"].includes(m.role) &&
            isText(m.content) &&
            (m.artifacts === undefined || (m.role === "assistant" && validArtifacts(m.artifacts))) &&
            (m.archiveWarning === undefined || (m.role === "assistant" && typeof m.archiveWarning === "boolean")) &&
            (m.attachments === undefined || (m.role === "user" && validateChatAttachments(m.attachments) &&
              (attachmentSize += chatFileSize(m.attachments)) <= MAX_CHAT_ATTACHMENT_DATA)) &&
            isTime(m.createdAt) &&
            (m.author === undefined || (m.role === "assistant" && m.demo === false && isChatAuthor(m.author))) &&
            (m.mention === undefined || (m.role === "user" && isText(m.mention, 200))) &&
            (m.editedAt === undefined || isTime(m.editedAt)) &&
            (m.role !== "assistant" || m.demo === true || (m.demo === false && isText(m.model, 200) && Boolean(m.model) && isId(m.requestId))),
        ),
    )
  )
    return false;
  if (
    !value.documents.every(
      (d) =>
        isId(d.id) &&
        isText(d.name, 300) &&
        isText(d.tag, 30) &&
        isTime(d.createdAt) &&
        Number.isFinite(d.size) &&
        d.size >= 0 &&
        d.size <= MAX_FILE_SIZE &&
        ["text", "metadata"].includes(d.kind) &&
        isText(d.content, MAX_FILE_SIZE),
    )
  )
    return false;
  if (
    value.documents.reduce((n, d) => n + d.content.length, 0) >
    MAX_DOCUMENT_CHARS
  )
    return false;
  if (
    !value.tasks.every(
      (t) =>
        isId(t.id) &&
        isText(t.title, 100) &&
        isText(t.type, 30) &&
        ["demo", "pending", "success", "failed"].includes(t.status) &&
        isTime(t.createdAt) &&
        isId(t.sessionId) &&
        (t.modelKey === undefined || isModelKey(t.modelKey)) &&
        (t.reasoningEffort === undefined || isReasoningEffort(t.reasoningEffort)) &&
        (t.imageInput === undefined || typeof t.imageInput === "boolean") &&
        (t.roomOptions === undefined ||
          (t.roomOptions && typeof t.roomOptions.web === "boolean" && typeof t.roomOptions.deep === "boolean" &&
            (t.roomOptions.retry === undefined || (
              isId(t.roomOptions.retry?.taskId) && Number.isInteger(t.roomOptions.retry.index) &&
              t.roomOptions.retry.index >= 0 && t.roomOptions.retry.index <= MAX_CHAT_MEMBERS)))) &&
        (t.agent === undefined || isChatAuthor(t.agent)) &&
        (t.chatPlan === undefined || (isId(t.userMessageId) && validChatPlan(t.chatPlan))) &&
        (t.pluginIds === undefined || Array.isArray(t.pluginIds) && t.pluginIds.length <= 4 &&
          new Set(t.pluginIds).size === t.pluginIds.length && t.pluginIds.every(id => typeof id === "string" && /^plugin_[a-f0-9]{32}$/.test(id))) &&
        (t.pluginUncertain === undefined || typeof t.pluginUncertain === "boolean"),
    )
  )
    return false;
  return true;
}

export function removeSession(state, id) {
  state.sessions = state.sessions.filter((s) => s.id !== id);
  state.tasks = state.tasks.filter((t) => t.sessionId !== id);
}

function historyThrough(session, userMessageId) {
  const index = session?.messages.findIndex(message => message.id === userMessageId && message.role === 'user') ?? -1;
  if (index < 0) throw new Error('未找到需要回复的消息。');
  return session.messages.slice(0, index + 1).filter(message => message.demo !== true);
}
function boundedChatHistory(prior, latest) {
  const history = [];
  for (const message of prior) {
    if (!message.content.trim()) continue;
    const { role, author, mention } = message;
    const label = author ? `【${author.name}${author.role ? ` · ${CHAT_ROLES[author.role] || "汇总"}` : ""}】\n` : mention ? `@${mention}\n` : "";
    const content = label + message.content.slice(0, author ? 6800 : 50_000 - label.length);
    const previous = history.at(-1);
    if (previous?.role === role) previous.content = `${previous.content}\n\n${content}`.slice(0, 50_000);
    else history.push({ role, content });
  }
  const previous = history.at(-1);
  if (previous?.role === "user" && latest.length < 49_998)
    previous.content = `${previous.content.slice(0, 49_998 - latest.length)}\n\n${latest}`;
  else history.push({ role: "user", content: latest });
  let length = 0;
  let start = history.length;
  while (start > 0 && history.length - start < 80 && length + history[start - 1].content.length <= 120_000) {
    start--;
    length += history[start].content.length;
  }
  // Keep the newest complete turns within the model bridge limits.
  while (history[start]?.role === "assistant") start++;
  return history.slice(start);
}
function withAttachmentText(message) {
  if (!message.attachments?.length) return message;
  const parts = message.attachments.map(file => file.mime === "text/plain" ?
    `文件：${file.name}\n${file.data}` : `图片：${file.name}`);
  return { ...message, content: [message.content, ...parts].join("\n\n").slice(0, 50_000) };
}
export function roomHistory(session, userMessageId, member = {}, { images = false, instruction = "" } = {}) {
  const profile = chatProfile(member);
  const source = historyThrough(session, userMessageId);
  const accessible = source.slice(0, -1).filter(message => {
    if (profile.history === "latest") return false;
    if (message.role === "user") return true;
    const own = message.author?.modelKey === member.modelKey;
    const author = session.chatSetup?.members.find(item => item.modelKey === message.author?.modelKey);
    return own || (profile.history === "shared" && message.author?.share !== false && author?.share !== false);
  }).map(withAttachmentText);
  const latest = source.at(-1);
  const task = withAttachmentText(latest).content;
  const suffix = [profile.instruction, instruction].filter(Boolean).join("\n\n").slice(0, 39_000);
  const prompt = suffix ? task.slice(0, Math.max(2500, 49_998 - suffix.length)) + "\n\n" + suffix : task;
  const messages = boundedChatHistory(accessible, prompt);
  const pictured = profile.history === "latest" ? latest : source.findLast(message => message.attachments?.some(file => file.mime !== "text/plain"));
  const attachmentImages = images && pictured?.attachments?.filter(file => file.mime !== "text/plain");
  if (attachmentImages?.length) messages.at(-1).images = attachmentImages.map(({ mime, data }) => ({ mime, data }));
  return messages;
}
