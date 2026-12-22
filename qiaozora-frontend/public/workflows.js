import { t } from "./locale.js";
import { escapeHtml as e, uid } from "./core.js";
import {
  MAX_WORKFLOWS, MAX_WORKFLOW_NODES, WORKFLOW_PLANE, WORKFLOW_STAGES, WORKFLOW_STATUS,
  canConnectWorkflow, projectWorkflow, workflowNode, workflowPosition,
} from "./workflow-core.js";

const running = run => ["running", "stopping"].includes(run?.status);
const privateStageType = "application/x-wqs-workflow-stage";
const plane = WORKFLOW_PLANE;
const panels = {
  palette: { id: "flow-node-palette", label: "节点栏" },
  inspector: { id: "flow-node-settings", label: "节点设置" },
};
const modelTones = ["blue", "green", "purple", "orange", "cyan"];
const stageNotes = {
  plan: "拆解目标与验收标准", design: "页面结构与关键交互", develop: "实现方案与关键代码",
  review: "测试、边界与修正项", deliver: "整合产出与交付清单",
};
const timeText = ms => {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const format = value => String(value).padStart(2, "0");
  return format(Math.floor(secs / 60)) + ":" + format(secs % 60);
};
const pathFor = id => "/api/workflows/" + encodeURIComponent(id) + "/run";
const newNodeId = () => uid("node");
const field = (form, name) => String(new FormData(form).get(name) || "").trim();

export class WorkflowsView {
  constructor(deps) {
    Object.assign(this, deps);
    let nextId = 0;
    this.preview = projectWorkflow("workflow-template", () => "node-template-" + ++nextId, "项目开发模板", "");
    this.drafts = new Map();
    this.clear();
    this.resize = new ResizeObserver(() => this.fit(false));
    for (const element of [this.host, this.dialog]) {
      element.addEventListener("click", event => this.click(event).catch(error => this.toast(error.message, true)));
      element.addEventListener("submit", event => this.submit(event));
    }
    this.host.addEventListener("input", event => this.storeDraft(event.target));
    this.host.addEventListener("change", event => {
      if (event.target.matches("[data-flow-select]")) this.go("workflows", event.target.value);
      else this.storeDraft(event.target);
    });
    this.host.addEventListener("pointerdown", event => this.pointerDown(event));
    this.host.addEventListener("pointermove", event => this.pointerMove(event));
    this.host.addEventListener("pointerup", event => this.pointerEnd(event));
    this.host.addEventListener("pointercancel", event => this.pointerEnd(event, true));
    this.host.addEventListener("keydown", event => this.keydown(event));
    this.host.addEventListener("dragstart", event => {
      const button = event.target.closest("[data-flow-stage]");
      if (!button || !button.draggable || !this.editable()) return;
      event.dataTransfer.setData(privateStageType, button.dataset.flowStage);
      event.dataTransfer.effectAllowed = "copy";
    });
    this.host.addEventListener("dragover", event => {
      if (event.target.closest(".flow-viewport") && this.editable() && event.dataTransfer.types.includes(privateStageType)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    });
    this.host.addEventListener("drop", event => {
      if (!event.target.closest(".flow-viewport") || !event.dataTransfer.types.includes(privateStageType)) return;
      event.preventDefault();
      try { this.addNode(event.dataTransfer.getData(privateStageType), this.worldPoint(event)); }
      catch (error) { this.toast(error.message, true); }
    });
    setInterval(() => { if (!document.hidden && this.root?.isConnected) { this.poll(); this.updateMetrics(); } }, 1200);
  }
  clear() {
    this.epoch = (this.epoch || 0) + 1;
    this.drafts.clear();
    this.resize?.disconnect();
    this.root = null;
    this.selected = "";
    this.panelOpen = { palette: true, inspector: true };
    this.from = "";
    this.drag = null;
    this.zoom = 1;
    this.manualZoom = false;
    this.run = null;
    this.runKey = "";
    this.ready = false;
    this.busy = false;
    this.loading = null;
    this.checked = 0;
    this.error = "";
  }
  graph() {
    const items = this.getState().workflows || [];
    return items.find(item => item.id === this.getRoute().id) || items[0] || this.preview;
  }
  get hasDrafts() { return this.drafts.size > 0; }
  editable() {
    return this.graph() !== this.preview && Boolean(this.getSync()?.canWrite) && !this.busy && !running(this.run);
  }
  modelName(key) {
    const config = this.getConfig();
    return key ? config.models?.find(model => model.key === key)?.name || "模型已停用" : config.ready && config.model ? config.model : "未配置默认模型";
  }
  btn(action, label, glyph, classes = "btn", extra = "") {
    return `<button type="button" class="${classes}" data-flow-action="${action}" ${extra}>${glyph ? this.icon(glyph) : ""}${e(label)}</button>`;
  }
  iconButton(action, label, glyph, extra = "") {
    return this.btn(action, "", glyph, "icon-button", `aria-label="${e(label)}" title="${e(label)}" ${extra}`);
  }
  panelLabel(name) {
    return (this.panelOpen[name] ? "收起" : "展开") + panels[name].label;
  }
  panelButton(name) {
    const label = this.panelLabel(name);
    return this.btn("toggle-panel", "", "chevron", "icon-button flow-panel-toggle flow-" + name + "-toggle",
      `data-flow-panel="${name}" aria-controls="${panels[name].id}" aria-expanded="${this.panelOpen[name]}" aria-label="${label}" title="${label}"`);
  }
  togglePanel(button) {
    const name = button.dataset.flowPanel;
    const open = this.panelOpen[name] = !this.panelOpen[name];
    const panel = this.root.querySelector("#" + panels[name].id);
    panel.hidden = !open;
    panel.closest(".flow-workspace").dataset[name + "Open"] = String(open);
    const label = this.panelLabel(name);
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", label);
    button.title = label;
  }
  render() {
    return `<div id="workflow-board">${this.layout()}</div>`;
  }
  layout() {
    const flow = this.graph();
    const items = this.getState().workflows || [];
    if (!items.length) return `<h1 id="page-title" class="visually-hidden" tabindex="-1">${t("智能工作流")}</h1>
      <section class="flow-sheet flow-empty-sheet" aria-labelledby="page-title">
        <div class="flow-toolbar">
          <a class="btn flow-back" href="#automation">${this.icon("chevron")}${t("自动化总览")}</a>
        </div>
        <div class="flow-canvas-empty flow-empty-state">
          <strong>还没有工作流</strong>
          <p>新建时可选择「项目开发」模板或空白画布，创建后保存到你的工作空间。</p>
          ${this.btn("new", t("新建工作流"), "plus", "btn btn-primary")}
        </div>
      </section>`;
    const preview = flow === this.preview;
    const selected = flow.nodes.find(node => node.id === this.selected) || flow.nodes[0];
    this.selected = selected?.id || "";
    return `<h1 id="page-title" class="visually-hidden" tabindex="-1">${t("智能工作流")}</h1>
      <section class="flow-sheet" aria-labelledby="page-title">
        <div class="flow-toolbar">
          <nav class="flow-breadcrumb" aria-label="面包屑">
            <a class="btn flow-back" href="#automation">${this.icon("chevron")}${t("自动化总览")}</a>
            <span class="flow-crumb-sep" aria-hidden="true">›</span>
            <span class="flow-crumb-current">${t("智能工作流")}</span>
          </nav>
          <div class="flow-title-group"><span class="flow-title-dot" data-flow-title-dot data-status="pending" aria-hidden="true"></span>${this.icon("workflow")}
          ${preview ? `<strong>${e(flow.name)}</strong>` :
            `<select class="input flow-select" data-flow-select aria-label="${t("切换工作流")}">${items.map(item =>
              `<option value="${e(item.id)}" ${flow.id === item.id ? "selected" : ""}>${e(item.name)}</option>`).join("")}</select>
            ${this.iconButton("edit-flow", t("编辑工作流"), "pen")}
            ${this.iconButton("delete-flow", t("删除工作流"), "trash")}`}
          </div>
          <div class="flow-toolbar-actions">
            <div class="flow-run-action" data-flow-run-action></div>
            ${this.btn("new", t("新建工作流"), "plus", "btn btn-tinted")}
          </div>
        </div>
        <div class="flow-metrics" data-flow-metrics></div>
        <div class="flow-workspace" data-palette-open="${this.panelOpen.palette}" data-inspector-open="${this.panelOpen.inspector}">
          <div class="flow-palette-wrap">
            <aside class="flow-palette" id="flow-node-palette" aria-labelledby="flow-palette-title" ${this.panelOpen.palette ? "" : "hidden"}>
              <div class="flow-palette-heading"><h2 id="flow-palette-title">${t("节点")}</h2>
                ${this.iconButton("add-custom", t("添加自定义节点"), "plus", "data-flow-edit")}
              </div>
              <p class="flow-palette-group">流程节点</p>
              <div class="flow-stage-list">${Object.entries(WORKFLOW_STAGES).map(([key, stage]) =>
                `<button type="button" class="flow-stage flow-tone-${stage.tone}" data-flow-action="add" data-flow-stage="${key}"
                  aria-label="添加${stage.title}" draggable="false"><span class="flow-glyph">${this.icon(stage.icon)}</span>
                  <span class="flow-stage-text"><span class="flow-stage-name">${stage.title}</span>
                  <span class="flow-stage-note">${stageNotes[key] || ""}</span></span><span class="flow-stage-add" aria-hidden="true">+</span></button>`).join("")}</div>
              <p class="flow-palette-tip">点击或拖拽到画布添加节点，拖动右侧端口连线。</p>
            </aside>
            ${this.panelButton("palette")}
          </div>
          <section class="flow-canvas" aria-label="流程画布">
            <div class="flow-viewport" tabindex="0" role="region" aria-label="可滚动的节点画布">
              <div class="flow-spacer">
                <div class="flow-world">
                  <svg class="flow-paths" viewBox="0 0 ${plane.width} ${plane.height}" aria-hidden="true">
                    <defs><linearGradient id="flow-edge-grad" x1="0" y1="0" x2="1" y2="0">
                      <stop class="flow-grad-from" offset="0"/><stop class="flow-grad-to" offset="1"/></linearGradient>
                    <marker id="flow-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 0 L 10 5 L 0 10 Z" fill="context-stroke"/></marker></defs>
                    <g data-flow-edges></g>
                  </svg>
                  ${flow.nodes.map(node => this.nodeMarkup(node)).join("")}
                </div>
              </div>
              ${flow.nodes.length ? "" : '<div class="flow-canvas-empty">从左侧添加节点</div>'}
            </div>
            <div class="flow-controls">
              <span class="flow-count" data-flow-count></span>
              <span class="flow-link-hint" data-flow-link-hint aria-live="polite"></span>
              <div class="flow-zoom" role="group" aria-label="画布缩放">
                ${this.btn("zoom-out", "−", "", "icon-button", 'aria-label="缩小" title="缩小"')}
                <span data-flow-zoom></span>
                ${this.btn("zoom-in", "+", "", "icon-button", 'aria-label="放大" title="放大"')}
                ${this.iconButton("fit", "适应画布", "monitor")}
              </div>
            </div>
          </section>
          <div class="flow-inspector-wrap">
            ${this.panelButton("inspector")}
            <aside class="flow-inspector" id="flow-node-settings" aria-label="${t("节点设置")}" data-flow-inspector ${this.panelOpen.inspector ? "" : "hidden"}></aside>
          </div>
        </div>
      </section>`;
  }
  nodeMarkup(node) {
    const stage = node.custom === true ? { icon: "spark", tone: "cyan" } : WORKFLOW_STAGES[node.stage];
    return `<article class="flow-node flow-tone-${stage.tone}" data-flow-node="${e(node.id)}">
      <button class="flow-node-handle" data-flow-action="select" data-flow-drag="${e(node.id)}" type="button"
        aria-label="选择节点 ${e(node.title)}" aria-pressed="${node.id === this.selected}" title="${e(node.title)}">
        <span class="flow-glyph">${this.icon(stage.icon)}</span><strong>${e(node.title)}</strong>
      </button>
      <span class="flow-node-model" data-flow-model>${e(this.modelName(node.modelKey))}</span>
      <span class="flow-node-state" data-flow-node-state>待运行</span>
      ${this.btn("input", "", "", "flow-port flow-port-in",
        `data-flow-input="${e(node.id)}" aria-label="连接到 ${e(node.title)}" title="${e(node.title)} 输入"`)}
      ${this.btn("output", "", "", "flow-port flow-port-out",
        `data-flow-output="${e(node.id)}" aria-label="从 ${e(node.title)} 连线" title="${e(node.title)} 输出"`)}
      <div class="flow-cursor" data-flow-cursor hidden><span aria-hidden="true"></span><strong></strong></div>
    </article>`;
  }
  mount() {
    const root = this.host.querySelector("#workflow-board");
    if (this.root !== root) {
      this.resize.disconnect();
      this.root = root;
      this.drag = null;
      this.from = "";
      if (!root || !root.querySelector(".flow-viewport")) return;
      this.attachCanvas();
    }
    if (!root || !root.querySelector(".flow-viewport")) { this.root = root; return; }
    const key = this.graph().id;
    if (this.runKey !== key) {
      this.runKey = key;
      this.run = null;
      this.ready = false;
      this.checked = 0;
      this.error = "";
      this.selected = this.graph().nodes[0]?.id || "";
      this.manualZoom = false;
      this.fit(false);
      this.viewport.scrollTo(0, 0);
    }
    this.paint();
    this.renderInspector();
    this.poll();
  }
  attachCanvas() {
    this.viewport = this.root.querySelector(".flow-viewport");
    this.world = this.root.querySelector(".flow-world");
    this.nodes = new Map([...this.world.querySelectorAll("[data-flow-node]")].map(item => [item.dataset.flowNode, item]));
    this.resize.observe(this.viewport);
    this.fit(false);
  }
  redraw() {
    if (!this.root?.isConnected || !this.viewport) return;
    const scroll = [this.viewport.scrollLeft, this.viewport.scrollTop];
    this.resize.disconnect();
    this.root.innerHTML = this.layout();
    this.attachCanvas();
    this.viewport.scrollTo(...scroll);
    this.paint();
    this.renderInspector();
  }
  fit(reset = true) {
    if (!this.world?.isConnected) return;
    const fitted = this.viewport.clientWidth / plane.width;
    if (reset) {
      this.manualZoom = true;
      this.zoom = Math.max(.22, Math.min(1, fitted));
    } else if (!this.manualZoom) this.zoom = Math.max(.78, Math.min(1, fitted));
    const spacer = this.world.parentElement;
    spacer.style.width = plane.width * this.zoom + "px";
    spacer.style.height = plane.height * this.zoom + "px";
    this.world.style.transform = "scale(" + this.zoom + ")";
    this.root.querySelector("[data-flow-zoom]").textContent = Math.round(this.zoom * 100) + "%";
    if (reset) this.viewport.scrollTo(0, 0);
  }
  paint() {
    if (!this.root?.isConnected || !this.root.querySelector(".flow-viewport")) return;
    const flow = this.graph();
    const stepById = new Map((this.run?.nodes || []).map(step => [step.id, step]));
    for (const node of flow.nodes) {
      const card = this.nodes.get(node.id);
      if (!card) continue;
      const pos = this.drag?.kind === "node" && this.drag.id === node.id ? this.drag.position : node;
      card.style.left = pos.x + "px";
      card.style.top = pos.y + "px";
      card.classList.toggle("is-selected", this.selected === node.id);
      card.querySelector("[data-flow-drag]").setAttribute("aria-pressed", String(this.selected === node.id));
      const step = stepById.get(node.id);
      card.dataset.status = step?.status || "pending";
      const cursor = card.querySelector("[data-flow-cursor]");
      cursor.hidden = step?.status !== "running";
      if (!cursor.hidden) {
        const modelIndex = this.getConfig().models?.findIndex(model => model.key === step.modelKey) ?? -1;
        cursor.className = "flow-cursor flow-tone-" + modelTones[Math.max(0, modelIndex) % modelTones.length];
      }
      cursor.lastElementChild.textContent = step?.model || this.modelName(node.modelKey);
      cursor.title = cursor.lastElementChild.textContent;
      card.querySelector("[data-flow-model]").textContent = this.modelName(node.modelKey);
      const status = card.querySelector("[data-flow-node-state]");
      status.textContent = WORKFLOW_STATUS[card.dataset.status] || "待运行";
      for (const port of card.querySelectorAll(".flow-port")) port.disabled = !this.editable();
      card.querySelector("[data-flow-output]").classList.toggle("is-armed", this.from === node.id);
    }
    const canEdit = this.editable();
    for (const stage of this.root.querySelectorAll("[data-flow-stage]")) {
      stage.disabled = !canEdit;
      stage.draggable = canEdit;
    }
    for (const action of this.root.querySelectorAll('[data-flow-action="edit-flow"],[data-flow-action="delete-flow"],[data-flow-edit]'))
      action.disabled = !canEdit;
    const dot = this.root.querySelector("[data-flow-title-dot]");
    if (dot) dot.dataset.status = this.run?.status || "pending";
    const count = this.root.querySelector("[data-flow-count]");
    if (count) count.textContent = flow.nodes.length + " 节点 · " + flow.edges.length + " 连线";
    this.drawEdges();
    this.updateMetrics();
    this.updateRunAction();
    this.updateResult();
  }
  curve(from, to) {
    const distance = Math.max(42, Math.abs(to.x - from.x) * .46);
    return `M ${from.x} ${from.y} C ${from.x + distance} ${from.y}, ${to.x - distance} ${to.y}, ${to.x} ${to.y}`;
  }
  drawEdges() {
    const flow = this.graph();
    const positions = new Map(flow.nodes.map(node => [node.id,
      this.drag?.kind === "node" && this.drag.id === node.id ? this.drag.position : node]));
    const start = id => ({ x: positions.get(id).x + plane.nodeWidth, y: positions.get(id).y + 54 });
    const end = id => ({ x: positions.get(id).x, y: positions.get(id).y + 54 });
    const highlight = (edge) => edge.from === this.selected || edge.to === this.selected;
    this.world.querySelector("[data-flow-edges]").innerHTML = flow.edges.map(edge =>
      `<path class="flow-edge${highlight(edge) ? " is-selected" : ""}${running(this.run) ? " is-live" : ""}" d="${this.curve(start(edge.from), end(edge.to))}" marker-end="url(#flow-arrow)"/>`).join("") +
      (this.drag?.kind === "link" && this.drag.moved ? `<path class="flow-edge is-preview" d="${this.curve(start(this.drag.id), this.drag.position)}"/>` : "");
    const hint = this.root.querySelector("[data-flow-link-hint]");
    hint.textContent = this.from ? "选择目标节点的输入端" : "";
  }
  updateMetrics() {
    if (!this.root?.isConnected || !this.root.querySelector("[data-flow-metrics]")) return;
    const nodes = this.run?.nodes || [];
    const done = nodes.filter(step => step.status === "success").length;
    const active = nodes.filter(step => step.status === "running").length;
    const max = this.run?.nodes.length || this.graph().nodes.length;
    const started = this.run ? Date.parse(this.run.startedAt) : 0;
    const time = started ? timeText((this.run.finishedAt ? Date.parse(this.run.finishedAt) : Date.now()) - started) : "—";
    const tokens = nodes.filter(step => Number.isSafeInteger(step.tokens));
    const pct = max ? Math.round(done / max * 100) : 0;
    const markup = `<div class="flow-progress"><span class="flow-progress-ring" style="--flow-pct:${pct}" aria-hidden="true"><span>${pct}%</span></span>
      <strong>${done} / ${max}</strong><span>完成</span>
      <progress aria-label="节点完成进度" max="${max || 1}" value="${done}"></progress></div>
      <div class="flow-metric-chip" data-active="${active > 0}"><strong>${active}</strong><span>并行</span></div>
      <div class="flow-metric-chip"><strong>${time}</strong><span>用时</span></div>
      ${tokens.length ? `<div class="flow-metric-chip"><strong>${tokens.reduce((total, step) => total + step.tokens, 0).toLocaleString("zh-CN")}</strong><span>Token</span></div>` : ""}
      ${this.run ? `<div class="flow-run-status" data-status="${e(this.run.status)}"><span class="flow-run-dot" aria-hidden="true"></span>${e(WORKFLOW_STATUS[this.run.status] || "—")}</div>` : ""}`;
    const target = this.root.querySelector("[data-flow-metrics]");
    if (target.dataset.markup !== markup) {
      target.dataset.markup = markup;
      target.innerHTML = markup;
    }
  }
  updateRunAction() {
    const target = this.root?.querySelector("[data-flow-run-action]");
    if (!target) return;
    const flow = this.graph();
    const config = this.getConfig();
    const canRun = this.getSync()?.authenticated && this.ready && (config.ready || config.models?.length) &&
      flow.goal.trim() && flow.nodes.length && !this.busy;
    const html = flow === this.preview ? "" :
      running(this.run) ? this.btn("stop", "停止后续节点", "", "btn", this.busy || this.run.status === "stopping" ? "disabled" : "") :
      this.btn("run", this.busy ? "正在提交…" : "运行工作流", "send", "btn btn-primary", canRun ? "" : "disabled");
    const reason = this.error || (flow === this.preview ? "" : !flow.goal.trim() ? "请填写项目目标" :
      !flow.nodes.length ? "请添加节点" : this.ready && !(config.ready || config.models?.length) ? "请在服务端配置模型" : "");
    const markup = (reason ? `<span class="flow-run-hint" role="status">${e(reason)}</span>` : "") + html;
    if (target.dataset.markup !== markup) {
      target.dataset.markup = markup;
      target.innerHTML = markup;
    }
  }
  modelOptions(key) {
    const config = this.getConfig(), models = config.models || [];
    const hasDefault = Boolean(config.ready && config.model);
    return `<option value="" ${hasDefault ? "" : "disabled"}>${hasDefault ? "默认模型 · " + e(config.model) : "未配置默认模型"}</option>` +
      (key && !models.some(model => model.key === key) ? `<option value="${e(key)}" selected>模型已停用</option>` : "") +
      models.map(model => `<option value="${e(model.key)}" ${key === model.key ? "selected" : ""}>
        ${e(model.name || model.id)}${model.provider ? " · " + e(model.provider) : ""}</option>`).join("");
  }
  nodeFields({ title = "", modelKey = "", prompt = "" } = {}, disabled = "") {
    return `<label><span class="flow-field-label">名称</span><input name="title" class="input" required maxlength="60" value="${e(title)}" data-flow-edit ${disabled}></label>
      <label><span class="flow-field-label">${t("模型")}</span><select name="modelKey" aria-label="${t("模型")}" class="input" data-flow-edit ${disabled}>${this.modelOptions(modelKey)}</select></label>
      <label><span class="flow-field-label">任务指令</span><textarea name="prompt" class="input" required maxlength="4000" rows="4" data-flow-edit ${disabled}>${e(prompt)}</textarea></label>`;
  }
  renderInspector() {
    const target = this.root?.querySelector("[data-flow-inspector]");
    if (!target) return;
    const flow = this.graph(), node = flow.nodes.find(node => node.id === this.selected);
    if (!node) {
      target.innerHTML = `<h2>${t("节点设置")}</h2><p class="flow-muted">选择一个节点</p>`;
      return;
    }
    const draft = this.drafts.get(node.id) || node;
    const upstream = flow.edges.filter(edge => edge.to === node.id);
    const disabled = this.editable() ? "" : "disabled";
    const stage = node.custom === true ? { title: "自定义节点", tone: "cyan" } : WORKFLOW_STAGES[node.stage];
    target.innerHTML = `<div class="flow-inspector-top"><h2>${t("节点设置")}</h2>
      ${flow === this.preview ? "" : this.iconButton("remove-node", "删除节点", "trash", "data-flow-edit " + disabled)}</div>
      <p class="flow-inspector-node flow-tone-${stage.tone}"><span class="flow-inspector-dot" aria-hidden="true"></span>${e(node.title)}<span>${e(stage.title)}</span></p>
      <form data-flow-form="node" data-flow-id="${e(node.id)}" class="flow-node-form">
        ${this.nodeFields(draft, disabled)}
        ${flow === this.preview ? "" : '<span class="flow-unsaved" data-flow-unsaved ' + (this.drafts.has(node.id) ? "" : "hidden") + '>未保存</span><button class="btn btn-primary flow-save-node" type="submit" data-flow-edit ' + disabled + '>保存节点</button>'}
      </form>
      ${upstream.length ? `<div class="flow-dependencies"><h3>上游节点</h3>${upstream.map(edge => {
        const source = flow.nodes.find(candidate => candidate.id === edge.from);
        return `<div><span>${e(source.title)}</span>${flow === this.preview ? "" :
          this.iconButton("remove-edge", "移除来自 " + source.title + " 的连线", "close",
            `data-flow-from="${e(source.id)}" data-flow-edit ${disabled}`)}</div>`;
      }).join("")}</div>` : ""}
      <div class="flow-result" data-flow-result></div>`;
    this.updateResult();
  }
  updateResult() {
    const target = this.root.querySelector("[data-flow-result]");
    if (!target) return;
    const step = this.run?.nodes.find(step => step.id === this.selected);
    const markup = !step ? "" : `<h3>运行结果</h3><p class="flow-muted">${e(WORKFLOW_STATUS[step.status])}</p>
      ${step.error ? `<p class="flow-error">${e(step.error)}</p>` : ""}
      ${step.output ? this.btn("result", "查看结果", "file", "btn btn-tinted") : ""}`;
    if (target.dataset.markup !== markup) {
      target.dataset.markup = markup;
      target.innerHTML = markup;
    }
  }
  configChanged() {
    if (!this.root?.isConnected || !this.root.querySelector(".flow-viewport")) return;
    const form = this.root.querySelector('[data-flow-form="node"]');
    const select = form?.elements.modelKey;
    if (select && select !== document.activeElement) select.innerHTML = this.modelOptions(select.value);
    this.paint();
  }
  replaceGraph(fn) {
    if (!this.editable()) throw new Error("请先创建工作流，或等待当前运行结束。");
    const { id } = this.graph();
    this.mutate(state => {
      const flow = state.workflows?.find(item => item.id === id);
      if (!flow) throw new Error("工作流已不存在。");
      fn(flow);
    });
  }
  select(id) {
    if (!this.graph().nodes.some(node => node.id === id)) return;
    this.selected = id;
    this.paint();
    this.renderInspector();
  }
  storeDraft(element) {
    const form = element.closest?.('[data-flow-form="node"]');
    if (!form || !this.root?.contains(form) || !this.editable()) return;
    const values = { title: form.elements.title.value, prompt: form.elements.prompt.value, modelKey: form.elements.modelKey.value };
    this.drafts.set(form.dataset.flowId, values);
    const badge = form.querySelector("[data-flow-unsaved]");
    if (badge) badge.hidden = false;
  }
  saveDrafts(only = "") {
    const drafts = this.graph().nodes.filter(node => (!only || node.id === only) && this.drafts.has(node.id));
    if (!drafts.length) return;
    for (const node of drafts) {
      const { title, prompt } = this.drafts.get(node.id);
      if (!title.trim() || !prompt.trim()) throw new Error("请填写节点的名称和任务指令。");
    }
    this.replaceGraph(flow => {
      for (const node of flow.nodes.filter(item => drafts.some(saved => saved.id === item.id))) {
        const draft = this.drafts.get(node.id);
        Object.assign(node, { title: draft.title.trim(), prompt: draft.prompt.trim(), modelKey: draft.modelKey });
      }
    });
    for (const node of drafts) this.drafts.delete(node.id);
  }
  addNode(stage, point, customFields) {
    const flow = this.graph();
    if (!Object.hasOwn(WORKFLOW_STAGES, stage)) return;
    if (flow.nodes.length >= MAX_WORKFLOW_NODES) throw new Error("每个工作流最多 " + MAX_WORKFLOW_NODES + " 个节点。");
    const index = flow.nodes.length;
    const id = newNodeId();
    const x = point ? point.x - plane.nodeWidth / 2 : this.viewport.scrollLeft / this.zoom + 42 + 48 * (index % 6);
    const y = point ? point.y - plane.nodeHeight / 2 : this.viewport.scrollTop / this.zoom + 45 + 38 * (index % 6);
    const node = workflowNode(id, stage, x, y);
    if (customFields) Object.assign(node, customFields, { custom: true });
    this.replaceGraph(item => item.nodes.push(node));
    this.selected = id;
    this.redraw();
    const handle = this.nodes.get(id)?.querySelector("[data-flow-drag]");
    if (!customFields) handle?.focus({ preventScroll: true });
    return handle;
  }
  connect(from, to) {
    if (!canConnectWorkflow(this.graph(), from, to)) throw new Error("请选择无重复或循环依赖的两个节点。");
    this.replaceGraph(flow => flow.edges.push({ from, to }));
    this.from = "";
    this.selected = to;
    this.paint();
    this.renderInspector();
  }
  worldPoint(event) {
    const rect = this.world.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / this.zoom, y: (event.clientY - rect.top) / this.zoom };
  }
  pointerDown(event) {
    if (event.button !== 0 || !event.isPrimary || !this.root?.contains(event.target) || !this.editable()) return;
    const handle = event.target.closest("[data-flow-drag],[data-flow-output]");
    if (!handle) return;
    const id = handle.dataset.flowDrag || handle.dataset.flowOutput;
    const node = this.graph().nodes.find(node => node.id === id);
    if (!node) return;
    const anchor = this.worldPoint(event);
    this.skipClick = false;
    this.drag = { pointerId: event.pointerId, kind: handle.dataset.flowDrag ? "node" : "link", id,
      anchor, original: { x: node.x, y: node.y }, position: { x: node.x, y: node.y }, moved: false };
    handle.setPointerCapture(event.pointerId);
  }
  pointerMove(event) {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const point = this.worldPoint(event);
    const dx = point.x - drag.anchor.x, dy = point.y - drag.anchor.y;
    if (!drag.moved && Math.hypot(dx, dy) * this.zoom < 4) return;
    drag.moved = true;
    drag.position = drag.kind === "node" ? workflowPosition(drag.original.x + dx, drag.original.y + dy) : point;
    if (drag.kind === "node") {
      const card = this.nodes.get(drag.id);
      card.style.left = drag.position.x + "px";
      card.style.top = drag.position.y + "px";
    }
    this.drawEdges();
  }
  pointerEnd(event, cancelled = false) {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    this.drag = null;
    if (!drag.moved) return;
    this.skipClick = true;
    try {
      if (!cancelled && drag.kind === "node") {
        this.replaceGraph(flow => Object.assign(flow.nodes.find(node => node.id === drag.id), drag.position));
        this.select(drag.id);
      } else if (!cancelled) {
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-flow-input]");
        if (target && this.root.contains(target)) this.connect(drag.id, target.dataset.flowInput);
        else this.from = drag.id;
      }
    } catch (error) { this.toast(error.message, true); }
    this.paint();
  }
  keydown(event) {
    if (!this.root?.contains(event.target)) return;
    if (event.key === "Escape" && this.from) { this.from = ""; this.paint(); return; }
    const handle = event.target.closest("[data-flow-drag]");
    const offsets = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
    if (!handle || !this.editable() || !Object.hasOwn(offsets, event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const [dx, dy] = offsets[event.key];
    try {
      this.replaceGraph(flow => {
        const node = flow.nodes.find(node => node.id === handle.dataset.flowDrag);
        Object.assign(node, workflowPosition(node.x + dx, node.y + dy));
      });
      this.paint();
    } catch (error) { this.toast(error.message, true); }
  }
  editDialog(flow = null) {
    this.openDialog(t(flow ? "编辑工作流" : "新建工作流"), `<form class="dialog-body flow-dialog-form"
      data-flow-form="definition" data-flow-id="${e(flow?.id || "")}">
      <label>名称<input class="input" name="name" required maxlength="70" value="${e(flow?.name || "")}" autofocus></label>
      <label>项目目标<textarea class="input" name="goal" maxlength="6000" rows="4" placeholder="描述要搭建的项目和交付要求">${e(flow?.goal || "")}</textarea></label>
      ${flow ? "" : '<label>起始画布<select class="input" name="template"><option value="project">项目开发</option><option value="blank">空白画布</option></select></label>'}
      <div class="dialog-actions"><button class="btn btn-primary" type="submit">${flow ? "保存工作流" : "创建工作流"}</button></div>
    </form>`);
  }
  customNodeDialog() {
    this.openDialog(t("添加自定义节点"), `<form class="dialog-body flow-dialog-form" data-flow-form="custom-node">
      ${this.nodeFields()}
      <div class="dialog-actions"><button class="btn btn-primary" type="submit">添加节点</button></div>
    </form>`);
    this.dialog.querySelector('[data-flow-form="custom-node"] [name="title"]')?.focus();
  }
  submit(event) {
    const form = event.target.closest("[data-flow-form]");
    if (!form) return;
    event.preventDefault();
    try {
      if (form.dataset.flowForm === "node") {
        this.storeDraft(form.elements.title);
        this.saveDrafts(form.dataset.flowId);
        this.redraw();
        this.toast("节点保存已提交，正在同步");
        return;
      }
      if (form.dataset.flowForm === "custom-node") {
        const title = field(form, "title"), prompt = field(form, "prompt");
        if (!title || !prompt) throw new Error("请填写节点的名称和任务指令。");
        // Reuse the general assistant stage so saved custom nodes also open in older workbench versions.
        const handle = this.addNode("plan", null, { title, prompt, modelKey: field(form, "modelKey") });
        this.closeDialog();
        handle?.focus({ preventScroll: true });
        return;
      }
      const id = form.dataset.flowId, name = field(form, "name"), goal = field(form, "goal");
      if (!name) throw new Error("请填写工作流名称。");
      if (id) {
        this.replaceGraph(flow => Object.assign(flow, { name, goal }));
        this.closeDialog();
        this.redraw();
        return;
      }
      if (!this.getSync()?.canWrite) throw new Error("请先登录账号。");
      const newId = uid("workflow");
      const config = this.getConfig();
      const modelKeys = (config.models || []).map(model => model.key);
      const flow = field(form, "template") === "blank" ? { id: newId, name, goal, nodes: [], edges: [] } :
        projectWorkflow(newId, newNodeId, name, goal, modelKeys);
      this.mutate(state => {
        state.workflows ||= [];
        if (state.workflows.length >= MAX_WORKFLOWS) throw new Error("已达到工作流数量上限。");
        state.workflows.unshift(flow);
      });
      this.closeDialog();
      this.go("workflows", newId);
    } catch (error) { this.toast(error.message, true); }
  }
  async click(event) {
    const button = event.target.closest("[data-flow-action]");
    if (!button || button.disabled) return;
    const action = button.dataset.flowAction;
    if (this.skipClick && ["select", "output"].includes(action)) {
      this.skipClick = false;
      if (event.detail) return;
    }
    const flow = this.graph();
    if (action === "new") this.editDialog();
    else if (action === "toggle-panel") this.togglePanel(button);
    else if (action === "edit-flow") this.editDialog(flow);
    else if (action === "add") this.addNode(button.dataset.flowStage);
    else if (action === "add-custom") this.customNodeDialog();
    else if (action === "select") this.select(button.dataset.flowDrag);
    else if (action === "output") {
      this.from = this.from === button.dataset.flowOutput ? "" : button.dataset.flowOutput;
      this.paint();
    } else if (action === "input") {
      if (this.from) this.connect(this.from, button.dataset.flowInput);
    } else if (action === "remove-edge") {
      this.replaceGraph(item => { item.edges = item.edges.filter(edge => edge.from !== button.dataset.flowFrom || edge.to !== this.selected); });
      this.paint();
      this.renderInspector();
    } else if (action === "remove-node") {
      const node = flow.nodes.find(node => node.id === this.selected);
      if (!node) return;
      this.confirmDialog("删除节点？", "「" + node.title + "」和关联连线将被删除。", "删除节点", () => {
        this.replaceGraph(item => {
          item.nodes = item.nodes.filter(item => item.id !== node.id);
          item.edges = item.edges.filter(edge => edge.from !== node.id && edge.to !== node.id);
        });
        this.drafts.delete(node.id);
        this.from = "";
        this.redraw();
      });
    } else if (action === "delete-flow") {
      if (!this.editable()) return;
      this.confirmDialog("删除工作流？", "「" + flow.name + "」的画布将被删除。", "删除工作流", () => {
        this.mutate(state => { state.workflows = state.workflows.filter(item => item.id !== flow.id); });
        for (const node of flow.nodes) this.drafts.delete(node.id);
        this.go("workflows");
      });
    } else if (action === "fit") this.fit();
    else if (action === "zoom-in" || action === "zoom-out") {
      this.manualZoom = true;
      this.zoom = Math.max(.22, Math.min(1.5, this.zoom + (action === "zoom-in" ? .12 : -.12)));
      this.fit(false);
    } else if (action === "run" || action === "stop") await this.runAction(action);
    else if (["result", "copy-result", "download-result"].includes(action)) {
      const step = this.run?.nodes.find(step => step.id === this.selected);
      if (!step?.output) return;
      if (action === "result") this.openDialog(step.title + " · 运行结果", `<div class="dialog-body">
        <p class="flow-muted">${e(step.model)}${step.tokens !== undefined ? " · " + step.tokens + " Token" : ""}</p>
        <pre class="flow-result-text">${e(step.output)}</pre>
        <div class="dialog-actions">${this.btn("copy-result", "复制", "copy")}${this.btn("download-result", t("下载"), "download", "btn btn-primary")}</div>
      </div>`, "flow-result-dialog");
      else if (action === "copy-result") await this.copy(step.output);
      else this.download(step.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_") + ".md", step.output, "text/markdown;charset=utf-8");
    }
  }
  async poll(force = false) {
    const sync = this.getSync();
    const key = this.graph().id;
    if (!this.root?.isConnected || !sync?.authenticated || key === this.preview.id || this.loading || this.busy) return;
    if (!this.ready && (sync.pending || sync.busy)) return;
    if (!force && Date.now() - this.checked < (!this.ready || running(this.run) ? 950 : 5000)) return;
    const epoch = this.epoch, auth = sync.authCycle;
    const loading = {};
    this.loading = loading;
    this.checked = Date.now();
    try {
      const data = await sync.request(pathFor(key));
      if (epoch !== this.epoch || auth !== sync.authCycle || data.userId !== sync.user?.id || key !== this.runKey || this.busy) return;
      this.run = data.run;
      this.ready = true;
      this.error = "";
      this.paint();
    } catch (error) {
      if (epoch === this.epoch && auth === sync.authCycle && key === this.runKey) {
        this.error = error.status === 404 ? "正在同步工作流" : "暂时无法读取运行状态";
        if (this.root?.isConnected) this.updateRunAction();
      }
    } finally { if (this.loading === loading) this.loading = null; }
  }
  async runAction(action) {
    const sync = this.getSync();
    const key = this.graph().id;
    if (this.busy || !sync?.authenticated || (action === "run" && running(this.run))) return;
    if (action === "run") {
      this.saveDrafts();
      this.redraw();
    }
    const epoch = ++this.epoch, auth = sync.authCycle, userId = sync.user.id;
    this.busy = true;
    this.paint();
    try {
      if (action === "run" && !await this.flush()) return;
      if (epoch !== this.epoch || auth !== sync.authCycle || key !== this.runKey) return;
      const payload = action === "run" ? { requestId: uid("run"), revision: sync.revision } : { runId: this.run.id };
      const result = await sync.request(pathFor(key) + (action === "stop" ? "/stop" : ""), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, userId }),
      });
      if (epoch === this.epoch && auth === sync.authCycle && result.userId === userId && key === this.runKey) {
        this.run = result.run;
        this.checked = 0;
        this.error = "";
        if (this.root?.isConnected) this.renderInspector();
      }
    } finally {
      if (epoch === this.epoch) {
        this.busy = false;
        this.paint();
        this.poll(true);
      }
    }
  }
}
