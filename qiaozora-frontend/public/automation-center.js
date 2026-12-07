import { escapeHtml as e, uid } from "./core.js";
import { t } from "./locale.js";

export const automationPages = [
  ["agent-collaboration", "可视化多agent协作", "users"],
  ["schedules", "定时任务", "calendar"],
  ["triggers", "触发器中心", "bell"],
  ["run-logs", "执行日志", "list"],
  ["run-audit", "回放与审计", "history"],
];

const descriptions = {
  "agent-collaboration": "查看真实协作任务的目标、模型分工、并行进度和主控汇总。",
  schedules: "按北京时间运行工作流。可设定单次、每天或每周执行。",
  triggers: "将手动运行、工作区新增待办或新增项目关联到工作流。",
  "run-logs": "检查工作流的触发来源、运行状态、耗时、节点和用量。",
  "run-audit": "按时间查看一次执行的节点输入来源、模型、响应和错误，或导出记录。",
};
const statuses = {
  queued: "排队中", running: "运行中", stopping: "停止中", success: "已完成", failed: "失败",
  interrupted: "已中断", cancelled: "已取消", pending: "待执行", blocked: "已阻塞",
};
const sources = {
  manual: "工作流手动运行", "rule-manual": "规则手动运行", schedule: "定时任务", todo: "新增待办", project: "新增项目",
};
const intervals = { once: "仅一次", daily: "每天", weekly: "每周" };
const triggers = { manual: "手动运行", todo: "新增待办", project: "新增项目" };
const eventDescriptions = {
  manual: "从触发器列表发起运行。", todo: "同步到服务器的工作区中出现新待办时执行。",
  project: "同步到服务器的工作区中出现新项目时执行。",
};
const dateFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const dateLabel = date => date == null ? "—" : dateFormat.format(new Date(date));
const dateInput = ms => new Date(ms + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
const duration = run => run.finishedAt ? ((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000).toFixed(1) + " 秒" : "—";
const sourceLabel = source => sources[source?.type] || sources.manual;
const badge = status => `<span class="studio-badge studio-status-${e(status)}">${e(statuses[status] || status)}</span>`;
const choice = (value, label, current) => `<option value="${e(value)}"${value === current ? " selected" : ""}>${e(label)}</option>`;
const choices = (items, active) => Object.entries(items).map(([key, name]) => choice(key, name, active)).join("");
const blankFilters = () => ({ search: "", status: "", source: "", page: 0 });
const isLog = page => page === "run-logs" || page === "run-audit";
const kindFor = page => page === "schedules" ? "schedule" : "trigger";
const runIdPattern = /^run-[a-f0-9-]{32,48}$/;

function timeline(run) {
  const result = [{ at: run.startedAt, name: "开始执行", description: sourceLabel(run.source) }];
  for (const node of run.nodes) {
    if (node.startedAt) result.push({ at: node.startedAt, name: node.title + " · 开始", node });
    if (node.finishedAt || (run.finishedAt && !node.startedAt)) {
      result.push({ at: node.finishedAt || run.finishedAt, name: node.title + " · " + statuses[node.status], node, result: true });
    }
  }
  result.sort((a, b) => a.at.localeCompare(b.at));
  if (run.finishedAt) result.push({ at: run.finishedAt, name: "执行结束", description: run.error || statuses[run.status] });
  return result;
}

export class AutomationView {
  constructor(dependencies) {
    Object.assign(this, dependencies);
    this.epoch = 0;
    this.clear();
  }
  clear() {
    this.epoch++;
    this.roomId = "";
    this.filters = blankFilters();
    this.key = "";
    this.result = null;
    this.error = "";
    this.sequence = 0;
    this.frame = 0;
    this.stopReplay();
    clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }
  render(page) {
    const [, title, glyph] = automationPages.find(([id]) => id === page);
    const { id } = this.getRoute();
    const detail = page === "run-audit" && id;
    const hasWorkflows = Boolean(this.getState().workflows?.length);
    const authenticated = Boolean(this.getSync()?.authenticated);
    const gate = authenticated ? "" : 'disabled title="登录后可使用自动化"';
    const action = page === "agent-collaboration" ? this.button("automation-new-room", "新建协作", "plus", "btn btn-primary", gate) :
      isLog(page) ? (detail ? `<a href="#run-audit" class="btn">${this.icon("list")}回放记录</a>` : "") :
      !authenticated ? this.button("automation-new-workflow", "创建工作流", "workflow", "btn btn-primary", gate) :
      hasWorkflows ? this.button("automation-edit", page === "schedules" ? "新建定时任务" : "新建触发器", "plus", "btn btn-primary") :
        `<a class="btn btn-primary" href="#workflows">${this.icon("workflow")}创建工作流</a>`;
    const filters = isLog(page) && !detail ? `<form class="studio-filter" data-automation-filters>
      <label>搜索<input class="input" name="search" type="search" maxlength="100" value="${e(this.filters.search)}" placeholder="工作流名称或运行编号" ${gate}></label>
      <label>状态<select class="input" name="status" ${gate}>${choice("", "全部状态", this.filters.status)}${choices(Object.fromEntries(
        ["running", "stopping", "success", "failed", "interrupted", "cancelled"].map(status => [status, statuses[status]])), this.filters.status)}</select></label>
      <label>来源<select class="input" name="source" ${gate}>${choice("", "全部来源", this.filters.source)}${choices(sources, this.filters.source)}</select></label>
      <button class="btn" type="submit" ${gate}>${this.icon("search")}筛选</button></form>` : "";
    return `<section class="workspace-studio automation-studio" data-automation-page="${page}">
      <header class="studio-hero studio-hero-blue"><div class="studio-copy"><span class="studio-glyph">${this.icon(glyph)}</span>
        <div><h1 id="page-title" tabindex="-1">${t(title)}</h1><p>${descriptions[page]}</p></div></div><div class="studio-actions">${action}
        ${page === "agent-collaboration" ? "" : this.button("automation-refresh", "刷新", "refresh", "btn", gate)}</div></header>
      ${filters}<div data-automation-results></div>
    </section>`;
  }

  renderOverview() {
    const hasWorkflows = Boolean(this.getState().workflows?.length);
    const gate = this.getSync()?.authenticated ? "" : 'disabled title="登录后可使用自动化"';
    return `<section class="workspace-studio automation-overview" data-automation-page="overview">
      <header class="studio-hero studio-hero-blue"><div class="studio-copy"><span class="studio-glyph">${this.icon("workflow")}</span>
        <div><h1 id="page-title" tabindex="-1">${t("自动化总览")}</h1>
        <p>汇总你的工作流、定时任务、触发器与最近运行。节点编排在「工作流」画布中进行。</p></div></div>
        <div class="studio-actions">${this.button("automation-new-workflow", "新建工作流", "plus", "btn btn-primary", gate)}
        ${hasWorkflows ? this.button("automation-new-rule", "新建定时任务", "calendar", "btn", `data-kind="schedule" ${gate}`) : ""}
        ${this.button("automation-refresh", "刷新", "refresh", "btn", gate)}</div></header>
      <div data-automation-results></div>
    </section>`;
  }
  overviewEntries(result) {
    const rules = result?.rules || [];
    const count = kind => rules.filter(rule => rule.kind === kind && rule.enabled).length;
    const entries = [
      ["workflows", "工作流画布", "workflow", "编排节点、连线并手动运行工作流。", ""],
      ["schedules", "定时任务", "calendar", descriptions.schedules, result ? `已启用 ${count("schedule")} 条` : ""],
      ["triggers", "触发器中心", "bell", descriptions.triggers, result ? `已启用 ${count("trigger")} 条` : ""],
      ["run-logs", "执行日志", "list", descriptions["run-logs"], result ? `共 ${result.total} 条记录` : ""],
      ["run-audit", "回放与审计", "history", descriptions["run-audit"], ""],
      ["agent-collaboration", "可视化多agent协作", "users", descriptions["agent-collaboration"], ""],
    ];
    return `<section class="studio-card"><div class="studio-card-header"><h2>自动化功能</h2></div>
      <div class="automation-entry-grid">${entries.map(([id, title, glyph, description, note]) => `
        <a class="automation-entry" href="#${id}"><span class="studio-glyph">${this.icon(glyph)}</span>
        <span class="automation-entry-copy"><strong>${title}</strong><small>${description}</small>
        ${note ? `<small class="automation-entry-note">${note}</small>` : ""}</span>${this.icon("chevron")}</a>`).join("")}
      </div></section>`;
  }
  overviewBody() {
    if (!this.getSync()?.authenticated) {
      return this.empty("连接服务器并登录后可使用自动化。登录后这里会汇总你的工作流、定时任务、触发器与最近运行。") +
        this.overviewEntries(null);
    }
    if (this.error) return this.empty(this.error) + this.overviewEntries(null);
    if (!Array.isArray(this.result?.runs)) return this.empty("正在读取自动化数据…") + this.overviewEntries(null);
    const { rules, queued, runs, total } = this.result;
    const flows = this.getState().workflows || [];
    const enabled = kind => rules.filter(rule => rule.kind === kind && rule.enabled).length;
    const latest = runs[0];
    const metrics = `<div class="studio-metrics automation-metrics">
      ${this.metric("工作流", flows.length)}${this.metric("已启用定时任务", enabled("schedule"))}
      ${this.metric("已启用触发器", enabled("trigger"))}${this.metric("排队中", queued.length)}
      ${this.metric("运行记录", total)}${this.metric("最近运行", latest ? statuses[latest.status] || latest.status : "—")}
    </div>`;
    const flowCards = flows.map(flow => {
      const flowRules = rules.filter(rule => rule.workflowId === flow.id);
      const lastRun = runs.find(run => run.workflowId === flow.id);
      const active = queued.some(job => job.workflowId === flow.id) ||
        runs.some(run => run.workflowId === flow.id && ["running", "stopping"].includes(run.status));
      const reason = !flow.goal?.trim() ? "请先在画布中填写项目目标" : !flow.nodes?.length ? "请先在画布中添加节点" :
        active ? "已有运行在执行或排队" : "";
      return `<article class="automation-flow">
        <div class="automation-flow-main"><h3>${e(flow.name)}</h3>
          <p class="studio-muted">${flow.nodes?.length || 0} 个节点${flow.goal?.trim() ? " · " + e(flow.goal.trim().slice(0, 80)) : ""}</p>
          <p class="automation-flow-meta">${lastRun ? `最近运行 ${badge(lastRun.status)} <time>${dateLabel(lastRun.startedAt)}</time>` :
            "最近运行记录中暂无此工作流"}</p>
          <p class="automation-flow-rules">${flowRules.length ? flowRules.map(rule =>
            `<span class="studio-badge">${rule.kind === "schedule" ? "定时" : "触发"} · ${e(rule.name)}${rule.enabled ? "" : "（已暂停）"}</span>`).join("") :
            '<span class="studio-muted">未设定时或触发规则</span>'}</p></div>
        <div class="studio-actions">
          ${this.button("automation-run-workflow", "运行", "send", "btn btn-tinted",
            `data-id="${e(flow.id)}"${reason ? ` disabled title="${e(reason)}"` : ""}`)}
          <a class="btn" href="#workflows/${e(flow.id)}">${this.icon("pen")}编辑工作流</a>
          ${this.button("automation-new-rule", "设定时", "calendar", "btn", `data-kind="schedule" data-id="${e(flow.id)}"`)}
          ${this.button("automation-new-rule", "设触发器", "bell", "btn", `data-kind="trigger" data-id="${e(flow.id)}"`)}
        </div></article>`;
    }).join("");
    const workflowsCard = `<section class="studio-card"><div class="studio-card-header">
      <div><h2>我的工作流</h2><p>运行、编辑，或为工作流设置定时与触发规则。</p></div>
      <a class="btn" href="#workflows">${this.icon("workflow")}工作流画布</a></div>
      ${flowCards ? `<div class="automation-flow-list">${flowCards}</div>` :
        this.empty("暂无工作流。新建一个工作流后，可在这里运行它，并设置定时任务或触发器。") +
        `<div class="studio-actions">${this.button("automation-new-workflow", "新建工作流", "plus", "btn btn-primary")}</div>`}
      </section>`;
    const queuedRows = queued.length ? `<section class="studio-card studio-queue"><h2>等待执行 · ${queued.length}</h2>
      <ul>${queued.map(job => `<li><span>${e(job.name)}</span><span>${sourceLabel(job.source)}</span>
      <time>${dateLabel(job.queuedAt)}</time></li>`).join("")}</ul></section>` : "";
    const runRows = runs.slice(0, 8).map(run => `<li class="automation-run">
      <span class="automation-run-main"><strong>${e(run.name)}</strong>
      <small>${sourceLabel(run.source)}${run.source?.name ? " · " + e(run.source.name) : ""} · ${dateLabel(run.startedAt)} · 用时 ${duration(run)}</small></span>
      ${badge(run.status)}<a class="btn" href="#run-audit/${e(run.id)}">回放 ${this.icon("chevron")}</a></li>`).join("");
    const runsCard = `<section class="studio-card"><div class="studio-card-header"><h2>最近运行</h2>
      <a class="btn" href="#run-logs">${this.icon("list")}执行日志</a></div>
      ${runRows ? `<ul class="automation-run-list">${runRows}</ul>` :
        this.empty("暂无运行记录。运行一个工作流，或等待定时任务、触发器执行后，记录会显示在这里。")}
      </section>`;
    return metrics + workflowsCard + queuedRows + runsCard + this.overviewEntries(this.result);
  }
  async runWorkflow(id, control) {
    const sync = this.getSync();
    const flow = (this.getState().workflows || []).find(item => item.id === id);
    if (!sync?.authenticated) throw new Error("请先连接服务器并登录。");
    if (!flow) throw new Error("工作流已不存在。");
    if (!flow.goal?.trim()) throw new Error("请先在画布中填写项目目标。");
    if (!flow.nodes?.length) throw new Error("请先在画布中添加节点。");
    const config = this.getConfig?.();
    if (config && !(config.ready || config.models?.length)) throw new Error("请在服务端配置模型。");
    const userId = sync.user.id;
    control.disabled = true;
    try {
      if (!(await this.flush()) || sync.user?.id !== userId) throw new Error("工作空间或账号已变化，请刷新后重试。");
      const result = await sync.request("/api/workflows/" + encodeURIComponent(id) + "/run", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: uid("run"), revision: sync.revision, userId }),
      });
      if (sync.user?.id !== userId || result.userId !== userId) return;
      this.toast("工作流已开始运行。");
      await this.refresh(true);
    } finally { control.disabled = false; }
  }
  mount() {
    const root = this.host.querySelector("[data-automation-page]");
    if (!root) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
      this.stopReplay();
      this.key = "";
      return;
    }
    if (root.dataset.bound !== "true") {
      root.dataset.bound = "true";
      root.addEventListener("click", event => void this.click(root, event));
      root.addEventListener("submit", event => {
        if (!event.target.matches("[data-automation-filters]")) return;
        event.preventDefault();
        this.filters = { ...Object.fromEntries(new FormData(event.target)), page: 0 };
        void this.refresh(true);
      });
      root.addEventListener("change", event => {
        if (event.target.matches("[data-automation-room]")) {
          this.roomId = event.target.value;
          this.paint();
          root.querySelector("[data-automation-room]")?.focus();
        }
      });
      root.addEventListener("input", event => {
        if (event.target.matches("[data-replay-slider]")) {
          this.frame = Number(event.target.value);
          this.paintReplayFrame();
        }
      });
    }
    const route = this.getRoute();
    if (route.page !== "run-audit" || route.id !== this.result?.run?.id) this.stopReplay();
    this.paint();
    if (route.page === "agent-collaboration" || !this.getSync()?.authenticated) return;
    void this.refresh();
    if (!this.refreshTimer) this.refreshTimer = setInterval(() => {
      const current = this.host.querySelector("[data-automation-page]");
      if (!current || document.hidden || this.dialog.open || this.replayTimer || current.contains(document.activeElement)) return;
      if (this.getRoute().page !== "agent-collaboration") void this.refresh(true);
    }, 6000);
  }
  async refresh(force = false) {
    const sync = this.getSync();
    if (!sync?.authenticated) return;
    const { page, id } = this.getRoute();
    const detail = page === "run-audit" && id;
    if (detail && !runIdPattern.test(id)) {
      this.result = null;
      this.error = "执行记录不存在。";
      this.paint();
      return;
    }
    const query = new URLSearchParams(isLog(page) ? this.filters : {});
    const path = detail ? "/api/automation/runs/" + id : "/api/automation?" + query;
    const key = sync.user.id + ":" + page + ":" + path;
    if (this.key === key && !force) return;
    if (this.key !== key) {
      this.result = null;
      this.frame = 0;
      this.error = "";
      this.key = key;
      this.paint();
    }
    const sequence = ++this.sequence, epoch = this.epoch;
    const active = () => this.key === key && this.sequence === sequence && this.epoch === epoch &&
      sync.authenticated && this.getRoute().page === page && this.getRoute().id === id;
    try {
      const result = await sync.request(path);
      if (!active() || result.userId !== sync.user?.id) return;
      const same = JSON.stringify(this.result) === JSON.stringify(result) && !this.error;
      this.result = result;
      this.error = "";
      if (!same) this.paint();
    } catch (error) {
      if (!active()) return;
      this.error = error.message;
      this.paint();
    }
  }
  paint() {
    const region = this.host.querySelector("[data-automation-results]");
    if (!region) return;
    const { page, id } = this.getRoute();
    if (page === "automation") region.innerHTML = this.overviewBody();
    else if (page === "agent-collaboration") region.innerHTML = this.collaboration();
    else if (!this.getSync()?.authenticated) region.innerHTML = this.empty("连接服务器并登录后可使用自动化。");
    else if (this.error) region.innerHTML = this.empty(this.error);
    else if (page === "run-audit" && id ? this.result?.run?.id !== id : !Array.isArray(this.result?.runs)) {
      region.innerHTML = this.empty("正在读取自动化数据…");
    }
    else if (page === "run-audit" && id) {
      region.innerHTML = this.replay(this.result.run);
      this.paintReplayFrame();
    } else if (isLog(page)) region.innerHTML = this.logs(page);
    else region.innerHTML = this.rules(kindFor(page));
  }
  empty(message) { return `<p class="studio-empty" role="status">${e(message)}</p>`; }
  metric(label, value) { return `<div class="studio-metric"><span>${label}</span><strong>${e(value)}</strong></div>`; }
  collaboration() {
    const rooms = this.getRooms();
    if (!rooms.length) return this.empty("暂无协作任务。新建协作，添加至少两位模型成员并发送目标。");
    const room = rooms.find(item => item.id === this.roomId) || rooms[0];
    const lead = room.members.find(member => member.lead);
    const complete = room.members.filter(member => member.status === "success").length;
    return `<section class="studio-card">
      <div class="studio-card-header"><label class="studio-select">协作会话<select class="input" data-automation-room>
      ${rooms.map(item => choice(item.id, item.title, room.id)).join("")}</select></label>
      <a class="btn btn-tinted" href="#chat/${e(room.id)}">在 AI 对话中打开 ${this.icon("arrow")}</a></div>
      <div class="studio-metrics">${this.metric("模型成员", room.members.length)}${this.metric("已完成成员", complete)}
        ${this.metric("主控模型", lead?.name || "待选择")}</div>
      <div class="studio-graph"><div class="studio-graph-node"><h3>协作目标</h3><p>${e(room.goal || "发送目标后显示在这里。")}</p></div>
        <span class="studio-graph-arrow" aria-hidden="true">${this.icon("arrow")}</span>
        <div class="studio-graph-members"><h3>成员并行</h3>
          ${room.members.map(member => `<div class="studio-graph-node"><div class="studio-agent-head">
            ${this.avatar(member.name, member.provider, member.key, member.model)}<div><strong>${e(member.name)}</strong><small>${e(member.role)}${member.lead ? " · 主控" : ""}</small></div>
            ${badge(member.status)}</div>${member.assignment ? `<p>${e(member.assignment)}</p>` : ""}</div>`).join("") || "<p>请在 AI 对话中添加模型成员。</p>"}
        </div><span class="studio-graph-arrow" aria-hidden="true">${this.icon("arrow")}</span>
        <div class="studio-graph-node"><h3>主控汇总</h3>${badge(room.summaryStatus)}<p>${e(room.summary || "成员回复完成后，在这里查看汇总。")}</p></div>
      </div></section>`;
  }
  rules(kind) {
    const rules = this.result.rules.filter(rule => rule.kind === kind);
    const queued = new Set(this.result.queued.map(run => run.ruleId));
    const workflows = this.getState().workflows || [];
    const enabled = rules.filter(rule => rule.enabled);
    const next = Math.min(...enabled.filter(rule => rule.nextAt != null).map(rule => rule.nextAt));
    const count = rules.filter(rule => queued.has(rule.id)).length;
    const rows = rules.map(rule => {
      const state = rule.enabled ? "已启用" : kind === "schedule" && rule.nextAt == null ? "单次已派发" : "已暂停";
      const flow = workflows.find(item => item.id === rule.workflowId);
      return `<tr><th scope="row">${e(rule.name)}<small>${e(flow?.name || "工作流已移除")}</small></th>
        <td>${kind === "schedule" ? intervals[rule.repeat] : triggers[rule.event]}</td>
        <td>${kind === "schedule" ? dateLabel(rule.enabled ? rule.nextAt : null) : eventDescriptions[rule.event]}</td>
        <td><span class="studio-badge">${state}</span>${queued.has(rule.id) ? badge("queued") : ""}</td>
        <td><div class="studio-actions">${this.button("automation-edit", "编辑", "pen", "btn", `data-id="${rule.id}"`)}
          ${this.button("automation-toggle", rule.enabled ? "暂停" : "启用", "", "btn", `data-id="${rule.id}"`)}
          ${this.button("automation-run", "运行一次", "", "btn btn-tinted", `data-id="${rule.id}" ${!flow || queued.has(rule.id) ? "disabled" : ""}`)}
          ${this.button("automation-delete", "删除", "trash", "btn", `data-id="${rule.id}"`)}</div></td></tr>`;
    }).join("");
    const heading = kind === "schedule" ? "任务列表" : "触发器列表";
    const info = kind === "schedule" ? "按北京时间执行。模型通道繁忙时进入队列。" : "触发运行时使用工作流当前配置。每条规则最多保留一次待执行运行。";
    return `<div class="studio-metrics">${this.metric("已启用", enabled.length)}${this.metric("排队中", count)}
      ${kind === "schedule" ? this.metric("下一次执行", Number.isFinite(next) ? dateLabel(next) : "—") : this.metric("规则总数", rules.length)}</div>
      <section class="studio-card"><div class="studio-card-header"><div><h2>${heading}</h2><p>${info}</p></div><a class="btn" href="#run-logs">执行日志 ${this.icon("arrow")}</a></div>
      ${rows ? `<div class="studio-table-scroll"><table class="studio-table"><thead><tr><th>规则 / 工作流</th><th>${kind === "schedule" ? "频率" : "事件"}</th>
        <th>${kind === "schedule" ? "下次执行 · 北京时间" : "触发条件"}</th><th>状态</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div>` :
        this.empty(!workflows.length ? "请创建工作流后，再为它设置定时或触发规则。" :
          kind === "schedule" ? "暂无定时任务。新建规则以选择工作流和执行时间。" : "暂无触发器。新建规则以选择触发事件和工作流。")}</section>`;
  }
  logs(page) {
    const { runs, total, page: index, pageSize, queued } = this.result;
    const filtered = this.filters.status || this.filters.search || this.filters.source;
    const rows = runs.map(run => `<tr><th scope="row">${e(run.name)}<code>${e(run.id)}</code></th><td>${sourceLabel(run.source)}
      ${run.source?.name ? `<small>${e(run.source.name)}</small>` : ""}</td><td>${badge(run.status)}</td><td>${dateLabel(run.startedAt)}</td>
      <td>${duration(run)}</td><td>${run.completed} / ${run.nodeCount}</td><td>${run.tokens.toLocaleString("zh-CN")}</td>
      <td><a class="btn" href="#run-audit/${e(run.id)}">${page === "run-audit" ? "回放" : "查看详情"} ${this.icon("chevron")}</a></td></tr>`).join("");
    return `${!filtered && queued.length && page === "run-logs" ? `<section class="studio-card studio-queue"><h2>等待执行 · ${queued.length}</h2>
      <ul>${queued.map(job => `<li><span>${e(job.name)}</span><span>${sourceLabel(job.source)}</span><time>${dateLabel(job.queuedAt)}</time></li>`).join("")}</ul></section>` : ""}
      <section class="studio-card"><div class="studio-card-header"><h2>${page === "run-logs" ? "运行记录" : "选择回放记录"} · ${total}</h2>
        <span class="studio-muted">北京时间</span></div>
        ${rows ? `<div class="studio-table-scroll"><table class="studio-table"><thead><tr><th>工作流 / 运行编号</th><th>来源</th><th>状态</th><th>开始时间</th>
          <th>用时</th><th>完成节点</th><th>Token</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div>` : this.empty("没有符合条件的执行记录。")}
        ${index || total > pageSize ? `<div class="studio-pagination">${this.button("automation-prev", "上一页", "", "btn", index ? "" : "disabled")}
          <span>第 ${index + 1} 页</span>${this.button("automation-next", "下一页", "", "btn", (index + 1) * pageSize < total ? "" : "disabled")}</div>` : ""}
      </section>`;
  }
  replay(run) {
    const events = timeline(run);
    return `<section class="studio-card"><div class="studio-card-header"><div><h2>${e(run.name)}</h2><code>${e(run.id)}</code></div>
        <div class="studio-actions">${badge(run.status)}${this.button("automation-export", "导出执行记录", "download", "btn")}</div></div>
      <div class="studio-metrics">${this.metric("触发来源", sourceLabel(run.source))}${this.metric("执行时间 · 北京时间", dateLabel(run.startedAt))}
        ${this.metric("持续时间", duration(run))}</div>
      ${run.source?.name ? `<p class="studio-muted">触发规则 · ${e(run.source.name)}</p>` : ""}
      ${run.goal ? `<details class="studio-run-goal"><summary>运行目标</summary><pre>${e(run.goal)}</pre></details>` : ""}
      ${run.error ? `<p class="studio-empty">${e(run.error)}</p>` : ""}</section>
      <div class="studio-layout studio-replay-layout"><section class="studio-card"><h2>事件时间线</h2><ol class="studio-timeline">
        ${events.map((item, index) => `<li><button type="button" data-action="automation-frame" data-id="${index}"><time>${dateLabel(item.at)}</time>
          <strong>${e(item.name)}</strong></button></li>`).join("")}</ol></section>
        <section class="studio-card"><div class="studio-card-header"><h2>节点检查</h2>
          <div class="studio-actions">${this.button("automation-back", "上一步", "", "btn")}${this.button("automation-play", "播放", "", "btn btn-tinted")}
            ${this.button("automation-forward", "下一步", "", "btn")}</div></div>
          <label class="studio-slider">回放进度 <input type="range" data-replay-slider min="0" max="${events.length - 1}" value="0"></label>
          <div data-replay-frame></div></section></div>`;
  }
  paintReplayFrame() {
    const area = this.host.querySelector("[data-replay-frame]");
    if (!area || !this.result?.run) return;
    const events = timeline(this.result.run);
    this.frame = Math.min(events.length - 1, Math.max(0, this.frame));
    const item = events[this.frame];
    const node = item.node;
    const source = node?.upstream ? node.upstream.join("、") || "工作流目标" : "未记录";
    area.innerHTML = `<h3>${e(item.name)}</h3><p class="studio-muted">${dateLabel(item.at)}</p>
      ${item.description ? `<p>${e(item.description)}</p>` : ""}
      ${node ? `<dl class="studio-node-detail"><dt>模型</dt><dd>${e(node.model || "未记录模型")}</dd><dt>输入来源</dt><dd>${e(source)}</dd>
        ${item.result ? `<dt>Token</dt><dd>${node.tokens ?? "—"}</dd></dl>
        ${node.error || node.output ? `<pre>${e(node.error || node.output)}</pre>` : ""}` : "</dl>"}` : ""}`;
    this.host.querySelector("[data-replay-slider]").value = String(this.frame);
    for (const control of this.host.querySelectorAll("[data-action=automation-frame]")) {
      control.setAttribute("aria-current", Number(control.dataset.id) === this.frame ? "step" : "false");
    }
    this.host.querySelector("[data-action=automation-back]").disabled = this.frame === 0;
    this.host.querySelector("[data-action=automation-forward]").disabled = this.frame === events.length - 1;
    this.host.querySelector("[data-action=automation-play]").textContent = this.replayTimer ? "暂停" : "播放";
  }
  stopReplay() { clearInterval(this.replayTimer); this.replayTimer = null; }
  async post(input, id = "", action = "") {
    const sync = this.getSync();
    if (!sync?.authenticated) throw new Error("请先连接服务器并登录。");
    const userId = sync.user.id;
    if (!(await this.flush()) || sync.user?.id !== userId) throw new Error("工作空间或账号已变化，请刷新后重试。");
    const result = await sync.request("/api/automation/rules" + (id ? "/" + id : "") + action, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, userId }),
    });
    return sync.authenticated && result.userId === sync.user?.id;
  }
  edit(rule, kind, workflowId = "") {
    if (!this.getSync()?.authenticated) throw new Error("请先连接服务器并登录。");
    const workflows = this.getState().workflows || [];
    if (!workflows.length) throw new Error("请先在「工作流」中创建一个工作流。");
    const title = (rule ? "编辑" : "新建") + (kind === "schedule" ? "定时任务" : "触发器");
    const firstAt = dateInput(rule?.firstAt || Date.now() + 5 * 60 * 1000);
    const selected = rule?.workflowId || workflowId;
    const available = workflows.some(flow => flow.id === selected);
    this.openDialog(title, `<form class="dialog-body" data-automation-rule-form>
      <label>规则名称<input class="input" name="name" maxlength="80" required value="${e(rule?.name || "")}"></label>
      <label>工作流<select class="input" name="workflowId" aria-label="工作流" required>${choice("", "选择工作流", available ? selected : "")}
        ${workflows.map(flow => choice(flow.id, flow.name, selected)).join("")}</select></label>
      ${kind === "schedule" ? `<div class="studio-fields"><label>首次执行 · 北京时间<input class="input" type="datetime-local" name="firstAt" required value="${firstAt}"></label>
        <label>频率<select class="input" name="repeat">${choices(intervals, rule?.repeat || "once")}</select></label></div>` :
        `<label>触发事件<select class="input" name="event">${choices(triggers, rule?.event || "manual")}</select></label>`}
      <label>运行目标<input class="input" name="goal" maxlength="4000" value="${e(rule?.goal || "")}" placeholder="留空时使用工作流中保存的目标"></label>
      <label class="studio-checkbox"><input type="checkbox" name="enabled" ${rule?.enabled === false ? "" : "checked"}>启用规则</label>
      <p class="studio-muted">执行会调用工作流所配置的模型。</p>
      <p class="dialog-error" role="alert"></p><div class="dialog-actions">${this.button("close-dialog", t("取消"), "", "btn")}
      <button type="submit" class="btn btn-primary">${t("保存")}</button></div></form>`);
    const form = this.dialog.querySelector("[data-automation-rule-form]");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const control = form.querySelector("[type=submit]");
      const input = { ...Object.fromEntries(new FormData(form)), kind, enabled: form.elements.enabled.checked };
      control.disabled = true;
      try {
        if (!await this.post(input, rule?.id)) return;
        if (this.dialog.contains(form)) this.closeDialog();
        this.toast("规则已保存。");
        await this.refresh(true);
      } catch (error) { form.querySelector("[role=alert]").textContent = error.message; }
      finally { control.disabled = false; }
    });
  }
  async click(root, event) {
    const control = event.target.closest("[data-action^=automation-]");
    if (!control || control.disabled) return;
    const { action, id } = control.dataset;
    if (!this.getSync()?.authenticated) { this.toast("请先连接服务器并登录。", true); return; }
    const run = this.result?.run;
    const rule = this.result?.rules?.find(item => item.id === id);
    try {
      if (action === "automation-new-room") this.newRoom();
      if (action === "automation-new-workflow") this.newWorkflow();
      if (action === "automation-new-rule") this.edit(null, control.dataset.kind, id || "");
      if (action === "automation-run-workflow") await this.runWorkflow(id, control);
      if (action === "automation-refresh") await this.refresh(true);
      if (action === "automation-edit") this.edit(rule, kindFor(root.dataset.automationPage));
      if (action === "automation-prev" || action === "automation-next") {
        this.filters.page += action === "automation-prev" ? -1 : 1;
        await this.refresh(true);
      }
      if (action === "automation-delete" && rule) this.confirmDialog("删除规则？", "规则和排队中的运行将移除。已开始的执行可在执行日志中查看。", "删除", async () => {
        if (await this.post({ remove: true }, id)) await this.refresh(true);
      });
      if (action === "automation-toggle" && rule) {
        if (!rule.enabled && rule.kind === "schedule" && rule.repeat === "once" && rule.firstAt <= Date.now()) {
          this.edit(rule, rule.kind);
          return;
        }
        const input = { ...rule, enabled: !rule.enabled, firstAt: rule.firstAt == null ? "" : dateInput(rule.firstAt) };
        control.disabled = true;
        if (await this.post(input, id)) await this.refresh(true);
      }
      if (action === "automation-run" && rule) {
        control.disabled = true;
        if (await this.post({}, id, "/run")) { this.toast("已加入执行队列。"); await this.refresh(true); }
      }
      if (!run) return;
      if (action === "automation-export") this.download(run.id + ".json", JSON.stringify(run, null, 2));
      if (["automation-frame", "automation-back", "automation-forward"].includes(action)) {
        this.stopReplay();
        this.frame = action === "automation-frame" ? Number(id) : this.frame + (action === "automation-back" ? -1 : 1);
        this.paintReplayFrame();
      }
      if (action === "automation-play") {
        const last = timeline(run).length - 1;
        if (this.replayTimer) this.stopReplay();
        else if (last) {
          if (this.frame >= last) this.frame = 0;
          this.replayTimer = setInterval(() => {
            if (++this.frame >= last) this.stopReplay();
            this.paintReplayFrame();
          }, 1200);
        }
        this.paintReplayFrame();
      }
    } catch (error) { this.toast(error.message, true); }
    finally {
      if (action === "automation-toggle" || action === "automation-run") control.disabled = false;
    }
  }
};
