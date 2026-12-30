import {
  CATEGORIES,
  CHAT_MODES,
  CHAT_ROLES,
  chatProfile,
  roomHistory,
  MAX_CHAT_MEMBERS,
  MAX_FILE_SIZE,
  MAX_DOCUMENT_CHARS,
  MAX_CHAT_ATTACHMENTS,
  MAX_CHAT_IMAGE_DATA,
  MAX_CHAT_FILE_TEXT,
  MAX_CHAT_ATTACHMENT_DATA,
  MAX_PROMPT_PROJECT_NAME,
  MAX_PROMPT_PROJECT_DESCRIPTION,
  validateChatAttachments,
  chatFileSize,
  createInitialState,
  uid,
  validateState,
  escapeHtml as e,
  markdown,
  beginChat,
  beginChatPlan,
  chatMessages,
  chatPlanMessages,
  finishChat,
  finishChatPlanStep,
  failChatPlanStep,
  retryChatPlanStep,
  pendingChatSteps,
  validateChatSetup,
  searchWorkspace,
  saveTodo,
  setTodoDone,
  removeTodo,
  savePromptProject,
  removePromptProject,
  setPromptProjectPrompts,
} from "./core.js";
import { WorkspaceSync } from "./sync.js";
import { activeWorkspace, documentKind } from "./recycle-bin-core.js";
import { RecycleBinView } from "./recycle-bin.js";
import { PRODUCT_NAME, productIcon, productWordmark, syncProductFavicon } from "./brand.js";
import { LANGUAGES, language, setUiLanguage, t } from "./locale.js";
import { WorkflowsView } from "./workflows.js";
import { AutomationView, automationPages } from "./automation-center.js";
import { CreativeStudio, creativePages } from "./creative-studio.js";
import { OfficeHub } from "./office-hub.js";
import { ConnectorsView } from "./connectors.js";
import { ModelUsageView } from "./usage.js";
import { usageDate } from "./usage-core.js";
import { AccountSettingsView } from "./account-settings.js";
import { HomeControls } from "./home-controls.js";
import { PlanQuotaPopover } from "./plan-quota.js";
import { SettingsView } from "./settings-view.js";
import { ChatRuns, chatRunning } from "./chat-runs.js";
import { modelAvatarSource } from "./model-brand.js";
import { modelPickerList, paintEffortValue, paintModelRail, paintReasoning, reasoningButton, reasoningLevels, selectedReasoning } from "./new-chat-tools.js";
import { NewChatVoice, voiceButtons, voiceStatus } from "./new-chat-voice.js";
import { apiFetch, apiUrl } from "./api-client.js";
import { AIChatLayout, ConversationSidebar, ConversationList, ChatHeader, AgentMemberPanel, AgentMemberCards,
  CollaborationProgress, LiveAnswers, MessageList, AgentSelector, NewChatSidebar, ChatTitleMembers, conversationFilters, roomMarkdown } from "./chat-center.js";

const paths = {
  square: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9Z"/><path d="M9 21v-7h6v7"/>',
  spark:
    '<path d="m14 3 2.5 6.5L23 12l-6.5 2.5L14 21l-2.5-6.5L5 12l6.5-2.5L14 3Z"/><path d="m4 2 .8 2.2L7 5l-2.2.8L4 8l-.8-2.2L1 5l2.2-.8L4 2Z"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0V8Zm6 9v5"/>',
  puzzle: '<path d="M8 3H3v5a3 3 0 1 1 0 6v7h7a3 3 0 1 1 6 0h5v-7a3 3 0 1 0 0-6V3h-7a3 3 0 1 1-6 0Z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"/>',
  rss: '<path d="M4 12a8 8 0 0 1 8 8M4 5a15 15 0 0 1 15 15"/><circle cx="5" cy="19" r="1.2"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  bookmark: '<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z"/>',
  external: '<path d="M13 4h7v7m0-7-9 9M19 13v6H5V5h6"/>',
  "square-plus": '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8m-4-4h8"/>',
  toggle: '<rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="15.8" cy="12" r="2.1"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M9 21h6m-3-4v4"/>',
  maximize: '<path d="M8 3H3v5m18-5h-5m5 13v5h-5M3 16v5h5"/>',
  minimize: '<path d="M3 8h5V3m13 5h-5V3m5 13h-5v5M3 16h5v5"/>',
  video: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0Z"/><path d="M7 9h9M7 13h6"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  book: '<path d="M12 5C8 2 5 3 2 4v15c3-1 6-2 10 1 4-3 7-2 10-1V4c-3-1-6-2-10 1v15"/>',
  history: '<path d="M3 11a9 9 0 1 1 2.6 7.4M3 4v7h7M12 7v5l3 2"/>',
  settings:
    '<path d="m9 3-1 3-3 1-2 4 2 3v4l4 2 3-1 3 1 4-2v-4l2-3-2-4-3-1-1-3Z"/><circle cx="12" cy="12" r="3"/>',
  calendar: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 11h16"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pin: '<path d="m14 3 7 7-3 1-3 3-1 4-8-8 4-1 3-3 1-3ZM10 14l-6 6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 2-2.5 2-2.5 4M12 17h.01"/>',
  shield:
    '<path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6l8-4Z"/><path d="m8 12 3 3 5-6"/>',
  pen: '<path d="m16 3 5 5-12 12-6 1 1-6L16 3Zm-3 3 5 5M3 21l3-3"/>',
  file: '<path d="M14 2H5v20h14V7l-5-5v5h5M8 12h8M8 16h6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m3 16 5-4 4 3 4-5 5 5"/>',
  video: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 8 6 4-6 4Z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  languages:
    '<path d="M3 5h12M9 2v3M5 5c1 6 5 9 9 11M13 5c-1 6-5 9-10 12M13 21l4-10 4 10M14.5 17h5"/>',
  chart: '<path d="M4 3v17h17M8 15v-4M13 15V7M18 15V4"/>',
  bulb: '<path d="M9 18h6M9 21h6M8 14a7 7 0 1 1 8 0c-1 1-1 2-1 4H9c0-2 0-3-1-4Z"/>',
  briefcase:
    '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V3h8v4M3 12c5 4 13 4 18 0M10 12h4v5h-4Z"/>',
  megaphone: '<path d="m3 9 17-6v18L3 15V9Zm4 7 2 6h4l-2-5M20 9l3 2v2l-3 2"/>',
  code: '<path d="m7 6-5 6 5 6M17 6l5 6-5 6M14 3l-4 18"/>',
  list: '<path d="M9 5h12M9 12h12M9 19h12M3 5h.01M3 12h.01M3 19h.01"/>',
  star: '<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.5l-5.7 3 1.1-6.3-4.6-4.5 6.4-.9L12 3Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>',
  clip: '<path d="m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7L13 2"/>',
  send: '<path d="m3 3 19 9-19 9 3-9-3-9Zm3 9h16"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M3 16v5h18v-5"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M3 16v5h18v-5"/>',
  trash: '<path d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 8V3H3v12h5"/>',
  refresh: '<path d="M20 8A8.5 8.5 0 1 0 21 14M20 3v5h-5"/>',
  reasoning: '<path d="M9 20h6M9 16h6v-2a6 6 0 1 0-6 0Zm3-13V1m7 5 2-2M5 6 3 4"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6"/>',
  waveform: '<path d="M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4"/>',
  pause: '<path d="M9 5v14m6-14v14"/>',
  play: '<path d="m8 5 11 7-11 7Z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  crown: '<path d="M3 7l4.5 3L12 4l4.5 6L21 7l-2 12H5L3 7z"/><path d="M5 15h14"/>',
  logout: '<path d="M10 4H5v16h5M9 12h12m-4-4 4 4-4 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  folder: '<path d="M3 5h7l2 3h9v12H3V5Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M16 3.2a4 4 0 0 1 0 7.6"/><circle cx="9" cy="7" r="4"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>',
  workflow: '<rect x="9" y="2.5" width="6" height="6" rx="1.5"/><rect x="3" y="15.5" width="6" height="6" rx="1.5"/><rect x="15" y="15.5" width="6" height="6" rx="1.5"/><path d="M12 8.5V12M6 15.5V12h12v3.5"/>',
  at: '<circle cx="11" cy="12" r="3.3"/><path d="M14.3 8.7v4.5a2.3 2.3 0 0 0 4.5.6 8 8 0 1 0-3.5 5.1"/>',
  "arrow-up": '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  orbit: '<circle cx="12" cy="12" r="8"/><path d="M4.8 15.4C2 17.7 8 17 13.7 13.7 19.3 10.4 23 5.5 19 7.1"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  waves: '<path d="M3 9c3.3 0 3.3-3 6.5-3s3.3 3 6.5 3 3.3-3 5-3M3 14c3.3 0 3.3-3 6.5-3s3.3 3 6.5 3 3.3-3 5-3M3 19c3.3 0 3.3-3 6.5-3s3.3 3 6.5 3 3.3-3 5-3"/>',
  diamond: '<path d="M12 2.5c1 5 4.5 8.5 9.5 9.5-5 1-8.5 4.5-9.5 9.5-1-5-4.5-8.5-9.5-9.5 5-1 8.5-4.5 9.5-9.5Z" fill="currentColor" stroke="none"/>',
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.file}</svg>`;
const button = (action, label, name, style = "btn", extra = "") =>
  `<button type="button" class="${style}" data-action="${action}" ${extra}>${name ? icon(name) : ""}${label}</button>`;
const iconButton = (action, label, name, extra = "") =>
  button(
    action,
    "",
    name,
    "icon-button",
    `aria-label="${e(label)}" title="${e(label)}" ${extra}`,
  );
function rowActions(label, ...actions) {
  return `<details class="row-actions"><summary class="icon-button" aria-label="${e(label)}" title="${e(label)}">${icon("more")}</summary><div class="row-action-list">${actions.join("")}</div></details>`;
}
const nav = [
  ["home", "首页", "home"],
  ["new-chat", "新对话", "plus"],
  ["todo", "任务", "list"],
  ["usage", "模型用量", "chart"],
  ["creation", "AI 创作", "pen"],
  ["chat", "AI 对话", "chat"],
  ["projects", "项目", "folder"],
  ["models", "模型广场", "orbit"],
  ["automation", "自动化", "workflow"],
  ["workflows", "工作流", "workflow"],
  ["knowledge", "资料空间", "book"],
  ["connectors", "连接器", "plug"],
  ["plugins", "插件扩展", "puzzle"],
  ["computer", "电脑操作", "monitor"],
  ["data-center", "数据中心", "layers"],
  ["more", "更多", "grid"],
  ["tasks", "历史对话", "history"],
  ["settings", "设置", "settings"],
  ...automationPages,
  ...creativePages,
];
const pageSidebarPages = {
  home: ["new-chat"],
  creation: ["new-chat", "chat", "todo", "projects", ...creativePages.map(([id]) => id)],
  automation: ["automation", "workflows", "agent-collaboration", "computer", "schedules", "run-logs", "triggers", "run-audit"],
  "data-center": ["usage"],
  settings: [],
  models: [],
  connectors: [],
  plugins: [],
  more: [],
};
const sectionPages = Object.entries(pageSidebarPages).filter(([id]) => id !== "home")
  .flatMap(([id, pages]) => pages.filter(page => page !== id));
const settingsPages = ["settings", "tasks", "knowledge", "recycle-bin"];
const mainSidebarPages = nav.filter(([id]) => !settingsPages.includes(id) && !sectionPages.includes(id));
const internalPageTitles = { prompts: "提示词库", "recycle-bin": "回收站" };
const homeShortcuts = [["chat", "blue"], ["projects", "purple"], ["automation", "cyan"], ["knowledge", "green"]];
const CREATION_BRIEF_LIMIT = 4000;
const creationModes = {
  copy: {
    label: "文案", glyph: "pen", tone: "blue",
    placeholder: "写下产品、目标受众、发布平台和你想要的语气…",
    instruction: "根据下面的需求写一份可直接发布的文案。包括标题、正文和行动引导。",
    template: "产品发布文案", note: "标题、正文与行动引导",
    brief: "为一款专注计时应用写一篇小红书发布文案，面向学生和自由职业者。突出一键开始和减少打扰，语气自然。",
  },
  image: {
    label: "图像生成", glyph: "image", tone: "purple",
    placeholder: "描述画面的主体、构图、光线和风格…",
    instruction: "根据下面的需求写一条可直接用于图像生成的提示词，明确主体、构图、光线、风格和画幅。",
    template: "电影感海报", note: "主体、构图、光线与画幅",
    brief: "为一部城市夜景短片设计竖版海报。主角站在雨夜天桥上，背后是蓝紫色霓虹，画面留出标题空间。",
  },
  video: {
    label: "视频脚本", glyph: "video", tone: "cyan",
    placeholder: "写下视频主题、时长、发布平台和需要的镜头…",
    instruction: "根据下面的需求写一份视频脚本，按时间段列出镜头、画面、旁白或字幕。",
    template: "30 秒短片", note: "按时间段拆镜头与旁白",
    brief: "策划一支 30 秒的手冲咖啡短片。用特写展示磨豆、注水和咖啡滴落，配自然环境声，结尾定格在杯子上。",
  },
};
let creationMode = "copy";
let dataCenterDays = 7;
const creationDrafts = new Map();
const searchScopes = [
  ["all", "全部"],
  ["chat", "对话", ["session", "task"]],
  ["action", "操作", []],
  ["todo", "任务", ["todo"]],
  ["document", "资料", ["document"]],
  ["prompt", "提示词", ["prompt"]],
  ["model", "模型", ["model"]],
  ["agent", "智能体", ["agent"]],
];
const sidebarSearchFilters = new Set(["all", "chat", "action", "document", "model"]);
const sidebarSearchGroups = [
  ["对话", ["session", "task"]],
  ["资料空间", ["document", "material"]],
  ["任务", ["todo"]],
  ["提示词", ["prompt"]],
];
const searchCommands = [
  { id: "new-chat", title: "新对话", name: "chat", run: startNewConversation },
  { id: "new-todo", title: "新建任务", name: "plus", run: () => todoEditor() },
  { id: "new-prompt", title: "新建提示词", name: "pen", run: () => promptEditor() },
];
const searchIcons = { prompt: "layers", session: "chat", document: "file", task: "history", todo: "list", model: "orbit", agent: "users" };
const categoryStyle = {
  写作: ["purple", "pen"],
  营销: ["pink", "megaphone"],
  编程: ["blue", "code"],
  办公: ["orange", "briefcase"],
  学习: ["green", "book"],
};
const todoFilters = [["全部", "全部任务", "layers"], ["待完成", "待完成", "history"], ["已完成", "已完成", "check"]];
const todoDateFilters = [["all", "全部日期"], ["overdue", "已逾期"], ["today", "今天到期"], ["week", "未来 7 天"], ["none", "未设日期"]];
// Workspace data comes only from the authenticated server snapshot.
let state = createInitialState();
let sync;
let modelConfig = { ready: false, model: '', provider: '', message: '正在读取服务端模型配置' };
let modelConfigPending = null, modelConfigChecked = 0, chatPending = null, chatAccountCycle = 0;
let newChatModelsPaused = false;
const modelSquareGroups = [
  { id: "text", name: "常用模型", icon: "chat", tone: "blue" },
  { id: "vision", name: "图文模型", icon: "monitor", tone: "purple" },
  { id: "image", name: "图像模型", icon: "image", tone: "pink" },
  { id: "video", name: "视频模型", icon: "video", tone: "green" },
];
let modelSquareCategory = "全部", modelSquareProvider = "", modelSquareQuery = "";
let newServerVersion = "";
let promptFilter = "全部",
  promptQuery = "",
  projectQuery = "",
  projectPromptQuery = "",
  documentFilter = "全部",
  documentQuery = "",
  historyQuery = "",
  historyPinned = false,
  todoFilter = "全部",
  todoDateFilter = "all",
  todoQuery = "";
let pluginConnections = [], pluginHistory = [], pluginError = "", pluginsLoaded = false, pluginLoading = null, pluginChecked = 0, pluginViewDirty = false;
const selectedPluginIds = new Set(), pluginDetailsCache = new Map(), pluginApprovals = new Map();
const drafts = new Map(), draftTypes = new Map();
const chatDraftFiles = new Map(), chatFileLoads = new Map();
const noChatFiles = Object.freeze([]);
const chatFileAccept = ".png,.jpg,.jpeg,.webp,.txt,.md,.markdown,.csv,.tsv,.json,.log";
const draftFiles = key => chatDraftFiles.get(key) || noChatFiles;
const hasImage = files => files?.some(file => file.mime !== "text/plain");
const hasDraftContent = () => chatDraftFiles.size > 0 || chatFileLoads.size > 0 || [...drafts.values()].some(value => value.trim());
const chatMentions = new Map();
const emptyChatSetup = { mode: "single", members: [], leadKey: "" };
let newChatSetup = emptyChatSetup, chatQuery = "", chatPanel = "", mentionIndex = 0;
let roomFilter = "all", roomMembersHidden = false;
const roomTargets = new Map();
const defaultRoomOptions = Object.freeze({ web: false, deep: false });
const roomRendered = new WeakMap();
let focusNewConversation = "";
let toastTimer;
let dialogOrigin;
let searchScope = "all";
let uploadQueue = Promise.resolve();
let materialItems = [], materialRequest = null, materialChecked = 0, materialError = "";
let materialType = "all", materialOrigin = "all", materialView = "grid";
const materialKinds = {
  all: ["全部", "layers", "blue"], image: ["图片", "image", "green"], video: ["视频", "video", "purple"],
  document: ["文档", "file", "blue"], file: ["文件", "folder", "orange"],
};
const materialOrigins = { all: "全部来源", simple: "新对话", chat: "AI 对话", manual: "手动添加" };
const dialog = document.querySelector("#dialog");
const app = document.querySelector("#app");
const recycleView = new RecycleBinView({ host: app, getSync: () => sync,
  restore: restoreRecycle, heading, icon, button });
const usage = new ModelUsageView({ host: app, getSync: () => sync, getConfig: () => modelConfig, heading, icon, download });
const roomRuns = new ChatRuns({ getSync: () => sync, flush: () => flushWorkspace(chatAccountCycle),
  apply: applyRoomRun, update() {
    if (route().page === "chat") refreshChatActivity(chatSession()?.id || "");
    if (route().page === "agent-collaboration") automationView.paint();
  }, notice: toast });
const accountView = new AccountSettingsView({ app, dialog, getSync: () => sync, icon, button, openDialog, closeDialog, toast,
  onProfile(name) {
    for (const label of app.querySelectorAll("[data-chat-user-name]")) label.textContent = name || t("你");
    homeControls.paintProfile();
  },
});
const homeControls = new HomeControls({ app, dialog, icon, button, getSync: () => sync,
  getProfile: () => ({ name: accountView.displayName || t("未登录"), image: accountView.profile?.avatar || "" }),
  getNotices: homeNotices, render, openDialog, closeDialog, toast });
const planQuota = new PlanQuotaPopover({ app, dialog, icon, home: homeControls, getSync: () => sync,
  viewPlan() {
    if (mobile.matches) setMenu(false);
    go("settings", "plan");
  },
});
const newChatVoice = new NewChatVoice({ app, send: sendChat, toast, checkModel() {
  if (chatPending || hasPluginApproval()) throw new Error(t("请等待当前回复完成。"));
  if (!sync?.authenticated || !newChatModel().ready) throw new Error(t("请先登录并配置模型。"));
} });
const settingsView = new SettingsView({ app, getSync: () => sync, account: accountView, home: homeControls,
  icon, button, heading, localAdminUrl });
const workflows = new WorkflowsView({ host: app, dialog, getState: () => state, getRoute: route,
  getSync: () => sync, getConfig: () => modelConfig, flush: () => flushWorkspace(chatAccountCycle),
  icon, toast, openDialog, closeDialog, confirmDialog, go, mutate, copy, download });
const automationView = new AutomationView({ host: app, dialog, getState: () => state, getRoute: route, getSync: () => sync,
  getConfig: () => modelConfig, newWorkflow: () => workflows.editDialog(),
  flush: () => flushWorkspace(chatAccountCycle), icon, button, toast, openDialog, closeDialog, confirmDialog, download,
  getRooms: collaborationRooms, newRoom: () => roomCreateDialog("collaborate"), avatar: chatModelAvatar });
const creativeStudio = new CreativeStudio({ host: app, icon, button, draftChat, promptEditor, copy, toast,
  getConfig: () => modelConfig, getSync: () => sync, refreshConfig: () => refreshModelConfig(true),
  generateImage: payload => sync.request("/api/images/generations", { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, userId: sync.user?.id }) }) });
const officeHub = new OfficeHub({ host: app, dialog, getSync: () => sync, icon, openDialog, closeDialog, confirmDialog, toast });
const connectorsView = new ConnectorsView({ host: app, dialog, getSync: () => sync, icon, button,
  toast, openDialog, closeDialog, confirmDialog, copy, rerender: () => render() });
const studioViews = Object.fromEntries([
  ...automationPages.map(([id]) => [id, () => automationView.render(id)]),
  ...creativePages.map(([id]) => [id, () => id === "office" ? officeHub.render() : creativeStudio.render(id)]),
]);
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const mobile = matchMedia("(max-width: 760px)");
const hoverAvailable = matchMedia("(hover: hover)");
const SIDEBAR_VIEW_KEY = "zhizuotai.sidebar.collapsed.v1";
const sidebarSizes = {
  primary: { key: "zhizuotai.sidebar.width.v1", min: 180, max: 400, preferred: null },
  threads: { key: "zhizuotai.new-chat.sidebar.width.v1", min: 176, max: 420, preferred: 232 },
  ...Object.fromEntries(Object.keys(pageSidebarPages).map(page => [
    page, { key: `zhizuotai.${page}.sidebar.width.v1`, min: 136, max: 360,
      preferred: { settings: 204, automation: 188 }[page] ?? 180 },
  ])),
};
const pageSidebarLabels = {
  home: { label: "首页侧栏", resize: "调整首页侧栏宽度", close: "关闭首页侧栏" },
  creation: { label: "AI 创作侧栏", resize: "调整 AI 创作侧栏宽度", close: "关闭 AI 创作侧栏", group: "创作" },
  automation: { label: "自动化侧栏", resize: "调整自动化侧栏宽度", close: "关闭自动化侧栏", group: "自动化" },
  "data-center": { label: "数据中心侧栏", resize: "调整数据中心侧栏宽度", close: "关闭数据中心侧栏", group: "数据" },
  settings: { label: "设置侧栏", resize: "调整设置侧栏宽度", close: "关闭设置侧栏", group: "设置" },
  models: { label: "模型广场侧栏", resize: "调整模型广场侧栏宽度", close: "关闭模型广场侧栏", group: "模型" },
  connectors: { label: "连接器侧栏", resize: "调整连接器侧栏宽度", close: "关闭连接器侧栏", group: "连接" },
  plugins: { label: "插件扩展侧栏", resize: "调整插件扩展侧栏宽度", close: "关闭插件扩展侧栏", group: "插件" },
  more: { label: "更多侧栏", resize: "调整更多侧栏宽度", close: "关闭更多侧栏", group: "更多" },
};
let sidebarCollapsed = false;
let threadsSidebar = null, threadsSidebarTimer;
let sidebarDrag = null;
let previousRoutePage = route().page;
let pageSidebarPinned = previousRoutePage === "settings" && !mobile.matches ? "settings" : "";
let pageSidebarPreview = "", pageSidebarTimer;
const openPageSidebarSelector = "[data-page-sidebar]:not([hidden])";
const pageSidebarTriggerSelector = "#sidebar [data-page-sidebar-trigger]";
const threadsTriggerSelector = "[data-new-chat-list-trigger]";
const threadSections = new Set(["projects"]);
try {
  sidebarCollapsed = localStorage.getItem(SIDEBAR_VIEW_KEY) === "true";
  for (const size of Object.values(sidebarSizes)) {
    const width = Number(localStorage.getItem(size.key));
    if (Number.isInteger(width) && width >= size.min && width <= size.max) size.preferred = width;
  }
} catch { /* Layout remains usable when storage is unavailable. */ }

function route() {
  const [page, fragment] = location.hash.slice(1).split("/");
  const id = /^[\w-]{1,100}$/.test(fragment || "") ? fragment : "";
  if (page === "office") return { page, id: "" };
  if (page === "prompts" && (id === "projects" || id.startsWith("project-"))) {
    return { page: "projects", id: id === "projects" ? "" : id };
  }
  return {
    page: Object.hasOwn(internalPageTitles, page) || nav.some((n) => n[0] === page) ? page : "home",
    id,
  };
}
function go(page, id = "") {
  const hash = `#${page}${id ? `/${id}` : ""}`;
  if (location.hash === hash) render();
  else location.hash = hash;
}
function conversationPage(session) {
  return session?.simple === true ? "new-chat" : "chat";
}
function conversationHref(session) {
  return `#${conversationPage(session)}/${e(session.id)}`;
}
function chatDraftKey(session, simple = false) {
  return session?.id || (simple ? "new" : "ai-new");
}
function mutate(fn) {
  const next = structuredClone(state);
  const result = fn(next);
  persist(next);
  return result;
}
function persist(next) {
  if (!validateState(next)) throw new Error("工作空间数据格式无效，未修改已有记录。");
  next = activeWorkspace(next);
  if (sync?.mode !== "server" || !sync.authenticated)
    throw new Error(sync?.mode === "connecting" ? "正在连接服务器，请稍候。" : "请先登录账号，修改才会保存到工作空间。");
  sync.enqueue(next);
  state = next;
}
async function changeRecycleWorkspace(path, input) {
  const cycle = chatAccountCycle;
  if (!await flushWorkspace(cycle)) return false;
  if (chatPending || roomRuns.busy()) throw new Error("请先完成当前回复。");
  return sync.changeWorkspace(path, input);
}
async function moveToRecycle(target) {
  if (chatPending || roomRuns.busy()) throw new Error("请先完成当前回复。");
  return changeRecycleWorkspace("/api/recycle-bin", { target });
}
async function restoreRecycle(item) {
  const cycle = chatAccountCycle;
  if (!await changeRecycleWorkspace("/api/recycle-bin/" + encodeURIComponent(item.id) + "/restore", {})) return;
  if (item.id.startsWith("material_")) {
    await materialRequest;
    if (cycle !== chatAccountCycle) return;
    materialChecked = 0;
    if (route().page === "knowledge") void refreshMaterials(true);
  }
  toast("已恢复到原位置");
}
function catalogModel(key) {
  return (modelConfig.catalog || []).find(item => item.key === key);
}
function modelAvailabilityLabel(model) {
  return { available: "已配置", image: "图像生成可用", disabled: "已停用", "needs-setup": "待配置",
    "catalog-only": model?.video ? "视频模型待接入" : "仅在目录中" }[model?.availability] || "未配置";
}
function activeModel(key = state.settings.modelKey) {
  if (!key) return modelConfig;
  const model = (modelConfig.models || []).find(item => item.key === key);
  if (model) return { ...model, model: model.id, ready: true, message: '已选择服务端提供的模型。' };
  const catalog = catalogModel(key);
  return { ready: false, provider: catalog?.provider || '', model: catalog?.id || '', name: catalog?.name || '',
    availability: catalog?.availability || "missing",
    message: catalog ? `所选模型${modelAvailabilityLabel(catalog)}，请重新选择模型。` : '所选模型已移除，请重新选择模型。' };
}
function pluginChatProblem() {
  if (!sync?.authenticated) return "登录后可以在对话中使用插件。";
  if (!modelConfigChecked) return "正在读取模型配置，确认支持工具调用后再使用插件。";
  if (modelConfig.toolCalling !== true)
    return "当前模型服务端尚未提供对话工具调用能力，请先更新服务端；插件页仍可独立执行工具。";
  const model = newChatModel();
  if (!model.ready) return model.message || "请先配置模型，再在对话中使用插件。";
  if (model.toolCalling === false)
    return `当前所选模型「${model.name || model.model}」不支持插件工具调用，请切换模型；插件页仍可独立执行工具。`;
  return "";
}
function newChatModel(key = state.settings.modelKey || "") {
  if (key) return activeModel(key);
  if (modelConfig.ready && modelConfig.defaultModelKey) {
    const model = activeModel(modelConfig.defaultModelKey);
    if (model.ready) return model;
  }
  return { ...modelConfig, id: modelConfig.model };
}
function newChatRequest(key, preference, withPlugins) {
  const model = newChatModel(key);
  const effort = selectedReasoning(model, preference, withPlugins);
  return { model, modelKey: key || (effort !== "auto" ? model.key || "" : ""),
    reasoningEffort: effort === "auto" ? undefined : effort };
}
function connectedNewChatModels() {
  return (modelConfig.models || modelSquareModels()).filter(model => !model.video && !model.image && (!model.availability || model.availability === "available"));
}
function syncNewChatReasoning() {
  const control = app.querySelector(".new-chat-reasoning");
  if (control) paintReasoning(control, newChatModel(), state.settings.reasoningEffort, selectedPluginIds.size > 0, icon);
}
function syncNewChatTools() {
  syncNewChatReasoning();
  const rail = app.querySelector("[data-new-chat-model-rail]");
  const model = newChatModel();
  if (rail) paintModelRail(rail, connectedNewChatModels(), model.key || "", sync?.authenticated && !modelConfigChecked, icon);
  const label = app.querySelector("[data-new-chat-model-name]");
  if (label) label.textContent = model.ready ? model.name || model.model : t("选择模型");
}
function saveReasoningEffort(value) {
  if (!reasoningLevels(newChatModel(), selectedPluginIds.size > 0).includes(value)) return;
  if ((state.settings.reasoningEffort || "auto") !== value) mutate(next => {
    if (value === "auto") delete next.settings.reasoningEffort;
    else next.settings.reasoningEffort = value;
  });
  paintEffortValue(app.querySelector(".new-chat-reasoning"), value);
}
function aiModelOptions(key = state.settings.modelKey || "") {
  const models = modelConfig.models || [];
  const groups = new Map();
  for (const model of models) { if (!groups.has(model.providerId)) groups.set(model.providerId, { provider: model.provider, models: [] }); groups.get(model.providerId).models.push(model); }
  const hasDefault = Boolean(modelConfig.ready && modelConfig.defaultModelKey);
  return `<option value="" ${!key ? 'selected' : ''} ${hasDefault ? '' : 'disabled'}>${hasDefault ? `${t("默认")} · ${e(modelConfig.model)}` : t("未配置默认模型")}</option>` +
    (key && !models.some(model => model.key === key) ? `<option value="${e(key)}" selected disabled>${e(modelAvailabilityLabel(catalogModel(key)))}</option>` : '') +
    [...groups.values()].map(group => `<optgroup label="${e(group.provider)}">${group.models.map(model => `<option value="${e(model.key)}" ${key === model.key ? 'selected' : ''}>${e(model.name)}${model.name !== model.id ? ` · ${e(model.id)}` : ''}</option>`).join('')}</optgroup>`).join('');
}
function modelPrivacy() {
  if (route().page === "new-chat") {
    const model = activeModel();
    if (model.ready) return `消息和附件会发送给 ${model.provider}。`;
  } else {
    const setup = chatSetup();
    const model = activeModel(roomModelKey(setup));
    if (setup.mode === "single" && model.ready) return `消息和选入的资料会发送给 ${model.provider}。`;
  }
  return '消息和选入的资料会发送给所选模型服务。';
}
function refreshModelConfig(force = false) {
  if (!sync?.authenticated) return;
  if (modelConfigPending) return modelConfigPending;
  if (!force && Date.now() - modelConfigChecked < 5000) return;
  const accountCycle = chatAccountCycle;
  let updateCatalog = !modelConfigChecked;
  modelConfigPending = (async () => {
    try {
      const value = await sync.request('/api/model-config').catch(() => ({ ready: false, model: '', provider: '', message: '无法读取模型配置，请稍后重试。', catalogStatus: 'unavailable' }));
      if (accountCycle !== chatAccountCycle || !sync.authenticated) return;
      const changed = JSON.stringify(value) !== JSON.stringify(modelConfig);
      modelConfig = value;
      updateCatalog ||= changed;
      if (changed) {
        const roster = document.querySelector('#chat-members-body');
        if (roster) {
          const focusedClose = roster.querySelector(".chat-members-close") === document.activeElement;
          roster.innerHTML = chatMemberRows(chatSession());
          if (focusedClose) roster.querySelector(".chat-members-close")?.focus();
        }
        syncChatAvatars();
        workflows.configChanged();
        usage.update();
        if (route().page === "agent-collaboration") automationView.paint();
        if (route().page === "plugins" && !dialog.open && !chatPending) render();
      }
      syncComposerState();
    } finally {
      if (accountCycle === chatAccountCycle) {
        modelConfigChecked = Date.now();
        modelConfigPending = null;
        if (updateCatalog) { syncModelSquare(true); syncNewChatTools(); }
      }
    }
  })();
  return modelConfigPending;
}
function hasPluginApproval(sessionId = route().id) {
  return Boolean(sessionId && state.tasks.some(task => task.sessionId === sessionId && pluginApprovals.has(task.id)));
}
function chatRequestNotice(session) {
  if (!session) return "";
  const task = latestChatTask(session);
  if (task?.roomOptions && !task.pluginIds?.length && route().page === "chat") {
    const run = roomRuns.get(task.id);
    if (run?.status === "running") return '<div class="model-request-status" role="status"><span class="model-spinner"></span>本轮正在运行</div>';
    if (run || task.status !== "pending") return "";
    if (roomRuns.pending.get(task.id) === "start") return '<div class="model-request-status" role="status">正在提交本轮任务…</div>';
    return `<div class="model-request-status">${button("chat-run-resume", "恢复回复", "refresh", "btn", `data-id="${e(task.id)}"`)}</div>`;
  }
  if (task?.chatPlan) return chatPlanFeedback(task);
  if (chatPending?.sessionId === session.id && !chatPending.steps) return `<div class="model-request-status" role="status"><span class="model-spinner"></span>${chatPending.pluginPhase === "executing" ? "正在执行已确认的插件操作并整理结果…" : chatPending.pluginPhase ? "正在处理插件协作，请稍候…" : "模型正在回复，请稍候…"}</div>`;
  if (!task || !["pending", "failed"].includes(task.status) || !task.requestId) return "";
  if (pluginApprovals.has(task.id)) return pluginApprovalView(task.id, pluginApprovals.get(task.id));
  return `<div class="model-request-status failed" role="status"><span>${e(task.error || "上次请求结果尚未确认，可尝试恢复回复。")}</span>${task.pluginUncertain ?
    '<a class="btn" href="#plugins">查看插件调用</a>' :
    button(task.status === "pending" ? "resume-chat" : "retry-chat", task.status === "pending" ? "恢复回复" : "重新请求", "", "btn", `data-id="${task.id}"`)}</div>`;
}
async function sendChat(content, draftKey, voiceTurn) {
  const from = route();
  const simple = from.page === "new-chat";
  if (chatPending || !simple && roomRuns.busy()) throw new Error("请等待当前回复完成。");
  if (!simple && from.page !== "chat") return;
  const session = chatSession();
  if (draftKey !== chatDraftKey(session, simple)) return;
  if (hasPluginApproval(session?.id)) throw new Error('请先确认或取消当前插件操作。');
  if (!simple && session?.archived) throw new Error("恢复会话后可以继续对话。");
  const setup = simple ? emptyChatSetup : chatSetup(session);
  const files = voiceTurn ? noChatFiles : draftFiles(draftKey);
  if (!voiceTurn && chatFileLoads.has(draftKey)) throw new Error("请等附件读取完成。");
  const key = simple ? state.settings.modelKey || "" : roomModelKey(setup);
  const targets = !simple && setup.mode !== "single" ? respondingMembers(draftKey) : [];
  const type = voiceTurn ? "AI 对话" : draftTypes.get(draftKey) || "AI 对话";
  const pluginIds = simple && !voiceTurn ? [...selectedPluginIds] : [];
  const withPlugins = simple && selectedPluginIds.size > 0;
  const preference = state.settings.reasoningEffort;
  const accountCycle = chatAccountCycle;
  await refreshModelConfig(true);
  if (accountCycle !== chatAccountCycle) return;
  if (pluginIds.length) {
    await refreshPlugins(true);
    if (accountCycle !== chatAccountCycle) return;
    const pluginProblem = pluginChatProblem();
    if (pluginProblem) throw new Error(pluginProblem);
    if (pluginIds.some(id => !pluginConnections.some(connection => connection.id === id && pluginReady(connection))))
      throw new Error("所选插件已不可用，请重新选择。");
  }
  if (accountCycle !== chatAccountCycle || route().page !== from.page || route().id !== from.id) return;
  if (voiceTurn && newChatVoice.turn !== voiceTurn) return;
  if (chatPending || !simple && roomRuns.busy()) throw new Error("请等待当前回复完成。");
  const { model, modelKey, reasoningEffort } = simple ? newChatRequest(key, preference, withPlugins) : { model: activeModel(key), modelKey: key };
  const problem = chatComposerProblem(setup, targets, model, files);
  if (!sync?.authenticated || problem) throw new Error(problem?.text || '请先登录并配置模型。');
  if (!voiceTurn && (files !== draftFiles(draftKey) || chatFileLoads.has(draftKey)))
    throw new Error("附件已变更，请确认后再发送。");
  if (files.length) {
    const savedSize = state.sessions.reduce((sum, item) =>
      item.messages.reduce((size, message) => size + chatFileSize(message.attachments), sum), 0);
    if (savedSize + chatFileSize(files) > MAX_CHAT_ATTACHMENT_DATA) throw new Error("附件存储已满，请导出并清理部分历史会话。");
  }
  const text = content.trim() || (files.length ? "请帮我查看这些附件。" : "");
  const result = mutate(next => {
    const plan = setup.mode !== "single";
    const started = plan ? beginChatPlan(next, session?.id, text, type, setup, modelConfig.models, targets) :
      beginChat(next, session?.id, text, type, modelKey, pluginIds);
    const saved = next.sessions.find(item => item.id === started.sessionId);
    if (simple && !session) saved.simple = true;
    const task = next.tasks.find(item => item.id === started.taskId);
    if (reasoningEffort) task.reasoningEffort = reasoningEffort;
    if (!simple) {
      saved.chatSetup = setup;
      saved.chatSeen = saved.updatedAt;
      task.roomOptions = { ...defaultRoomOptions };
      const member = plan ? null : chatMembers(session, setup)[0];
      if (member?.modelKey) task.agent = { ...chatProfile(member), modelKey: member.modelKey,
        name: member.name || model.name || model.model, provider: member.provider || model.provider || "",
        role: "" };
    }
    if (files.length) {
      saved.messages.at(-1).attachments = files;
      if (!session && !content.trim()) saved.title = files[0].name.slice(0, 32);
    }
    if (!plan && model.imageInput) task.imageInput = true;
    return started;
  });
  if (voiceTurn) voiceTurn.draftKey = result.sessionId;
  else {
    if (files.length) chatDraftFiles.delete(draftKey);
    drafts.delete(draftKey);
    const input = document.querySelector('#message-input');
    if (input?.form.dataset.draft === draftKey && input.value === content) {
      input.value = "";
      draftTypes.delete(draftKey);
    }
  }
  if (!simple) {
    chatMentions.delete(draftKey);
    roomTargets.delete(draftKey);
    if (!session) newChatSetup = emptyChatSetup;
  }
  chatPanel = "";
  go(from.page, result.sessionId);
  if (simple) return performChat(result.taskId);
  await roomRuns.start(result.taskId);
}
async function flushWorkspace(accountCycle) {
  const until = Date.now() + 15000;
  while (sync.pending || sync.busy) {
    if (accountCycle !== chatAccountCycle || !sync.authenticated) return false;
    if (sync.conflict) throw new Error('请先处理工作空间同步冲突，再重新请求。');
    if (Date.now() > until) throw new Error('工作空间尚未保存，请恢复连接后重试。');
    if (!sync.busy) await sync.flush();
    if (sync.pending || sync.busy) await new Promise(resolve => setTimeout(resolve, 150));
  }
  return accountCycle === chatAccountCycle && sync.authenticated;
}
function requestChat(input) {
  return sync.request('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, userId: sync.user?.id }), signal: AbortSignal.timeout(140000) });
}
async function performChat(taskId) {
  if (chatPending) throw new Error('已有对话正在回复。');
  const task = state.tasks.find(item => item.id === taskId);
  if (!task) throw new Error('对话任务不存在。');
  const accountCycle = chatAccountCycle;
  chatPending = { taskId, sessionId: task.sessionId, pluginPhase: task.pluginIds?.length ? 'planning' : '' };
  render();
  try {
    const session = state.sessions.find(item => item.id === task.sessionId);
    const messages = task.roomOptions ? roomHistory(session, task.userMessageId, task.agent, { images: task.imageInput === true }) :
      chatMessages(session, task.userMessageId, task.imageInput === true);
    const input = { requestId: task.requestId, assistant: task.assistant || state.settings.model, messages,
      ...(task.modelKey ? { modelKey: task.modelKey } : {}), ...(task.pluginIds?.length ? { pluginIds: task.pluginIds } : {}),
      ...(task.reasoningEffort ? { reasoningEffort: task.reasoningEffort } : {}),
      ...(task.roomOptions?.deep ? { deep: true } : {}), ...(task.roomOptions?.web ? { web: true } : {}) };
    if (!await flushWorkspace(accountCycle)) return;
    let result = await requestChat(input);
    if (accountCycle !== chatAccountCycle || !sync.authenticated) return;
    if (task.pluginIds?.length) {
      result = await waitPluginRun(result, accountCycle);
      if (!result || accountCycle !== chatAccountCycle) return;
      acceptPluginReply(taskId, result);
    } else {
      mutate(next => finishChat(next, taskId, result));
      if (result.finishReason === 'length') toast('回复达到长度上限，可以发送“请继续”。');
      return result.content;
    }
  } catch (error) {
    if (accountCycle !== chatAccountCycle || !sync.authenticated) return;
    const message = error.name === 'TimeoutError' ? '等待回复超时，请检查服务端后重新请求。' : error.message;
    mutate(next => { const item = next.tasks.find(item => item.id === taskId); if (item) { item.status = item.pluginIds?.length && ![400, 403, 404, 409, 413, 422].includes(error.status) ? 'pending' : 'failed'; item.error = message.slice(0, 500); } });
    toast(message, true);
  } finally { if (accountCycle === chatAccountCycle) { chatPending = null; render(); } }
}
function applyRoomRun(run) {
  const task = state.tasks.find(item => item.id === run.id);
  if (!task || task.status !== "pending" || !sync?.authenticated || sync.conflict || run.userId !== sync.user?.id) return;
  if (!state.sessions.some(session => session.id === task.sessionId && session.messages.some(message => message.id === task.userMessageId))) return;
  try {
    mutate(next => {
      const record = next.tasks.find(item => item.id === run.id);
      const session = next.sessions.find(item => item.id === run.sessionId);
      for (const step of run.steps) {
        if (step.status === "success") {
          if (record.chatPlan) finishChatPlanStep(next, run.id, step.index, step.result);
          else finishChat(next, run.id, step.result);
        } else if (record.chatPlan?.steps[step.index]?.status === "pending") {
          failChatPlanStep(next, run.id, step.index, step.error || "本轮回复未完成。", false);
        } else if (!record.chatPlan) {
          record.status = "failed"; record.error = (step.error || run.error || "本轮回复未完成。").slice(0, 500);
        }
      }
      if (route().id === session.id && !document.hidden) session.chatSeen = session.updatedAt;
    });
    if (route().page === "chat") {
      const rows = document.querySelector("#chat-session-list");
      if (rows) rows.innerHTML = chatConversationRows(chatSession());
      refreshChatActivity(run.sessionId, true);
    } else if (route().page === "knowledge") refreshMaterials(true);
  } catch (error) { toast(error.message, true); }
}
async function performChatPlan(taskId) {
  if (chatPending) throw new Error("请等待当前回复完成。");
  const read = () => state.tasks.find(task => task.id === taskId);
  const task = read();
  if (!task?.chatPlan) throw new Error("未找到本轮协作进度。");
  const cycle = chatAccountCycle;
  const activity = { taskId, sessionId: task.sessionId, steps: new Set() };
  const isCurrent = () => cycle === chatAccountCycle && sync.authenticated && read()?.chatPlan;
  chatPending = activity;
  render();
  const run = async index => {
    if (!isCurrent()) return;
    const current = read();
    const step = current.chatPlan.steps[index];
    const session = state.sessions.find(item => item.id === current.sessionId);
    const stillPending = () => {
      const latest = isCurrent() && read().chatPlan.steps[index];
      return latest?.status === "pending" && latest.requestId === step.requestId;
    };
    activity.steps.add(index);
    refreshChatActivity(current.sessionId);
    let submitted = false;
    try {
      const messages = chatPlanMessages(session, current, index);
      submitted = true;
      const result = await requestChat({ requestId: step.requestId, assistant: current.assistant, messages, modelKey: step.modelKey });
      if (stillPending()) mutate(next => finishChatPlanStep(next, taskId, index, result));
    } catch (error) {
      if (!stillPending()) return;
      const uncertain = submitted && (error.name === "TimeoutError" || error.name === "TypeError" || error.message.startsWith("连接暂时不可用"));
      const message = uncertain ? "回复连接中断，可恢复本次请求。" : error.message;
      mutate(next => failChatPlanStep(next, taskId, index, message, uncertain));
    } finally {
      activity.steps.delete(index);
      if (cycle === chatAccountCycle) refreshChatActivity(current.sessionId);
    }
  };
  try {
    if (!await flushWorkspace(cycle)) return;
    const nextSteps = pendingChatSteps(read());
    let offset = 0;
    const worker = async () => {
      while (offset < nextSteps.length && isCurrent() && !sync.conflict) await run(nextSteps[offset++]);
    };
    await Promise.all([worker(), worker()]);
    const summary = isCurrent() && pendingChatSteps(read()).find(index => read().chatPlan.steps[index].role === "summary");
    if (Number.isInteger(summary) && !nextSteps.includes(summary) && await flushWorkspace(cycle)) await run(summary);
  } catch (error) {
    if (cycle === chatAccountCycle) toast(error.message, true);
  } finally {
    if (cycle === chatAccountCycle) { chatPending = null; refreshChatActivity(task.sessionId); }
  }
}
window.addEventListener('beforeunload', event => {
  if (chatPending || chatDraftFiles.size || chatFileLoads.size || workflows.hasDrafts) { event.preventDefault(); event.returnValue = ''; }
});
setInterval(() => {
  if (document.hidden) return;
  refreshModelConfig();
  if (route().page === "knowledge") refreshMaterials();
}, 8000);
function toast(message, error = false) {
  clearTimeout(toastTimer);
  const target = document.querySelector("#toast");
  target.textContent = t(message);
  target.classList.toggle("error", error);
  target.hidden = false;
  toastTimer = setTimeout(
    () => {
      target.hidden = true;
    },
    error ? 9000 : 3500,
  );
}
function applyTheme() {
  document.body.dataset.theme =
    state.settings.theme === "system"
      ? systemTheme.matches
        ? "dark"
        : "light"
      : state.settings.theme;
  syncProductFavicon(document.body.dataset.theme);
}
const dateOptions = { month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai" };
const shortDate = new Intl.DateTimeFormat("zh-CN", dateOptions);
const dateWithTime = new Intl.DateTimeFormat("zh-CN", { ...dateOptions, hour: "2-digit", minute: "2-digit" });
function dateText(value, full = false) {
  return (full ? dateWithTime : shortDate).format(new Date(value));
}
const category = (value) => {
  const [tone, name] = categoryStyle[value] || ["purple", "file"];
  return `<span class="category tone-${tone}">${icon(name)}${e(value)}</span>`;
};
const empty = (name, title, description, action = "") =>
  `<div class="empty">${icon(name)}<h3>${title}</h3>${description ? `<p>${description}</p>` : ""}${action}</div>`;
const notice = (text) =>
  `<div class="notice">${icon("info")}<span>${text}</span></div>`;
function heading(title, action = "") {
  return `<div class="page-intro"><h1 tabindex="-1" id="page-title">${t(title)}</h1>${action}</div>`;
}
function section(title, action = "") {
  return `<div class="section-heading"><h2>${title}</h2>${action}</div>`;
}
function composerPluginButton() {
  const plugins = selectedPluginIds.size ? `${t("插件")} ${selectedPluginIds.size}` : t("插件");
  const problem = pluginChatProblem();
  const disabled = !sync?.authenticated || Boolean(problem && !selectedPluginIds.size);
  return button("plugin-picker", `<span data-plugin-choice-label>${plugins}</span>`, "puzzle",
    "composer-plugin" + (selectedPluginIds.size ? " active" : ""),
    `${disabled ? "disabled" : ""} title="${e(problem || t("插件"))}" aria-label="${e(problem || t("插件"))}"`);
}
function chatComposerProblem(setup, targets, model = activeModel(), files = noChatFiles) {
  if (setup.mode === "single") {
    if (!model.ready) return { text: model.message, action: "settings" };
    if (hasImage(files) && model.imageInput !== true) return { text: "发送图片需要支持识图的模型。",
      action: modelConfig.models?.some(item => item.imageInput) ? "model" : "settings" };
    return null;
  }
  const models = modelConfig.models || [];
  if (!models.length) return { text: "请先连接模型", action: "settings" };
  const selected = targets.length ? setup.members.filter(member => targets.includes(member.modelKey)) : setup.members;
  const unavailable = selected.filter(member => !models.some(item => item.key === member.modelKey));
  if (unavailable.length) {
    const details = unavailable.map(member => {
      const catalog = catalogModel(member.modelKey);
      return `${catalog?.name || member.alias || member.name || "模型"}（${modelAvailabilityLabel(catalog)}）`;
    }).join("、");
    return { text: `部分成员不可用：${details}`, action: "team" };
  }
  if (selected.length < (targets.length ? 1 : 2) || targets.length && selected.length !== targets.length)
    return { text: "请选择至少两个模型，或指定回复成员", action: "team" };
  if (hasImage(files) && selected.some(member => !models.find(model => model.key === member.modelKey)?.imageInput))
    return { text: "请为图片选择支持识图的成员", action: "team" };
  return null;
}
function syncComposerState() {
  const form = document.querySelector("#message-form");
  if (!form) return;
  const simple = form.classList.contains("new-chat-input");
  const session = chatSession();
  const key = form.dataset.draft, files = draftFiles(key);
  const loadingFiles = chatFileLoads.has(key);
  const pluginProblem = simple && selectedPluginIds.size ? pluginChatProblem() : "";
  const problem = pluginProblem ? { text: pluginProblem, action: "model" } :
    chatComposerProblem(simple ? emptyChatSetup : chatSetup(session), simple ? [] : respondingMembers(key),
      simple ? activeModel() : activeModel(roomModelKey()), files);
  const pluginButton = form.querySelector('[data-action="plugin-picker"]');
  if (pluginButton) {
    const gate = pluginChatProblem();
    pluginButton.disabled = !sync?.authenticated || Boolean(gate && !selectedPluginIds.size);
    pluginButton.title = gate || t("插件");
    pluginButton.setAttribute("aria-label", gate || t("插件"));
  }
  const attach = form.querySelector('[data-action="chat-upload"]');
  if (attach) attach.disabled = loadingFiles || files.length >= MAX_CHAT_ATTACHMENTS;
  const status = form.querySelector("[data-model-problem]");
  status.hidden = !problem;
  status.querySelector("[data-model-summary]").textContent = t(problem?.text || "");
  const team = status.querySelector("[data-chat-team-problem]");
  if (team) team.hidden = problem?.action !== "team";
  const modelPicker = status.querySelector("[data-chat-model-problem]");
  if (modelPicker) modelPicker.hidden = problem?.action !== "model";
  status.querySelector('[data-action="connection-help"]').hidden = problem?.action !== "settings";
  const sending = Boolean(chatPending || !simple && roomRuns.busy());
  const send = form.querySelector("button[type=submit]");
  send.disabled = sending || Boolean(problem) || hasPluginApproval(session?.id) ||
    loadingFiles || (!files.length && !form.elements.message.value.trim());
  const stop = form.querySelector('[data-action="chat-stop"]');
  if (stop) stop.hidden = !chatRunning(roomRun(session));
  const mentionToggle = form.querySelector('[data-action="chat-open-mention"]');
  if (mentionToggle) mentionToggle.disabled = !chatMembers(session).some(member => member.ready);
  send.setAttribute("aria-label", t(sending ? "等待回复" : "发送"));
  send.title = t(sending ? "等待回复" : "发送（Enter）");
  if (sending !== Boolean(send.querySelector(".chat-send-spinner"))) {
    send.innerHTML = sending ? '<span class="chat-send-spinner"></span>' : icon("arrow-up");
  }
}
function chatFilePills(files, editable = false) {
  return files.map((file, index) => `<div class="chat-file">
    ${file.mime === "text/plain" ? icon("file") : `<img src="data:${e(file.mime)};base64,${e(file.data)}" alt="">`}
    <span title="${e(file.name)}">${e(file.name)}</span>
    ${editable ? iconButton("chat-remove-file", "移除 " + file.name, "close", `data-index="${index}"`) : ""}
  </div>`).join("");
}
function chatFileDraftMarkup(key) {
  return chatFilePills(draftFiles(key), true) + (chatFileLoads.has(key) ? '<span class="chat-file-progress" role="status">正在读取附件…</span>' : "");
}
function updateChatFiles(key) {
  const list = document.querySelector("#chat-draft-files");
  if (list?.closest("form").dataset.draft !== key) return;
  list.innerHTML = chatFileDraftMarkup(key);
  list.hidden = !list.innerHTML;
  syncComposerState();
}
async function readChatImage(file, name) {
  if (file.size > 12 * 1024 * 1024) throw new Error("原图超过 12 MB。");
  const image = await createImageBitmap(file).catch(() => { throw new Error("无法读取这张图片。"); });
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前浏览器无法处理图片。");
    for (const length of [1600, 1100, 740, 420]) {
      const scale = Math.min(1, length / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.81));
      if (!blob || blob.size > Math.floor(MAX_CHAT_IMAGE_DATA * 3 / 4)) continue;
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("无法读取这张图片。"));
        reader.readAsDataURL(blob);
      });
      return { name, mime: blob.type, data: url.slice(url.indexOf(",") + 1) };
    }
    throw new Error("图片压缩后仍过大，请缩小后重试。");
  } finally { image.close(); }
}
async function readChatFile(file) {
  const name = file.name.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 160);
  if (/\.(?:png|jpe?g|webp)$/i.test(name)) return readChatImage(file, name);
  if (!/\.(?:txt|md|markdown|csv|tsv|json|log)$/i.test(name)) throw new Error("请选择 JPG、PNG、WebP 图片或 UTF-8 文本文件。");
  if (file.size > MAX_CHAT_FILE_TEXT * 4) throw new Error("文本文件最多 20,000 字。");
  let data;
  try { data = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
  catch { throw new Error("请将文件保存为 UTF-8 文本后重试。"); }
  const result = { name, mime: "text/plain", data };
  if (!validateChatAttachments([result])) throw new Error("文件为空、含无效字符或超过 20,000 字。");
  return result;
}
async function addChatFiles(key, files) {
  if (chatFileLoads.has(key)) return;
  const cycle = chatAccountCycle, operation = {};
  const available = MAX_CHAT_ATTACHMENTS - draftFiles(key).length;
  const issues = files.length > available ? ["每条消息最多添加 4 个附件。"] : [];
  chatFileLoads.set(key, operation);
  updateChatFiles(key);
  const active = () => cycle === chatAccountCycle && chatFileLoads.get(key) === operation;
  try {
    for (const file of files.slice(0, available)) {
      if (!active()) return;
      try {
        const attachment = await readChatFile(file);
        if (!active()) return;
        const current = [...draftFiles(key), attachment];
        if (!validateChatAttachments(current)) throw new Error("附件合计超过文本长度或大小限制。");
        chatDraftFiles.set(key, current);
        updateChatFiles(key);
      } catch (error) {
        issues.push(`${file.name.slice(0, 160)} · ${error.message}`);
      }
    }
  } finally {
    if (active()) {
      chatFileLoads.delete(key);
      updateChatFiles(key);
      if (issues.length) toast(issues[0], true);
    }
  }
}
function MessageComposer(session, simple) {
  const setup = simple ? emptyChatSetup : chatSetup(session);
  const key = chatDraftKey(session, simple);
  const draft = drafts.get(key) || "", files = draftFiles(key);
  const single = setup.mode === "single";
  const targets = single ? [] : respondingMembers(key);
  const readyMembers = single ? [] : chatMembers(session, setup).filter(item => item.ready);
  const selected = readyMembers.filter(member => targets.includes(member.modelKey));
  const model = simple ? activeModel() : activeModel(roomModelKey());
  const pluginProblem = simple && selectedPluginIds.size ? pluginChatProblem() : "";
  const problem = pluginProblem ? { text: pluginProblem, action: "model" } :
    chatComposerProblem(setup, targets, model, files);
  const placeholder = t(simple && !session ? "输入你的问题，或描述你想完成的事…" :
    setup.mode === "collaborate" && !targets.length ? "描述要协作完成的任务…" :
      setup.mode === "group" ? "发给群聊成员…" : "输入消息…");
  const loadingFiles = chatFileLoads.has(key);
  const sending = chatPending || !simple && roomRuns.busy();
  const disabled = sending || problem || hasPluginApproval(session?.id) || loadingFiles || (!files.length && !draft.trim());
  return `<form class="composer chat-input${simple ? " new-chat-input" : " room-composer"}" id="message-form" data-draft="${e(key)}">
    <label class="visually-hidden" for="message-input">${t("输入消息")}</label>
    ${selected.length ? button("chat-clear-mention", `<span>${e(selected.map(member => "@" + member.name).join(" · "))}</span>${icon("close")}`,
      "", "chat-mention-chip", 'aria-label="取消指定成员"') : ""}
    <div class="chat-files" id="chat-draft-files" role="group" aria-label="${t("待发送附件")}" ${files.length || loadingFiles ? "" : "hidden"}>${chatFileDraftMarkup(key)}</div>
    <input type="file" id="chat-upload-input" accept="${chatFileAccept}" multiple hidden>
    <textarea id="message-input" name="message" ${single ? "" : 'aria-controls="chat-mention-menu"'} maxlength="20000" placeholder="${placeholder}">${e(draft)}</textarea>
    ${simple ? voiceStatus(icon) : ""}
    <div class="composer-bottom"><div class="composer-controls">
      ${button("chat-upload", "", "plus", "icon-button new-chat-upload",
        `aria-label="上传图片或文件" title="上传图片或文件" ${loadingFiles || files.length >= MAX_CHAT_ATTACHMENTS ? "disabled" : ""}`)}
      ${simple && session ? composerPluginButton() : simple || single ? "" : `
        ${AgentSelector(button, targets, readyMembers.length > 0)}
        ${iconButton("chat-open-mention", "@ 指定成员", "at",
          `aria-expanded="false" aria-controls="chat-mention-menu" ${readyMembers.length ? "" : "disabled"}`)}`}
    </div><div class="composer-submit">
      ${simple ? reasoningButton(icon) + voiceButtons(icon) : iconButton("data-use", t("查看消息如何处理"), "shield")}
      ${simple ? "" : button("chat-stop", "", "square", "room-stop icon-button",
        `aria-label="停止生成" title="停止生成" ${chatRunning(roomRun(session)) ? "" : "hidden"}`)}
      <button type="submit" class="chat-send" aria-label="${t(sending ? "等待回复" : "发送")}" title="${t(sending ? "等待回复" : "发送（Enter）")}" ${disabled ? "disabled" : ""}>${sending ? '<span class="chat-send-spinner"></span>' : icon("arrow-up")}</button>
    </div></div>
    ${single ? "" : '<div id="chat-mention-menu" class="chat-mention-menu" role="listbox" aria-label="指定回复成员" hidden></div>'}
    <div class="composer-problem chat-composer-problem" data-model-problem ${problem ? "" : "hidden"} role="status"><span data-model-summary>${e(t(problem?.text || ""))}</span>
      ${button("connection-help", t("配置模型"), "", "chat-inline-action", problem?.action === "settings" ? "" : "hidden")}
      ${simple ? button("new-chat-model-picker", t("选择模型"), "", "chat-inline-action", `data-chat-model-problem ${problem?.action === "model" ? "" : "hidden"}`) : ""}
      ${simple ? "" : button("chat-team", t("选择成员"), "", "chat-inline-action", `data-chat-team-problem ${problem?.action === "team" ? "" : "hidden"}`)}
    </div>
  </form>`;
}
function promptCard(p) {
  const actions = `data-id="${e(p.id)}"`;
  return `<article class="prompt-card">
    <div class="prompt-card-top">${category(p.category)}${button("favorite", "", "star", `icon-button favorite ${p.favorite ? "active" : ""}`, `${actions} aria-label="${p.favorite ? "取消收藏" : "收藏"}：${e(p.title)}" aria-pressed="${p.favorite}"`)}</div>
    <h3>${e(p.title)}</h3>${p.description ? `<p>${e(p.description)}</p>` : ""}
    <div class="prompt-card-bottom">${button("use-prompt", t("使用提示词"), "arrow", "btn btn-tinted", actions)}${iconButton("view-prompt", "编辑：" + p.title, "pen", actions)}</div>
  </article>`;
}
function isDemoOnlySession(session) {
  return session.messages.some(message => message.demo === true) &&
    session.messages.every(message => message.demo === true || message.role === "user");
}
function countedSessions() {
  return state.sessions.filter(session => !isDemoOnlySession(session));
}
function sortedConversations(query = "") {
  const text = query.trim().toLocaleLowerCase();
  return state.sessions
    .filter(session => !text || session.title.toLocaleLowerCase().includes(text) ||
      session.messages.some(message => message.content.toLocaleLowerCase().includes(text)))
    .sort((one, two) => two.updatedAt.localeCompare(one.updatedAt));
}
function conversationList(sessions, filtered = false) {
  if (!sessions.length) return empty(
    "history", filtered ? "没有找到相关对话" : "还没有历史对话",
    filtered ? "试试对话标题或消息中的其他关键词。" : "",
    filtered ? button("history-clear", t("清除筛选"), "", "btn") : button("new-chat", t("新对话"), "plus", "btn"),
  );
  return `<ul class="conversation-list" aria-label="历史对话列表">${sessions.map(session => {
    const last = session.messages.at(-1);
    const content = (last?.demo ? session.messages.findLast(message => message.role === "user") : last)?.content || "";
    const preview = Array.from(content.replace(/\s+/g, " ")).slice(0, 120).join("");
    const actions = `data-id="${e(session.id)}"`;
    return `<li class="conversation-item" data-history-session="${e(session.id)}"><a class="conversation-link" href="${conversationHref(session)}" aria-label="继续对话：${e(session.title)}">
      <span class="conversation-symbol">${icon(session.pinned ? "pin" : "chat")}</span>
      <span class="conversation-copy"><strong>${e(session.title)}</strong>${preview && preview !== session.title ? `<span>${e(preview)}</span>` : ""}</span>
      <span class="conversation-meta"><time datetime="${e(session.updatedAt)}">${dateText(session.updatedAt, true)}</time></span>
      <span class="conversation-chevron">${icon("chevron")}</span>
    </a>${rowActions("对话操作：" + session.title,
      button("rename-session", t("重命名对话"), "pen", "btn btn-quiet", actions),
      button("pin-session", t(session.pinned ? "取消置顶" : "置顶会话"), "pin", "btn btn-quiet", actions),
      button("export-session", t("导出会话"), "download", "btn btn-quiet", actions))}</li>`;
  }).join("")}</ul>`;
}
function promptResults(projectId = "") {
  const filter = projectId ? "全部" : promptFilter;
  const query = (projectId ? projectPromptQuery : promptQuery).trim().toLocaleLowerCase();
  const filtered = filter !== "全部" || Boolean(query);
  const list = state.prompts.filter(
    (p) =>
      (!projectId || p.projectIds?.includes(projectId)) &&
      (filter === "全部" || (filter === "已收藏" ? p.favorite : p.category === filter)) &&
      (!query || `${p.title} ${p.description} ${p.content}`.toLocaleLowerCase().includes(query)),
  );
  return list.length
    ? `<div class="prompt-grid library">${list.map(promptCard).join("")}</div>`
    : empty(
        "search",
        t(filtered ? "没有匹配的提示词" : "暂无提示词"),
        "",
        filtered ? button("prompt-clear", t("清除筛选"), "", "btn", `data-id="${e(projectId)}"`) : "",
      );
}
function searchField(id, placeholder, value) {
  return `<label class="search-field">${icon("search")}<span class="visually-hidden">${placeholder}</span><input id="${id}" type="search" placeholder="${placeholder}" value="${e(value)}" maxlength="100" autocomplete="off" /></label>`;
}
function tabs(items, current, action) {
  return `<div class="tabs" role="group" aria-label="${t("筛选分类")}">${items.map(label =>
    button(action, e(t(label)), "", `tab ${label === current ? "active" : ""}`, `data-id="${e(label)}" aria-pressed="${label === current}"`)).join("")}</div>`;
}
function modelSquareModels() {
  if (Array.isArray(modelConfig.catalog)) return modelConfig.catalog;
  if (Array.isArray(modelConfig.models)) return modelConfig.models;
  // Older bridges reported only their active model.
  if (modelConfig.ready && modelConfig.model) {
    return [{ key: "", id: modelConfig.model, name: modelConfig.model, provider: modelConfig.provider, imageInput: modelConfig.imageInput }];
  }
  return [];
}
function modelSquareProviders(models) {
  const providers = [...new Set(models.map(model => model.provider).filter(Boolean))];
  providers.sort((a, b) => a.localeCompare(b, "zh-CN"));
  return `<option value="">${t("全部服务商")}</option>` + providers.map(provider =>
    `<option value="${e(provider)}" ${provider === modelSquareProvider ? "selected" : ""}>${e(provider)}</option>`).join("");
}
function modelSquareTabs() {
  return tabs(["全部", ...modelSquareGroups.map(group => group.name)], modelSquareCategory, "model-square-category");
}
function modelSquareCard(model, group) {
  const usable = group.id !== "video" && group.id !== "image" && (!model.availability || model.availability === "available");
  const isDefault = usable && modelConfig.ready && model.key === (modelConfig.defaultModelKey || "");
  const status = model.availability === "disabled" ? "已停用" :
    model.availability === "needs-setup" ? "待配置" : group.id === "video" ? "视频生成待接入" : "已停用";
  const action = group.id === "image" && model.availability === "image"
    ? `<a class="btn btn-tinted" href="#image-design">${t("去生成图片")}${icon("arrow")}</a>`
    : usable
    ? button("model-square-use", t("开始对话"), "arrow", "btn btn-tinted", `data-id="${e(model.key)}" aria-label="与 ${e(model.name)} 开始对话"`)
    : `<span class="model-square-status">${status}</span>`;
  return `<article class="model-square-card">
    <div class="model-square-card-top">
      <span class="tile-icon tone-${group.tone}">${modelAvatarImage(modelAvatarSource(model))}${icon(group.icon)}</span>
      <span class="model-square-provider">${e(model.provider)}</span>
      ${isDefault ? `<span class="model-square-default">${t("默认")}</span>` : ""}
    </div>
    <h3>${e(model.name)}</h3>
    ${model.id !== model.name ? `<code>${e(model.id)}</code>` : ""}
    <div class="model-square-card-actions">${action}</div>
  </article>`;
}
function modelSquareResults(models) {
  if (!models.length) {
    if (modelConfigPending || (sync?.authenticated && !modelConfigChecked)) return empty("refresh", "正在读取模型", "");
    if (modelConfig.catalogStatus === "unavailable") return empty("orbit", "暂时无法读取模型", e(modelConfig.message),
      button("model-square-refresh", t("重试"), "refresh", "btn"));
    return modelSquareCategory === "视频模型" ? empty("video", t("暂无视频模型"), "") : empty("orbit", t("暂无接入模型"), "");
  }
  const query = modelSquareQuery.trim().toLocaleLowerCase();
  const results = models.filter(model => (!modelSquareProvider || model.provider === modelSquareProvider) &&
    (!query || `${model.name} ${model.id} ${model.provider}`.toLocaleLowerCase().includes(query)));
  const groups = modelSquareGroups.filter(group => modelSquareCategory === "全部" || group.name === modelSquareCategory);
  const content = groups.map(group => {
    const matches = results.filter(model => group.id === (model.video === true ? "video" : model.image === true ? "image" : model.imageInput === true ? "vision" : "text"));
    if (!matches.length) return "";
    return `<section class="model-square-group" aria-label="${t(group.name)}">
      <div class="model-square-group-heading"><h2>${t(group.name)}</h2><span>${matches.length}</span></div>
      <div class="model-square-grid">${matches.map(model => modelSquareCard(model, group)).join("")}</div>
    </section>`;
  }).join("");
  if (content) return content;
  if (modelSquareCategory === "视频模型" && !query && !modelSquareProvider) return empty("video", t("暂无视频模型"), "");
  return empty("search", t("没有匹配的模型"), "", button("model-square-clear", t("清除筛选"), "", "btn"));
}
function modelsPage() {
  const models = modelSquareModels();
  return heading("模型广场") + `<div id="model-square-tools" class="toolbar model-square-toolbar">
    <div id="model-square-tabs">${modelSquareTabs()}</div>
    <div class="model-square-filters" id="model-square-filters" ${models.length ? "" : "hidden"}><select class="input" id="model-square-provider" aria-label="${t("筛选服务商")}">${modelSquareProviders(models)}</select>
      ${searchField("model-square-search", t("搜索模型…"), modelSquareQuery)}</div>
  </div><div id="model-square-results" aria-live="polite">${modelSquareResults(models)}</div>`;
}
function syncModelSquare(updateProviders = false) {
  const results = app.querySelector("#model-square-results");
  if (!results) return;
  const models = modelSquareModels();
  if (updateProviders) {
    if (modelSquareProvider && !models.some(model => model.provider === modelSquareProvider)) modelSquareProvider = "";
    app.querySelector("#model-square-filters").hidden = !models.length;
    app.querySelector("#model-square-provider").innerHTML = modelSquareProviders(models);
  }
  results.innerHTML = modelSquareResults(models);
}
function promptProject(id) {
  return state.promptProjects?.find(project => project.id === id);
}
function promptListing(projectId = "") {
  const tools = projectId
    ? searchField("project-prompt-search", t("搜索项目内提示词…"), projectPromptQuery)
    : `<div id="prompt-tabs">${tabs(["全部", "已收藏", ...CATEGORIES], promptFilter, "prompt-filter")}</div>${searchField("prompt-search", t("搜索提示词…"), promptQuery)}`;
  return `<div class="toolbar${projectId ? " project-search-toolbar" : ""}">${tools}</div>
    <div id="prompt-results" data-project-id="${e(projectId)}" aria-live="polite">${promptResults(projectId)}</div>`;
}
function projectResults() {
  const query = projectQuery.trim().toLocaleLowerCase();
  const projects = (state.promptProjects || []).filter(project => `${project.name} ${project.description}`.toLocaleLowerCase().includes(query));
  if (!projects.length) return `<div class="empty prompt-project-empty">
    <span class="prompt-project-icon">${icon(query ? "search" : "folder")}</span>
    <h2>${t(query ? "没有匹配的项目" : "暂无项目")}</h2>
    ${query ? button("project-clear", "清除搜索", "", "btn") : ""}
  </div>`;
  const counts = new Map();
  for (const prompt of state.prompts) {
    for (const projectId of prompt.projectIds || []) counts.set(projectId, (counts.get(projectId) || 0) + 1);
  }
  return `<ul class="prompt-project-grid" aria-label="项目列表">${projects.map(project => `<li>
    <a class="prompt-project-card" href="#projects/${e(project.id)}">
      <span class="prompt-project-card-top"><span class="prompt-project-icon">${icon("folder")}</span>${icon("chevron")}</span>
      <h2>${e(project.name)}</h2>
      ${project.description ? `<p>${e(project.description)}</p>` : ""}
      <span class="prompt-project-count">${counts.get(project.id) || 0} 条提示词</span>
    </a>
  </li>`).join("")}</ul>`;
}
function promptProjectPage(project) {
  const target = `data-id="${e(project.id)}"`;
  const count = state.prompts.filter(prompt => prompt.projectIds?.includes(project.id)).length;
  return `<section aria-labelledby="prompt-project-title">
    <a class="prompt-project-back" href="#projects">${icon("chevron")}${t("所有项目")}</a>
    <div class="prompt-project-header">
      <span class="prompt-project-icon">${icon("folder")}</span>
      <div class="prompt-project-summary">
        <h2 id="prompt-project-title" tabindex="-1">${e(project.name)}</h2>
        ${project.description ? `<p>${e(project.description)}</p>` : ""}
        <span class="prompt-project-count">${count} 条提示词</span>
      </div>
      <div class="prompt-project-actions">
        ${button("project-prompts", "管理提示词", "layers", "btn", `${target} ${state.prompts.length ? "" : "disabled"}`)}
        ${button("new-prompt", t("新建提示词"), "plus", "btn btn-primary")}
        ${rowActions("项目操作：" + project.name,
          button("edit-project", "编辑项目", "pen", "btn btn-quiet", target),
          button("delete-project", "删除项目", "trash", "btn btn-quiet menu-danger", target))}
      </div>
    </div>
    ${promptListing(project.id)}
  </section>`;
}
function promptsPage() {
  return heading("提示词库", button("new-prompt", t("新建提示词"), "plus", "btn btn-primary")) + promptListing();
}
function projectsPage() {
  const { id } = route();
  if (id) {
    const project = promptProject(id);
    return heading("项目") + (project ? promptProjectPage(project) :
      empty("folder", "找不到该项目", "", '<a class="btn" href="#projects">返回项目列表</a>'));
  }
  const search = state.promptProjects?.length
    ? `<div class="toolbar project-search-toolbar">${searchField("project-search", t("搜索项目…"), projectQuery)}</div>` : "";
  return heading("项目", button("new-project", t("新建项目"), "plus", "btn btn-primary")) + search +
    `<div id="project-results" aria-live="polite">${projectResults()}</div>`;
}
function materialPath(id) { return "/api/materials/" + encodeURIComponent(id); }
function materialUrl(id) { return apiUrl(materialPath(id)); }
function materialSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(1) + " MB";
}
function storedDocuments() {
  const sessions = new Map(state.sessions.map(session => [session.id, session]));
  return [
    ...state.documents.map(item => ({ ...item, type: documentKind(item), source: "manual" })),
    ...materialItems.map(item => {
      const session = sessions.get(item.sessionId);
      return { ...item, archived: true, type: Object.hasOwn(materialKinds, item.kind) ? item.kind : "file",
        source: item.simple ? "simple" : "chat", sourceHref: session ? conversationHref(session) : "",
        sessionTitle: session?.title || item.sessionTitle };
    }),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function materialCard(item) {
  const [type, glyph, tone] = materialKinds[item.type];
  const titleId = "material-name-" + e(item.id);
  const target = `data-id="${e(item.id)}"`;
  const ext = /\.([a-z0-9]{1,7})$/i.exec(item.name)?.[1]?.toUpperCase() || t(type);
  const actions = item.archived ? rowActions("资料操作：" + item.name,
    `<a class="btn btn-quiet" href="${materialUrl(item.id)}?download=1" download>${icon("download")}${t("下载")}</a>`,
    button("delete-material", t("删除资料"), "trash", "btn btn-quiet menu-danger", target)) :
    rowActions("资料操作：" + item.name,
      button("document-tag", t("编辑资料"), "pen", "btn btn-quiet", target),
      button("delete-document", t("删除资料"), "trash", "btn btn-quiet menu-danger", target));
  const origin = t(materialOrigins[item.source]);
  const detail = item.sessionTitle || (item.tag !== "未分类" && item.tag) || "";
  const source = `${icon(item.archived ? "chat" : "upload")}<span>${origin}</span>${detail ? `<span class="material-source-detail">${e(detail)}</span>` : ""}`;
  return `<article class="document-card material-card" aria-labelledby="${titleId}">
    <button type="button" class="material-visual material-tone-${tone}" data-action="${item.archived ? "view-material" : "view-document"}"
      ${target} aria-label="${t("查看")}" aria-describedby="${titleId}">
      ${icon(glyph)}${item.archived && item.type === "image" ? `<img src="${materialUrl(item.id)}" loading="lazy" decoding="async" alt="">` : ""}
      <span class="material-format" aria-hidden="true">${e(ext)}</span>
    </button>
    <div class="material-card-info">
      <h3 id="${titleId}" title="${e(item.name)}">${e(item.name)}</h3>
      <p class="material-meta">${materialSize(item.size)} · ${dateText(item.createdAt)}${item.kind === "metadata" ? " · 仅文件信息" : ""}</p>
      ${item.sourceHref ? `<a class="material-source" href="${item.sourceHref}" title="回到 ${e(detail)}">${source}${icon("external")}</a>` : `<span class="material-source">${source}</span>`}
    </div>
    <div class="material-card-menu">${actions}</div>
  </article>`;
}
function documentResults(items) {
  const query = documentQuery.trim().toLocaleLowerCase();
  const filtered = materialType !== "all" || materialOrigin !== "all" || documentFilter !== "全部" || Boolean(query);
  const list = items.filter(item =>
    (materialType === "all" || item.type === materialType) &&
    (materialOrigin === "all" || item.source === materialOrigin) &&
    (documentFilter === "全部" || item.tag === documentFilter) &&
    (!query || [item.name, item.tag, item.content, item.sessionTitle, materialKinds[item.type][0]].join(" ").toLocaleLowerCase().includes(query)));
  const status = materialError ? `<div class="material-status" role="status">${e(t(materialError))} ${button("refresh-materials", t("重试"), "", "btn btn-quiet")}</div>` : "";
  if (!list.length) {
    if (sync?.authenticated && !materialChecked && !materialError) return `<p class="material-status" role="status">${t("正在读取资料…")}</p>`;
    if (materialError && !items.length) return status;
    return status + `<div class="material-empty">
      <span class="material-empty-icon">${icon(filtered ? "search" : "folder")}</span>
      <h2>${t(filtered ? "没有匹配的资料" : "暂无资料")}</h2>
      ${filtered ? button("document-clear", t("清除筛选"), "", "btn") :
        `<p>${t("新对话和 AI 对话中的文件会自动归档。")}</p><a href="#new-chat" class="btn btn-tinted">${icon("chat")}${t("开始对话")}</a>`}
    </div>`;
  }
  return status + `<div class="material-items" data-view="${materialView}">${list.map(materialCard).join("")}</div>`;
}
function materialCounts(items) {
  const counts = { all: items.length, image: 0, video: 0, document: 0, file: 0 };
  for (const { type } of items) if (type !== "all") counts[type]++;
  return counts;
}
function documentTabs(items) {
  const counts = materialCounts(items);
  return Object.entries(materialKinds).map(([id, [label, glyph, tone]]) => button("material-filter",
    `<span class="material-category-icon">${icon(glyph)}</span><span>${t(label)}</span><strong aria-hidden="true">${counts[id]}</strong>`,
    "", `material-category material-tone-${tone}`, `data-id="${id}" aria-pressed="${materialType === id}" aria-description="${counts[id]} ${t("份资料")}"`)).join("");
}
function documentTags() {
  if (materialOrigin !== "all" && materialOrigin !== "manual") return "";
  const tags = [...new Set(state.documents.map(item => item.tag))];
  return tags.length ? `<select id="document-tag-filter" class="input" aria-label="${t("资料标签")}"><option value="全部">${t("全部标签")}</option>${tags.filter(tag => tag !== "全部").map(tag => `<option value="${e(tag)}"${tag === documentFilter ? " selected" : ""}>${e(tag)}</option>`).join("")}</select>` : "";
}
async function refreshMaterials(force = false) {
  if (!sync?.authenticated || sync.mode !== "server") return false;
  if (materialRequest) return materialRequest;
  if (!force && Date.now() - materialChecked < 7000) return !materialError;
  const cycle = chatAccountCycle, userId = sync.user.id;
  materialRequest = (async () => {
    const previous = materialItems, previousError = materialError;
    try {
      const result = await sync.request("/api/materials");
      if (cycle !== chatAccountCycle || !sync.authenticated || result.userId !== userId) return false;
      if (!Array.isArray(result.items)) throw new Error("资料列表格式异常。");
      if (JSON.stringify(previous) !== JSON.stringify(result.items)) materialItems = result.items;
      materialError = "";
      return true;
    } catch {
      if (cycle === chatAccountCycle) materialError = "资料加载失败。";
      return false;
    } finally {
      if (cycle === chatAccountCycle) {
        materialRequest = null;
        const redraw = !materialChecked || previous !== materialItems || previousError !== materialError;
        materialChecked = Date.now();
        if (redraw) {
          syncDocumentResults();
          syncDataCenterMaterials();
        }
      }
    }
  })();
  return materialRequest;
}
function knowledgePage() {
  const items = storedDocuments();
  const upload = button("upload", t("添加资料"), "upload", "btn btn-primary", `title="${t("选取或拖入文件 · 每份 1 MB 以内")}"`);
  return `<div class="material-library" id="upload-zone">
    ${heading("资料空间", upload)}
    <input type="file" id="file-input" multiple hidden />
    <div id="document-tabs" class="material-categories" role="group" aria-label="${t("资料类型")}">${documentTabs(items)}</div>
    <div class="material-toolbar">
      ${searchField("document-search", t("搜索资料或对话…"), documentQuery)}
      <div class="material-filters">
        <select class="input" id="material-origin" aria-label="${t("资料来源")}">${Object.entries(materialOrigins).map(([id, label]) =>
          `<option value="${id}" ${id === materialOrigin ? "selected" : ""}>${t(label)}</option>`).join("")}</select>
        <div id="document-tags">${documentTags()}</div>
        <div class="material-view" role="group" aria-label="${t("显示方式")}">
          ${iconButton("material-view", t("网格视图"), "grid", `data-id="grid" aria-pressed="${materialView === "grid"}"`)}
          ${iconButton("material-view", t("列表视图"), "list", `data-id="list" aria-pressed="${materialView === "list"}"`)}
        </div>
      </div>
    </div>
    <div id="document-results" aria-live="polite">${documentResults(items)}</div>
    <div class="material-drop-feedback" aria-hidden="true">${icon("upload")}${t("松开添加资料")}</div>
  </div>`;
}
const todoDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai",
});

function todoDateRange() {
  const parts = todoDay.formatToParts(new Date());
  const today = ["year", "month", "day"].map(type => parts.find(part => part.type === type).value).join("-");
  const nextWeek = new Date(today);
  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
  return [today, nextWeek.toISOString().slice(0, 10)];
}

function matchesTodoDate(todo, today, nextWeek) {
  if (todoDateFilter === "all") return true;
  if (todoDateFilter === "none") return !todo.dueDate;
  if (todo.done || !todo.dueDate) return false;
  if (todoDateFilter === "today") return todo.dueDate === today;
  if (todoDateFilter === "overdue") return todo.dueDate < today;
  return todo.dueDate > today && todo.dueDate <= nextWeek;
}

function compareTodos(one, two) {
  if (one.done !== two.done) return Number(one.done) - Number(two.done);
  if (!one.done && one.dueDate !== two.dueDate) {
    return Number(!one.dueDate) - Number(!two.dueDate) || (one.dueDate || "").localeCompare(two.dueDate || "");
  }
  return two.updatedAt.localeCompare(one.updatedAt);
}

function todoDetails(todo, today, sources) {
  const { dueDate, sourceSessionId } = todo;
  let deadline = "";
  if (dueDate) {
    const date = dueDate.slice(0, 4) === today.slice(0, 4) ? dateText(dueDate) : dueDate;
    const late = !todo.done && dueDate < today;
    const current = !todo.done && dueDate === today;
    const label = late ? `已逾期 · ${date}` : current ? "今天到期" : `${date} 截止`;
    deadline = `<time class="todo-deadline${late ? " is-overdue" : current ? " is-today" : ""}" datetime="${e(dueDate)}" title="截止日期 ${e(dueDate)}">${icon("calendar")}${e(label)}</time>`;
  }
  const sourceSession = sources.get(sourceSessionId);
  const source = sourceSession
    ? `<a class="todo-source" href="${conversationHref(sourceSession)}" title="${e(sourceSession.title)}">${icon("chat")}原对话</a>` : "";
  return deadline || source ? `<div class="todo-details">${deadline}${source}</div>` : "";
}

function todoResults() {
  const query = todoQuery.trim().toLocaleLowerCase();
  const [today, nextWeek] = todoDateRange();
  const items = (state.todos || []).filter(todo =>
    (todoFilter === "全部" || todo.done === (todoFilter === "已完成")) &&
    matchesTodoDate(todo, today, nextWeek) &&
    (!query || (todo.title + " " + todo.notes).toLocaleLowerCase().includes(query)))
    .sort(compareTodos);
  if (!items.length) {
    const filtered = Boolean(query) || todoFilter !== "全部" || todoDateFilter !== "all";
    return `<div class="todo-empty">
      <span class="todo-empty-icon">${icon(filtered ? "search" : "list")}</span>
      <p>${t(filtered ? "没有符合条件的任务" : "暂无任务")}</p>
      ${filtered ? button("todo-clear", t("清除筛选"), "", "btn btn-tinted") : ""}
    </div>`;
  }
  const sources = new Map(state.sessions.map(session => [session.id, session]));
  return '<div class="todo-list">' + items.map(todo => `<article class="todo-item ${todo.done ? "is-done" : ""}" data-todo-id="${e(todo.id)}">
    ${button("toggle-todo", icon("check"), "", "todo-toggle", `data-id="${e(todo.id)}" role="checkbox" aria-checked="${todo.done}" aria-label="${todo.done ? "恢复待办" : "标记完成"}：${e(todo.title)}"`)}
    <div class="todo-copy"><h2>${e(todo.title)}</h2>${todo.notes ? `<p>${e(todo.notes)}</p>` : ""}${todoDetails(todo, today, sources)}</div>
    <time class="todo-time" datetime="${e(todo.updatedAt)}" title="${t("更新时间")}">${dateText(todo.updatedAt, true)}</time>
    <div class="todo-actions">${iconButton("edit-todo", `编辑任务：${todo.title}`, "pen", `data-id="${e(todo.id)}"`)}${iconButton("delete-todo", `删除任务：${todo.title}`, "trash", `data-id="${e(todo.id)}"`)}</div>
  </article>`).join("") + "</div>";
}
function todoPage() {
  const items = state.todos || [];
  const completed = items.filter(todo => todo.done).length;
  const counts = [items.length, items.length - completed, completed];
  return `<header class="page-intro todo-hero">
    <div class="todo-hero-art" aria-hidden="true">
      <div class="todo-hero-orbit"></div>
      <div class="todo-hero-stack"><i></i><i></i><i></i><span>${icon("check")}</span></div>
    </div>
    <div class="todo-hero-copy">
      <h1 tabindex="-1" id="page-title">${t("任务")}</h1>
      ${button("new-todo", t("新建任务"), "plus", "btn todo-create")}
    </div>
    </header>
    <div class="todo-overview" id="todo-tabs" role="group" aria-label="${t("任务筛选")}">
      ${todoFilters.map(([id, label, name], index) => button("todo-filter",
        `<span class="todo-metric-label">${t(label)}</span><strong>${counts[index]}</strong><span class="todo-metric-icon">${icon(name)}</span>`,
        "", "todo-metric",
        `data-id="${id}" aria-pressed="${todoFilter === id}" aria-label="${language === "en" ? `${t(label)}, ${counts[index]}` : `${label}，${counts[index]} 项`}" aria-controls="todo-results"`)).join("")}
    </div>
    <section class="todo-panel" aria-label="${t("任务列表")}">
      <div class="todo-toolbar">
        <div class="todo-query-controls">
          ${searchField("todo-search", t("搜索任务…"), todoQuery)}
          <select class="input todo-date-filter" id="todo-date-filter" aria-label="${t("截止日期筛选")}" aria-controls="todo-results">
            ${todoDateFilters.map(([value, label]) => `<option value="${value}"${todoDateFilter === value ? " selected" : ""}>${t(label)}</option>`).join("")}
          </select>
        </div>
        ${items.length ? `<div class="todo-progress"><progress max="${items.length}" value="${completed}" aria-label="任务完成进度"></progress><span>${completed}/${items.length} 完成</span></div>` : ""}
      </div>
      <div id="todo-results" aria-live="polite">${todoResults()}</div>
    </section>`;
}
function homeConversations(sessions, formatDate) {
  if (!sessions.length) return `<p class="home-empty">${t("暂无对话")}</p>`;
  return `<ul class="home-list">${sessions.map(session => {
    const kind = session.simple ? "新对话" : "AI 对话";
    const preview = session.messages.findLast(message => !message.demo)?.content.trim().replace(/\s+/g, " ") || "";
    return `<li><a class="home-row" href="${conversationHref(session)}" aria-label="${e(session.title)}">
      <span class="home-row-icon home-tone-blue">${icon(session.simple ? "chat" : "users")}</span>
      <span class="home-row-text"><strong>${e(session.title)}</strong>
        <small>${t(kind)}${preview ? " · " + e(truncateText(preview, 100)) : ""}</small></span>
      <time class="home-row-date" datetime="${e(session.updatedAt)}">${formatDate(new Date(session.updatedAt))}</time>
      ${icon("chevron")}
    </a></li>`;
  }).join("")}</ul>`;
}
function homeTasks(tasks, today, formatDate) {
  if (!tasks.length) return `<div class="home-empty"><p>${t("暂无待办任务")}</p>
    ${button("new-todo", t("新建任务"), "plus", "btn btn-tinted")}</div>`;
  return `<ul class="home-list">${tasks.map(task => {
    const due = task.dueDate;
    const overdue = due && due < today;
    const day = due && (due.slice(0, 4) === today.slice(0, 4) ? formatDate(new Date(due)) : due);
    const label = overdue ? `${t("已逾期")} · ${day}` : due === today ? t("今天到期") : day;
    return `<li>${button("edit-todo", `<span class="home-row-icon home-tone-green">${icon("list")}</span>
      <span class="home-row-text"><strong>${e(task.title)}</strong>
        ${due ? `<time class="home-task-date${overdue ? " is-overdue" : ""}" datetime="${e(due)}">${label}</time>` : ""}</span>
      ${icon("chevron")}`, "", "home-row", `data-id="${e(task.id)}"`)}</li>`;
  }).join("")}</ul>`;
}
function homeNotices() {
  const [today] = todoDateRange();
  const due = (state.todos || []).filter(task => !task.done && task.dueDate && task.dueDate <= today)
    .sort(compareTodos).slice(0, 10)
    .map(task => ({ id: "due:" + task.id + ":" + task.dueDate, title: task.title, todo: task.id, icon: "calendar",
      description: task.dueDate === today ? t("今天到期") : t("已逾期") + " · " + task.dueDate }));
  const sessions = new Map(state.sessions.map(item => [item.id, item]));
  const failed = state.tasks.filter(task => task.status === "failed" && sessions.has(task.sessionId)).slice(0, 5)
    .map(task => ({ id: "failed:" + task.id, title: task.title || sessions.get(task.sessionId).title,
      href: conversationHref(sessions.get(task.sessionId)), icon: "chat", description: t("对话请求未完成") }));
  const version = newServerVersion ? [{ id: "version:" + newServerVersion, title: t("新版本可用"),
    description: newServerVersion.slice(0, 12), href: "#settings/version", icon: "refresh" }] : [];
  const site = sync?.lastStatus?.platform;
  const title = site?.maintenance ? t("工作台维护中") : site?.push?.title || t("网站公告");
  const body = site?.maintenance ? t("工作台正在维护，请稍后重试。") : site?.push?.body || site?.announcement;
  const announcements = body ? [{ id: "announcement:" + (site?.push?.id || body), title,
    description: truncateText(body, 85), icon: "bell", body }] : [];
  return [...announcements, ...version, ...due, ...failed];
}
function homePage() {
  const [today] = todoDateRange();
  const displayedDay = new Intl.DateTimeFormat(language, { dateStyle: "full", timeZone: "Asia/Shanghai" });
  const formatDate = new Intl.DateTimeFormat(language, { month: "short", day: "numeric", timeZone: "Asia/Shanghai" }).format;
  const unarchived = sortedConversations().filter(session => !session.archived);
  const recent = unarchived.slice(0, 4);
  const pendingAll = (state.todos || []).filter(task => !task.done).sort(compareTodos);
  const pending = pendingAll.slice(0, 4);
  return `<section class="home-hero" aria-labelledby="page-title">
      <img class="home-hero-art" src="./home-orbit.webp" alt="" width="1200" height="800" fetchpriority="high">
      <div class="home-hero-content">
        <time datetime="${today}">${displayedDay.format(new Date(today))}</time>
        <h1 id="page-title" tabindex="-1">${t("首页")}</h1>
        <div class="home-hero-actions">
          ${button("new-chat", t("新对话"), "plus", "btn home-start")}
          ${button("open-search", t("搜索工作空间"), "search", "btn home-search")}
        </div>
      </div>
    </section>
    <section class="home-shortcuts" aria-labelledby="home-shortcuts-title">
      <h2 id="home-shortcuts-title">${t("常用功能")}</h2>
      <div class="home-shortcut-grid">${homeShortcuts.map(([id, tone]) => {
        const [, label, glyph] = nav.find(([key]) => key === id);
        return `<a class="home-shortcut home-tone-${tone}" href="#${id}">
          <span class="home-shortcut-icon">${icon(glyph)}</span>
          <strong>${t(label)}</strong>${icon("arrow")}
        </a>`;
      }).join("")}</div>
    </section>
    <div class="home-columns">
      <section class="home-panel" aria-labelledby="home-recent-title">
        <header><h2 id="home-recent-title">${t("最近对话")}</h2>
          <a href="#tasks">${t("历史对话")}${icon("arrow")}</a></header>
        ${homeConversations(recent, formatDate)}
      </section>
      <section class="home-panel" aria-labelledby="home-pending-title">
        <header><h2 id="home-pending-title" tabindex="-1">${t("待办任务")}</h2>
          <a href="#todo">${t("全部任务")}${icon("arrow")}</a></header>
        ${homeTasks(pending, today, formatDate)}
      </section>
    </div>`;
}
function dataCenterMaterialCount(items) {
  return materialError || (sync?.authenticated && !materialChecked) ? "—" : items.length.toLocaleString(language);
}
function dataCenterMaterialRows(items) {
  if (materialError) return `<p class="data-center-status" role="status">${e(t(materialError))}
    ${button("refresh-materials", t("重试"), "refresh", "btn")}</p>`;
  if (sync?.authenticated && !materialChecked)
    return `<p class="data-center-status" role="status">${t("正在读取资料…")}</p>`;
  const counts = materialCounts(items);
  return `<ul class="data-center-materials">${Object.entries(materialKinds).filter(([id]) => id !== "all")
    .map(([id, [label, glyph, tone]]) => `<li class="material-tone-${tone}">
      <span>${icon(glyph)}${t(label)}</span><strong data-material-count="${id}">${counts[id].toLocaleString(language)}</strong>
      <progress max="${Math.max(items.length, 1)}" value="${counts[id]}" aria-label="${t(label)}"></progress>
    </li>`).join("")}</ul>`;
}
function syncDataCenterMaterials() {
  const target = app.querySelector("#data-center-materials");
  if (!target) return;
  const items = storedDocuments();
  app.querySelector("#data-center-material-count").textContent = dataCenterMaterialCount(items);
  target.innerHTML = dataCenterMaterialRows(items);
}
function syncDataCenterChart() {
  const target = app.querySelector("#data-center-chart");
  if (!target) return;
  const now = Date.now();
  const days = new Map(Array.from({ length: dataCenterDays }, (_, index) => [
    usageDate(now - (dataCenterDays - 1 - index) * 86_400_000), 0,
  ]));
  for (const session of countedSessions()) {
    const day = usageDate(Date.parse(session.createdAt));
    if (days.has(day)) days.set(day, days.get(day) + 1);
  }
  const counts = [...days.values()];
  const total = counts.reduce((sum, count) => sum + count, 0);
  const max = Math.max(4, Math.ceil(Math.max(...counts) / 4) * 4);
  const dates = [...days.keys()];
  const format = new Intl.DateTimeFormat(language, { month: "numeric", day: "numeric", timeZone: "UTC" });
  const dateText = date => format.format(new Date(date));
  target.innerHTML = `<div class="data-center-plot-summary">
    <span><strong data-activity-total>${total.toLocaleString(language)}</strong> ${t("个对话")}</span>
    <span>${dateText(dates[0])} – ${dateText(dates.at(-1))}</span>
  </div><div class="data-center-plot">
    <div class="data-center-axis" aria-hidden="true">${[max, max * .75, max / 2, max / 4, 0].map(value => `<span>${value}</span>`).join("")}</div>
    <div class="data-center-bars">
      <ol aria-label="${t("每日新增对话")}">${[...days].map(([date, count]) => {
        const description = `${dateText(date)} · ${count.toLocaleString(language)} ${t("个对话")}`;
        return `<li title="${description}" aria-label="${description}"><span data-bar-size="${count / max * 100}" aria-hidden="true"></span></li>`;
      }).join("")}</ol>
      ${total ? "" : `<p class="data-center-empty">${t("此时段暂无新增对话")}</p>`}
    </div>
    <div class="data-center-ticks" aria-hidden="true">${[dates[0], dates[Math.floor(dates.length / 2)], dates.at(-1)]
      .map(date => `<time datetime="${date}">${dateText(date)}</time>`).join("")}</div>
  </div>`;
  for (const bar of target.querySelectorAll("[data-bar-size]")) bar.style.setProperty("--data-bar-size", `${bar.dataset.barSize}%`);
}
function dataCenterPage() {
  const materials = storedDocuments();
  const cards = [
    ["tasks", "历史对话", "chat", "blue", countedSessions().length.toLocaleString(language)],
    ["knowledge", "资料空间", "book", "green", dataCenterMaterialCount(materials)],
    ["projects", "项目", "folder", "purple", (state.promptProjects || []).length.toLocaleString(language)],
    ["todo", "待办任务", "list", "cyan", (state.todos || []).filter(task => !task.done).length.toLocaleString(language)],
  ];
  return `${heading("数据中心", button("export-all", t("工作空间备份"), "download", "btn btn-primary"))}
    <ul class="data-center-overview" aria-label="${t("工作空间概览")}">${cards.map(([id, label, glyph, tone, count]) =>
      `<li><a class="data-center-metric home-tone-${tone}" href="#${id}">
        <span class="data-center-metric-label"><span class="home-row-icon">${icon(glyph)}</span>${t(label)}</span>
        <strong${id === "knowledge" ? ' id="data-center-material-count"' : ""}>${count}</strong>${icon("arrow")}
      </a></li>`).join("")}</ul>
    <div class="data-center-grid">
      <section class="data-center-panel" aria-labelledby="data-center-activity-title">
        <header><h2 id="data-center-activity-title">${t("新增对话")}</h2>
          <div class="segmented" role="group" aria-label="${t("统计范围")}">
            ${[[7, "最近 7 天"], [30, "最近 30 天"]].map(([days, label]) => button("data-center-period", t(label), "",
              dataCenterDays === days ? "active" : "", `data-id="${days}" aria-pressed="${dataCenterDays === days}" aria-controls="data-center-chart"`)).join("")}
          </div>
        </header>
        <div id="data-center-chart"></div>
      </section>
      <section class="data-center-panel" aria-labelledby="data-center-materials-title">
        <header><h2 id="data-center-materials-title">${t("资料分类")}</h2></header>
        <div id="data-center-materials">${dataCenterMaterialRows(materials)}</div>
      </section>
    </div>
    <section class="data-center-panel data-center-manage" aria-labelledby="data-center-manage-title">
      <h2 id="data-center-manage-title">${t("数据管理")}</h2>
      <p>${t("工作空间备份不含回收站、账号、套餐、订单、用量、插件凭据、办公文件和资料原文件。")}</p>
      <div class="settings-actions">
        ${button("import-backup", t("恢复工作空间备份"), "upload", "btn")}
        <a class="btn" href="#recycle-bin">${icon("trash")}${t("回收站")}</a>
      </div>
      <input type="file" id="backup-input" accept="application/json,.json" hidden />
    </section>`;
}
function creationPage() {
  const mode = creationModes[creationMode];
  const brief = creationDrafts.get(creationMode) || "";
  return `<header class="creation-hero">
      <img src="./creation-art.webp" alt="" width="1200" height="800" fetchpriority="high">
      <div class="creation-hero-copy">
        <h1 id="page-title" tabindex="-1">${t("AI 创作")}</h1>
        <p>${t("文案、图像与视频脚本，一处起草，带入新对话继续。")}</p>
      </div>
    </header>
    <div class="creation-layout">
      <form class="creation-form" id="creation-form">
        <div class="creation-modes" role="group" aria-label="${t("创作类型")}">
          ${Object.entries(creationModes).map(([id, item]) => button("creation-mode", t(item.label), item.glyph,
            `creation-mode home-tone-${item.tone}`, `data-id="${id}" aria-pressed="${id === creationMode}"`)).join("")}
        </div>
        <div class="creation-brief-head">
          <label for="creation-brief">${t("创作需求")}</label>
          <span class="creation-count" id="creation-count">${brief.length.toLocaleString(language)} / ${CREATION_BRIEF_LIMIT.toLocaleString(language)}</span>
        </div>
        <textarea class="input" id="creation-brief" name="brief" required maxlength="${CREATION_BRIEF_LIMIT}"
          placeholder="${t(mode.placeholder)}">${e(brief)}</textarea>
        <div class="creation-submit">
          <span id="form-error" role="alert"></span>
          <div class="creation-actions">
            ${button("creation-clear", t("清空"), "", "btn creation-clear", brief ? "" : "disabled")}
            <button class="btn btn-primary" type="submit" ${brief.trim() ? "" : "disabled"}>${t("带入新对话")}${icon("arrow")}</button>
          </div>
        </div>
      </form>
      <section class="creation-templates" aria-labelledby="creation-templates-title">
        <h2 id="creation-templates-title">${t("创作模板")}</h2>
        <div class="creation-template-list">
        ${Object.entries(creationModes).map(([id, item]) => button("creation-template",
          `<span class="creation-template-icon">${icon(item.glyph)}</span><span class="creation-template-copy"><strong>${t(item.template)}</strong><small>${t(item.note)}</small></span>${icon("chevron")}`,
          "", `creation-template home-tone-${item.tone}${id === creationMode ? " is-current" : ""}`, `data-id="${id}" aria-label="${t(item.template)}"`)).join("")}
        </div>
      </section>
    </div>`;
}
function utilityMetric([href, label, glyph, value, note]) {
  const body = `<span class="utility-metric-label">${icon(glyph)}${t(label)}</span>
    <strong>${e(t(value))}</strong>${note ? `<small>${e(t(note))}</small>` : ""}`;
  return href ? `<li><a class="utility-metric" href="${href}">${body}</a></li>`
    : `<li><div class="utility-metric">${body}</div></li>`;
}
function utilityIntro(title, description, action = "") {
  return `<div class="page-intro utility-intro"><div>
    <h1 tabindex="-1" id="page-title">${t(title)}</h1><p>${t(description)}</p>
  </div>${action}</div>`;
}
function pluginStatusText() {
  if (!sync?.authenticated) return ["未登录", "登录后读取插件连接"];
  if (pluginError) return ["读取失败", pluginError];
  if (!pluginsLoaded) return ["正在读取…", "插件连接状态"];
  const ready = pluginConnections.filter(pluginReady).length;
  return [`${ready} / ${pluginConnections.length}`, "已就绪的插件连接"];
}
function modelStatusText() {
  if (!sync?.authenticated) return ["未登录", "登录后读取模型配置"];
  if (!modelConfigChecked) return ["正在读取…", "服务端模型配置"];
  if (modelConfig.ready) return [modelConfig.model || "已配置", modelConfig.provider || "当前默认模型"];
  return ["未配置", modelConfig.message || "前往模型广场查看接入状态"];
}
function morePage() {
  return `<div class="more-coming-soon">
    <h1 id="page-title" tabindex="-1">${t("敬请期待")}</h1>
  </div>`;
}
function computerPage() {
  const [pluginValue, pluginNote] = pluginStatusText();
  const [modelValue, modelNote] = modelStatusText();
  const connected = sync?.mode === "server" && sync.authenticated;
  const history = pluginHistory.slice(0, 5);
  const readyPlugins = pluginConnections.filter(pluginReady);
  const toolReady = connected && readyPlugins.length > 0 && !pluginChatProblem();
  const agentState = !connected ? ["智能体未连接", "登录后连接模型与插件工具"]
    : !modelConfig.ready ? ["等待配置模型", modelNote]
    : toolReady ? ["智能体待命", `可调用 ${readyPlugins.length} 个已连接插件的工具，执行前请求确认`]
    : ["智能体待命", "当前为纯对话模式，连接插件后可调用工具"];
  const examples = [
    "整理我最近的待办，按优先级排好并说明理由",
    "查看已连接的插件能做什么，列出可用工具",
    "帮我规划一个自动化工作流：每天汇总未完成待办",
  ];
  const callStatus = { success: "已完成", error: "请求失败", unknown: "结果未确认", running: "执行中" };
  const checkRow = (ok, label, note) => `<li class="agent-check${ok ? " is-ok" : ""}">
    <span class="agent-check-mark">${icon(ok ? "check" : "close")}</span>
    <span><strong>${t(label)}</strong><small>${e(t(note))}</small></span></li>`;
  return `<div class="page-intro utility-intro agent-intro"><div>
      <h1 tabindex="-1" id="page-title">${t("电脑操作")}</h1>
      <p>${t("AI 智能体控制台：下发任务后，智能体通过已连接的插件工具与工作流执行，工具操作执行前请求你的确认。")}</p>
      <p class="agent-state" role="status"><span class="agent-state-dot${connected && modelConfig.ready ? " is-live" : ""}"></span>
        <strong>${t(agentState[0])}</strong><span>${e(t(agentState[1]))}</span></p>
    </div>${button("plugins-refresh", t("刷新连接"), "refresh", "btn")}</div>` +
    `<div class="utility-hub agent-console">
      <ul class="utility-metrics" aria-label="${t("运行状态")}">
        ${[
          ["", "服务连接", "monitor", connected ? "已连接" : "未连接",
            connected ? "工作台服务已登录" : "登录后同步工作空间数据"],
          ["#models", "当前模型", "orbit", modelValue, modelNote],
          ["#plugins", "插件扩展", "puzzle", pluginValue, pluginNote],
          ["#automation", "自动化", "workflow", (state.workflows || []).length.toLocaleString(language), "已保存的工作流"],
          ["#todo", "待办任务", "list", (state.todos || []).filter(task => !task.done).length.toLocaleString(language), "尚未完成的任务"],
          ["#settings/version", "版本与更新", "refresh", sync?.versionText || "—", "当前工作台版本"],
        ].map(utilityMetric).join("")}
      </ul>
      <div class="agent-grid">
        <section class="utility-panel agent-command" aria-labelledby="agent-command-title">
          <h2 id="agent-command-title">${icon("send")}${t("任务指挥")}</h2>
          <label class="agent-task-label" for="computer-task-input">${t("把任务交给智能体")}</label>
          <textarea class="input agent-task-input" id="computer-task-input" rows="5" maxlength="20000"
            placeholder="${t("描述要完成的目标，例如：整理待办、查询仓库、运行工作流…")}"></textarea>
          <div class="agent-examples" aria-label="${t("示例任务")}">
            ${examples.map(text => button("computer-example", t(text), "", "agent-example",
              `data-text="${e(t(text))}"`)).join("")}
          </div>
          ${button("computer-start", t("交给智能体执行"), "play", "btn btn-primary agent-start")}
          <div class="agent-command-links">
            <a class="btn" href="#agent-collaboration">${icon("users")}${t("agent协作")}</a>
            <a class="btn" href="#workflows">${icon("workflow")}${t("工作流")}</a>
          </div>
          <p class="utility-note">${icon("shield")} ${t("任务在新对话中执行；涉及插件工具的操作会先列出具体调用，等你确认后才执行。")}</p>
        </section>
        <section class="utility-panel agent-stage" aria-labelledby="agent-stage-title">
          <div class="agent-stage-head">
            <h2 id="agent-stage-title">${icon("monitor")}${t("执行舞台")}</h2>
            ${iconButton("computer-stage-fullscreen", t("全屏"), "maximize")}
          </div>
          <div class="agent-screen">
            <div class="agent-screen-bar" aria-hidden="true"><span></span><span></span><span></span></div>
            <div class="agent-screen-body">
              ${icon("monitor")}
              <strong>${t("未连接桌面代理")}</strong>
              <p>${t("当前没有桌面画面流，智能体不直接控制你的电脑桌面；它通过已连接的插件工具与工作流完成任务。")}</p>
              <div class="agent-screen-actions">
                <a class="btn btn-tinted" href="#plugins">${icon("puzzle")}${t("连接插件")}</a>
                <a class="btn" href="#run-logs">${icon("list")}${t("执行日志")}</a>
              </div>
            </div>
          </div>
          <ul class="agent-checks">
            ${checkRow(connected, "工作台服务", connected ? "已登录，任务与记录真实同步" : "未连接，登录后可用")}
            ${checkRow(Boolean(modelConfig.ready), "智能体模型", modelConfig.ready ? modelValue : modelNote)}
            ${checkRow(toolReady, "插件工具", toolReady ? `${readyPlugins.length} 个插件就绪，可在对话中调用`
              : pluginConnections.length ? "插件已连接但当前不可在对话中调用，见插件扩展页" : "尚未连接插件工具")}
          </ul>
        </section>
        <section class="utility-panel agent-log" aria-labelledby="computer-history-title">
          <h2 id="computer-history-title">${icon("history")}${t("智能体状态与动作日志")}</h2>
          ${pluginConnections.length ? `<ul class="utility-rows">${pluginConnections.map(connection => `<li>
            <div class="utility-row"><span><strong>${e(connection.name)}</strong>
              <small>${connection.toolCount} ${t("项工具")}</small></span>
              <span class="agent-plugin-state${pluginReady(connection) ? " is-ready" : ""}">${
                !connection.enabled ? t("已停用") : connection.status === "connected" ? t("已连接") : t("连接异常")}</span>
            </div></li>`).join("")}</ul>` : ""}
          <h3 class="agent-log-title">${t("最近插件调用")}</h3>
          ${history.length ? `<ul class="utility-rows">${history.map(call => `<li>
            <div class="utility-row"><span><strong>${e(call.pluginName)}</strong>
              <small>${e(call.toolName)}</small></span>
              <span>${t(callStatus[call.status] || "已记录")} · <time datetime="${e(call.createdAt)}">${dateText(call.createdAt, true)}</time></span>
            </div></li>`).join("")}</ul>`
            : `<div class="utility-empty">${icon("puzzle")}
              <p>${t(sync?.authenticated ? "暂无插件调用记录" : "登录工作台后可以连接插件。")}</p>
              <a class="btn btn-tinted" href="#plugins">${icon("puzzle")}${t("连接插件")}</a></div>`}
          <p class="utility-note">${t("插件工具在对话中执行前会请求你的确认；连接与授权在插件扩展页管理。")}</p>
        </section>
      </div>
    </div>`;
}

let stageFullscreenReturn = null;
function closeStageFullscreen() {
  const overlay = document.querySelector(".agent-stage-fullscreen");
  if (!overlay) return;
  overlay.remove();
  if (document.fullscreenElement === overlay)
    Promise.resolve(document.exitFullscreen?.()).catch(() => {});
  stageFullscreenReturn?.focus?.();
  stageFullscreenReturn = null;
}
function openStageFullscreen(trigger) {
  const stage = trigger.closest(".agent-stage");
  if (!stage || document.querySelector(".agent-stage-fullscreen")) return;
  stageFullscreenReturn = trigger;
  const overlay = document.createElement("div");
  overlay.className = "agent-stage-fullscreen";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", t("执行舞台"));
  overlay.innerHTML = `<div class="agent-stage-fullscreen-head">
      <h2>${icon("monitor")}${t("执行舞台")}</h2>
      ${iconButton("computer-stage-fullscreen-close", t("退出全屏"), "minimize")}
    </div><div class="agent-stage-fullscreen-body"></div>`;
  const body = overlay.querySelector(".agent-stage-fullscreen-body");
  for (const selector of [".agent-screen", ".agent-checks"]) {
    const node = stage.querySelector(selector);
    if (node) body.append(node.cloneNode(true));
  }
  document.body.append(overlay);
  overlay.querySelector('[data-action="computer-stage-fullscreen-close"]')?.focus();
  // 真实全屏优先；API 不可用或被拒绝时，覆盖层本身铺满整个视口。
  try {
    Promise.resolve(overlay.requestFullscreen?.()).catch(() => {});
  } catch { /* 覆盖层兜底 */ }
}
document.addEventListener("fullscreenchange", () => {
  const overlay = document.querySelector(".agent-stage-fullscreen");
  if (!overlay) return;
  if (document.fullscreenElement === overlay) overlay.dataset.entered = "1";
  else if (overlay.dataset.entered) closeStageFullscreen();
});
function pluginReady(connection) {
  return Boolean(connection.enabled && connection.status === "connected" && connection.selectedCount > 0);
}
async function refreshPlugins(force = false) {
  if (!sync?.authenticated) return;
  if (pluginLoading) return pluginLoading;
  if (!force && Date.now() - pluginChecked < 15000) return;
  const cycle = chatAccountCycle;
  pluginChecked = Date.now();
  pluginLoading = (async () => {
    try {
      const data = await sync.request("/api/plugins");
      if (cycle !== chatAccountCycle || !sync.authenticated) return;
      if (!Array.isArray(data.connections) || data.connections.length > 8 || !Array.isArray(data.history)) throw new Error("插件列表响应无效。");
      const changed = !pluginsLoaded || JSON.stringify([pluginConnections, pluginHistory, pluginError]) !== JSON.stringify([data.connections, data.history, ""]);
      pluginConnections = data.connections;
      pluginHistory = data.history;
      pluginError = "";
      pluginsLoaded = true;
      const previousSelection = selectedPluginIds.size;
      for (const id of selectedPluginIds) if (!pluginConnections.some(connection => connection.id === id && pluginReady(connection))) selectedPluginIds.delete(id);
      document.querySelectorAll("[data-plugin-choice-label]").forEach(element => { element.textContent = selectedPluginIds.size ? t("插件") + " " + selectedPluginIds.size : t("插件"); });
      if (previousSelection !== selectedPluginIds.size) syncNewChatReasoning();
      if (changed && route().page === "plugins") { if (dialog.open || chatPending) pluginViewDirty = true; else render(); }
    } catch (error) {
      if (cycle !== chatAccountCycle) return;
      pluginError = error.status === 404 ? "当前服务端还没有插件接口，请先更新工作台前后端。" : error.message;
      pluginsLoaded = true;
      if (route().page === "plugins" && !dialog.open && !chatPending) render();
    } finally {
      if (cycle === chatAccountCycle) { pluginLoading = null; pluginChecked = Date.now(); }
    }
  })();
  return pluginLoading;
}
async function pluginRequest(endpoint, data = {}) {
  if (!sync?.authenticated || sync.mode !== "server") throw new Error("请先连接并登录工作台服务。");
  const cycle = chatAccountCycle, userId = sync.user?.id;
  const result = await sync.request(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, userId }), signal: AbortSignal.timeout(120000) });
  return cycle === chatAccountCycle && sync.authenticated ? result : null;
}
function pluginsPage() {
  const usable = sync?.mode === "server" && sync.authenticated;
  const disabled = usable && pluginsLoaded && !pluginError ? "" : "disabled";
  const chatProblem = usable ? pluginChatProblem() : "";
  const connections = pluginConnections.length ? `<section>
    ${section("我的连接", iconButton("plugins-refresh", "刷新连接", "refresh"))}
    <div class="plugin-connections">${pluginConnections.map(connection => {
      const target = `data-id="${e(connection.id)}"`;
      const connected = connection.enabled && connection.status === "connected";
      const label = !connection.enabled ? "已停用" : connected ? "已连接" : "连接异常";
      return `<article class="plugin-connection" data-plugin-id="${e(connection.id)}">
        <div class="plugin-connection-head">
          <span class="tile-icon tone-purple">${icon(connection.kind === "github" ? "code" : "puzzle")}</span>
          <div><h3>${e(connection.name)}</h3><p title="${e(connection.endpoint)}">${e(new URL(connection.endpoint).host)} · ${connection.toolCount} 项工具</p></div>
          <span class="plugin-state ${connected ? "is-connected" : ""}">${label}</span>
          ${rowActions("管理连接：" + connection.name,
            button("plugin-enable", connection.enabled ? "停用" : "启用", "", "btn btn-quiet", target),
            button("plugin-reconnect", "重新验证", "refresh", "btn btn-quiet", target),
            button("plugin-disconnect", "断开连接", "close", "btn btn-quiet menu-danger", target))}
        </div>
        ${connection.error ? `<p class="plugin-error">${e(connection.error)}</p>` : ""}
        <div class="plugin-connection-actions">
          ${button("plugin-use-chat", "在对话中使用", "chat", "btn btn-tinted",
            target + (pluginReady(connection) && !chatProblem ? "" : " disabled") +
            (chatProblem ? ` title="${e(chatProblem)}" aria-label="在对话中使用：${e(chatProblem)}"` : ""))}
          ${button("plugin-details", "查看工具", "", "btn btn-quiet", target)}
        </div>
      </article>`;
    }).join("")}</div>
  </section>` : "";
  const history = pluginHistory.length ? `<details class="plugin-recent summary-panel">
    <summary>最近调用 <span>${pluginHistory.length}</span></summary>
    <div class="plugin-history-list">${pluginHistory.map(call => `<div>
      <span><strong>${e(call.pluginName)}</strong><small>${e(call.toolName)}</small></span>
      <span>${({success:"已完成",error:"请求失败",unknown:"结果未确认",running:"执行中"})[call.status] || "已记录"}</span>
      <time datetime="${e(call.createdAt)}">${dateText(call.createdAt, true)}</time>
    </div>`).join("")}</div>
  </details>` : "";
  return heading("插件") +
    (pluginError ? `<div class="inline-alert">${notice(e(pluginError))}${button("plugins-refresh", t("重试"), "refresh", "btn")}</div>` : "") +
    (!usable ? notice("登录工作台后可以连接插件。") : !pluginsLoaded ? '<p class="loading-line" role="status">正在读取连接…</p>' :
      chatProblem && pluginConnections.length ? notice(e(chatProblem)) : "") +
    connections +
    `<section class="plugin-discover">
      ${section(t("连接插件"))}
      <div class="plugin-catalog">
        <article class="plugin-catalog-card">
          <span class="tile-icon tone-purple">${icon("code")}</span>
          <div><h3>GitHub</h3><p>仓库、Issue 与 Pull Request</p></div>
          ${button("plugin-connect-github", "连接 GitHub", "arrow", "btn btn-tinted", disabled)}
        </article>
        <article class="plugin-catalog-card">
          <span class="tile-icon tone-blue">${icon("puzzle")}</span>
          <div><h3>自定义 MCP</h3><p>通过地址添加远程工具</p></div>
          ${button("plugin-connect", "添加服务", "plus", "btn", disabled)}
        </article>
      </div>
    </section>` + history;
}
function pluginConnector(kind = "custom") {
  if (!sync?.authenticated || sync.mode !== "server") throw new Error("请先登录工作台。");
  const github = kind === "github";
  const name = `<label>连接名称<input class="input" name="name" maxlength="80" ${github ? "" : "required"} value="${github ? "GitHub" : ""}" /></label>`;
  const endpoint = `<label>MCP 地址<input class="input" name="endpoint" type="url" maxlength="2000" required value="${github ? "https://api.githubcopilot.com/mcp/" : ""}" ${github ? "readonly" : 'placeholder="https://example.com/mcp"'} /></label>`;
  const token = `<label id="plugin-token-label" ${github ? "" : "hidden"}>${github ? "GitHub 个人访问令牌" : "授权令牌"}<input class="input" name="token" type="password" maxlength="4096" autocomplete="off" spellcheck="false" data-plugin-secret ${github ? "required autofocus" : ""} /></label>`;
  openDialog(github ? "连接 GitHub" : "添加 MCP 服务",
    `<form id="plugin-connect-form" class="dialog-body" data-kind="${github ? "github" : "custom"}">
      ${github ? `<input type="hidden" name="authMode" value="bearer" />
        ${token}
        <a class="form-link" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">创建 GitHub 令牌 ↗</a>
        <details class="inline-details"><summary>连接信息</summary>${name}${endpoint}<p>令牌在服务端加密保存，加密密钥保存在服务端数据目录。</p></details>` :
        `${name}${endpoint}
        <label>授权方式<select class="input" name="authMode" id="plugin-auth-mode"><option value="none">无需令牌</option><option value="bearer">Bearer 令牌</option></select></label>
        ${token}
        <details class="inline-details"><summary>连接要求</summary><p>使用支持 Streamable HTTP 的 HTTPS 地址。令牌在服务端加密保存，加密密钥保存在服务端数据目录。</p></details>`}
      <p class="dialog-error" id="form-error" role="alert"></p>
      <div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit">连接并验证</button></div>
    </form>`);
}
async function pluginDetails(id) {
  const cycle = chatAccountCycle, hash = location.hash;
  const [connection] = await Promise.all([
    sync.request("/api/plugins/" + encodeURIComponent(id)), refreshModelConfig()]);
  if (cycle !== chatAccountCycle || hash !== location.hash) return;
  pluginDetailsCache.set(id, connection);
  const selected = new Set(connection.selectedTools);
  const chatProblem = pluginChatProblem();
  openDialog(connection.name + " · 可用工具",
    `<form id="plugin-tools-form" class="dialog-body" data-id="${e(id)}" data-revision="${connection.revision}">
    ${connection.tools.length ? searchField("plugin-tool-search", "搜索工具…", "") : ""}
    <p id="plugin-tool-empty" class="muted" role="status" hidden>没有匹配的工具</p>
    ${chatProblem ? notice(e(chatProblem) + " 当前只能取消已选工具，独立执行工具不受影响。") : ""}
    <fieldset class="plugin-tool-list"><legend>允许在对话中使用</legend>${connection.tools.map(tool => `<article class="plugin-tool-row" data-tool-name="${e(tool.name)}"><label><input type="checkbox" name="tools" value="${e(tool.name)}" ${selected.has(tool.name) ? "checked" : ""} ${chatProblem && !selected.has(tool.name) ? "disabled" : ""} /><span><strong>${e(tool.title || tool.name)}</strong>${tool.title && tool.title !== tool.name ? `<code>${e(tool.name)}</code>` : ""}${tool.description ? `<small>${e(tool.description)}</small>` : ""}</span></label>
      ${button("plugin-tool-open", "执行工具", "arrow", "btn", `data-id="${e(id)}" data-tool="${e(tool.name)}" ${connection.enabled && connection.status === "connected" ? "" : "disabled"}`)}</article>`).join("") || empty("puzzle", "暂无可用工具", "检查服务权限后重新验证连接。")}</fieldset>
    <p class="dialog-error" id="form-error" role="alert"></p><div class="dialog-actions">${button("close-dialog", t("关闭"), "", "btn")}<button class="btn btn-primary" type="submit">保存对话工具</button></div></form>`, "plugin-tools-dialog");
}
function toolExample(schema) {
  const result = Object.create(null);
  for (const name of (schema.required || []).slice(0, 15)) {
    const property = schema.properties?.[name] || {};
    result[name] = property.default ?? property.enum?.[0] ?? ({ string: "", integer: 0, number: 0, boolean: false, array: [], object: {} }[property.type] ?? "");
  }
  return JSON.stringify(result, null, 2);
}
function pluginToolEditor(id, name) {
  const connection = pluginDetailsCache.get(id), tool = connection?.tools.find(tool => tool.name === name);
  if (!connection || !tool) throw new Error("请先打开插件工具列表。");
  openDialog(connection.name + " · " + (tool.title || tool.name),
    `<form id="plugin-call-form" class="dialog-body" data-id="${e(id)}" data-tool="${e(name)}" data-revision="${connection.revision}" data-request-id="${uid("invoke")}"><details class="plugin-schema inline-details"><summary>参数说明</summary>${tool.description ? `<p>${e(tool.description)}</p>` : ""}<pre>${e(JSON.stringify(tool.inputSchema, null, 2))}</pre></details>
    <label>工具参数（JSON）<textarea class="input plugin-arguments" id="plugin-call-args" name="arguments" maxlength="40000" required spellcheck="false">${e(toolExample(tool.inputSchema))}</textarea></label>
    <p class="field-help">发送至 ${e(new URL(connection.endpoint).origin)}</p>
    <p class="dialog-error" id="form-error" role="alert"></p><div id="plugin-call-result" aria-live="polite"></div>
    <div class="dialog-actions">${button("close-dialog", t("关闭"), "", "btn")}${button("plugin-new-call", "准备新调用", "plus", "btn", "hidden data-new-call")}<button class="btn btn-primary" type="submit">执行工具</button></div></form>`);
}
async function pluginPicker() {
  const cycle = chatAccountCycle, hash = location.hash;
  await Promise.all([refreshPlugins(true), refreshModelConfig()]);
  if (cycle !== chatAccountCycle || hash !== location.hash) return;
  const connections = pluginConnections.filter(pluginReady);
  const chatProblem = pluginChatProblem();
  openDialog("选择对话插件",
    `<form id="plugin-picker-form" class="dialog-body">
    ${connections.length ? `<div class="plugin-picker-list">${connections.map(connection => `<label><input type="checkbox" name="plugins" value="${e(connection.id)}" ${selectedPluginIds.has(connection.id) ? "checked" : ""} ${chatProblem && !selectedPluginIds.has(connection.id) ? "disabled" : ""} /><span><strong>${e(connection.name)}</strong><small>${connection.selectedCount} 项工具可用于对话</small></span></label>`).join("")}</div>` : empty("puzzle", "暂无可用插件", "", '<a class="btn" href="#plugins">前往连接插件</a>')}
    ${chatProblem ? notice(e(chatProblem) + (selectedPluginIds.size ? " 请取消已选插件，或切换到支持工具调用的模型。" : "")) : ""}
    <p class="dialog-error" id="form-error" role="alert"></p><div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit" ${connections.length && (!chatProblem || selectedPluginIds.size) ? "" : "disabled"}>应用</button></div></form>`);
}

function truncateText(text, limit) {
  return text.length <= limit ? text : text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

function todoEditor(id = "", sourceMessage) {
  const todo = (state.todos || []).find(item => item.id === id);
  if (id && !todo) throw new Error("任务已不存在，请刷新后重试。");
  const sourceSessionId = todo?.sourceSessionId || sourceMessage?.sessionId || "";
  const source = state.sessions.find(item => item.id === sourceSessionId);
  const text = sourceMessage?.content.trim() || "";
  const firstLine = text.split(/\r?\n/, 1)[0].replace(/^(?:#{1,6}|[-+*])\s+/, "").trim();
  const title = todo?.title ?? truncateText(firstLine || (sourceMessage ? source?.title || "" : ""), 100);
  const notes = todo?.notes ?? truncateText(text, 2000);
  openDialog(t(todo ? "编辑任务" : "新建任务"),
    `<form id="todo-form" class="dialog-body" data-id="${e(id)}" data-source-session-id="${e(sourceSessionId)}">
    ${source ? `<div class="todo-form-source">${icon("chat")}<span>来自「${e(source.title)}」</span></div>` : ""}
    <label>${t("任务名称")}<input class="input" name="title" maxlength="100" required value="${e(title)}" autofocus /></label>
    <label>${t("截止日期")}<input class="input" name="dueDate" type="date" min="0001-01-01" max="9999-12-31" value="${e(todo?.dueDate || "")}" /></label>
    <label>${t("备注")}<textarea class="input" name="notes" maxlength="2000" placeholder="${t("选填")}">${e(notes)}</textarea></label>
    <p class="dialog-error" id="form-error" role="alert"></p><div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit">${t("保存任务")}</button></div></form>`);
}
async function handlePluginForm(form, data) {
  const cycle = chatAccountCycle, submit = form.querySelector('button[type="submit"]');
  const label = submit?.textContent;
  if (submit) { submit.disabled = true; submit.textContent = "正在处理…"; }
  try {
    if (form.id === "plugin-connect-form") {
      const value = await pluginRequest("/api/plugins/connect", { kind: form.dataset.kind,
        name: String(data.get("name")).trim() || (form.dataset.kind === "github" ? "GitHub" : ""), endpoint: String(data.get("endpoint")),
        authMode: String(data.get("authMode")), token: String(data.get("token") || "") });
      form.querySelector("[data-plugin-secret]").value = "";
      if (!value || cycle !== chatAccountCycle) return;
      await refreshPlugins(true);
      closeDialog();
      toast("已连接 " + value.name + "，发现 " + value.toolCount + " 项工具");
    } else if (form.id === "plugin-tools-form") {
      const value = await pluginRequest("/api/plugins/" + form.dataset.id + "/configure", {
        revision: Number(form.dataset.revision), selectedTools: data.getAll("tools").map(String) });
      if (!value || cycle !== chatAccountCycle) return;
      pluginDetailsCache.delete(form.dataset.id);
      await refreshPlugins(true);
      closeDialog();
      toast("对话工具选择已保存");
    } else if (form.id === "plugin-picker-form") {
      const ids = data.getAll("plugins").map(String);
      const chatProblem = ids.length ? pluginChatProblem() : "";
      if (chatProblem) throw new Error(chatProblem);
      if (ids.length > 4 || ids.some(id => !pluginConnections.some(connection => connection.id === id && pluginReady(connection))))
        throw new Error("请选择最多 4 个可用插件。");
      selectedPluginIds.clear();
      ids.forEach(id => selectedPluginIds.add(id));
      closeDialog();
      render();
      document.querySelector("#message-input")?.focus();
    } else if (form.id === "plugin-call-form") {
      let args;
      try { args = JSON.parse(String(data.get("arguments"))); } catch { throw new Error("请输入有效的 JSON 参数。"); }
      if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("工具参数必须是 JSON 对象。");
      form.dataset.sent = "true";
      form.querySelector("#plugin-call-args").readOnly = true;
      const value = await pluginRequest("/api/plugins/" + form.dataset.id + "/call", {
        toolName: form.dataset.tool, arguments: args, revision: Number(form.dataset.revision), requestId: form.dataset.requestId });
      if (!value || cycle !== chatAccountCycle) return;
      const status = ({ success: "工具执行完成", error: "工具请求失败", unknown: "操作结果未确认", running: "操作仍在执行" })[value.status] || "已记录调用";
      form.querySelector("#plugin-call-result").innerHTML = `<section class="plugin-result" data-call-status="${e(value.status)}"><h3>${status}</h3>
        ${value.error ? `<p>${e(value.error)}</p>` : ""}${value.result ? `<pre>${e(JSON.stringify(value.result, null, 2))}</pre>` : ""}
        ${value.status === "unknown" ? "<p>请先核对远端状态，再决定是否发起新的调用。</p>" : ""}</section>`;
      form.dataset.finished = "true";
      form.querySelector("[data-new-call]").hidden = false;
      await refreshPlugins(true);
    }
  } finally {
    if (submit?.isConnected) {
      submit.disabled = form.dataset.finished === "true";
      submit.textContent = form.dataset.sent === "true" && form.dataset.finished !== "true" ? "恢复结果" : label;
    }
  }
}
function pluginApprovalView(taskId, approval) {
  return `<section class="plugin-approval" aria-label="确认插件操作"><div class="plugin-approval-title">${icon("puzzle")}<strong>执行插件操作？</strong></div>
    ${approval.calls.map(call => `<details class="plugin-plan" open><summary>${e(call.pluginName)} · ${e(call.name)}</summary><small>${e(call.endpoint)}</small><pre>${e(JSON.stringify(call.arguments, null, 2))}</pre></details>`).join("")}
    <div class="plugin-approval-actions">${button("plugin-approve", "确认并执行", "check", "btn btn-primary", `data-id="${e(taskId)}"`)}
      ${button("plugin-reject", "取消操作", "", "btn", `data-id="${e(taskId)}"`)}</div></section>`;
}
function acceptPluginReply(taskId, result) {
  if (result.approval) {
    if (!Array.isArray(result.approval.calls) || !result.approval.calls.length || result.approval.calls.length > 4)
      throw new Error("插件确认信息无效，未执行操作。");
    pluginApprovals.set(taskId, result.approval);
    return;
  }
  pluginApprovals.delete(taskId);
  if (result.cancelled || result.interrupted) {
    mutate(next => {
      const task = next.tasks.find(task => task.id === taskId);
      if (task) { task.status = "failed"; task.error = String(result.message).slice(0, 500); task.pluginUncertain = Boolean(result.interrupted); }
    });
    return;
  }
  mutate(next => finishChat(next, taskId, result));
  if (result.finishReason === "length") toast("回复达到长度上限，可以发送“请继续”。");
}
async function waitPluginRun(value, cycle) {
  const until = Date.now() + 300000;
  while (value.processing) {
    if (cycle !== chatAccountCycle || !sync.authenticated) return null;
    if (typeof value.runId !== "string" || !/^agent_[a-f0-9]{32}$/.test(value.runId)) throw new Error("插件任务状态无效。");
    if (Date.now() > until) throw new Error("插件任务仍在处理，请恢复回复核对结果。");
    await new Promise(resolve => setTimeout(resolve, 1000));
    value = await sync.request("/api/plugin-runs/" + encodeURIComponent(value.runId));
  }
  return value;
}
async function answerPluginApproval(taskId, approve) {
  const approval = pluginApprovals.get(taskId), task = state.tasks.find(task => task.id === taskId);
  if (!approval || !task || chatPending) throw new Error("请先恢复当前插件任务状态。");
  const cycle = chatAccountCycle;
  chatPending = { taskId, sessionId: task.sessionId, pluginPhase: "executing" };
  render();
  try {
    const started = await pluginRequest("/api/plugin-runs/" + approval.runId + "/decide", { approvalId: approval.approvalId, approve });
    if (!started || cycle !== chatAccountCycle) return;
    const result = await waitPluginRun(started, cycle);
    if (!result || cycle !== chatAccountCycle) return;
    acceptPluginReply(taskId, result);
    await refreshPlugins(true);
  } catch (error) {
    if (cycle !== chatAccountCycle) return;
    pluginApprovals.delete(taskId);
    mutate(next => {
      const record = next.tasks.find(task => task.id === taskId);
      if (record) { record.status = "pending"; record.error = "请恢复回复核对插件结果：" + error.message.slice(0, 350); }
    });
    toast(error.message, true);
  } finally { if (cycle === chatAccountCycle) { chatPending = null; render(); } }
}

function historyResults() {
  const sessions = sortedConversations(historyQuery).filter(session => !historyPinned || session.pinned);
  const filtered = Boolean(historyQuery.trim()) || historyPinned;
  return (filtered ? `<p class="history-result-count">找到 ${sessions.length} 段对话</p>` : "") +
    conversationList(sessions, filtered);
}
function historyPage() {
  return heading("历史对话",
    button("export-history", t("导出对话"), "download", "btn")) +
    `<div class="toolbar">
      <div class="segmented" role="group" aria-label="${t("历史对话范围")}">
        ${button("history-scope", t("全部"), "", historyPinned ? "" : "active", `data-id="all" aria-pressed="${!historyPinned}"`)}
        ${button("history-scope", t("置顶"), "", historyPinned ? "active" : "", `data-id="pinned" aria-pressed="${historyPinned}"`)}
      </div>${searchField("history-search", t("搜索对话…"), historyQuery)}</div><div id="history-results" aria-live="polite">${historyResults()}</div>`;
}
const chatModeIcon = { single: "chat", group: "users", collaborate: "workflow" };
const chatClock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Shanghai" });
const chatDay = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeZone: "Asia/Shanghai" });

function chatSession() {
  return state.sessions.find(session => session.id === route().id);
}
function chatSetup(session = chatSession()) {
  return session ? session.chatSetup || emptyChatSetup : newChatSetup;
}
function saveChatSetup(session, setup) {
  if (!validateChatSetup(setup)) throw new Error("成员配置无效，请重新选择。");
  if (session) mutate(next => { next.sessions.find(item => item.id === session.id).chatSetup = setup; });
  else newChatSetup = setup;
  const key = chatDraftKey(session);
  if (setup.mode === "single" || !setup.members.some(member => member.modelKey === chatMentions.get(key))) chatMentions.delete(key);
  const selected = (roomTargets.get(key) || []).filter(value => setup.mode !== "single" && setup.members.some(member => member.modelKey === value));
  if (selected.length) roomTargets.set(key, selected); else roomTargets.delete(key);
}
function latestChatTask(session) {
  if (!session) return;
  if (chatPending?.sessionId === session.id) {
    const active = state.tasks.find(item => item.id === chatPending.taskId);
    if (active) return active;
  }
  return state.tasks.find(item => item.sessionId === session.id);
}
function roomModelKey(setup = chatSetup()) { return setup.singleKey ?? (state.settings.modelKey || ""); }
function respondingMembers(key) { return roomTargets.get(key) || (chatMentions.has(key) ? [chatMentions.get(key)] : []); }
function modelEntry(key) { return (modelConfig.models || []).find(model => model.key === key); }
function memberLabel(member) { return member.alias || modelEntry(member.modelKey)?.name || member.name || "模型"; }
function roomRun(session) { return roomRuns.get(latestChatTask(session)?.id); }
function chatMemberTools() { return { avatar: chatModelAvatar, button, iconButton, filePills: chatFilePills }; }
function chatMembers(session, setup = chatSetup(session)) {
  if (setup.mode === "single") {
    const key = roomModelKey(setup), model = activeModel(key);
    const selectedKey = key || modelConfig.defaultModelKey;
    const selected = modelEntry(selectedKey) || catalogModel(selectedKey);
    const previous = session?.messages.findLast(message =>
      message.role === "assistant" && !message.demo && (!key || message.author?.modelKey === key));
    if (!model.ready && !key && !previous) return [];
    const availability = selected?.availability || (model.ready ? "available" : "missing");
    const name = selected?.name || model.name || model.model || previous?.author?.name || previous?.model || "未配置模型";
    return [{ ...model, ...selected, modelKey: selected?.key || key || previous?.author?.modelKey,
      provider: selected?.provider || model.provider || previous?.author?.provider,
      name, version: selected?.id || model.model || previous?.model,
      ready: Boolean(model.ready && availability === "available"), availability,
      statusLabel: model.ready && availability === "available" ? "已配置" : modelAvailabilityLabel(selected || { availability }) }];
  }
  return setup.members.map(member => {
    const model = (modelConfig.models || []).find(item => item.key === member.modelKey);
    const catalog = catalogModel(member.modelKey);
    const previous = session?.messages.findLast(message => message.author?.modelKey === member.modelKey)?.author;
    const availability = catalog?.availability || (model ? "available" : "missing");
    const ready = Boolean(model && availability === "available");
    return { ...member, name: member.alias || catalog?.name || model?.name || model?.id || previous?.name || "未配置模型",
      provider: catalog?.provider || model?.provider || previous?.provider || "",
      version: catalog?.id || model?.id || "", ready, availability,
      statusLabel: ready ? "已配置" : modelAvailabilityLabel(catalog || { availability }) };
  });
}
function modelAvatarImage(source) {
  return source ? `<img class="model-brand-image" src="${e(source)}" alt="">` : "";
}
function syncChatAvatars() {
  const titleMembers = app.querySelector("#chat-title-members");
  if (titleMembers) {
    const session = chatSession();
    titleMembers.innerHTML = ChatTitleMembers(chatMembers(session), chatSetup(session).mode, chatModelAvatar);
  }
  const catalog = new Map((modelConfig.catalog || modelConfig.models || []).map(model => [model.key, model]));
  for (const container of app.querySelectorAll("[data-avatar-model]")) {
    const model = catalog.get(container.dataset.avatarModel);
    if (!model) continue;
    const source = modelAvatarSource(model);
    const image = container.querySelector(".model-brand-image");
    if ((image?.getAttribute("src") || "") === source) continue;
    image?.remove();
    if (source) container.insertAdjacentHTML("afterbegin", modelAvatarImage(source));
  }
}
function chatModelAvatar(name = "", provider = "", key = "", modelId = name) {
  const model = modelEntry(key) || modelConfig.catalog?.find(item => item.key === key) || { id: modelId, provider };
  const identity = `${name} ${provider}`.toLowerCase();
  let color = "violet", shape = "spark";
  if (/deepseek|深度求索/.test(identity)) { color = "blue"; shape = "waves"; }
  else if (/anthropic|claude/.test(identity)) { color = "coral"; shape = "sun"; }
  else if (/gemini|google/.test(identity)) { color = "violet"; shape = "diamond"; }
  else if (/openai|chatgpt|\bgpt|codex/.test(identity)) { color = "mint"; shape = "orbit"; }
  else if (/qwen|通义/.test(identity)) { color = "violet"; shape = "layers"; }
  else if (/grok|moonshot|kimi/.test(identity)) { color = "slate"; shape = "orbit"; }
  else if (identity.trim()) {
    const options = [["violet", "diamond"], ["blue", "waves"], ["mint", "orbit"], ["coral", "sun"], ["slate", "spark"]];
    const code = Array.from(identity).reduce((value, character) => (value * 31 + character.codePointAt(0)) >>> 0, 0);
    [color, shape] = options[code % options.length];
  }
  return `<span class="chat-model-avatar model-${color}" aria-hidden="true" ${key ? `data-avatar-model="${e(key)}"` : ""}>${modelAvatarImage(modelAvatarSource(model))}${icon(shape)}</span>`;
}
function chatConversationRows(session) {
  const sessions = sortedConversations(chatQuery).filter(item => conversationPage(item) === "chat" &&
    Boolean(item.archived) === (roomFilter === "archived") &&
    (["all", "archived"].includes(roomFilter) || (item.chatSetup?.mode || "single") === roomFilter));
  const draft = !session && !chatQuery.trim() && roomFilter !== "archived" &&
    (roomFilter === "all" || newChatSetup.mode === roomFilter) ? [{ id: "", title: t("新对话"), chatSetup: newChatSetup }] : [];
  return ConversationList({ items: [...draft, ...sessions], session, pending: id => state.tasks.find(task => task.sessionId === id),
    avatar: chatModelAvatar, members: chatMembers, icon, actions: item => chatSessionActions(item, { room: true }) });
}
function chatStepState(task, step, index) {
  if (chatPending?.taskId === task.id && chatPending.steps?.has(index)) return ["working", "回复中", '<span class="chat-step-spinner"></span>'];
  if (step.status === "success") return ["done", "已完成", icon("check")];
  if (step.status === "failed") return ["failed", "失败", icon("info")];
  if (step.error) return ["waiting", "待恢复", icon("history")];
  return ["waiting", "等待中", '<i class="chat-step-dot"></i>'];
}
function chatPlanFeedback(task) {
  if (task.status === "success") return "";
  const active = chatPending?.taskId === task.id;
  const steps = task.chatPlan.steps.map((step, index) => {
    if (step.status === "success") return "";
    const [status, text, mark] = chatStepState(task, step, index);
    return `<div class="chat-plan-feedback-row" data-status="${status}">${chatModelAvatar(step.name, step.provider, step.modelKey, step.model)}<div><strong>${e(step.name)}${step.role === "summary" ? " · 汇总" : ""}</strong>
      ${step.error ? `<small>${e(step.error)}</small>` : ""}</div><span class="chat-step-label">${mark}${text}</span>
      ${!active && step.status === "failed" ? button("chat-retry-step", t("重试"), "refresh", "chat-inline-action", `data-id="${e(task.id)}" data-step="${index}" aria-label="重试 ${e(step.name)}${step.role === "summary" ? " 汇总" : ""}"`) : ""}</div>`;
  }).join("");
  return `<section class="chat-plan-feedback" aria-label="回复状态">${steps}${!active && pendingChatSteps(task).length ?
    button("chat-resume-plan", "恢复回复", "history", "chat-inline-action", `data-id="${e(task.id)}"`) : ""}</section>`;
}
function chatProgress(session) {
  const snapshot = roomRun(session);
  if (snapshot) return CollaborationProgress(snapshot, button);
  const setup = chatSetup(session);
  const task = latestChatTask(session);
  if (task?.chatPlan?.mode !== "collaborate") {
    if (setup.mode !== "collaborate" || !setup.members.length) return "";
    const lead = chatMembers(session, setup).find(member => member.modelKey === setup.leadKey);
    return `<section class="chat-progress"><h3>协作流程</h3><ol><li>${icon("users")}<span>成员分工</span></li><li>${icon("layers")}<span>汇总答复<small>${e(lead.name)}</small></span></li></ol></section>`;
  }
  const { steps } = task.chatPlan;
  const complete = steps.filter(step => step.status === "success").length;
  return `<section class="chat-progress"><h3>协作进度 <span>${complete}/${steps.length}</span></h3><ol>${steps.map((step, index) => {
    const [status, text, mark] = chatStepState(task, step, index);
    return `<li data-status="${status}"><span class="chat-progress-mark">${mark}</span><span>${e(step.role === "summary" ? "汇总答复" : CHAT_ROLES[step.role])}<small>${e(step.name)}</small></span><span class="chat-step-text">${text}</span></li>`;
  }).join("")}</ol></section>`;
}
function chatMemberRows(session) {
  return AgentMemberCards({ members: chatMembers(session), mode: chatSetup(session).mode, run: roomRun(session), ...chatMemberTools() });
}
// 聊天空状态与新对话页共用的中心图标：双轨道环 + 星点 + 浮动动画，
// 样式与动态在 styles.css 的 .chat-hero 一套规则里，两处保持一模一样。
function chatHeroMark(mode = "single") {
  return `<div class="chat-hero" data-mode="${mode}" aria-hidden="true">
    <div class="chat-hero-orbit chat-hero-orbit-inner"></div>
    <div class="chat-hero-orbit"></div>
    <div class="chat-hero-node chat-hero-center">${mode === "single" ? productIcon("chat-hero-logo") : icon(chatModeIcon[mode])}</div>
    </div>`;
}
function chatWelcome(mode) {
  const title = { single: "今天想聊点什么？", group: "想和大家聊点什么？", collaborate: "想一起完成什么？" }[mode];
  return `<div class="chat-welcome">${chatHeroMark(mode)}<h2>${title}</h2></div>`;
}
function chatTranscript(session) {
  if (!session?.messages.length) return chatWelcome(chatSetup(session).mode);
  let previousDay;
  const today = chatDay.format(new Date());
  return session.messages.map(message => {
    const date = new Date(message.createdAt);
    const day = chatDay.format(date);
    const divider = previousDay === day ? "" : `<div class="chat-date"><time datetime="${e(message.createdAt)}">${day === today ? "今天" : e(day)}</time></div>`;
    previousDay = day;
    const { author } = message;
    const user = message.role === "user";
    const name = user ? "你" : author?.name || (message.demo ? "历史演示消息" : message.model);
    const role = author?.role === "summary" ? "汇总答复" : CHAT_ROLES[author?.role];
    return `${divider}<article class="message ${message.role}${author?.role === "summary" ? " message-summary" : ""}">
      ${user ? '<span class="chat-user-avatar" aria-hidden="true">我</span>' : chatModelAvatar(name, author?.provider, author?.modelKey, message.model || name)}
      <div class="message-body"><div class="message-label"><strong>${e(name)}</strong>${role ? `<span class="message-role">${e(role)}</span>` : ""}<time datetime="${e(message.createdAt)}">${chatClock.format(date)}</time></div>
      ${message.attachments?.length ? `<div class="chat-files chat-files-sent" role="group" aria-label="${t("消息附件")}">${chatFilePills(message.attachments)}</div>` : ""}
      ${message.artifacts?.length ? `<div class="chat-files chat-files-sent" role="group" aria-label="${t("已归档附件")}">${message.artifacts.map(file => button("view-material", `<span title="${e(file.name)}">${e(file.name)}</span>`, "file", "chat-file btn", `data-id="${e(file.id)}"`)).join("")}</div>` : ""}
      ${message.archiveWarning ? '<p class="metadata" role="status">部分文件未能保存到资料空间。</p>' : ""}
      <div class="message-content">${user ? `${message.mention ? `<strong class="message-mention">@${e(message.mention)}</strong> ` : ""}${e(message.content)}` : markdown(message.content)}</div>
      <div class="message-actions">${iconButton("copy-message", t("复制消息"), "copy", `data-id="${e(message.id)}"`)}${iconButton("message-to-todo", t("添加到任务"), "list", `data-id="${e(message.id)}"`)}${!user && !author ? iconButton("regenerate", t("重新生成"), "refresh", `data-id="${e(message.id)}"`) : ""}${iconButton("chat-delete-message", t("删除消息"), "trash", `data-id="${e(message.id)}"`)}</div></div></article>`;
  }).join("");
}
function chatSessionActions(session, { room = false, inRow = true } = {}) {
  if (!session) return "";
  const target = `data-id="${e(session.id)}"`;
  let label = t("会话操作");
  if (inRow) label = language === "en" ? `${label} for ${session.title}` : session.title + "的会话操作";
  return rowActions(label,
    button("rename-session", t("重命名对话"), "pen", "btn btn-quiet", target),
    button("export-session", t("导出会话"), "download", "btn btn-quiet", target),
    button("pin-session", t(session.pinned ? "取消置顶" : "置顶会话"), "pin", "btn btn-quiet", target),
    ...(room ? [button("room-favorite", t(session.favorite ? "取消收藏" : "收藏会话"), "star", "btn btn-quiet", target),
      button("room-archive", t(session.archived ? "恢复会话" : "归档会话"), "folder", "btn btn-quiet", target)] : []),
    button("delete-session", t("删除会话"), "trash", "btn btn-quiet menu-danger", target))
    .replace("<summary ", '<summary aria-haspopup="menu" aria-expanded="false" ');
}
function roomTranscript(session) {
  return MessageList(session, { ...chatMemberTools(), userName: accountView.displayName || t("你") }, chatWelcome(chatSetup(session).mode));
}
function chatMessagePanel(session, showWelcome = true, room = false) {
  const count = session?.messages.length || 0;
  const contents = room ? roomTranscript(session) : count || showWelcome ? chatTranscript(session) : "";
  return `<div class="messages${!count && showWelcome ? " chat-messages-empty" : ""}" id="messages" data-session-id="${e(session?.id || "")}" aria-label="${t("消息记录")}"><div class="chat-transcript">
    <div id="chat-message-list" data-count="${count}">${contents}</div>
    ${room ? `<div id="chat-live-answers">${LiveAnswers(roomRun(session), chatModelAvatar)}</div>` : ""}
    <div id="chat-request-status">${chatRequestNotice(session)}</div></div></div>`;
}
function newChatList(currentId, populated = true) {
  return NewChatSidebar({ currentId,
    sessions: populated ? sortedConversations().filter(item => conversationPage(item) === "new-chat") : [],
    projects: populated ? state.promptProjects || [] : [], folded: threadSections, icon, button, actions: chatSessionActions });
}
function renderNewChatList(currentId) {
  const populated = Boolean(threadsSidebar);
  return `<div class="new-chat-rail" data-populated="${populated}" hidden>${newChatList(currentId, populated)}
    <div class="sidebar-resize new-chat-list-resize" data-chat-list-resize role="separator" tabindex="0" aria-orientation="vertical"
      aria-controls="new-chat-list" aria-label="${t("调整对话侧栏宽度")}" aria-valuemin="${sidebarSizes.threads.min}" hidden></div>
  </div><button type="button" class="new-chat-list-backdrop" data-action="close-new-chat-list"
    aria-label="${t("关闭对话侧栏")}" tabindex="-1" hidden></button>`;
}
function newChatConversation(session) {
  if (session) return `<section class="new-chat new-chat-thread" aria-labelledby="page-title">
    <header class="new-chat-thread-header"><h1 id="page-title" tabindex="-1" title="${e(session.title)}">${e(session.title)}</h1>
      <button type="button" class="new-chat-model-link" data-action="new-chat-model-picker" aria-label="${t("选择模型")}">
        <span data-new-chat-model-name>${t("选择模型")}</span>${icon("down")}
      </button>
    </header>
    ${chatMessagePanel(session, false)}<div class="new-chat-followup">${MessageComposer(session, true)}</div>
  </section>`;
  return `<section class="new-chat new-chat-start" aria-labelledby="page-title">
    <div class="new-chat-stage"><div class="new-chat-content"><div class="new-chat-heading">${chatHeroMark()}
      <h1 id="page-title" tabindex="-1">${t("今天想聊点什么？")}</h1></div>
      ${MessageComposer(null, true)}
    </div></div>
    <section class="new-chat-model-rail" data-new-chat-model-rail data-paused="${newChatModelsPaused}" aria-label="${t("已接入模型")}" hidden></section>
  </section>`;
}
function chatPage() {
  const session = chatSession();
  const mode = chatSetup(session).mode;
  const members = chatMembers(session);
  const avatar = chatModelAvatar;
  const restore = session?.archived ? button("room-archive", t("恢复会话"), "history", "btn", `data-id="${e(session.id)}"`) : "";
  const actions = restore + (mode === "collaborate" ? chatSessionActions(session, { room: true, inRow: false }) : "");
  const memberExpanded = chatPanel === "members" || !roomMembersHidden;
  return AIChatLayout({
    panel: chatPanel, membersHidden: roomMembersHidden,
    sidebar: ConversationSidebar({ filter: roomFilter,
      list: chatConversationRows(session), search: searchField("chat-search", t("搜索聊天"), chatQuery), button, iconButton }),
    header: ChatHeader({ title: session?.title || t("新对话"), mode, panel: chatPanel, memberExpanded, members, avatar, actions, button, icon }),
    messages: chatMessagePanel(session, true, true),
    composer: session?.archived ? `<div class="room-archived-notice">${t("恢复会话后继续对话")}</div>` : MessageComposer(session, false),
    members: AgentMemberPanel({ members, mode, run: roomRun(session), progress: chatProgress(session), avatar, button, iconButton }),
  });
}
function refreshChatActivity(sessionId, updateTranscript = false) {
  const messages = document.querySelector("#messages");
  if (messages?.dataset.sessionId !== sessionId) return;
  const atEnd = messages.scrollHeight - messages.clientHeight - messages.scrollTop < 42;
  const session = chatSession(), room = route().page === "chat";
  const list = document.querySelector("#chat-message-list");
  const count = session?.messages.length || 0;
  if (updateTranscript || count !== Number(list.dataset.count)) {
    list.innerHTML = room ? roomTranscript(session) : chatTranscript(session);
    list.dataset.count = count;
    const rows = document.querySelector("#chat-session-list");
    if (rows) rows.innerHTML = chatConversationRows(session);
  }
  const set = (id, value) => {
    const element = document.getElementById(id);
    if (element && roomRendered.get(element) !== value) {
      roomRendered.set(element, value);
      element.innerHTML = value;
    }
  };
  set("chat-request-status", chatRequestNotice(session));
  set("chat-progress", chatProgress(session));
  if (room) {
    set("chat-live-answers", LiveAnswers(roomRun(session), chatModelAvatar));
    if (!document.activeElement?.closest("#chat-members-body")) set("chat-members-body", chatMemberRows(session));
  }
  if (atEnd) messages.scrollTop = messages.scrollHeight;
  syncComposerState();
}
function markRoomRead() {
  const session = chatSession();
  if (route().page !== "chat" || !session || !session.chatSeen || session.chatSeen >= session.updatedAt ||
    !sync?.authenticated || sync.conflict || document.hidden) return;
  mutate(next => { const item = next.sessions.find(value => value.id === session.id); item.chatSeen = item.updatedAt; });
}
function updateRoomPanels() {
  const layout = document.querySelector(".chat-center");
  if (!layout) return;
  const control = layout.querySelector(".chat-members-toggle");
  control.setAttribute("aria-expanded", String(layout.clientWidth > 910 ? !roomMembersHidden : chatPanel === "members"));
}
function collaborationRooms() {
  return sortedConversations().filter(session => !session.archived && chatSetup(session).mode === "collaborate").map(session => {
    const setup = chatSetup(session);
    const task = state.tasks.find(item => item.sessionId === session.id && item.chatPlan?.mode === "collaborate");
    const run = task && roomRuns.get(task.id);
    const steps = task?.chatPlan.steps || [];
    const stepStatus = (index, fallback = "pending") => run?.steps[index]?.status || steps[index]?.status || fallback;
    const summary = steps.find(step => step.role === "summary");
    const goal = session.messages.find(message => message.id === task?.userMessageId);
    const members = chatMembers(session).map(member => ({
      key: member.modelKey, name: member.name, model: member.version, provider: member.provider,
      lead: setup.leadKey === member.modelKey, role: CHAT_ROLES[member.role], assignment: member.assignment,
      status: stepStatus(steps.findIndex(step => step.modelKey === member.modelKey && step.role !== "summary")),
    }));
    return { id: session.id, title: session.title, goal: goal?.content || "", members,
      summaryStatus: stepStatus(steps.indexOf(summary)),
      summary: session.messages.find(message => message.id === summary?.messageId)?.content || "",
    };
  });
}
function roomCreateDialog(preferredMode = roomFilter) {
  openDialog(t("新建会话"), `<form id="room-create-form" class="dialog-body">
    <label>会话名称<input class="input" name="title" maxlength="80" placeholder="${t("新对话")}"></label>
    <label>对话模式<select class="input" name="mode">${Object.entries(CHAT_MODES).map(([mode, name]) =>
      `<option value="${mode}" ${preferredMode === mode ? "selected" : ""}>${e(name)}</option>`).join("")}</select></label>
    <p id="form-error" class="dialog-error" role="alert"></p><div class="dialog-actions">
    ${button("close-dialog", t("取消"), "", "btn")}<button type="submit" class="btn btn-primary">${t("新建会话")}</button></div></form>`);
}

function roomAgentEditor(key) {
  const setup = chatSetup();
  if (setup.mode === "single") throw new Error("请切换到群聊或协作后创建 Agent。");
  const member = setup.members.find(item => item.modelKey === key);
  const profile = chatProfile(member);
  const current = member && chatMembers(null, setup).find(item => item.modelKey === member.modelKey);
  const options = member ? [modelEntry(member.modelKey) || catalogModel(member.modelKey) ||
    { key: member.modelKey, name: memberLabel(member), id: current?.statusLabel || "未配置" }] :
    (modelConfig.models || []).filter(model => !setup.members.some(item => item.modelKey === model.key));
  if (!options.length) throw new Error("请先在服务端连接一个可添加的模型。");
  openDialog(member ? "配置 Agent" : "新建自定义 Agent", `<form id="room-agent-form" class="dialog-body" data-key="${e(key || "")}">
    ${current && !current.ready ? notice(`此成员当前${e(current.statusLabel)}，不能参与回复；可在成员列表中移除，或先在服务端完成配置。`) : ""}
    <label>使用模型<select class="input" name="modelKey">${options.map(model =>
      `<option value="${e(model.key)}">${e(model.name || model.id)} · ${e(model.id)}${current && !current.ready ? " · " + e(current.statusLabel) : ""}</option>`).join("")}</select></label>
    <div class="room-form-row"><label>显示名称<input name="alias" class="input" maxlength="60" value="${e(profile.alias)}" placeholder="跟随模型名称"></label>
    <label>角色<select name="role" class="input">${Object.entries(CHAT_ROLES).map(([id, name]) =>
      `<option value="${id}" ${member?.role === id ? "selected" : ""}>${e(name)}</option>`).join("")}</select></label></div>
    <label>能力与工作指令<textarea name="instruction" class="input" rows="3" maxlength="800" placeholder="例如：擅长评审数据库方案">${e(profile.instruction)}</textarea></label>
    <label>默认任务分工<input name="assignment" class="input" maxlength="200" value="${e(profile.assignment)}"></label>
    <label>可读取的对话<select name="history" class="input">
      ${[["shared", "共享的会话历史"], ["own", "用户消息和自己的回复"], ["latest", "仅本轮消息"]].map(([id, name]) =>
        `<option value="${id}" ${profile.history === id ? "selected" : ""}>${name}</option>`).join("")}</select></label>
    <label class="room-checkbox"><input type="checkbox" name="share" ${profile.share ? "checked" : ""}> 向其他成员共享此 Agent 的回复</label>
    ${setup.mode === "collaborate" ? `<label class="room-checkbox"><input type="checkbox" name="lead" ${setup.leadKey === key ? "checked" : ""}> 作为主控 Agent</label>` : ""}
    <p id="form-error" class="dialog-error" role="alert"></p><div class="dialog-actions">
      ${button("close-dialog", t("取消"), "", "btn")}<button type="submit" class="btn btn-primary">保存 Agent</button></div></form>`);
}

function roomTargetsDialog() {
  const session = chatSession(), selected = respondingMembers(chatDraftKey(session));
  const members = chatMembers(session).filter(member => member.ready);
  openDialog("选择回复成员", `<form id="room-targets-form" class="dialog-body">
    <p class="metadata">不勾选时由全体成员回复。</p><div class="room-target-list">
    ${members.map(member => `<label class="room-checkbox"><input type="checkbox" name="targets" value="${e(member.modelKey)}" ${selected.includes(member.modelKey) ? "checked" : ""}>
      ${chatModelAvatar(member.name, member.provider, member.modelKey, member.version || member.name)}<span>${e(member.name)}</span></label>`).join("")}</div>
    <div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button type="submit" class="btn btn-primary">应用</button></div></form>`);
}

function roomHistoryDialog(session, key) {
  const member = chatMembers(session).find(item => (item.modelKey || "") === key);
  if (!member) throw new Error("成员已不存在。");
  const replies = session?.messages.filter(item => item.role === "assistant" && item.demo !== true &&
    (item.author?.modelKey === key || !item.author && item.model === member.version)).slice(-20).reverse() || [];
  const latest = roomRun(session)?.steps.filter(item => item.modelKey === key && item.status !== "success") || [];
  openDialog(member.name + " · 执行记录", `<div class="dialog-body room-execution-history">
    ${latest.map(item => `<div><strong>${e(item.assignment)}</strong><p>${e(item.error || (item.status === "running" ? "运行中" : "等待执行"))}</p></div>`).join("")}
    ${replies.map(item => `<details><summary>${e(dateText(item.createdAt, true))} · ${e(item.model)} · 已完成</summary>
      <div class="message-content">${roomMarkdown(item.content)}</div></details>`).join("")}
    ${replies.length || latest.length ? "" : "<p>暂无执行记录</p>"}</div>`);
}

async function regenerateRoom(session, userMessage, member, replace = "", retry = null) {
  if (!session || !userMessage || session.archived || roomRuns.busy() || chatPending)
    throw new Error("请先完成当前回复，确认原消息仍在会话中。");
  await refreshModelConfig(true);
  if (route().id !== session.id || !sync?.authenticated) return;
  const key = member?.modelKey || roomModelKey(chatSetup(session)), model = activeModel(key);
  if (!model.ready) throw new Error("此模型未连接，请连接后重试。");
  if (hasImage(userMessage.attachments) && !model.imageInput) throw new Error("当前模型不支持识图。");
  const taskId = mutate(next => {
    if (next.tasks.length >= 1000) throw new Error("对话请求记录已达上限。");
    const task = { id: uid("task"), requestId: uid("request"), assistant: next.settings.model, ...(key ? { modelKey: key } : {}),
      roomOptions: { ...defaultRoomOptions, ...(retry ? { retry } : {}) }, userMessageId: userMessage.id,
      ...(replace ? { replaceMessageId: replace } : {}), ...(model.imageInput ? { imageInput: true } : {}),
      sessionId: session.id, title: userMessage.content.slice(0, 60), type: "重新生成",
      status: "pending", createdAt: new Date().toISOString() };
    if (key || modelConfig.defaultModelKey) task.agent = { ...chatProfile(member), modelKey: key || modelConfig.defaultModelKey,
      name: member?.name || model.name || model.model, provider: model.provider || "", role: member?.role || "",
      ...(member?.assignment ? { assignment: member.assignment.slice(0, 200) } : {}) };
    next.tasks.unshift(task);
    return task.id;
  });
  await roomRuns.start(taskId);
}

async function showChatTeam() {
  const from = route();
  await refreshModelConfig();
  if (route().page !== from.page || route().id !== from.id || from.page !== "chat") return;
  const session = chatSession();
  const setup = chatSetup(session);
  const catalog = modelConfig.models || [];
  if (setup.mode === "single") {
    openDialog(t("选择 AI 模型"), `<form id="room-model-form" class="dialog-body">
      <label>${t("模型")}<select class="input" name="modelKey">${aiModelOptions(roomModelKey(setup))}</select></label>
      ${!catalog.length && !modelConfig.ready ? button("connection-help", t("配置模型"), "arrow", "btn") : ""}
      <div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button type="submit" class="btn btn-primary">${t("保存")}</button></div>
    </form>`);
    return;
  }
  const mode = setup.mode;
  const selected = new Map(setup.members.map(member => [member.modelKey, member.role]));
  const defaultKey = roomModelKey(setup) || modelConfig.defaultModelKey;
  if (!selected.size && catalog.some(model => model.key === defaultKey)) selected.set(defaultKey, "analysis");
  const unavailable = chatMembers(session, { ...setup, mode }).filter(member => !member.ready)
    .map(member => ({ ...(catalogModel(member.modelKey) || {}), key: member.modelKey, name: member.name,
      provider: member.provider, id: member.version, availability: member.availability,
      statusLabel: member.statusLabel }));
  const choices = [...catalog.map(model => ({ ...model, availability: model.availability || "available",
    statusLabel: "已配置" })), ...unavailable];
  const roles = Object.entries(CHAT_ROLES);
  openDialog(mode === "collaborate" ? "协作成员" : "群聊成员", `<form id="chat-team-form" class="dialog-body" data-mode="${mode}">
    ${unavailable.length ? notice("已停用、待配置或已移除的成员不能继续参与回复；保存成员时会移除这些成员。") : ""}
    ${choices.length ? `<div class="chat-team-list">${choices.map((model, index) => {
      const name = model.name || model.id;
      const selectedRole = selected.get(model.key);
      const available = model.availability === "available";
      return `<div class="chat-team-option"><label><input type="checkbox" name="members" value="${e(model.key)}" data-name="${e(name)}" data-availability="${e(model.availability)}" ${selectedRole ? "checked" : ""} ${available ? "" : "disabled"}>
        ${chatModelAvatar(name, model.provider, model.key, model.id)}<span><strong>${e(name)}</strong><small>${e([model.provider, model.statusLabel].filter(Boolean).join(" · "))}</small></span></label>
        <select name="role-${e(model.key)}" class="input" aria-label="${e(name)} 的分工" data-role-for="${e(model.key)}" ${mode === "collaborate" ? "" : "hidden"}>${roles.map(([key, label]) =>
          `<option value="${key}" ${key === (selectedRole || roles[index % roles.length][0]) ? "selected" : ""}>${label}</option>`).join("")}</select></div>`;
    }).join("")}</div>` : button("connection-help", t("配置模型"), "plus", "chat-empty-members")}
    ${mode === "collaborate" && choices.length ? `<label class="chat-team-lead">汇总模型<select class="input" name="lead" data-lead="${e(setup.leadKey)}"></select></label>` : ""}
    <p class="dialog-error" id="form-error" role="alert"></p><div class="dialog-actions">
      ${button("chat-agent-edit", "新建自定义 Agent", "plus", "btn btn-quiet", catalog.length ? "" : "disabled")}
      ${button("close-dialog", t("取消"), "", "btn")}
      <button type="submit" class="btn btn-primary" ${choices.length ? "" : "disabled"}>保存成员</button></div></form>`, "chat-team-dialog");
  syncChatTeamForm(dialog.querySelector("#chat-team-form"));
}
function syncChatTeamForm(form) {
  const checks = [...form.querySelectorAll('[name="members"]')];
  const selected = checks.filter(input => input.checked && input.dataset.availability === "available");
  const keys = new Set(selected.map(input => input.value));
  checks.forEach(input => {
    input.disabled = input.dataset.availability !== "available" ||
      !input.checked && selected.length >= MAX_CHAT_MEMBERS;
  });
  form.querySelectorAll("[data-role-for]").forEach(select => { select.disabled = !keys.has(select.dataset.roleFor); });
  const lead = form.querySelector('[name="lead"]');
  if (lead) {
    const key = lead.value || lead.dataset.lead;
    lead.innerHTML = selected.map(input => `<option value="${e(input.value)}">${e(input.dataset.name)}</option>`).join("");
    if (keys.has(key)) lead.value = key;
    lead.disabled = !selected.length;
  }
}
function setChatPanel(panel, restoreFocus = true) {
  const layout = document.querySelector(".chat-layout");
  if (!layout) return;
  const previous = chatPanel;
  chatPanel = panel;
  layout.dataset.panel = panel;
  layout.querySelectorAll('[data-action="chat-open-panel"]').forEach(control => {
    control.setAttribute("aria-expanded", String(control.dataset.id === panel));
  });
  updateRoomPanels();
  if (panel) layout.querySelector(`.chat-${panel}-close`)?.focus();
  else if (restoreFocus && previous) layout.querySelector(`.chat-${previous}-toggle`)?.focus();
}
function mentionFragment(input) {
  const beforeCaret = input.value.slice(0, input.selectionStart);
  return beforeCaret.match(/(?:^|[\s，。；、])@([^\s@，。；、]{0,40})$/u)?.[1];
}
function updateMentionMenu(query, reset = true) {
  const menu = document.querySelector("#chat-mention-menu");
  if (!menu) return;
  const input = document.querySelector("#message-input");
  const toggle = document.querySelector('[data-action="chat-open-mention"]');
  const candidates = query === undefined ? [] : chatMembers(chatSession()).filter(member => member.ready &&
    `${member.name} ${member.provider}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  if (reset) mentionIndex = 0;
  menu.hidden = !candidates.length;
  toggle?.setAttribute("aria-expanded", String(candidates.length > 0));
  menu.innerHTML = candidates.map((member, index) => button("chat-mention", chatModelAvatar(member.name, member.provider, member.modelKey, member.version || member.name) + `<span>${e(member.name)}</span>`, "", "chat-mention-option",
    `id="chat-mention-option-${index}" data-id="${e(member.modelKey)}" role="option" aria-selected="${index === mentionIndex}" tabindex="-1"`)).join("");
  if (candidates.length) input.setAttribute("aria-activedescendant", `chat-mention-option-${mentionIndex}`);
  else input.removeAttribute("aria-activedescendant");
}
function setMention(key) {
  const session = chatSession();
  const input = document.querySelector(".chat-input textarea");
  if (!input || chatSetup(session).mode === "single") return;
  if (key && !chatMembers(session).some(member => member.ready && member.modelKey === key)) throw new Error("该成员已不可用。");
  const draftKey = input.form.dataset.draft;
  const fragment = mentionFragment(input);
  const start = input.selectionStart;
  const caret = key && fragment !== undefined ? start - fragment.length - 1 : start;
  if (key && fragment !== undefined) input.value = input.value.slice(0, caret) + input.value.slice(start);
  roomTargets.delete(draftKey);
  if (key) chatMentions.set(draftKey, key);
  else chatMentions.delete(draftKey);
  setChatPanel("", false);
  render();
  const updated = document.querySelector("#message-input");
  updated.focus({ preventScroll: true });
  updated.setSelectionRange(caret, caret);
}
function localAdminUrl(page) {
  // Native Windows releases use the management service on the loopback model bridge.
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  return loopback && sync?.version?.endsWith("-models-v1") ? `http://127.0.0.1:3100/#${page}` : "";
}
function showVersionNotice(version) {
  newServerVersion = version;
  const banner = document.querySelector("#sync-version");
  if (banner) banner.hidden = !version;
  homeControls.paintNotices();
}
function workspaceNavItem([id, label, name], page, primary = false, sidebar = "") {
  const title = t(sidebar === "automation" && id === "automation" ? "自动化总览" : label);
  const current = page === id;
  const settings = primary && id === "settings";
  const active = current || (primary && id !== "home" &&
    (settings ? settingsPages.includes(page) : pageSidebarPages[id]?.includes(page)));
  const status = current ? 'aria-current="page"' : "";
  const labelSpan = `<span class="sidebar-nav-label">${title}</span>`;
  if (id === "new-chat") return button("new-chat", labelSpan, name, "nav-link sidebar-new-chat",
    `aria-label="${title}" title="${title}" ${status} ${primary ? "" :
      'data-new-chat-list-trigger aria-controls="new-chat-list" aria-expanded="false" aria-keyshortcuts="ArrowRight"'}`);
  const hasSidebar = primary && Object.hasOwn(pageSidebarLabels, id);
  return `<a class="nav-link${settings ? " sidebar-settings" : ""}${active ? " active" : ""}" href="#${id}" aria-label="${title}" title="${title}"
    ${status} ${hasSidebar ? `data-page-sidebar-trigger="${id}" aria-controls="${id}-sidebar" aria-expanded="false"` : ""}>${icon(name)}${labelSpan}${
      hasSidebar && id !== "home" ? `<span class="sidebar-disclosure">${icon("chevron")}</span>` : ""}</a>`;
}

function workspaceSidebar(page) {
  return `<aside class="sidebar" id="sidebar" aria-label="${t("主导航")}">
    <div class="sidebar-header">
      <button type="button" class="brand brand-toggle" data-action="toggle-sidebar" data-menu-button
        aria-controls="sidebar" aria-expanded="true" aria-label="${t("收起侧边栏")}" aria-keyshortcuts="Control+Shift+S Meta+Shift+S">
        ${productIcon("brand-mark")}<span class="brand-name" aria-hidden="true">${productWordmark}</span>
        <span class="brand-toggle-hint" data-sidebar-toggle-label aria-hidden="true"></span>
      </button>
    </div>
    <nav aria-label="${t("工作空间导航")}">
      ${mainSidebarPages.map(item => workspaceNavItem(item, page, true)).join("")}
    </nav>
    <div class="sidebar-bottom">${planQuota.sidebarButton()}<div class="sidebar-settings-wrap">
      ${workspaceNavItem(nav.find(([id]) => id === "settings"), page, true)}
    </div></div>
  </aside>`;
}

function renderPageSidebar(kind, page, id) {
  const labels = pageSidebarLabels[kind];
  const [, title] = nav.find(([id]) => id === kind);
  const links = pageSidebarPages[kind].map(id => workspaceNavItem(nav.find(([key]) => key === id), page, false, kind)).join("");
  const header = kind === "home" ? `<header class="home-sidebar-heading">
      <span class="home-sidebar-title">${PRODUCT_NAME}</span>
      ${iconButton("open-search", t("搜索工作空间"), "search", 'data-sidebar-search aria-haspopup="dialog" aria-controls="dialog"')}
    </header>` : labels.group ? `<header class="page-sidebar-heading">
      <h2 class="page-sidebar-group-title">${t(labels.group)}</h2>
    </header>` : "";
  return `<aside class="page-sidebar" id="${kind}-sidebar" data-page-sidebar="${kind}" aria-label="${t(labels.label)}" hidden>
    ${header}
    ${kind === "settings" ? settingsView.navigation(page === "settings" ? id : null) :
      links ? `<nav class="page-sidebar-nav" aria-label="${t(title)}">${links}</nav>` : ""}
    <div class="sidebar-resize" data-${kind}-sidebar-resize role="separator" tabindex="0" aria-label="${t(labels.resize)}"
      aria-controls="${kind}-sidebar" aria-orientation="vertical" aria-valuemin="${sidebarSizes[kind].min}"></div>
  </aside><button type="button" class="page-sidebar-backdrop ${kind}-sidebar-backdrop" data-action="close-page-sidebar"
    aria-label="${t(labels.close)}" tabindex="-1" hidden></button>`;
}

function render() {
  const logoFocused = app.querySelector("[data-menu-button]") === document.activeElement;
  const settingsNavScroll = app.querySelector(".settings-navigation")?.scrollTop;
  finishSidebarDrag();
  const showCalls = app.querySelector(".plugin-recent")?.open;
  const previousMessages = app.querySelector("#messages");
  const previousTop = previousMessages?.scrollTop;
  const wasReading = previousMessages && previousMessages.scrollHeight - previousMessages.clientHeight - previousTop > 24;
  const textarea = document.querySelector("#message-input");
  const caret = textarea && textarea === document.activeElement ? [textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection] : null;
  if (textarea) drafts.set(textarea.form.dataset.draft, textarea.value);
  const current = route();
  const session = current.id && (current.page === "chat" || current.page === "new-chat") ? chatSession() : null;
  const page = session ? conversationPage(session) : current.page;
  if (page !== current.page) history.replaceState(history.state, "", conversationHref(session));
  newChatVoice.syncRoute(page === "new-chat" ? chatDraftKey(session, true) : null);
  if (page === "projects" && location.hash.startsWith("#prompts/")) {
    history.replaceState(history.state, "", current.id ? `#projects/${current.id}` : "#projects");
  }
  const pageLayout = { home: " main-home", creation: " main-creation", chat: " main-chat", "new-chat": " main-new-chat", usage: " main-usage", todo: " main-todo", automation: " main-automation", workflows: " main-flow", knowledge: " main-materials", "data-center": " main-data-center", settings: " main-settings", office: " main-office", computer: " main-utility", more: " main-utility" }[page] || "";
  // 满屏层只作用于非首页路由：首页不带满屏类名，首页增强层（home-enhance）不受影响。
  const fullbleed = page !== "home";
  applyTheme();
  setUiLanguage(state.settings.language);
  document.documentElement.lang = language;
  document.querySelector(".skip-link").textContent = t("跳到主要内容");
  const title = t(page === "settings" ? settingsView.label(current.id) : internalPageTitles[page] || nav.find((n) => n[0] === page)[1]);
  const project = page === "projects" ? promptProject(current.id) : null;
  document.title = [project?.name, title, sync?.lastStatus?.platform?.name || PRODUCT_NAME].filter(Boolean).join(" · ");
  document.body.classList.remove("sidebar-open");
  app.innerHTML = `<div class="app-shell">
    ${workspaceSidebar(page)}
    <div class="sidebar-resize" data-sidebar-resize role="separator" tabindex="0" aria-label="${t("调整侧边栏宽度")}"
      aria-controls="sidebar" aria-orientation="vertical" aria-valuemin="${sidebarSizes.primary.min}" hidden></div>
    <button type="button" class="sidebar-backdrop" data-action="close-menu" aria-label="${t("关闭侧边栏")}" tabindex="-1"></button>
    ${Object.keys(pageSidebarPages).map(kind => renderPageSidebar(kind, page, current.id)).join("")}
    <div class="workspace${fullbleed ? " workspace-fullbleed" : ""}${page === "office" ? " workspace-office" : ""}">
      <header class="topbar${page === "home" ? " topbar-home" : ""}">${page === "home" ? homeControls.header() : ""}</header>
      <div class="workspace-body">
        ${renderNewChatList(page === "new-chat" ? session?.id : undefined)}
        <main class="main${pageLayout}${fullbleed ? " main-fullbleed" : ""}" id="main" tabindex="-1"${fullbleed ? ` data-route="${page}"` : ""}>
          <div id="sync-conflict" class="sync-banner" ${sync?.conflict ? "" : "hidden"}>
            <span>${t("其他页面有新修改。本页内容已保留，请选择同步版本。")}</span>
            <button type="button" class="btn" data-action="export-all">${t("导出本页副本")}</button>
            <button type="button" class="btn" data-sync="use-server">${t("采用服务器版本")}</button>
            <button type="button" class="btn" data-sync="use-local">${t("保留本页内容")}</button>
          </div>
          <div id="sync-version" class="sync-banner" ${newServerVersion ? "" : "hidden"}>
            <span>${t("新版本已部署。你的输入仍保留，刷新即可使用。")}</span>
            <button type="button" class="btn" data-sync="reload">${t("刷新到新版本")}</button>
          </div>
          ${{ ...studioViews, home: homePage, creation: creationPage, usage: () => usage.render(), todo: todoPage, connectors: () => connectorsView.render(), plugins: pluginsPage,
            computer: computerPage, more: morePage, "data-center": dataCenterPage, projects: projectsPage, models: modelsPage, prompts: promptsPage, automation: () => automationView.renderOverview(), workflows: () => workflows.render(), knowledge: knowledgePage, tasks: historyPage, "recycle-bin": () => recycleView.render(), chat: chatPage, "new-chat": () => newChatConversation(session), settings: () => settingsView.render(current.id, state.settings.theme) }[page]()}
        </main>
      </div>
    </div>
  </div>`;
  if (showCalls && page === "plugins") app.querySelector(".plugin-recent")?.setAttribute("open", "");
  if (page === "knowledge" || page === "data-center") void refreshMaterials();
  if (page === "data-center") syncDataCenterChart();
  if (page === "recycle-bin") void recycleView.load();
  if (["home", "settings", "chat"].includes(page)) void accountView.load();
  syncSidebar();
  syncPageSidebar();
  if (!mobile.matches && hoverAvailable.matches) {
    const hovered = app.querySelector(`${pageSidebarTriggerSelector}:hover`);
    const kind = hovered && hoveredPageSidebar(hovered);
    if (kind && kind !== pageSidebarPreview && kind !== pageSidebarPinned) scheduleSidebarPreview(kind, true);
  }
  if (page === "new-chat") { syncNewChatTools(); newChatVoice.paint(); }
  if (page === "settings" && settingsNavScroll) app.querySelector(".settings-navigation").scrollTop = settingsNavScroll;
  if (logoFocused) app.querySelector("[data-menu-button]").focus({ preventScroll: true });
  workflows.mount();
  automationView.mount();
  creativeStudio.mount();
  officeHub.mount();
  connectorsView.mount();
  usage.mount();
  if (page === "chat") {
    updateRoomPanels();
    roomRuns.mount(latestChatTask(session));
    markRoomRead();
  }
  const messages = document.querySelector("#messages");
  if (messages) {
    const sameConversation = messages.dataset.sessionId === previousMessages?.dataset.sessionId;
    messages.scrollTop = sameConversation && wasReading ? previousTop : messages.scrollHeight;
  }
  const freshInput = document.querySelector("#message-input");
  if (caret && freshInput?.form.dataset.draft === textarea.form.dataset.draft) {
    freshInput.focus({ preventScroll: true });
    freshInput.setSelectionRange(...caret);
  }
  if (focusNewConversation === page) {
    focusNewConversation = "";
    requestAnimationFrame(() => {
      const current = route();
      if (current.page === page) document.querySelector("#message-input")?.focus();
    });
  }
  sync?.refreshStatus();
}

let confirmAction = null;
function openDialog(title, content, className = "") {
  if (!dialog.open) dialogOrigin = document.activeElement;
  dialog.className = className;
  dialog.innerHTML = `<div class="dialog-header"><h2 id="dialog-title">${e(title)}</h2>${iconButton("close-dialog", t("关闭弹窗"), "close")}</div>${content}`;
  if (!dialog.open) dialog.showModal();
}
function closeDialog() {
  const wasSearch = dialog.classList.contains("search-dialog");
  const wasAccount = dialog.querySelector(".account-editor, [data-login-records]");
  dialog.querySelectorAll("[data-plugin-secret]").forEach(input => { input.value = ""; });
  dialog.close();
  if (wasSearch || wasAccount) dialog.replaceChildren();
  confirmAction = null;
  if (pluginViewDirty && route().page === "plugins") {
    pluginViewDirty = false;
    render();
    document.querySelector("#page-title")?.focus();
  } else if (dialogOrigin?.getClientRects().length) dialogOrigin.focus();
  else if (wasSearch) app.querySelector("[data-menu-button]")?.focus();
}
function confirmDialog(title, description, label, fn) {
  confirmAction = fn;
  openDialog(
    title,
    `<div class="dialog-body"><p>${e(description)}</p><div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}${button("confirm", e(t(label)), "", "btn btn-danger")}</div></div>`,
  );
}
function conversationMenuFocus(id) {
  const page = route().page;
  let control;
  const threads = app.querySelector(".new-chat-rail:not([hidden])");
  const thread = threads?.querySelector(`[data-new-chat-session="${CSS.escape(id)}"]`);
  if (thread || (threads && !id) || page === "new-chat") {
    const section = thread?.closest("[data-new-chat-section]");
    control = section?.open ? thread.querySelector(".row-actions summary") : section?.querySelector("summary");
    if (!control?.getClientRects().length) control = threads?.querySelector(".new-chat-list-create");
    if (!control) control = currentThreadsTrigger() || app.querySelector("#page-title");
  } else if (page === "tasks") {
    control = app.querySelector(`[data-history-session="${CSS.escape(id)}"] summary`) || app.querySelector("#history-search");
  } else {
    control = app.querySelector(`[data-chat-session="${CSS.escape(id)}"] .row-actions summary`) ||
      app.querySelector(`.chat-header .row-actions:has([data-id="${CSS.escape(id)}"]) summary`);
    if (!control?.getClientRects().length) control = app.querySelector("#chat-search");
    if (!control?.getClientRects().length) control = app.querySelector(".chat-sessions-toggle");
  }
  control?.focus({ preventScroll: page === "tasks" });
}
function promptEditor(id = "", initial) {
  const saved = state.prompts.find(item => item.id === id);
  if (id && !saved) throw new Error("提示词已不存在。");
  const draft = saved || initial;
  const actions = `data-id="${e(id)}"`;
  const current = route();
  const projectId = !saved && current.page === "projects" ? promptProject(current.id)?.id || "" : "";
  openDialog(saved ? "编辑提示词" : "新建提示词",
    `<form id="prompt-form" class="dialog-body" ${actions} data-project-id="${e(projectId)}">
      <label>名称<input class="input" name="title" maxlength="80" required value="${e(draft?.title || "")}"></label>
      <label>分类<select class="input" name="category">${CATEGORIES.map(category => `<option ${draft?.category === category ? "selected" : ""}>${category}</option>`).join("")}</select></label>
      <label>一句话描述<input class="input" name="description" maxlength="200" value="${e(draft?.description || "")}" placeholder="选填"></label>
      <label>提示词内容<textarea class="input" name="content" maxlength="20000" required>${e(draft?.content || "")}</textarea></label>
      <p class="dialog-error" id="form-error" role="alert"></p>
      <div class="dialog-actions">${saved ? button("delete-prompt", t("删除"), "trash", "btn btn-danger", actions) +
        button("duplicate-prompt", "复制为新提示词", "copy", "btn btn-quiet", actions) : ""}
        ${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit">保存提示词</button></div>
    </form>`);
}
function projectEditor(id = "") {
  const project = promptProject(id);
  if (id && !project) throw new Error("项目已不存在。");
  openDialog(project ? "编辑项目" : "新建项目",
    `<form id="project-form" class="dialog-body" data-id="${e(id)}">
      <label>项目名称<input class="input" name="name" maxlength="${MAX_PROMPT_PROJECT_NAME}" value="${e(project?.name || "")}" required autofocus></label>
      <label>描述<textarea class="input project-description-input" name="description" maxlength="${MAX_PROMPT_PROJECT_DESCRIPTION}" rows="3" placeholder="选填">${e(project?.description || "")}</textarea></label>
      <p class="dialog-error" id="form-error" role="alert"></p>
      <div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit">保存项目</button></div>
    </form>`);
  dialog.querySelector('[name="name"]').focus();
}
function projectPromptPicker(id) {
  if (!promptProject(id)) throw new Error("项目已不存在。");
  openDialog("管理提示词", `<form id="project-prompts-form" class="dialog-body project-prompt-picker" data-id="${e(id)}">
    ${searchField("project-picker-search", t("搜索提示词…"), "")}
    <div class="project-prompt-choices" role="group" aria-label="选择项目内的提示词">
      ${state.prompts.map(prompt => `<label class="project-prompt-choice">
        <input type="checkbox" name="prompts" value="${e(prompt.id)}" ${prompt.projectIds?.includes(id) ? "checked" : ""}>
        <span>${e(prompt.title)}</span>${category(prompt.category)}
      </label>`).join("")}
      <p class="project-picker-empty" role="status" hidden>${t("没有匹配的提示词")}</p>
    </div>
    <p class="dialog-error" id="form-error" role="alert"></p>
    <div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit">保存选择</button></div>
  </form>`);
  dialog.querySelector("#project-picker-search").focus();
}
async function showMaterial(id) {
  const cycle = chatAccountCycle, path = location.hash;
  const available = await refreshMaterials(true);
  if (cycle !== chatAccountCycle || path !== location.hash || !sync.authenticated) return;
  if (!available) throw new Error(materialError || "资料暂时无法打开。");
  const item = materialItems.find(item => item.id === id);
  if (!item) throw new Error("资料已删除或不存在。");
  const fileUrl = materialUrl(id);
  let preview = "";
  if (item.kind === "image") preview = `<img class="material-preview" src="${fileUrl}" alt="${e(item.name)}">`;
  else if (item.kind === "video") preview = `<video class="material-preview" src="${fileUrl}" controls playsinline preload="metadata" aria-label="${e(item.name)}"></video>`;
  else if (item.size <= MAX_FILE_SIZE && ["text/plain", "text/markdown", "text/csv", "application/json"].includes(item.mime)) {
    const response = await apiFetch(materialPath(id), { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("资料无法打开。");
    const content = await response.text();
    preview = `<pre class="preview-text">${e(content)}</pre>`;
  }
  if (cycle !== chatAccountCycle || path !== location.hash || !sync.authenticated) return;
  const session = state.sessions.find(session => session.id === item.sessionId);
  const source = t(materialOrigins[item.simple ? "simple" : "chat"]);
  const [kind, glyph, tone] = materialKinds[item.kind] || materialKinds.file;
  if (!preview) preview = `<div class="material-preview-fallback material-tone-${tone}">${icon(glyph)}<span>${t(kind)}</span></div>`;
  openDialog(item.name, `<div class="dialog-body">
    <p class="metadata">${source} · ${e(session?.title || item.sessionTitle)} · ${materialSize(item.size)}</p>
    ${preview}<div class="dialog-actions">
    ${session ? `<a class="btn" href="${conversationHref(session)}">${icon("chat")}${t("查看来源")}</a>` : ""}
    <a class="btn btn-primary" href="${fileUrl}?download=1" download>${icon("download")}${t("下载")}</a></div></div>`, "material-dialog");
}
function showDocument(id) {
  const d = state.documents.find((d) => d.id === id);
  if (!d) return;
  openDialog(
    d.name,
    `<div class="dialog-body"><p>${e(d.tag)} · ${d.size} 字节</p>${d.kind === "text" ? `<pre class="preview-text">${e(d.content)}</pre><div class="dialog-actions">${button("copy-document", "复制文本", "copy", "btn", `data-id="${d.id}"`)}${button("download-document", "下载文本", "download", "btn", `data-id="${d.id}"`)}${button("attach-document", "带入对话", "chat", "btn btn-primary", `data-id="${d.id}"`)}</div>` : notice("此格式仅保存文件信息。可将正文转为 TXT 或 Markdown 后添加。")}</div>`,
  );
}
function showSearch(sidebar = false) {
  searchScope = "all";
  const filters = searchScopes.filter(([id]) => sidebar ? sidebarSearchFilters.has(id) : id !== "action");
  const scopes = `<div class="global-search-scopes" role="group" aria-label="${t("搜索范围")}">
      ${filters.map(([id, label]) => button("search-scope", t(sidebar && id === "document" ? "资料空间" : label),
        "", "global-search-scope", `data-id="${id}" aria-pressed="${id === searchScope}"`)).join("")}
    </div>`;
  const results = `<div class="search-results">
      <div id="global-results" role="listbox" aria-label="${t("搜索结果")}"></div>
      <p class="global-search-empty" data-search-empty hidden></p>
    </div>`;
  const help = sidebar ? "" : `<div class="search-help" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> ${t("选择")}</span><span><kbd>↵</kbd> ${t("打开")}</span><span><kbd>Esc</kbd> ${t("关闭")}</span></div>`;
  openDialog(
    t("搜索工作空间"),
    `<div class="global-search-input">${icon("search")}<input type="search" id="global-search" role="combobox"
      aria-label="${t("搜索任务、提示词、对话与资料")}" aria-controls="global-results" aria-expanded="false"
      aria-autocomplete="list" maxlength="100" placeholder="${t(sidebar ? "搜索宙桥…" : "搜索工作空间…")}" autocomplete="off" autofocus /></div>
    ${sidebar ? results + scopes : scopes + results}
    <span class="visually-hidden" data-search-status aria-live="polite"></span>${help}`,
    sidebar ? "search-dialog sidebar-search-dialog" : "search-dialog",
  );
  dialog.querySelector("#dialog-title").classList.add("visually-hidden");
  const input = dialog.querySelector("#global-search");
  updateSearch("");
  input.focus();
  if (sidebar) {
    const previousItems = materialItems;
    void refreshMaterials().then(ready => {
      if (ready && previousItems !== materialItems && dialog.open && input.isConnected) updateSearch(input.value);
    });
  }
}
function updateSearch(value) {
  const query = value.trim();
  const folded = query.toLocaleLowerCase();
  const words = folded.split(/\s+/);
  const matches = title => {
    const name = title.toLocaleLowerCase();
    return words.every(word => name.includes(word));
  };
  const sidebar = dialog.classList.contains("sidebar-search-dialog");
  const [,, kinds] = searchScopes.find(([id]) => id === searchScope);
  const showActions = searchScope === "all" || searchScope === "action";
  const commands = sidebar && !query && searchScope === "all" ? searchCommands.slice(0, 1) : searchCommands;
  const shortcuts = showActions ? commands.filter(item => matches(item.title) || (sidebar && matches(t(item.title))))
    .map(item => ({ ...item, title: sidebar ? t(item.title) : item.title, kind: "command" })) : [];
  if (sidebar && showActions && (matches("打开资料空间") || matches(t("打开资料空间")))) {
    shortcuts.push({ kind: "page", id: "knowledge", name: "folder", title: t("打开资料空间") });
  }
  if (showActions && query) {
    shortcuts.push(...nav.filter(([id, title]) => matches(title) && !shortcuts.some(item => item.id === id))
      .map(([id, title, name]) => ({ id, title, name, kind: "page" })));
    const exact = item => Number(item.title.toLocaleLowerCase() === folded);
    shortcuts.sort((a, b) => exact(b) - exact(a));
  }
  const records = searchWorkspace(state, query, { kinds, recent: true, limit: Infinity });
  const sessionIds = new Set(records.filter(item => item.kind === "session").map(item => item.id));
  const taskSessions = new Map(state.tasks.map(task => [task.id, task.sessionId]));
  const results = records.filter(item => {
    if (item.kind !== "task") return true;
    const sessionId = taskSessions.get(item.id);
    if (!sessionId || sessionIds.has(sessionId)) return false;
    sessionIds.add(sessionId);
    return true;
  }).slice(0, 30);
  const models = query && ["all", "model"].includes(searchScope) ? modelSquareModels()
    .filter(model => matches([model.name, model.id, model.provider].filter(Boolean).join(" "))).slice(0, 8)
    .map(model => ({ kind: "model", id: model.key || model.id, title: model.name || model.id,
      excerpt: model.provider || "", label: t("模型") })) : [];
  const agents = [];
  if (query && ["all", "agent"].includes(searchScope)) {
    for (const session of sortedConversations()) {
      if (session.archived || !["group", "collaborate"].includes(session.chatSetup?.mode)) continue;
      for (const member of chatMembers(session)) {
        if (matches([member.name, member.provider, member.version, member.assignment, CHAT_ROLES[member.role]].filter(Boolean).join(" "))) {
          agents.push({ kind: "agent", id: session.id, title: member.name,
            excerpt: session.title, label: t("智能体") });
        }
      }
      if (agents.length >= 8) break;
    }
  }
  let index = 0;
  const group = (label, items, heading = true) => items.length ? `<div class="global-search-group" role="group" aria-label="${label}">
    ${heading ? `<p aria-hidden="true">${label}</p>` : ""}
    ${items.map(item => `<button type="button" class="global-search-option" role="option" id="global-option-${index++}"
      aria-selected="false" tabindex="-1" data-action="search-result" data-kind="${item.kind}" data-id="${e(item.id)}">
      <span class="global-search-icon">${icon(item.name || searchIcons[item.kind])}</span>
      <span class="global-search-copy"><strong>${e(item.title)}</strong>${item.excerpt ? `<small>${e(item.excerpt)}</small>` : ""}</span>
      ${item.label ? `<span class="global-search-label">${e(item.label)}</span>` : icon("arrow")}
    </button>`).join("")}
  </div>` : "";
  const list = dialog.querySelector("#global-results");
  const actionResults = group(t("快捷操作"), shortcuts);
  const modelResults = group(t("模型"), models) + group(t("智能体"), agents.slice(0, 8));
  if (sidebar) {
    const attachments = ["all", "document"].includes(searchScope) ? materialItems
      .filter(item => matches(item.name)).slice(0, 8).map(item => {
        const [label, name] = materialKinds[item.kind] || materialKinds.file;
        return { kind: "material", id: item.id, title: item.name, label: t(label), name };
      }) : [];
    const items = [...results, ...attachments];
    list.innerHTML = actionResults + sidebarSearchGroups.map(([label, groupKinds]) =>
      group(t(label), items.filter(item => groupKinds.includes(item.kind)))).join("") +
      modelResults;
  } else {
    list.innerHTML = actionResults + modelResults + group(query ? "工作空间" : "最近更新", results);
  }
  const input = dialog.querySelector("#global-search");
  list.hidden = !index;
  input.setAttribute("aria-expanded", String(Boolean(index)));
  const emptyResult = dialog.querySelector("[data-search-empty]");
  emptyResult.hidden = Boolean(index);
  emptyResult.textContent = t(query ? "没有匹配结果" : "输入关键词搜索");
  dialog.querySelector("[data-search-status]").textContent = index
    ? (language === "en" ? `${index} results` : `${index} 个选项`) : emptyResult.textContent;
  dialog.querySelector(".search-results").scrollTop = 0;
  setSearchOption(list.querySelector('[role="option"]'));
}
function setSearchOption(option) {
  const input = dialog.querySelector("#global-search");
  dialog.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
  if (option) {
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
  } else input.removeAttribute("aria-activedescendant");
}
function draftChat(text, type = "AI 对话", page = "new-chat") {
  const key = chatDraftKey(null, page === "new-chat");
  const input = document.querySelector("#message-input");
  const usesDraft = input?.form.dataset.draft === key;
  const existing = usesDraft ? input.value : drafts.get(key) || "";
  const next = existing.trim() ? `${existing.trimEnd()}\n\n${text}` : text;
  if (next.length > 20000) throw new Error("草稿和带入的内容超过 20,000 字。请缩短内容后重试。");
  if (usesDraft) input.value = next;
  drafts.set(key, next);
  draftTypes.set(key, type);
  focusNewConversation = page;
  go(page);
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制到剪贴板");
  } catch {
    openDialog(
      "复制内容",
      `<div class="dialog-body"><p>浏览器未允许直接复制，请选中下方文本后复制。</p><textarea class="input" readonly aria-label="待复制的内容">${e(text)}</textarea></div>`,
    );
    dialog.querySelector("textarea").select();
  }
}
function download(filename, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportJSON(filename, value) {
  download(filename, JSON.stringify(value, null, 2));
  toast("已导出，请查看浏览器下载记录");
}
function syncPromptResults() {
  const target = document.querySelector("#prompt-results");
  if (target) {
    target.innerHTML = promptResults(target.dataset.projectId);
    const filters = document.querySelector("#prompt-tabs");
    if (filters) filters.innerHTML = tabs(
      ["全部", "已收藏", ...CATEGORIES],
      promptFilter,
      "prompt-filter",
    );
  }
}
function syncDocumentResults() {
  const target = document.querySelector("#document-results");
  if (target) {
    const items = storedDocuments();
    target.innerHTML = documentResults(items);
    const tabs = document.querySelector("#document-tabs");
    const markup = documentTabs(items);
    if (tabs.innerHTML !== markup) tabs.innerHTML = markup;
    const tags = document.querySelector("#document-tags");
    const tagMarkup = documentTags();
    if (tags.innerHTML !== tagMarkup) tags.innerHTML = tagMarkup;
  }
}
function queueFiles(files) {
  const cycle = chatAccountCycle;
  uploadQueue = uploadQueue.then(() => addFiles(files, cycle)).catch(error => toast(error.message, true));
  return uploadQueue;
}
async function addFiles(files, cycle) {
  if (cycle !== chatAccountCycle) return;
  let count = 0;
  const errors = [];
  for (const file of files) {
    if (cycle !== chatAccountCycle) return;
    try {
      if (file.size > MAX_FILE_SIZE) throw new Error("超过 1 MB");
      if (file.name.length > 300) throw new Error("文件名过长");
      if (state.documents.length >= 1000) throw new Error("资料数量已达上限");
      const text = /\.(txt|md|markdown|csv|json)$/i.test(file.name);
      const content = text ? await file.text() : "";
      if (cycle !== chatAccountCycle) return;
      if (
        content.length > MAX_FILE_SIZE ||
        state.documents.reduce((n, d) => n + d.content.length, 0) +
          content.length >
          MAX_DOCUMENT_CHARS
      )
        throw new Error("超出本地文本容量，请先导出并删除部分资料");
      if (text && content.includes("\u0000"))
        throw new Error("文件包含二进制内容，请使用 UTF-8 文本");
      mutate((next) =>
        next.documents.unshift({
          id: uid("document"),
          name: file.name,
          size: file.size,
          kind: text ? "text" : "metadata",
          content,
          tag: "未分类",
          createdAt: new Date().toISOString(),
        }),
      );
      count++;
    } catch (error) {
      errors.push(`${file.name}：${error.message}`);
    }
  }
  if (cycle !== chatAccountCycle) return;
  syncDocumentResults();
  const fileInput = document.querySelector("#file-input");
  if (fileInput) fileInput.value = "";
  if (errors.length)
    openDialog(
      "资料添加结果",
      `<div class="dialog-body"><p>已添加 ${count} 份资料。以下文件未保存：</p><div class="preview-text">${e(errors.join("\n"))}</div></div>`,
    );
  else if (count) toast(`已添加 ${count} 份资料`);
}
function sidebarWidthLimit(kind) {
  const { min, max } = sidebarSizes[kind];
  if (kind === "primary") return Math.min(max, Math.floor(innerWidth * .4));
  if (Object.hasOwn(pageSidebarLabels, kind)) {
    const primary = Number.parseInt(getComputedStyle(document.body).getPropertyValue("--sidebar-width"), 10);
    const available = document.documentElement.clientWidth - (mobile.matches ? 60 : primary + 320);
    return Math.max(min, Math.min(max, available));
  }
  const width = app.querySelector(".workspace")?.clientWidth || innerWidth;
  return Math.max(min, Math.min(max, Math.floor(width * .42), width - 320));
}
function resizeValue(handle, limit, width) {
  handle?.setAttribute("aria-valuemax", String(limit));
  handle?.setAttribute("aria-valuenow", String(width));
  handle?.setAttribute("aria-valuetext", `${width} ${t("像素")}`);
}
function currentSidebarWidth(kind, limit) {
  const { preferred, min } = sidebarSizes[kind];
  const width = (sidebarDrag?.kind === kind ? sidebarDrag.width : null) ?? preferred;
  return width === null ? null : Math.min(limit, Math.max(min, width));
}
function syncSidebarWidth() {
  if (!mobile.matches) {
    const root = document.documentElement;
    const limit = sidebarWidthLimit("primary");
    const width = currentSidebarWidth("primary", limit);
    if (width === null) root.style.removeProperty("--sidebar-expanded-width");
    else root.style.setProperty("--sidebar-expanded-width", `${width}px`);
    resizeValue(app.querySelector("[data-sidebar-resize]"), limit,
      width ?? Number.parseInt(getComputedStyle(root).getPropertyValue("--sidebar-default-width"), 10));
  }
  const panel = app.querySelector(openPageSidebarSelector);
  if (panel) {
    const kind = panel.dataset.pageSidebar;
    const limit = sidebarWidthLimit(kind);
    const width = currentSidebarWidth(kind, limit);
    panel.parentElement.style.setProperty("--page-sidebar-width", `${width}px`);
    resizeValue(panel.querySelector(".sidebar-resize"), limit, width);
  }
  const threads = app.querySelector(".workspace-body[data-threads-sidebar='docked']");
  if (threads) {
    const max = sidebarWidthLimit("threads");
    const width = currentSidebarWidth("threads", max);
    threads.style.setProperty("--threads-width", `${width}px`);
    resizeValue(threads.querySelector("[data-chat-list-resize]"), max, width);
  }
}
function saveSidebarWidth(width, kind) {
  const size = sidebarSizes[kind];
  size.preferred = Math.min(sidebarWidthLimit(kind), Math.max(size.min, Math.round(width)));
  try { localStorage.setItem(size.key, String(size.preferred)); } catch { /* The in-memory width still applies. */ }
  syncSidebarWidth();
}
function finishSidebarDrag(save = false) {
  if (!sidebarDrag) return;
  const { handle, pointerId, width, startWidth, kind } = sidebarDrag;
  sidebarDrag = null;
  if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
  if (save && width !== null && width !== startWidth) saveSidebarWidth(width, kind);
  else syncSidebarWidth();
  document.body.classList.remove("sidebar-resizing");
}
app.addEventListener("error", event => {
  if (event.target.matches("img.model-brand-image")) event.target.hidden = true;
}, true);

const conversationRails = "#new-chat-list, #chat-session-list";
function fitConversationActions(menu = app.querySelector(`:is(${conversationRails}) .row-actions[open]`)) {
  if (!menu?.open) return;
  const rail = menu.closest(conversationRails).getBoundingClientRect();
  const row = menu.parentElement.getBoundingClientRect();
  if (!row.height || row.bottom <= rail.top || row.top >= rail.bottom) {
    menu.open = false;
    menu.querySelector("summary")?.setAttribute("aria-expanded", "false");
    return;
  }
  const list = menu.querySelector(".row-action-list");
  const above = row.top - rail.top - 7;
  const below = rail.bottom - row.bottom - 7;
  const up = below < list.scrollHeight + 2 && above > below;
  menu.toggleAttribute("data-open-up", up);
  list.style.maxBlockSize = `${Math.max(0, Math.floor(up ? above : below))}px`;
}
function currentThreadsTrigger() {
  return app.querySelector(`${openPageSidebarSelector} ${threadsTriggerSelector}`);
}
function syncNewChatList() {
  const workspace = app.querySelector(".workspace-body");
  const parent = app.querySelector(openPageSidebarSelector);
  const trigger = currentThreadsTrigger();
  if (threadsSidebar && threadsSidebar.source !== parent?.dataset.pageSidebar) threadsSidebar = null;
  const drawer = threadsSidebar?.mode === "drawer";
  const rail = workspace.querySelector(".new-chat-rail");
  const restoreFocus = !threadsSidebar && rail.contains(document.activeElement);
  rail.hidden = !threadsSidebar;
  workspace.dataset.threadsSidebar = drawer ? "drawer" : threadsSidebar ? "docked" : "";
  workspace.querySelector(".new-chat-list-backdrop").hidden = !drawer;
  workspace.querySelector("[data-chat-list-resize]").hidden = !threadsSidebar || drawer;
  if (parent) parent.inert = drawer;
  const modalNavigation = drawer || (mobile.matches && (Boolean(parent) || document.body.classList.contains("sidebar-open")));
  workspace.querySelector(".main").inert = modalNavigation;
  const toolbar = workspace.querySelector(".home-toolbar");
  if (toolbar) {
    toolbar.inert = modalNavigation;
    if (modalNavigation) toolbar.querySelector("[data-home-menu][open]")?.removeAttribute("open");
  }
  for (const control of app.querySelectorAll(threadsTriggerSelector)) {
    control.setAttribute("aria-expanded", String(Boolean(threadsSidebar) && trigger === control));
  }
  syncSidebarWidth();
  updateRoomPanels();
  if (restoreFocus) (trigger || app.querySelector("#page-title"))?.focus({ preventScroll: true });
}
function openNewChatList(trigger, mode) {
  const source = trigger.closest("[data-page-sidebar]").dataset.pageSidebar;
  const rail = app.querySelector(".new-chat-rail");
  if (rail.dataset.populated === "false") {
    const current = route();
    rail.querySelector("#new-chat-list").outerHTML = newChatList(current.page === "new-chat" ? current.id : undefined);
    rail.dataset.populated = "true";
  }
  clearTimeout(threadsSidebarTimer);
  clearTimeout(pageSidebarTimer);
  threadsSidebar = { source, mode };
  syncNewChatList();
  if (mode !== "hover") app.querySelector(".new-chat-list-create").focus({ preventScroll: true });
}
function closeNewChatList(focus = false) {
  clearTimeout(threadsSidebarTimer);
  if (!threadsSidebar) return;
  const restoreTrigger = focus && threadsSidebar.mode !== "hover";
  threadsSidebar = null;
  if (sidebarDrag?.kind === "threads") finishSidebarDrag();
  syncNewChatList();
  if (restoreTrigger) currentThreadsTrigger()?.focus({ preventScroll: true });
}
function syncPageSidebar() {
  const kind = (!mobile.matches && pageSidebarPreview) || pageSidebarPinned;
  const active = app.querySelector(`[data-page-sidebar="${kind}"]`);
  const drawer = mobile.matches && Boolean(active);
  let focusTrigger;
  for (const panel of app.querySelectorAll("[data-page-sidebar]")) {
    const page = panel.dataset.pageSidebar;
    const visible = panel === active;
    const triggerSelector = `[data-page-sidebar-trigger="${page}"]`;
    if (!visible && !mobile.matches && panel.contains(document.activeElement)) {
      focusTrigger = app.querySelector(`#sidebar ${triggerSelector}`);
    }
    panel.hidden = !visible;
    panel.inert = false;
    app.querySelector(`.${page}-sidebar-backdrop`).hidden = !visible || !drawer;
    for (const trigger of app.querySelectorAll(triggerSelector)) {
      trigger.setAttribute("aria-expanded", String(visible));
    }
  }
  app.querySelector(".app-shell").classList.toggle("page-sidebar-open", Boolean(active));
  syncNewChatList();
  focusTrigger?.focus({ preventScroll: true });
}
function closePageSidebarPreview() {
  clearTimeout(pageSidebarTimer);
  if (!pageSidebarPreview) return;
  pageSidebarPreview = "";
  syncPageSidebar();
}
function closePageSidebar(restoreFocus = false) {
  clearTimeout(pageSidebarTimer);
  const panel = app.querySelector(openPageSidebarSelector);
  pageSidebarPinned = pageSidebarPreview = "";
  if (sidebarDrag && Object.hasOwn(pageSidebarLabels, sidebarDrag.kind)) finishSidebarDrag();
  syncPageSidebar();
  if (restoreFocus && panel) {
    const section = panel.dataset.pageSidebar;
    const trigger = mobile.matches ? (section === "settings" && route().page === "settings"
      ? ".settings-section-menu" : "[data-menu-button]") : `#sidebar [data-page-sidebar-trigger="${section}"]`;
    app.querySelector(trigger)?.focus({ preventScroll: true });
  }
}
function focusPageSidebar(page) {
  const current = page === "settings" && app.querySelector('#settings-sidebar [aria-current="page"]');
  (current || app.querySelector(`#${page}-sidebar .nav-link, [data-${page}-sidebar-resize]`))?.focus({ preventScroll: true });
}
function togglePageSidebar(page) {
  const current = route().page === page;
  if (!current && page === "settings" && mobile.matches) { go(page); return; }
  if (current && pageSidebarPinned === page && !pageSidebarPreview) { closePageSidebar(mobile.matches); return; }
  clearTimeout(pageSidebarTimer);
  pageSidebarPinned = page;
  pageSidebarPreview = "";
  if (!current) { go(page); return; }
  if (mobile.matches) setMenu(false, false);
  else syncPageSidebar();
  focusPageSidebar(page);
}
function syncSidebar() {
  const drawerOpen = mobile.matches && document.body.classList.contains("sidebar-open");
  const compact = !mobile.matches && sidebarCollapsed;
  const hidden = mobile.matches && !drawerOpen;
  const expanded = !compact && !hidden;
  document.body.classList.toggle("sidebar-collapsed", compact);
  const sidebar = document.querySelector("#sidebar");
  const toggle = document.querySelector("[data-menu-button]");
  const handle = app.querySelector("[data-sidebar-resize]");
  const focused = document.activeElement;
  const toggleHost = hidden ? app.querySelector(".topbar") : sidebar.querySelector(".sidebar-header");
  const moved = toggle.parentElement !== toggleHost;
  if (moved) {
    if (hidden) toggleHost.prepend(toggle);
    else toggleHost.append(toggle);
  }
  if (sidebarDrag && (mobile.matches && !Object.hasOwn(pageSidebarLabels, sidebarDrag.kind) || compact && sidebarDrag.kind === "primary")) finishSidebarDrag();
  handle.hidden = compact || mobile.matches;
  sidebar.inert = hidden;
  if ((moved && focused === toggle) || (hidden && sidebar.contains(focused)) || (handle.hidden && focused === handle))
    toggle.focus({ preventScroll: true });
  sidebar.setAttribute("aria-hidden", String(hidden));
  planQuota.syncSidebar(!hidden);
  syncPageSidebar();
  const label = t(expanded ? "收起侧边栏" : "展开侧边栏");
  toggle.setAttribute("aria-expanded", String(expanded));
  toggle.setAttribute("aria-label", label);
  toggle.querySelector("[data-sidebar-toggle-label]").textContent = label;
}
function setMenu(open, restoreFocus = true) {
  if (open && mobile.matches) {
    closeNewChatList();
    closePageSidebar();
    if (chatPanel) setChatPanel("", false);
    app.querySelector(".row-actions[open]")?.removeAttribute("open");
  }
  document.body.classList.toggle("sidebar-open", mobile.matches && open);
  syncSidebar();
  if (mobile.matches && open) app.querySelector("#sidebar nav .nav-link").focus();
  else if (restoreFocus) document.querySelector("[data-menu-button]").focus();
}
function toggleSidebar() {
  if (mobile.matches) setMenu(!document.body.classList.contains("sidebar-open"));
  else {
    sidebarCollapsed = !sidebarCollapsed;
    try { localStorage.setItem(SIDEBAR_VIEW_KEY, String(sidebarCollapsed)); } catch { /* Only the saved layout preference is optional. */ }
    syncSidebar();
  }
}

function startNewConversation(page = "new-chat") {
  if (mobile.matches) setMenu(false, false);
  closeNewChatList();
  const key = chatDraftKey(null, page === "new-chat");
  if (page === "chat") {
    newChatSetup = emptyChatSetup;
    chatMentions.delete(key);
    chatQuery = "";
  }
  chatPanel = "";
  drafts.delete(key);
  draftTypes.delete(key);
  chatDraftFiles.delete(key);
  chatFileLoads.delete(key);
  const input = document.querySelector("#message-input");
  if (input?.form.dataset.draft === key) input.value = "";
  focusNewConversation = page;
  go(page);
}

async function handleAction(target) {
  const { action, id } = target.dataset;
  if ((chatPending || roomRuns.busy()) && ['delete-session', 'import-backup'].includes(action)) throw new Error('模型正在回复，请等待完成后再修改会话记录。');
  const session = state.sessions.find((s) => s.id === route().id);
  switch (action) {
    case "toggle-sidebar":
      toggleSidebar();
      break;
    case "close-menu":
      setMenu(false);
      break;
    case "close-page-sidebar":
      closePageSidebar(true);
      break;
    case "open-search":
      showSearch(target.hasAttribute("data-sidebar-search"));
      break;
    case "creation-clear": {
      creationDrafts.delete(creationMode);
      render();
      app.querySelector("#creation-brief").focus();
      break;
    }
    case "creation-mode":
    case "creation-template": {
      if (!Object.hasOwn(creationModes, id)) return;
      creationMode = id;
      if (action === "creation-template") creationDrafts.set(id, t(creationModes[id].brief));
      render();
      if (action === "creation-template") app.querySelector("#creation-brief").focus();
      else app.querySelector(`.creation-mode[data-id="${id}"]`).focus({ preventScroll: true });
      break;
    }
    case "data-center-period": {
      const days = Number(id);
      if (![7, 30].includes(days) || dataCenterDays === days) break;
      dataCenterDays = days;
      for (const control of target.parentElement.querySelectorAll("button")) {
        const selected = control === target;
        control.classList.toggle("active", selected);
        control.setAttribute("aria-pressed", String(selected));
      }
      syncDataCenterChart();
      break;
    }
    case "close-new-chat-list":
      closeNewChatList(true);
      break;
    case "close-dialog":
      closeDialog();
      break;
    case "account-settings":
      await accountView.open(id);
      break;
    case "confirm": {
      const fn = confirmAction;
      if (fn && !target.disabled) {
        target.disabled = true;
        try {
          await fn();
          if (confirmAction === fn) closeDialog();
        } finally {
          target.disabled = false;
        }
      }
      break;
    }
    case "search-scope": {
      if (!searchScopes.some(([scope]) => scope === id)) break;
      searchScope = id;
      for (const control of dialog.querySelectorAll('[data-action="search-scope"]')) {
        control.setAttribute("aria-pressed", String(control.dataset.id === id));
      }
      const input = dialog.querySelector("#global-search");
      updateSearch(input.value);
      input.focus();
      break;
    }
    case "pin-session": {
      if (!state.sessions.some(conversation => conversation.id === id)) break;
      const pinned = mutate(next => {
        const item = next.sessions.find(conversation => conversation.id === id);
        item.pinned = !item.pinned;
        return item.pinned;
      });
      if (target.closest("#new-chat-list")) {
        render();
        conversationMenuFocus(id);
      } else if (route().page === "tasks") {
        app.querySelector("#history-results").innerHTML = historyResults();
        conversationMenuFocus(id);
      } else if (route().page === "new-chat") {
        render();
        conversationMenuFocus(id);
      } else {
        const list = app.querySelector("#chat-session-list");
        if (list) list.innerHTML = chatConversationRows(chatSession());
        const menuItem = app.querySelector('.chat-header [data-action="pin-session"]');
        if (menuItem?.dataset.id === id) menuItem.lastChild.textContent = t(pinned ? "取消置顶" : "置顶会话");
        conversationMenuFocus(id);
      }
      toast(pinned ? "置顶已提交，正在同步" : "取消置顶已提交，正在同步");
      break;
    }
    case "new-chat":
      startNewConversation();
      break;
    case "model-square-category":
      modelSquareCategory = id;
      app.querySelector("#model-square-tabs").innerHTML = modelSquareTabs();
      syncModelSquare();
      app.querySelector('[data-action="model-square-category"][aria-pressed="true"]')?.focus();
      break;
    case "model-square-clear":
      modelSquareCategory = "全部";
      modelSquareProvider = modelSquareQuery = "";
      render();
      app.querySelector("#model-square-search")?.focus();
      break;
    case "model-square-refresh": {
      const request = refreshModelConfig(true);
      syncModelSquare();
      await request;
      syncModelSquare(true);
      break;
    }
    case "model-square-use":
      if (!sync?.authenticated || !activeModel(id).ready) throw new Error("此模型当前不可用，请重新选择。");
      if (id !== (state.settings.modelKey || "")) mutate(next => { next.settings.modelKey = id; });
      focusNewConversation = "new-chat";
      go("new-chat");
      break;
    case "new-chat-model-picker": {
      const hash = location.hash, cycle = chatAccountCycle;
      await refreshModelConfig();
      if (hash !== location.hash || cycle !== chatAccountCycle) break;
      const models = connectedNewChatModels();
      if (!models.length) { go("models"); break; }
      const fallback = modelConfig.ready ? newChatModel("") : null;
      openDialog(t("选择模型"), modelPickerList(models, fallback, state.settings.modelKey || "", icon));
      break;
    }
    case "new-chat-select-model":
      if (!sync?.authenticated || !newChatModel(id).ready) throw new Error(t("此模型当前不可用，请重新选择。"));
      if (id !== (state.settings.modelKey || "")) mutate(next => { next.settings.modelKey = id; });
      closeDialog();
      render();
      app.querySelector("#message-input")?.focus({ preventScroll: true });
      break;
    case "new-chat-model-motion":
      newChatModelsPaused = !newChatModelsPaused;
      target.closest("[data-new-chat-model-rail]").dataset.paused = String(newChatModelsPaused);
      target.setAttribute("aria-pressed", String(newChatModelsPaused));
      target.title = t(newChatModelsPaused ? "继续模型滚动" : "暂停模型滚动");
      break;
    case "new-chat-effort-reset":
      saveReasoningEffort("auto");
      break;
    case "new-chat-dictation":
      newChatVoice.toggle("dictation");
      break;
    case "new-chat-voice":
      newChatVoice.toggle("voice");
      break;
    case "new-chat-voice-continue":
      newChatVoice.continue();
      break;
    case "room-create":
      roomCreateDialog();
      break;
    case "chat-filter":
      if (!Object.hasOwn(conversationFilters, id) && id !== "archived") break;
      roomFilter = roomFilter === id ? "all" : id;
      render();
      document.querySelector(`[data-action="chat-filter"][data-id="${id}"]`)?.focus({ preventScroll: true });
      break;
    case "room-favorite": {
      if (!state.sessions.some(item => item.id === id && !item.simple)) break;
      mutate(next => { const item = next.sessions.find(value => value.id === id); item.favorite = !item.favorite; });
      render();
      conversationMenuFocus(id);
      break;
    }
    case "room-archive": {
      if (!state.sessions.some(item => item.id === id && !item.simple)) break;
      if (roomRuns.busy() || chatPending) throw new Error("请先完成正在运行的请求。");
      const archived = mutate(next => {
        const item = next.sessions.find(value => value.id === id);
        item.archived = !item.archived;
        return item.archived;
      });
      if (session?.id === id) {
        roomFilter = "all";
        go("chat", archived ? "" : id);
      } else {
        render();
        conversationMenuFocus(id);
      }
      toast(archived ? "归档已提交，正在同步" : "恢复已提交，正在同步");
      break;
    }
    case "chat-agent-edit":
      roomAgentEditor(id);
      break;
    case "chat-member-remove": {
      if (roomRuns.busy()) throw new Error("请先完成当前回复。");
      const setup = chatSetup(session), members = setup.members.filter(member => member.modelKey !== id);
      saveChatSetup(session, { ...setup, members, leadKey: setup.leadKey === id ? members[0]?.modelKey || "" : setup.leadKey });
      render();
      break;
    }
    case "chat-member-history":
      roomHistoryDialog(session, id);
      break;
    case "chat-targets":
      roomTargetsDialog();
      break;
    case "chat-stop": {
      const run = roomRun(session);
      if (!chatRunning(run)) break;
      target.disabled = true;
      try { await roomRuns.stop(run.id); }
      finally { target.disabled = false; }
      break;
    }
    case "chat-run-resume":
      await roomRuns.start(id);
      break;
    case "chat-run-retry": {
      const run = roomRuns.get(id), task = state.tasks.find(item => item.id === id);
      if (!run || run.sessionId !== session?.id || !task) break;
      const step = run.steps[Number(target.dataset.step)];
      const user = session.messages.find(message => message.id === task.userMessageId);
      if (!step) break;
      await regenerateRoom(session, user, step, "", { taskId: run.id, index: step.index });
      break;
    }
    case "chat-quote": {
      const item = session?.messages.find(message => message.id === id), input = document.querySelector("#message-input");
      if (!item || !input) break;
      const quote = item.content.slice(0, 2400).split("\n").map(line => "> " + line).join("\n");
      input.value = (input.value ? input.value + "\n\n" : "") + quote + "\n\n";
      input.value = input.value.slice(0, 20_000);
      drafts.set(input.form.dataset.draft, input.value);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      syncComposerState();
      break;
    }
    case "chat-edit-message": {
      if (roomRuns.busy() || chatPending) throw new Error("请先完成当前回复。");
      const item = session?.messages.find(message => message.id === id && message.role === "user");
      if (!item) break;
      openDialog(t("编辑消息"), `<form id="room-message-form" class="dialog-body" data-id="${e(id)}">
        <label>消息<textarea name="content" class="input" required maxlength="20000" rows="7">${e(item.content)}</textarea></label>
        <p id="form-error" class="dialog-error" role="alert"></p><div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}
        <button type="submit" class="btn btn-primary">保存消息</button></div></form>`);
      break;
    }
    case "chat-view-reply": {
      const item = session?.messages.find(message => message.id === id && message.role === "assistant");
      if (item) openDialog(item.author?.name || item.model || "完整回答", `<article class="dialog-body room-full-reply"><div class="message-content">${roomMarkdown(item.content)}</div></article>`, "room-reply-dialog");
      break;
    }
    case "chat-delete-message": {
      if (roomRuns.busy() || chatPending) throw new Error("请先完成当前回复。");
      const item = session?.messages.find(message => message.id === id);
      if (!item) break;
      confirmDialog(t("删除这条消息？"), t(item.role === "user" ?
        "该消息和同轮回复将移入回收站。" : "这条回复将移入回收站。"), "删除消息", async () => {
        if (!await moveToRecycle({ type: "message", id, sessionId: session.id })) return;
        render();
        toast("已移入回收站");
      });
      break;
    }
    case "chat-team":
      await showChatTeam();
      break;
    case "chat-open-panel": {
      const layout = document.querySelector(".chat-layout");
      if (id === "members" && layout?.clientWidth > 910) {
        roomMembersHidden = !roomMembersHidden;
        layout.dataset.membersHidden = String(roomMembersHidden);
        target.setAttribute("aria-expanded", String(!roomMembersHidden));
      } else setChatPanel(chatPanel === id ? "" : id);
      break;
    }
    case "chat-close-panel":
      setChatPanel("");
      break;
    case "chat-open-mention": {
      const input = document.querySelector("#message-input");
      input.focus();
      updateMentionMenu(document.querySelector("#chat-mention-menu").hidden ? mentionFragment(input) ?? "" : undefined);
      break;
    }
    case "chat-mention":
      setMention(id);
      break;
    case "chat-clear-mention":
      setMention("");
      break;
    case "chat-resume-plan":
    case "chat-retry-step":
      if (chatPending || latestChatTask(session)?.id !== id) throw new Error("请先完成当前回复。");
      if (action === "chat-retry-step") mutate(next => retryChatPlanStep(next, id, Number(target.dataset.step)));
      await performChatPlan(id);
      break;
    case "new-todo":
      todoEditor();
      break;
    case "message-to-todo": {
      const message = session?.messages.find(item => item.id === id);
      if (!message) throw new Error("原消息已不存在，请刷新后重试。");
      todoEditor("", { sessionId: session.id, content: message.content });
      break;
    }
    case "edit-todo":
      todoEditor(id);
      break;
    case "toggle-todo": {
      const todo = (state.todos || []).find(item => item.id === id);
      if (!todo) throw new Error("任务已不存在。");
      mutate(next => setTodoDone(next, id, !todo.done));
      render();
      (document.querySelector('#todo-results [data-action="toggle-todo"][data-id="' + id + '"]') ||
        document.querySelector('#todo-tabs [aria-pressed="true"]'))?.focus();
      toast(todo.done ? "恢复待办已提交，正在同步" : "完成任务已提交，正在同步");
      break;
    }
    case "delete-todo": {
      const todo = (state.todos || []).find(item => item.id === id);
      if (!todo) break;
      confirmDialog("删除这项任务？", todo.title, "删除任务", () => {
        mutate(next => removeTodo(next, id));
        render();
        toast("任务删除已提交，正在同步");
      });
      break;
    }
    case "todo-filter":
      if (!todoFilters.some(([filter]) => filter === id)) break;
      todoFilter = id;
      render();
      document.querySelector('#todo-tabs [aria-pressed="true"]')?.focus();
      break;
    case "todo-clear": {
      let focus = '#todo-tabs [aria-pressed="true"]';
      if (todoQuery.trim()) focus = "#todo-search";
      else if (todoDateFilter !== "all") focus = "#todo-date-filter";
      todoFilter = "全部";
      todoDateFilter = "all";
      todoQuery = "";
      render();
      document.querySelector(focus)?.focus();
      break;
    }
    case "plugins-refresh":
      await refreshPlugins(true);
      render();
      break;
    case "computer-stage-fullscreen":
      openStageFullscreen(target);
      break;
    case "computer-stage-fullscreen-close":
      closeStageFullscreen();
      break;
    case "computer-example": {
      const input = document.querySelector("#computer-task-input");
      if (input) { input.value = target.dataset.text || ""; input.focus(); }
      break;
    }
    case "computer-start": {
      const input = document.querySelector("#computer-task-input");
      const text = input?.value.trim() || "";
      if (!text) { input?.focus(); throw new Error("请先输入要交给智能体的任务。"); }
      if (!sync?.authenticated || sync.mode !== "server")
        throw new Error("请先登录工作台，再下发任务。");
      const model = newChatModel();
      if (!model.ready) throw new Error(model.message || "请先配置模型，再下发任务。");
      const ready = pluginConnections.filter(pluginReady);
      if (ready.length && !pluginChatProblem()) {
        selectedPluginIds.clear();
        ready.slice(0, 4).forEach(connection => selectedPluginIds.add(connection.id));
      }
      startNewConversation();
      let tries = 0;
      const fill = () => {
        const composer = document.querySelector("#message-input");
        if (composer) {
          composer.value = text;
          composer.dispatchEvent(new Event("input", { bubbles: true }));
          composer.focus();
          composer.form?.requestSubmit();
          return;
        }
        if (++tries < 40) setTimeout(fill, 100);
      };
      fill();
      break;
    }
    case "plugin-connect":
      pluginConnector("custom");
      break;
    case "plugin-connect-github":
      pluginConnector("github");
      break;
    case "plugin-details":
      await pluginDetails(id);
      break;
    case "plugin-tool-open":
      pluginToolEditor(id, target.dataset.tool);
      break;
    case "plugin-picker":
      await pluginPicker();
      break;
    case "plugin-use-chat": {
      const connection = pluginConnections.find(connection => connection.id === id);
      if (!connection || !pluginReady(connection)) throw new Error("请先连接并启用此插件。");
      const chatProblem = pluginChatProblem();
      if (chatProblem) throw new Error(chatProblem);
      if (selectedPluginIds.size >= 4 && !selectedPluginIds.has(id)) throw new Error("最多同时选择 4 个对话插件。");
      selectedPluginIds.add(id);
      focusNewConversation = "new-chat";
      go("new-chat");
      break;
    }
    case "plugin-enable": {
      const connection = pluginConnections.find(connection => connection.id === id);
      if (!connection) break;
      const value = await pluginRequest("/api/plugins/" + id + "/configure", { revision: connection.revision, enabled: !connection.enabled });
      if (!value) break;
      await refreshPlugins(true);
      render();
      break;
    }
    case "plugin-reconnect": {
      const value = await pluginRequest("/api/plugins/" + id + "/refresh");
      if (!value) break;
      pluginDetailsCache.delete(id);
      await refreshPlugins(true);
      render();
      toast("已重新验证插件连接");
      break;
    }
    case "plugin-disconnect": {
      const connection = pluginConnections.find(connection => connection.id === id);
      if (!connection) break;
      confirmDialog("断开插件连接？", "将移除“" + connection.name + "”的本机连接与保存的凭据，保留历史调用记录。", "断开连接", async () => {
        const value = await pluginRequest("/api/plugins/" + id + "/disconnect");
        if (!value) return;
        selectedPluginIds.delete(id);
        pluginDetailsCache.delete(id);
        await refreshPlugins(true);
        toast("插件连接已断开");
      });
      break;
    }
    case "plugin-new-call": {
      const form = document.querySelector("#plugin-call-form");
      if (!form) break;
      form.dataset.requestId = uid("invoke");
      delete form.dataset.sent;
      delete form.dataset.finished;
      form.querySelector("#plugin-call-args").readOnly = false;
      form.querySelector("#plugin-call-result").innerHTML = "";
      form.querySelector("#form-error").textContent = "";
      form.querySelector('button[type="submit"]').disabled = false;
      form.querySelector('button[type="submit"]').textContent = "执行工具";
      form.querySelector("[data-new-call]").hidden = true;
      form.querySelector("#plugin-call-args").focus();
      break;
    }
    case "plugin-approve":
      await answerPluginApproval(id, true);
      break;
    case "plugin-reject":
      await answerPluginApproval(id, false);
      break;
    case "new-document":
      closeDialog();
      go("knowledge");
      break;
    case "favorite": {
      const p = state.prompts.find((p) => p.id === id);
      if (!p) break;
      mutate((next) => {
        next.prompts.find((p) => p.id === id).favorite = !p.favorite;
      });
      if (["prompts", "projects"].includes(route().page)) {
        syncPromptResults();
        (app.querySelector(`[data-action="favorite"][data-id="${CSS.escape(id)}"]`) ||
          app.querySelector('[data-action="prompt-filter"][aria-pressed="true"]'))?.focus();
      } else render();
      toast(p.favorite ? "取消收藏已提交，正在同步" : "收藏已提交，正在同步");
      break;
    }
    case "prompt-filter":
      promptFilter = id;
      syncPromptResults();
      app.querySelector(`[data-action="prompt-filter"][data-id="${CSS.escape(id)}"]`)?.focus();
      break;
    case "prompt-clear":
      if (id) projectPromptQuery = "";
      else {
        promptFilter = "全部";
        promptQuery = "";
      }
      render();
      app.querySelector(id ? "#project-prompt-search" : "#prompt-search")?.focus();
      break;
    case "project-clear":
      projectQuery = "";
      render();
      app.querySelector("#project-search")?.focus();
      break;
    case "new-project":
      projectEditor();
      break;
    case "edit-project":
      projectEditor(id);
      break;
    case "project-prompts":
      projectPromptPicker(id);
      break;
    case "delete-project": {
      const project = promptProject(id);
      if (!project) break;
      confirmDialog("删除项目？", `删除“${project.name}”后，提示词仍保存在提示词库中。`, "删除项目", () => {
        mutate(next => removePromptProject(next, id));
        projectQuery = "";
        go("projects");
        toast("项目删除已提交，正在同步");
      });
      break;
    }
    case "refresh-materials":
      await refreshMaterials(true);
      break;
    case "material-filter":
      materialType = id;
      documentFilter = "全部";
      syncDocumentResults();
      app.querySelector('[data-action="material-filter"][aria-pressed="true"]')?.focus();
      break;
    case "material-view": {
      if (id !== "grid" && id !== "list") break;
      materialView = id;
      for (const control of app.querySelectorAll('[data-action="material-view"]'))
        control.setAttribute("aria-pressed", String(control.dataset.id === id));
      const items = app.querySelector(".material-items");
      if (items) items.dataset.view = id;
      break;
    }
    case "document-clear":
      materialType = materialOrigin = "all";
      documentFilter = "全部";
      documentQuery = "";
      render();
      app.querySelector("#document-search")?.focus();
      break;
    case "new-prompt":
      promptEditor();
      break;
    case "view-prompt":
      promptEditor(id);
      break;
    case "duplicate-prompt": {
      const fields = new FormData(target.closest("form"));
      promptEditor("", {
        title: truncateText(String(fields.get("title")).trim(), 77) + " 副本",
        category: String(fields.get("category")),
        description: String(fields.get("description")),
        content: String(fields.get("content")),
      });
      break;
    }
    case "use-prompt": {
      const p = state.prompts.find((p) => p.id === id);
      if (p) {
        if (dialog.open) closeDialog();
        draftChat(p.content, p.category);
        toast("提示词已带入，可补充背景后发送");
      }
      break;
    }
    case "delete-prompt": {
      const p = state.prompts.find((p) => p.id === id);
      if (!p) break;
      const scope = p.projectIds?.length ? "提示词库和所属项目" : "提示词库";
      confirmDialog(
        "删除提示词？",
        `“${p.title}”将从${scope}删除。`,
        "删除提示词",
        () => {
          mutate((next) => {
            next.prompts = next.prompts.filter((p) => p.id !== id);
          });
          render();
          toast("提示词删除已提交，正在同步");
        },
      );
      break;
    }
    case "history-scope":
      historyPinned = id === "pinned";
      render();
      app.querySelector('[data-action="history-scope"][aria-pressed="true"]')?.focus();
      break;
    case "history-clear":
      historyPinned = false;
      historyQuery = "";
      render();
      app.querySelector("#history-search")?.focus();
      break;
    case "rename-session": {
      const record = state.sessions.find(item => item.id === id);
      if (!record) throw new Error("这段对话已不存在。");
      openDialog(t("重命名对话"),
        `<form id="session-name-form" class="dialog-body" data-id="${e(id)}"><label>对话名称<input class="input" name="title" maxlength="80" required autofocus value="${e(record.title)}"></label>
          <p class="dialog-error" id="form-error" role="alert"></p><div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit">保存名称</button></div></form>`);
      break;
    }
    case "open-session":
      go(conversationPage(state.sessions.find(item => item.id === id)), id);
      break;
    case "delete-session":
      confirmDialog(
        t("删除这段对话？"),
        t("这段对话及其消息将移入回收站。"),
        "删除会话",
        async () => {
          if (!await moveToRecycle({ type: "session", id })) return;
          drafts.delete(id);
          draftTypes.delete(id);
          chatDraftFiles.delete(id);
          chatFileLoads.delete(id);
          chatMentions.delete(id);
          roomTargets.delete(id);
          const input = document.querySelector("#message-input");
          if (input?.form.dataset.draft === id) input.value = "";
          const current = route();
          if (["new-chat", "chat"].includes(current.page) && current.id === id) go(current.page);
          else {
            render();
            conversationMenuFocus(current.id);
          }
          toast("已移入回收站");
        },
      );
      break;
    case "export-session": {
      const s = state.sessions.find((s) => s.id === id);
      if (s) exportJSON(`${PRODUCT_NAME}-会话.json`, s);
      break;
    }
    case "copy-message": {
      const m = session?.messages.find((m) => m.id === id);
      if (m) await copy(m.content);
      break;
    }
    case "regenerate": {
      if (chatPending || !session) throw new Error('请等待当前回复完成。');
      if (route().page === "chat") {
        const index = session.messages.findIndex(message => message.id === id && message.role === "assistant");
        if (index < 0 || session.messages[index].demo) break;
        const user = session.messages.slice(0, index).findLast(message => message.role === "user");
        const answer = session.messages[index];
        const member = answer.author && (chatMembers(session).find(item => item.modelKey === answer.author.modelKey) || answer.author);
        const task = state.tasks.find(item => item.sessionId === session.id && item.chatPlan?.steps.some(step => step.messageId === id));
        const indexInPlan = task?.chatPlan.steps.findIndex(step => step.messageId === id);
        const retry = task?.roomOptions && indexInPlan >= 0 ? { taskId: task.id, index: indexInPlan } : null;
        await regenerateRoom(session, user, member, id, retry);
        break;
      }
      const latest = latestChatTask(session);
      if (latest?.chatPlan && latest.status === "pending") throw new Error("请先恢复本轮回复，或发送新的消息。");
      const index = session.messages.findIndex(message => message.id === id && message.role === 'assistant');
      if (index < 0 || session.messages[index].author) break;
      const user = session.messages.slice(0, index).findLast(message => message.role === 'user');
      if (!user) break;
      const selected = newChatRequest(state.settings.modelKey || "", state.settings.reasoningEffort, selectedPluginIds.size > 0);
      const imageInput = selected.model.imageInput === true;
      if (hasImage(user.attachments) && !imageInput) throw new Error("发送图片需要支持识图的模型。");
      const taskId = mutate(next => {
        if (next.tasks.length >= 1000) throw new Error('对话请求记录已达上限，请先清理历史。');
        const task = { id: uid('task'), requestId: uid('request'), assistant: next.settings.model, ...(selected.modelKey ? { modelKey: selected.modelKey } : {}),
          ...(selected.reasoningEffort ? { reasoningEffort: selected.reasoningEffort } : {}),
          ...(selectedPluginIds.size ? { pluginIds: [...selectedPluginIds] } : {}), userMessageId: user.id, replaceMessageId: id, sessionId: session.id,
          ...(imageInput ? { imageInput } : {}), title: user.content.slice(0, 60), type: '重新生成', status: 'pending', createdAt: new Date().toISOString() };
        next.tasks.unshift(task); return task.id;
      });
      await performChat(taskId); break;
    }
    case "retry-chat":
    case "resume-chat": {
      if (chatPending) throw new Error('请等待当前回复完成。');
      mutate(next => {
        const task = next.tasks.find(item => item.id === id);
        if (!task) throw new Error('请求记录不存在。');
        if (action === 'retry-chat') {
          const user = session?.messages.find(message => message.id === task.userMessageId);
          const selected = newChatRequest(next.settings.modelKey || "", session?.simple ? next.settings.reasoningEffort : undefined, Boolean(task.pluginIds?.length));
          const imageInput = selected.model.imageInput === true;
          if (hasImage(user?.attachments) && !imageInput) throw new Error("发送图片需要支持识图的模型。");
          task.requestId = uid('request');
          if (selected.modelKey) task.modelKey = selected.modelKey;
          else delete task.modelKey;
          if (selected.reasoningEffort) task.reasoningEffort = selected.reasoningEffort;
          else delete task.reasoningEffort;
          if (imageInput) task.imageInput = true;
          else delete task.imageInput;
        }
        task.status = 'pending'; delete task.error; delete task.pluginUncertain;
      });
      await performChat(id); break;
    }
    case "upload":
      document.querySelector("#file-input")?.click();
      break;
    case "view-material":
      await showMaterial(id);
      break;
    case "delete-material": {
      const item = materialItems.find(item => item.id === id);
      if (!item) break;
      const cycle = chatAccountCycle, userId = sync.user.id;
      confirmDialog(t("删除这份资料？"), item.name + " · " + t("这份资料将移入回收站。"), "删除资料", async () => {
        if (cycle !== chatAccountCycle) return;
        await sync.request(materialPath(id), { method: "DELETE", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId }) });
        if (cycle !== chatAccountCycle) return;
        await materialRequest;
        if (cycle !== chatAccountCycle) return;
        materialItems = materialItems.filter(item => item.id !== id);
        syncDocumentResults();
        void refreshMaterials(true);
        toast("已移入回收站");
      });
      break;
    }
    case "view-document":
      showDocument(id);
      break;
    case "delete-document": {
      const document = state.documents.find(item => item.id === id);
      if (!document) break;
      confirmDialog(t("删除这份资料？"), document.name + " · " + t("这份资料将移入回收站。"), "删除资料", async () => {
        if (!await moveToRecycle({ type: "document", id })) return;
        documentFilter = "全部";
        syncDocumentResults();
        toast("已移入回收站");
      });
      break;
    }
    case "document-tag": {
      const document = state.documents.find(item => item.id === id);
      if (!document) throw new Error("这份资料已不存在。");
      openDialog(t("编辑资料"),
        `<form class="dialog-body" id="tag-form" data-id="${e(id)}">
          <label>名称<input class="input" name="name" required maxlength="300" value="${e(document.name)}"></label>
          <label>标签名称<input class="input" name="tag" required maxlength="30" value="${e(document.tag)}"></label>
          <p class="dialog-error" id="form-error" role="alert"></p><div class="dialog-actions">${button("close-dialog", t("取消"), "", "btn")}<button class="btn btn-primary" type="submit">保存资料</button></div>
        </form>`);
      break;
    }
    case "download-document": {
      const record = state.documents.find(item => item.id === id && item.kind === "text");
      if (record) download(record.name, record.content, "text/plain;charset=utf-8");
      break;
    }
    case "copy-document": {
      const d = state.documents.find((d) => d.id === id);
      if (d) await copy(d.content);
      break;
    }
    case "chat-upload":
      document.querySelector("#chat-upload-input")?.click();
      break;
    case "chat-remove-file": {
      const key = target.closest("form").dataset.draft;
      const files = draftFiles(key).filter((_, index) => index !== Number(target.dataset.index));
      if (files.length) chatDraftFiles.set(key, files);
      else chatDraftFiles.delete(key);
      updateChatFiles(key);
      (document.querySelector('#chat-draft-files [data-action="chat-remove-file"]') ||
        document.querySelector('[data-action="chat-upload"]:enabled') || document.querySelector("#message-input"))?.focus();
      break;
    }
    case "attach": {
      const docs = state.documents.filter((d) => d.kind === "text");
      openDialog(
        "添加背景资料",
        `<div class="dialog-body">${docs.length ? docs.map((d) => button("attach-document", e(d.name), "file", "search-result", `data-id="${e(d.id)}" data-current-chat`)).join("") : empty("folder", "还没有可用的文本资料", "先在资料空间添加 TXT、Markdown、CSV 或 JSON。", button("new-document", "前往资料空间", "arrow", "btn"))}</div>`,
      );
      break;
    }
    case "attach-document": {
      const d = state.documents.find((d) => d.id === id && d.kind === "text");
      if (!d) break;
      const input = target.hasAttribute("data-current-chat") ? document.querySelector(".chat-input textarea") : null;
      const text = input?.value.trim() ? `${input.value}\n\n资料：${d.name}\n${d.content}` : `请根据以下资料回答我的问题。\n问题：\n\n资料：${d.name}\n${d.content}`;
      if (text.length > 20000)
        throw new Error("资料文本超过对话长度限制，请在预览中复制需要的段落。");
      closeDialog();
      if (input) {
        input.value = text;
        drafts.set(input.form.dataset.draft, text);
        syncComposerState();
        input.focus();
        return;
      }
      draftChat(text, "资料讨论");
      toast("资料文本已带入新对话，未发送给模型");
      break;
    }
    case "search-result": {
      const kind = target.dataset.kind;
      const query = dialog.querySelector("#global-search").value.trim();
      closeDialog();
      switch (kind) {
        case "command": searchCommands.find(item => item.id === id)?.run(); break;
        case "page": if (nav.some(([page]) => page === id)) go(id); break;
        case "model": {
          const model = modelSquareModels().find(item => (item.key || item.id) === id);
          if (model) {
            modelSquareCategory = "全部";
            modelSquareProvider = model.provider || "";
            modelSquareQuery = model.name || model.id;
            go("models");
          }
          break;
        }
        case "agent": go("chat", id); break;
        case "prompt": promptEditor(id); break;
        case "document": showDocument(id); break;
        case "material": await showMaterial(id); break;
        case "todo": todoEditor(id); break;
        case "session":
        case "task": {
          const sessionId = kind === "session" ? id : state.tasks.find(item => item.id === id)?.sessionId;
          if (sessionId) go(conversationPage(state.sessions.find(item => item.id === sessionId)), sessionId);
          break;
        }
      }
      break;
    }
    case "theme":
      if (["light", "dark", "glass", "system"].includes(id)) {
        mutate((next) => {
          next.settings.theme = id;
        });
        render();
        app.querySelector(`.theme-choice[data-id="${id}"]`)?.focus({ preventScroll: true });
      }
      break;
    case "recycle-page":
      if (!recycleView.restoring && /^\d+$/.test(id)) await recycleView.reload(Number(id));
      break;
    case "recycle-retry":
      await recycleView.reload();
      break;
    case "recycle-restore":
      await recycleView.restoreItem(id);
      break;
    case "export-all":
      exportJSON(language === "en" ? "qiaozora-workspace-backup.json" : `${PRODUCT_NAME}-工作空间备份.json`, activeWorkspace(state));
      break;
    case "export-history":
      exportJSON(`${PRODUCT_NAME}-历史对话.json`, sortedConversations());
      break;
    case "import-backup":
      document.querySelector("#backup-input").click();
      break;
    case "refresh-plan-usage":
      await settingsView.loadPlanUsage(true);
      break;
    case "data-use":
      openDialog("消息如何处理", `<div class="dialog-body"><p>${e(modelPrivacy())}</p><p>使用插件时，确认的参数会发送到对应服务。</p></div>`);
      break;
    case "check-version": {
      target.disabled = true;
      try {
        const status = await sync.request("/api/status");
        if (status.mode !== "server" || typeof status.version !== "string" || !status.version)
          throw new Error("暂时无法读取运行版本，请稍后重试。");
        const newer = status.version !== sync.version;
        showVersionNotice(newer ? status.version : "");
        const version = status.version.slice(0, 12);
        if (language === "en") toast(newer ? `Version ${version} is available. Refresh to load it.` : `Running version ${version}.`);
        else toast(newer ? `服务端已部署 ${version}，刷新后使用。` : `当前运行 ${version}。`);
      } finally { target.disabled = false; }
      break;
    }
    case "connection-help": {
      const url = localAdminUrl("api-settings");
      openDialog("模型接入", `<div class="dialog-body"><p>在${PRODUCT_NAME} 服务端的「API 接口设置」添加服务商和模型，再设为默认。</p>
        ${url ? `<div class="dialog-actions"><a class="btn btn-primary" href="${url}" target="_blank" rel="noopener noreferrer">打开 API 接口设置</a></div>` : ""}</div>`);
      break;
    }
    case "help":
      openDialog(
        t(`欢迎使用${PRODUCT_NAME}`),
        `<div class="dialog-body"><ol class="help-list"><li>${t("从新对话开始，或在提示词库选择一个模板。")}</li><li>${t("发送后调用服务端配置的模型，保存真实回答和任务结果。")}</li><li>${t("支持多轮会话、重新生成、复制和导出。Token 用量可在「模型用量」查看。")}</li><li>${t("在任务中记录待办；在插件中连接外部服务，选择对话工具并确认具体操作。")}</li><li>${t("使用 Ctrl / ⌘ + K 搜索，按 Esc 关闭弹窗。")}</li></ol>${notice(t("会话由本机数据库保存。发送的消息和所选文本会交给配置的模型服务处理。"))}</div>`,
      );
      break;
  }
}

const resizeSelector = "[data-sidebar-resize], [data-chat-list-resize], .page-sidebar .sidebar-resize";
function resizeKind(handle) {
  return handle.closest("[data-page-sidebar]")?.dataset.pageSidebar ||
    (handle.hasAttribute("data-chat-list-resize") ? "threads" : "primary");
}
function scheduleSidebarPreview(page, opening) {
  clearTimeout(pageSidebarTimer);
  pageSidebarTimer = setTimeout(() => {
    if (opening && (mobile.matches || pageSidebarPinned === page || !app.querySelector(`#${page}-sidebar`))) return;
    if (!opening && (pageSidebarPreview !== page || (threadsSidebar?.mode === "keyboard" && threadsSidebar.source === page))) return;
    if (!opening && app.querySelector(`[data-page-sidebar-trigger="${page}"]:hover, [data-page-sidebar="${page}"]:hover`)) return;
    pageSidebarPreview = opening ? page : "";
    syncPageSidebar();
  }, opening ? 120 : 200);
}
function threadsHoverZone(target) {
  return target instanceof Element ? target.closest(`${threadsTriggerSelector}, .new-chat-rail`) : null;
}
function scheduleThreadsPreview(trigger = null) {
  clearTimeout(threadsSidebarTimer);
  threadsSidebarTimer = setTimeout(() => {
    if (trigger) {
      if (trigger === currentThreadsTrigger() && trigger.matches(":hover")) openNewChatList(trigger, "hover");
    } else if (threadsSidebar?.mode === "hover") closeNewChatList();
  }, trigger ? 120 : 200);
}
function hoveredPageSidebar(target) {
  if (!(target instanceof Element)) return "";
  if (threadsSidebar && target.closest(".new-chat-rail")) return threadsSidebar.source;
  const zone = target.closest(`${pageSidebarTriggerSelector}, [data-page-sidebar]`);
  return zone?.dataset.pageSidebar || zone?.dataset.pageSidebarTrigger || "";
}
function previewPageSidebar(event) {
  if (event.pointerType !== "mouse" || mobile.matches || sidebarDrag) return;
  if (event.target instanceof Element && !event.target.isConnected) return;
  const leaving = event.type === "pointerout";
  const from = leaving ? event.target : event.relatedTarget;
  const to = leaving ? event.relatedTarget : event.target;
  const threadsZone = threadsHoverZone(to);
  if ((!threadsSidebar || threadsSidebar.mode === "hover") && threadsZone !== threadsHoverZone(from)) {
    clearTimeout(threadsSidebarTimer);
    if (!threadsSidebar && threadsZone?.matches(threadsTriggerSelector)) scheduleThreadsPreview(threadsZone);
    else if (threadsSidebar && !threadsZone) scheduleThreadsPreview();
  }
  const page = hoveredPageSidebar(to);
  if (page === hoveredPageSidebar(from)) {
    // 重渲染替换鼠标下的触发器时 pointerover 仍是同区域，但先前排的展开
    // 定时器可能已被清掉；同区域且未展开时重排，避免侧栏悬停不出现。
    if (!leaving && page && page !== pageSidebarPreview && page !== pageSidebarPinned &&
        app.querySelector(`#${page}-sidebar`)) scheduleSidebarPreview(page, true);
    return;
  }
  clearTimeout(pageSidebarTimer);
  if (page && page === pageSidebarPreview) return;
  if (page && page !== pageSidebarPinned && app.querySelector(`#${page}-sidebar`)) {
    scheduleSidebarPreview(page, true);
  } else if (pageSidebarPreview) {
    scheduleSidebarPreview(pageSidebarPreview, false);
  }
}
app.addEventListener("pointerover", previewPageSidebar);
app.addEventListener("pointerout", previewPageSidebar);
app.addEventListener("transitionend", event => {
  if (event.propertyName !== "margin-left" || !event.target.matches(".workspace")) return;
  syncSidebarWidth();
  updateRoomPanels();
  fitConversationActions();
});
app.addEventListener("toggle", event => {
  const detail = event.target;
  if (!detail.isConnected) return;
  if (detail.matches(".new-chat-list-entry > .row-actions, .room-session-entry > .row-actions")) {
    detail.querySelector(":scope > summary")?.setAttribute("aria-expanded", String(detail.open));
    fitConversationActions(detail);
    return;
  }
  const section = detail.dataset?.newChatSection;
  if (!section) return;
  if (detail.open) threadSections.delete(section);
  else threadSections.add(section);
}, true);
app.addEventListener("scroll", event => {
  if (event.target.matches(conversationRails)) fitConversationActions(event.target.querySelector(".row-actions[open]"));
}, true);
app.addEventListener("pointerdown", event => {
  const handle = event.target.closest(resizeSelector);
  if (!handle || handle.hidden || event.button !== 0 || !event.isPrimary || sidebarDrag) return;
  event.preventDefault();
  const kind = resizeKind(handle);
  if (kind === "threads" || Object.hasOwn(pageSidebarLabels, kind)) clearTimeout(pageSidebarTimer);
  if (kind === "threads") clearTimeout(threadsSidebarTimer);
  if (kind === "home") {
    pageSidebarPinned = kind;
    pageSidebarPreview = "";
  }
  const panel = document.getElementById(handle.getAttribute("aria-controls"));
  const startWidth = Math.round(panel.getBoundingClientRect().width);
  handle.focus({ preventScroll: true });
  handle.setPointerCapture(event.pointerId);
  sidebarDrag = { handle, kind, pointerId: event.pointerId, x: event.clientX, startWidth, width: null };
  document.body.classList.add("sidebar-resizing");
});
app.addEventListener("pointermove", event => {
  if (event.pointerId !== sidebarDrag?.pointerId) return;
  sidebarDrag.width = Math.round(sidebarDrag.startWidth + event.clientX - sidebarDrag.x);
  syncSidebarWidth();
});
function endSidebarPointer(event) {
  if (!sidebarDrag || event.pointerId !== sidebarDrag.pointerId) return;
  const resizingThreads = sidebarDrag.kind === "threads";
  const preview = sidebarDrag.kind === pageSidebarPreview || (resizingThreads && threadsSidebar?.source === pageSidebarPreview)
    ? pageSidebarPreview : "";
  finishSidebarDrag(event.type === "pointerup");
  const target = document.elementFromPoint(event.clientX, event.clientY);
  if (resizingThreads && threadsSidebar?.mode === "hover" && !threadsHoverZone(target)) scheduleThreadsPreview();
  if (preview && hoveredPageSidebar(target) !== preview) scheduleSidebarPreview(preview, false);
}
app.addEventListener("pointerup", endSidebarPointer);
app.addEventListener("pointercancel", endSidebarPointer);
app.addEventListener("lostpointercapture", endSidebarPointer);
app.addEventListener("keydown", event => {
  const handle = event.target;
  if (!handle.matches(resizeSelector) || event.ctrlKey || event.metaKey || event.altKey) return;
  const kind = resizeKind(handle);
  const current = Number(handle.getAttribute("aria-valuenow"));
  let width;
  switch (event.key) {
    case "ArrowLeft": width = current - 10; break;
    case "ArrowRight": width = current + 10; break;
    case "Home": width = sidebarSizes[kind].min; break;
    case "End": width = sidebarWidthLimit(kind); break;
    default: return;
  }
  event.preventDefault();
  if (kind === "home") {
    clearTimeout(pageSidebarTimer);
    pageSidebarPinned = kind;
    pageSidebarPreview = "";
  }
  saveSidebarWidth(width, kind);
});

document.addEventListener("click", (event) => {
  const effort = app.querySelector(".new-chat-reasoning[open]");
  if (effort && !effort.contains(event.target)) effort.open = false;
  const modified = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
  const sidebarTrigger = event.target.closest("[data-page-sidebar-trigger]");
  if (!modified && sidebarTrigger) {
    const kind = sidebarTrigger.dataset.pageSidebarTrigger;
    const canPin = kind === "home" || kind === "settings" || (kind === "creation" && route().page === kind);
    if ((kind === "settings" || pageSidebarPages[kind]?.length) &&
        (canPin || mobile.matches || !hoverAvailable.matches || event.detail === 0 || event.pointerType === "touch")) {
      event.preventDefault();
      togglePageSidebar(kind);
      return;
    }
  }
  const section = event.target.closest("[data-settings-section]");
  if (section && !modified && mobile.matches) {
    const sameSection = section.hash === location.hash;
    closePageSidebar(sameSection);
  }
  const threadsTrigger = event.target.closest(threadsTriggerSelector);
  if (threadsTrigger && !modified && (mobile.matches || !hoverAvailable.matches || event.pointerType === "touch")) {
    openNewChatList(threadsTrigger, "drawer");
    return;
  }
  if (event.target.closest("#new-chat-list a") ||
      (threadsSidebar?.mode === "keyboard" && !threadsHoverZone(event.target) && !dialog.contains(event.target))) closeNewChatList();
  const target = event.target.closest("[data-action]");
  const rowSummary = event.target.closest(".row-actions > summary");
  if (rowSummary) rowSummary.setAttribute("aria-expanded", String(!rowSummary.parentElement.open));
  if (!event.target.closest("#chat-mention-menu, #message-input, [data-action='chat-open-mention']")) updateMentionMenu(undefined);
  if (event.target.closest(".chat-session-list a") && chatPanel) setChatPanel("", false);
  document.querySelectorAll(".row-actions[open]").forEach(menu => {
    if (menu.contains(event.target) && !target) return;
    menu.open = false;
    menu.querySelector("summary")?.setAttribute("aria-expanded", "false");
    if (menu.contains(target)) menu.querySelector("summary").focus();
  });
  if (target) handleAction(target).catch((error) => toast(error.message, true));
  if (mobile.matches && !modified && event.target.closest(".sidebar a")) setMenu(false, false);
});
function handleRoomForm(form, data) {
  const session = chatSession(), setup = chatSetup(session);
  if (route().page !== "chat") return;
  const focusComposer = () => {
    closeDialog();
    render();
    app.querySelector("#message-input")?.focus({ preventScroll: true });
  };
  switch (form.id) {
    case "room-create-form": {
      const mode = String(data.get("mode")), name = String(data.get("title")).trim() || "新对话";
      if (!Object.hasOwn(CHAT_MODES, mode) || name.length > 80) throw new Error("请填写有效的会话名称和模式。");
      const id = uid("session"), now = new Date().toISOString();
      mutate(next => {
        if (next.sessions.length >= 1000) throw new Error("会话数量已达上限。");
        next.sessions.unshift({ id, title: name, createdAt: now, updatedAt: now, chatSeen: now, messages: [],
          chatSetup: { ...emptyChatSetup, mode } });
      });
      chatPanel = "";
      roomFilter = "all";
      chatQuery = "";
      closeDialog();
      focusNewConversation = "chat";
      go("chat", id);
      break;
    }
    case "room-model-form": {
      const key = String(data.get("modelKey") || "");
      if (key && !modelEntry(key)) throw new Error("此模型当前不可用。");
      if (!key && !(modelConfig.ready && modelConfig.defaultModelKey)) throw new Error("未配置默认模型，请选择一个已配置模型。");
      saveChatSetup(session, { ...setup, singleKey: key });
      focusComposer();
      break;
    }
    case "room-targets-form": {
      const key = chatDraftKey(session), available = new Set(chatMembers(session).filter(member => member.ready).map(member => member.modelKey));
      const targets = data.getAll("targets").filter(value => available.has(value));
      chatMentions.delete(key);
      if (targets.length) roomTargets.set(key, targets); else roomTargets.delete(key);
      focusComposer();
      break;
    }
    case "room-agent-form": {
      const key = String(data.get("modelKey")), role = String(data.get("role"));
      const old = setup.members.find(member => member.modelKey === key);
      if (!Object.hasOwn(CHAT_ROLES, role) || form.dataset.key && form.dataset.key !== key ||
        (!old && (!modelEntry(key) || setup.members.length >= MAX_CHAT_MEMBERS))) throw new Error("模型已不可用或成员达到上限。");
      const member = { modelKey: key, role, alias: String(data.get("alias")).trim(),
        instruction: String(data.get("instruction")).trim(), assignment: String(data.get("assignment")).trim(),
        history: String(data.get("history")), share: data.has("share") };
      const members = old ? setup.members.map(value => value.modelKey === key ? member : value) : [...setup.members, member];
      saveChatSetup(session, { ...setup, members, leadKey: data.has("lead") || !setup.leadKey ? key : setup.leadKey });
      focusComposer();
      break;
    }
    case "room-message-form": {
      if (roomRuns.busy() || chatPending) throw new Error("请先完成当前回复。");
      const content = String(data.get("content")).trim();
      if (!content || content.length > 20_000) throw new Error("请输入 1–20,000 个字符。");
      mutate(next => {
        const target = next.sessions.find(item => item.id === session?.id);
        const message = target?.messages.find(item => item.id === form.dataset.id && item.role === "user");
        if (!message) throw new Error("原消息已不存在。");
        message.content = content;
        target.updatedAt = message.editedAt = new Date().toISOString();
      });
      closeDialog();
      render();
      break;
    }
  }
}
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (form.id === "account-settings-form") {
    event.preventDefault();
    await accountView.save(form);
    return;
  }
  if (!["creation-form", "message-form", "chat-team-form", "room-create-form", "room-model-form", "room-targets-form", "room-agent-form", "room-message-form", "session-name-form", "prompt-form", "project-form", "project-prompts-form", "tag-form", "todo-form", "plugin-connect-form", "plugin-tools-form", "plugin-picker-form", "plugin-call-form"].includes(form.id)) return;
  event.preventDefault();
  const data = new FormData(form);
  try {
    if (form.id.startsWith("plugin-")) {
      await handlePluginForm(form, data);
    } else if (form.id.startsWith("room-")) {
      handleRoomForm(form, data);
    } else if (form.id === "message-form") {
      if (form.classList.contains("new-chat-input")) newChatVoice.stop();
      sendChat(String(data.get('message')), form.dataset.draft).catch(error => toast(error.message, true));
    } else if (form.id === "creation-form") {
      const brief = String(data.get("brief")).trim();
      if (!brief || brief.length > CREATION_BRIEF_LIMIT) throw new Error(t("请输入 1–4,000 个字符。"));
      draftChat(`${t(creationModes[creationMode].instruction)}\n\n${brief}`, "AI 创作");
    } else if (form.id === "chat-team-form") {
      const current = chatSetup();
      const members = data.getAll("members").map(modelKey => ({ ...chatProfile(current.members.find(member => member.modelKey === modelKey)),
        modelKey, role: data.get(`role-${modelKey}`) }));
      const previousLead = current.leadKey;
      const leadKey = data.get("lead") || (members.some(member => member.modelKey === previousLead) ? previousLead : members[0]?.modelKey || "");
      saveChatSetup(chatSession(), { ...current, mode: form.dataset.mode, members, leadKey });
      closeDialog();
      render();
      if (chatPanel === "members") document.querySelector(".chat-members-close")?.focus();
      else document.querySelector('#message-input')?.focus({ preventScroll: true });
    } else if (form.id === "session-name-form") {
      const id = form.dataset.id, title = String(data.get("title")).trim();
      if (!title || title.length > 80) throw new Error("请输入 1–80 字的对话名称。");
      mutate(next => {
        const session = next.sessions.find(item => item.id === id);
        if (!session) throw new Error("这段对话已不存在。");
        session.title = title;
      });
      closeDialog();
      render();
      conversationMenuFocus(id);
      toast("对话名称已提交，正在同步");
    } else if (form.id === "todo-form") {
      const id = mutate(next => saveTodo(next, form.dataset.id, {
        title: String(data.get("title")),
        notes: String(data.get("notes")),
        dueDate: String(data.get("dueDate")),
        sourceSessionId: form.dataset.sourceSessionId || undefined,
      }));
      const { page } = route();
      const onTaskPage = page === "todo";
      if (onTaskPage && !form.dataset.id) {
        todoFilter = "全部";
        todoDateFilter = "all";
        todoQuery = "";
      }
      closeDialog();
      if (onTaskPage || page === "home") {
        render();
        (app.querySelector(`[data-action="edit-todo"][data-id="${CSS.escape(id)}"]`) ||
          app.querySelector("#home-pending-title"))?.focus({ preventScroll: page === "home" });
      }
      toast("任务已提交，正在同步");
    } else if (form.id === "project-form") {
      const id = mutate(next => savePromptProject(next, form.dataset.id, {
        name: String(data.get("name")), description: String(data.get("description")),
      }));
      if (!form.dataset.id) projectQuery = "";
      closeDialog();
      go("projects", id);
      app.querySelector("#prompt-project-title")?.focus({ preventScroll: true });
      toast("项目已提交，正在同步");
    } else if (form.id === "project-prompts-form") {
      mutate(next => setPromptProjectPrompts(next, form.dataset.id, data.getAll("prompts")));
      projectPromptQuery = "";
      closeDialog();
      render();
      app.querySelector('[data-action="project-prompts"]')?.focus();
      toast("项目提示词已提交，正在同步");
    } else if (form.id === "prompt-form") {
      const title = String(data.get("title")).trim(),
        content = String(data.get("content")).trim();
      if (!title || !content) throw new Error("名称和提示词内容不能为空。");
      const projectId = form.dataset.projectId;
      mutate((next) => {
        const p = next.prompts.find((p) => p.id === form.dataset.id);
        if (form.dataset.id && !p) throw new Error("提示词已不存在。");
        const fields = {
          title,
          category: String(data.get("category")),
          description: String(data.get("description")).trim(),
          content,
        };
        if (p) Object.assign(p, fields);
        else {
          if (next.prompts.length >= 1000) throw new Error("提示词已达上限");
          if (projectId && !next.promptProjects?.some(project => project.id === projectId)) throw new Error("项目已不存在。");
          next.prompts.unshift({
            ...fields,
            id: uid("prompt"),
            favorite: false,
            ...(projectId ? { projectIds: [projectId] } : {}),
          });
        }
      });
      if (projectId) projectPromptQuery = "";
      closeDialog();
      render();
      toast("提示词已提交，正在同步");
    } else {
      const name = String(data.get("name")).trim(), tag = String(data.get("tag")).trim();
      if (!name || !tag) throw new Error("请输入名称和标签。");
      const previousTag = mutate(next => {
        const record = next.documents.find(item => item.id === form.dataset.id);
        if (!record) throw new Error("这份资料已不存在。");
        const before = record.tag;
        Object.assign(record, { name, tag });
        return before;
      });
      if (documentFilter === previousTag && documentFilter !== "全部") documentFilter = tag;
      closeDialog();
      syncDocumentResults();
      toast("资料修改已提交，正在同步");
    }
  } catch (error) {
    const output = form.querySelector("#form-error");
    if (output) output.textContent = error.message;
    else toast(error.message, true);
  }
});
document.addEventListener("input", (event) => {
  const { id, value } = event.target;
  if (id === "new-chat-effort") {
    paintEffortValue(event.target.closest(".new-chat-reasoning"), event.target.dataset.levels.split(" ")[Number(value)], true);
  }
  if (id === "new-chat-model-search") {
    const query = value.trim().toLocaleLowerCase();
    let hasMatch = false;
    for (const model of dialog.querySelectorAll(".new-chat-model-option")) {
      model.hidden = !model.textContent.toLocaleLowerCase().includes(query);
      hasMatch ||= !model.hidden;
    }
    dialog.querySelector("[data-new-chat-model-empty]").hidden = hasMatch;
  }
  if (id === "creation-brief") {
    creationDrafts.set(creationMode, value);
    const form = event.target.form;
    form.querySelector('button[type="submit"]').disabled = !value.trim();
    form.querySelector(".creation-clear").disabled = !value;
    form.querySelector("#creation-count").textContent =
      `${value.length.toLocaleString(language)} / ${CREATION_BRIEF_LIMIT.toLocaleString(language)}`;
    form.querySelector("#form-error").textContent = "";
  }
  if (id === "model-square-search") {
    modelSquareQuery = value;
    syncModelSquare();
  }
  if (id === "prompt-search") {
    promptQuery = value;
    syncPromptResults();
  }
  if (id === "project-search") {
    projectQuery = value;
    app.querySelector("#project-results").innerHTML = projectResults();
  }
  if (id === "project-prompt-search") {
    projectPromptQuery = value;
    syncPromptResults();
  }
  if (id === "project-picker-search") {
    const query = value.trim().toLocaleLowerCase();
    let hasMatches = false;
    for (const choice of dialog.querySelectorAll(".project-prompt-choice")) {
      choice.hidden = !choice.textContent.toLocaleLowerCase().includes(query);
      if (!choice.hidden) hasMatches = true;
    }
    dialog.querySelector(".project-picker-empty").hidden = hasMatches;
  }
  if (id === "document-search") {
    documentQuery = value;
    syncDocumentResults();
  }
  if (id === "plugin-tool-search") {
    const terms = value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    let visible = 0;
    for (const row of dialog.querySelectorAll(".plugin-tool-row")) {
      const searchable = (row.dataset.toolName + " " + row.querySelector("label").textContent).toLocaleLowerCase();
      row.hidden = !terms.every(term => searchable.includes(term));
      if (!row.hidden) visible++;
    }
    dialog.querySelector("#plugin-tool-empty").hidden = visible > 0;
  }
  if (id === "history-search") {
    historyQuery = value;
    document.querySelector("#history-results").innerHTML = historyResults();
  }
  if (id === "chat-search") {
    chatQuery = value;
    document.querySelector("#chat-session-list").innerHTML = chatConversationRows(chatSession());
  }
  if (id === "todo-search") {
    todoQuery = value;
    document.querySelector("#todo-results").innerHTML = todoResults();
  }
  if (id === "global-search" && !event.isComposing) updateSearch(value);
  if (id === "message-input") {
    drafts.set(event.target.form.dataset.draft, value);
    syncComposerState();
    if (!event.target.form.classList.contains("new-chat-input") && !event.isComposing) updateMentionMenu(mentionFragment(event.target));
  }
});
document.addEventListener("compositionend", event => {
  if (event.target.id === "global-search") updateSearch(event.target.value);
});
document.addEventListener("change", async (event) => {
  const target = event.target;
  try {
    if (target.id === "new-chat-effort") saveReasoningEffort(target.dataset.levels.split(" ")[Number(target.value)]);
    if (target.id === "model-square-provider") {
      modelSquareProvider = target.value;
      syncModelSquare();
    }
    if (target.id === "todo-date-filter" && todoDateFilters.some(([value]) => value === target.value)) {
      todoDateFilter = target.value;
      document.querySelector("#todo-results").innerHTML = todoResults();
    }
    if (target.name === "members" && target.form?.id === "chat-team-form") syncChatTeamForm(target.form);
    if (target.id === "plugin-auth-mode") {
      const token = document.querySelector('#plugin-connect-form [name="token"]');
      token.required = target.value === "bearer";
      document.querySelector("#plugin-token-label").hidden = !token.required;
      if (!token.required) token.value = "";
    }
    if (target.id === "chat-upload-input" && target.files.length) {
      const files = [...target.files], key = target.form.dataset.draft;
      target.value = "";
      await addChatFiles(key, files);
    }
    if (target.id === "document-tag-filter") {
      documentFilter = target.value;
      syncDocumentResults();
      app.querySelector("#document-tag-filter")?.focus();
    }
    if (target.id === "material-origin") {
      materialOrigin = target.value;
      documentFilter = "全部";
      syncDocumentResults();
    }
    if (target.id === "interface-language" && Object.hasOwn(LANGUAGES, target.value) && target.value !== language) {
      mutate(next => { next.settings.language = target.value; });
      render();
      app.querySelector("#interface-language")?.focus({ preventScroll: true });
    }
    if (target.id === "file-input" && target.files.length) {
      const files = [...target.files];
      await queueFiles(files);
    }
    if (target.id === "backup-input" && target.files.length) {
      const file = target.files[0];
      const cycle = chatAccountCycle;
      if (file.size > 8 * 1024 * 1024)
        throw new Error("工作空间备份文件不能超过 8 MB。");
      let next;
      try {
        next = JSON.parse(await file.text());
      } catch {
        throw new Error("不是有效的工作空间 JSON 备份文件。");
      }
      if (cycle !== chatAccountCycle) return;
      if (!validateState(next))
        throw new Error(`备份格式不符合${PRODUCT_NAME} 的数据规范，未修改当前数据。`);
      const { prompts, promptProjects = [], sessions, documents, todos = [], workflows = [] } = next;
      const backupSummary = language === "en"
        ? `This replaces the current workspace. The backup contains ${prompts.length} prompts, ${promptProjects.length} prompt projects, ${sessions.length} conversations, ${documents.length} material records, ${todos.length} tasks, and ${workflows.length} workflows. It does not restore the recycle bin, account, plan, orders, usage, plugin credentials, office files, or original material files.`
        : `将替换当前工作空间。备份包含 ${prompts.length} 条提示词、${promptProjects.length} 个提示词项目、${sessions.length} 段会话、${documents.length} 份资料记录、${todos.length} 项任务和 ${workflows.length} 个工作流。不会恢复回收站、账号、套餐、订单、用量、插件凭据、办公文件和资料原文件。`;
      confirmDialog(
        t("恢复这份工作空间备份？"),
        backupSummary,
        "替换并恢复",
        () => {
          if (cycle !== chatAccountCycle || chatPending) throw new Error("工作空间状态已变化，请结束当前回复并重新选择备份。");
          if (next.settings.language === undefined && state.settings.language !== undefined) next.settings.language = state.settings.language;
          persist(next);
          drafts.clear();
          draftTypes.clear();
          chatDraftFiles.clear();
          chatFileLoads.clear();
          promptFilter = documentFilter = "全部";
          promptQuery = projectQuery = projectPromptQuery = documentQuery = historyQuery = todoQuery = "";
          historyPinned = false;
          todoFilter = "全部";
          todoDateFilter = "all";
          render();
          toast("工作空间备份恢复已提交，正在同步");
        },
      );
      const actions = dialog.querySelector(".dialog-actions");
      actions.insertAdjacentHTML("afterbegin", button("export-all", t("先导出当前副本"), "download", "btn btn-quiet"));
      target.value = "";
    }
  } catch (error) {
    toast(error.message, true);
  }
});
document.addEventListener("keydown", (event) => {
  if (document.body.classList.contains("server-locked")) return;
  const effort = event.key === "Escape" && app.querySelector(".new-chat-reasoning[open]");
  if (effort) {
    event.preventDefault();
    effort.open = false;
    effort.querySelector("summary").focus({ preventScroll: true });
    return;
  }
  if (sidebarDrag && event.key === "Escape") {
    event.preventDefault();
    const kind = sidebarDrag.kind;
    finishSidebarDrag();
    if (kind === "threads") closeNewChatList(true);
    else if (kind === pageSidebarPreview) closePageSidebarPreview();
    else if (kind === pageSidebarPinned && kind !== "home") closePageSidebar(true);
    return;
  }
  if (planQuota.handleKey(event, mobile.matches)) return;
  if (event.key === "ArrowRight" && !event.ctrlKey && !event.metaKey && !event.altKey &&
      event.target.matches(threadsTriggerSelector)) {
    event.preventDefault();
    openNewChatList(event.target, mobile.matches || !hoverAvailable.matches ? "drawer" : "keyboard");
    return;
  }
  if (event.target.id === "global-search") {
    if (event.isComposing || event.keyCode === 229) return;
    if (["ArrowDown", "ArrowUp", "Enter"].includes(event.key) && !(event.ctrlKey || event.metaKey || event.altKey)) {
      event.preventDefault();
      const options = [...dialog.querySelectorAll('#global-results [role="option"]')];
      if (!options.length) return;
      const current = options.findIndex(option => option.getAttribute("aria-selected") === "true");
      if (event.key === "Enter") options[current]?.click();
      else {
        const offset = event.key === "ArrowDown" ? 1 : -1;
        const option = options[(current + offset + options.length) % options.length];
        setSearchOption(option);
        option.scrollIntoView({ block: "nearest" });
      }
      return;
    }
  }
  if (event.key === "Escape" && document.querySelector(".agent-stage-fullscreen")) {
    event.preventDefault();
    closeStageFullscreen();
    return;
  }
  if (event.key === "Escape" && dialog.open) {
    event.preventDefault();
    closeDialog();
    return;
  }
  if (event.key === "Escape") {
    const menu = document.querySelector(".row-actions[open]");
    if (menu) {
      event.preventDefault();
      menu.open = false;
      menu.querySelector("summary")?.setAttribute("aria-expanded", "false");
      menu.querySelector("summary").focus();
      return;
    }
    if (threadsSidebar) {
      event.preventDefault();
      closeNewChatList(true);
      return;
    }
    if (pageSidebarPreview) {
      event.preventDefault();
      closePageSidebarPreview();
      return;
    }
    if (pageSidebarPinned) {
      event.preventDefault();
      const focused = app.querySelector(openPageSidebarSelector)?.contains(document.activeElement);
      closePageSidebar(mobile.matches || focused);
      return;
    }
  }
  const drawer = threadsSidebar?.mode === "drawer" ? app.querySelector("#new-chat-list") :
    mobile.matches && pageSidebarPinned === "settings" ? app.querySelector("#settings-sidebar:not([hidden])") : null;
  if (drawer && !dialog.open && event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey) {
    const controls = [...drawer.querySelectorAll("summary, a, button:not(:disabled), [role=separator]")]
      .filter(node => node.getClientRects().length && node.tabIndex >= 0);
    const current = controls.indexOf(document.activeElement);
    const next = event.shiftKey ? (current <= 0 ? controls.length - 1 : current - 1) : (current + 1) % controls.length;
    if (controls.length) {
      event.preventDefault();
      controls[next].focus();
      return;
    }
  }
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && !event.isComposing &&
    event.key.toLowerCase() === "s" && !document.querySelector("dialog[open]")) {
    event.preventDefault();
    if (!event.repeat) toggleSidebar();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey &&
    !event.isComposing && event.keyCode !== 229 && event.key.toLowerCase() === "k") {
    const search = dialog.open && dialog.querySelector("#global-search");
    if (!search && (document.querySelector("dialog[open]") || document.body.classList.contains("server-locked"))) return;
    event.preventDefault();
    if (search) search.focus();
    else if (!event.repeat) showSearch();
    return;
  }
  const mentionMenu = document.querySelector("#chat-mention-menu:not([hidden])");
  if (mentionMenu && !event.isComposing && event.keyCode !== 229) {
    const choices = [...mentionMenu.querySelectorAll(".chat-mention-option")];
    if (event.key === "Escape") {
      event.preventDefault();
      updateMentionMenu(undefined);
      return;
    }
    if (event.target.id === "message-input" && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      choices[mentionIndex].setAttribute("aria-selected", "false");
      mentionIndex = (mentionIndex + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length;
      const highlighted = choices[mentionIndex];
      highlighted.setAttribute("aria-selected", "true");
      highlighted.scrollIntoView({ block: "nearest" });
      event.target.setAttribute("aria-activedescendant", highlighted.id);
      return;
    }
    if (event.target.id === "message-input" && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      choices[mentionIndex].click();
      return;
    }
  }
  if (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    event.target.id === "message-input"
  ) {
    event.preventDefault();
    if (!event.target.form.querySelector('button[type="submit"]').disabled) event.target.form.requestSubmit();
  }
  if (chatPanel && !dialog.open && document.querySelector(".chat-panel-scrim")?.getClientRects().length) {
    if (event.key === "Escape") {
      event.preventDefault();
      setChatPanel("");
      return;
    }
    if (event.key === "Tab") {
      const drawer = document.querySelector(chatPanel === "members" ? "#chat-members-panel" : "#chat-session-panel");
      const controls = [...drawer.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), summary')].filter(control => control.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (!drawer.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  }
  if (
    event.key === "Escape" &&
    document.body.classList.contains("sidebar-open")
  )
    setMenu(false);
  if (event.key === "Tab" && !dialog.open && document.body.classList.contains("sidebar-open")) {
    const focusable = [...document.querySelectorAll("#sidebar a[href], #sidebar button:not(:disabled)")];
    const first = focusable[0],
      last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
});
for (const name of ["dragenter", "dragover", "dragleave", "drop"]) {
  document.addEventListener(name, (event) => {
    const composer = event.target.closest(".room-composer");
    if (composer && event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      if (name !== "dragleave" || !composer.contains(event.relatedTarget))
        composer.classList.toggle("room-dragging", name === "dragenter" || name === "dragover");
      if (name === "drop" && event.dataTransfer.files.length) addChatFiles(composer.dataset.draft, [...event.dataTransfer.files]);
      return;
    }
    const zone = event.target.closest("#upload-zone");
    if (!zone || !event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    if (name !== "dragleave" || !zone.contains(event.relatedTarget))
      zone.classList.toggle("dragging", name === "dragenter" || name === "dragover");
    if (name === "drop" && event.dataTransfer.files.length) {
      const files = [...event.dataTransfer.files];
      queueFiles(files);
    }
  });
}
dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeDialog();
});
dialog.addEventListener("click", (event) => {
  if (dialog.classList.contains("sidebar-search-dialog") && !event.target.closest("button, input, a")) {
    closeDialog();
    return;
  }
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
    closeDialog();
});
window.addEventListener("hashchange", () => {
  closeStageFullscreen();
  if (dialog.open) closeDialog();
  planQuota.close();
  document.body.classList.remove("sidebar-open");
  clearTimeout(pageSidebarTimer);
  clearTimeout(threadsSidebarTimer);
  threadsSidebar = null;
  pageSidebarPreview = "";
  const { page } = route();
  if (page === "settings" && previousRoutePage !== page && !mobile.matches) pageSidebarPinned = "settings";
  previousRoutePage = page;
  const keepSection = !mobile.matches && pageSidebarPinned !== "home" && pageSidebarPages[pageSidebarPinned]?.includes(page);
  if (page !== pageSidebarPinned && !keepSection) closePageSidebar();
  if (route().page === "recycle-bin") recycleView.clear();
  chatPanel = "";
  projectPromptQuery = "";
  render();
  if (route().page === "models") refreshModelConfig(true);
  if (route().page === "computer") {
    void Promise.allSettled([refreshModelConfig(true), refreshPlugins(true)])
      .then(() => { if (route().page === "computer") render(); });
  }
  if (["knowledge", "data-center"].includes(route().page)) void refreshMaterials(true);
  if (page === "settings") {
    void accountView.load(true);
    window.scrollTo(0, 0);
  }
  if (!mobile.matches && hoverAvailable.matches) {
    // render() replaces the sidebar DOM; :hover may not match the new trigger
    // until the next frame, so re-check then instead of losing the preview.
    requestAnimationFrame(() => {
      if (route().page !== page) return;
      const trigger = app.querySelector(`${pageSidebarTriggerSelector}:hover`);
      if (trigger) scheduleSidebarPreview(hoveredPageSidebar(trigger), true);
    });
  }
  if (pageSidebarPinned && (page !== "settings" || mobile.matches)) focusPageSidebar(pageSidebarPinned);
  else document.querySelector("#prompt-project-title, #page-title")?.focus({ preventScroll: true });
});
systemTheme.addEventListener("change", applyTheme);
mobile.addEventListener("change", () => {
  closeNewChatList();
  closePageSidebar();
  if (!mobile.matches && route().page === "settings") pageSidebarPinned = "settings";
  setMenu(false, false);
});
window.addEventListener("resize", () => { syncSidebarWidth(); updateRoomPanels(); fitConversationActions(); });
document.addEventListener("visibilitychange", () => { if (document.hidden && newChatVoice.turn) newChatVoice.stop(); });
window.addEventListener("pagehide", () => newChatVoice.stop());
window.addEventListener("blur", () => {
  planQuota.close();
  finishSidebarDrag();
  clearTimeout(threadsSidebarTimer);
  if (threadsSidebar?.mode === "hover") closeNewChatList();
  closePageSidebarPreview();
});
render();
function clearAccountView() {
  planQuota.close();
  newChatVoice.stop();
  newChatModelsPaused = false;
  usage.clear();
  dataCenterDays = 7;
  workflows.clear();
  automationView.clear();
  creativeStudio.clear();
  officeHub.clear();
  connectorsView.clear();
  accountView.clear();
  homeControls.clear();
  recycleView.clear();
  chatAccountCycle++;
  uploadQueue = Promise.resolve();
  materialItems = []; materialRequest = null; materialChecked = 0; materialError = "";
  materialType = materialOrigin = "all"; materialView = "grid";
  chatPending = null;
  pluginConnections = []; pluginHistory = []; pluginError = ""; pluginsLoaded = false; pluginLoading = null; pluginChecked = 0; pluginViewDirty = false;
  selectedPluginIds.clear(); pluginDetailsCache.clear(); pluginApprovals.clear();
  focusNewConversation = "";
  modelConfigPending = null;
  modelConfigChecked = 0;
  modelConfig = { ready: false, model: '', provider: '', message: '请登录后查看模型配置。' };
  modelSquareCategory = "全部";
  modelSquareProvider = modelSquareQuery = "";
  if (dialog.open) closeDialog();
  dialog.innerHTML = "";
  state = createInitialState();
  drafts.clear();
  draftTypes.clear();
  creationDrafts.clear();
  creationMode = "copy";
  chatDraftFiles.clear();
  chatFileLoads.clear();
  chatMentions.clear();
  roomTargets.clear();
  roomRuns.clear();
  roomFilter = "all";
  roomMembersHidden = false;
  newChatSetup = emptyChatSetup;
  chatQuery = chatPanel = "";
  promptFilter = documentFilter = "全部";
  promptQuery = projectQuery = projectPromptQuery = documentQuery = historyQuery = todoQuery = "";
  historyPinned = false;
  todoFilter = "全部";
  todoDateFilter = "all";
  app.innerHTML = "";
  render();
}
const platformNotice = document.querySelector('#platform-notice');
let platformNoticeId = '', dismissedPlatformNotice = '';
platformNotice.querySelector('button').addEventListener('click', () => {
  dismissedPlatformNotice = platformNoticeId;
  platformNotice.hidden = true;
});
sync = new WorkspaceSync({
  onAccountChange: clearAccountView,
  onSignedOut: clearAccountView,
  onState(next) {
    if (!validateState(next)) throw new Error("服务器数据格式异常，当前内容仍保留。");
    state = next;
    render();
  },
  onNotice: toast,
  onPlatform(platform) {
    sync.home.setSite(platform);
    const title = platform?.maintenance ? '工作台维护中' : platform?.push?.title || '网站公告';
    const content = platform?.maintenance ? '工作台正在维护，请稍后重试。' : platform?.push?.body || platform?.announcement || '';
    platformNoticeId = platform?.maintenance ? 'maintenance' : platform?.push?.id || content;
    platformNotice.hidden = !content || platformNoticeId === dismissedPlatformNotice;
    platformNotice.querySelector('strong').textContent = title;
    platformNotice.querySelector('p').textContent = content;
  },
  canChangeAccount: action => !dialog.open && !hasDraftContent() && (action === "logout" || !chatPending),
  onStatus() {
    if (sync?.mode === "server" && !sync.authenticated) planQuota.close();
    if (route().page === "recycle-bin") void recycleView.load();
    refreshModelConfig(); refreshPlugins(); usage.mount(); automationView.mount();
    const { page } = route();
    if (page === "home") {
      void accountView.load();
      homeControls.refresh();
    }
    if (page === "settings") {
      homeControls.refresh();
      void settingsView.loadPlanUsage();
    }
    if (route().page === "chat") roomRuns.mount(latestChatTask(chatSession()));
  },
  canApply: () => !sidebarDrag && !workflows.drag && !chatPending && !dialog.open && !document.activeElement?.matches("input, textarea, select"),
  canReload: () => !sidebarDrag && !workflows.drag && !workflows.hasDrafts && !chatPending && !dialog.open && !hasDraftContent() && !document.activeElement?.matches("input, textarea, select"),
  onVersion: showVersionNotice,
});
void sync.connect();
setInterval(() => {
  if (route().page === "recycle-bin" && !recycleView.restoring &&
      recycleView.result?.items.some(item => item.expiresAt <= Date.now())) void recycleView.reload();
}, 60_000);
