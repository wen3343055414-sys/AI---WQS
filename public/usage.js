import { t } from "./locale.js";
import { PRODUCT_NAME } from "./brand.js";
import { escapeHtml as e } from "./core.js";
import { USAGE_PERIODS, USAGE_SOURCES, USAGE_STATUSES, usageDate, usageWindow } from "./usage-core.js";

const number = new Intl.NumberFormat("zh-CN");
const compactNumber = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Shanghai" });
const stamp = value => usageDate(value) + " " + clock.format(value);
const countText = value => value === null || value === undefined ? "—" : number.format(value);
const elapsed = value => value === null || value === undefined ? "—" :
  value < 1000 ? number.format(value) + " ms" : (value / 1000).toFixed(1) + " s";
const percent = value => Number.isFinite(value) ? (value * 100).toFixed(1).replace(/\.0$/, "") + "%" : "—";
const rate = item => item.succeeded + item.failed ? percent(item.succeeded / (item.succeeded + item.failed)) : "—";
const tokenCount = item => item.metered || !item.requests ? item.totalTokens : null;
const sorts = { totalTokens: "总 Token", requests: "调用次数", failed: "失败次数", averageMs: "平均耗时" };
function csvCell(value) {
  let s = String(value ?? "");
  if (/^\s*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
function option(value, title, selected) {
  return `<option value="${e(value)}" ${value === selected ? "selected" : ""}>${e(title)}</option>`;
}
function comparisonText(value, previous, comparable, name) {
  if (!comparable || value === null || previous === null) return "";
  if (!previous) return value ? name + "新增 " + countText(value) : name + "持平";
  const difference = value - previous;
  return difference ? name + (difference > 0 ? " +" : " −") + percent(Math.abs(difference) / previous) : name + "持平";
}

export class ModelUsageView {
  constructor({ host, getSync, getConfig, heading, icon, download }) {
    Object.assign(this, { host, getSync, getConfig, heading, icon, download });
    this.clear();
    host.addEventListener("click", event => {
      const button = event.target.closest("[data-usage-action]");
      if (button && this.root()?.contains(button)) this.action(button);
    });
    host.addEventListener("change", event => {
      const field = event.target;
      if (!this.root()?.contains(field)) return;
      const key = field.dataset.usageFilter;
      if (key === "sort") { this.sort = field.value; this.update(); }
      else if (key && this.filters[key] !== field.value) this.filter({ [key]: field.value, page: 1 });
    });
    for (const type of ["mouseover", "focusin"]) host.addEventListener(type, event => {
      const point = event.target.closest("[data-usage-point]");
      if (point && this.root()?.contains(point)) this.selectPoint(Number(point.dataset.usagePoint));
    });
    setInterval(() => {
      if (!document.hidden && !this.root()?.contains(document.activeElement)) this.refresh(false, true);
    }, 20000);
  }
  clear() {
    this.request?.abort();
    this.request = null;
    this.filters = { period: "week", date: usageDate(), model: "", source: "", status: "", page: 1 };
    this.metric = "tokens";
    this.sort = "totalTokens";
    this.point = -1;
    this.data = null;
    this.options = [];
    this.error = "";
  }
  root() { return this.host.querySelector("#usage-dashboard"); }
  mount() {
    if (this.data) this.paintChart(this.root());
    else if (this.root() && !this.error) this.refresh();
  }
  render() {
    return `<section id="usage-dashboard" aria-label="${t("模型用量统计")}">${this.content()}</section>`;
  }
  button(action, label, icon = "", style = "btn", extra = "") {
    return `<button type="button" class="${style}" data-usage-action="${action}" ${extra}>${icon ? this.icon(icon) : ""}${e(label)}</button>`;
  }
  get models() {
    const catalog = new Map(this.options.map(model => [model.id, model]));
    for (const model of this.getConfig().models || [])
      catalog.set(model.key, { id: model.key, model: model.name || model.id, provider: model.provider || "" });
    return catalog;
  }
  content() {
    const data = this.data, filters = this.filters, date = usageDate();
    const range = usageWindow(filters.period, filters.date);
    const rangeLabel = range ? range.firstDate === range.lastDate ? range.firstDate : range.firstDate + " 至 " + range.lastDate : "";
    return this.heading("模型用量", `<div class="usage-actions">
      ${this.button("refresh", t("刷新"), "refresh", "btn", this.request ? "disabled" : "")}
      ${this.button("export", t("导出统计"), "download", "btn btn-primary", data?.total.requests ? "" : "disabled")}
    </div>`) + `<div class="usage-toolbar">
      <div class="segmented usage-period" role="group" aria-label="${t("统计周期")}">${Object.entries(USAGE_PERIODS).map(([key, name]) =>
        this.button("period", t(name), "", filters.period === key ? "active" : "", `data-value="${key}" aria-pressed="${filters.period === key}"`)).join("")}</div>
      <div class="usage-calendar">
        ${this.button("previous", "", "chevron", "icon-button usage-previous", `aria-label="${t("上一周期")}" title="${t("上一周期")}"`)}
        <input class="input" type="date" id="usage-date" aria-label="${t("统计日期")}" data-usage-filter="date" value="${e(filters.date)}" max="${date}">
        ${this.button("next", "", "chevron", "icon-button", `aria-label="${t("下一周期")}" title="${t("下一周期")}" ` + (!range || range.nextDate > date ? "disabled" : ""))}
        ${this.button("current", t("本期"), "", "btn btn-quiet", filters.date === date ? "disabled" : "")}
      </div>
      <div class="usage-filters">
        <select class="input" id="usage-model" aria-label="${t("筛选模型")}" data-usage-filter="model">
          ${option("", t("全部模型"), filters.model)}
          ${[...this.models.values()].map(model => option(model.id, model.model + (model.provider ? " · " + model.provider : ""), filters.model)).join("")}
        </select>
        <select class="input" id="usage-source" aria-label="${t("筛选调用来源")}" data-usage-filter="source">
          ${option("", t("全部来源"), filters.source)}${Object.entries(USAGE_SOURCES).map(([key, name]) => option(key, t(name), filters.source)).join("")}
        </select>
      </div>
    </div><div class="usage-range"><span>${e(rangeLabel)} · ${t("北京时间")}</span>
      ${data?.since && range?.from < data.since ? `<span>记录始于 ${e(usageDate(data.since))}</span>` : ""}
    </div>${this.error ? `<p class="usage-notice" role="status">${e(this.error)}</p>` : ""}
    ${data ? this.report(data) : this.empty(this.error ? "读取用量失败" : this.getSync()?.mode === "local" ? "连接服务后查看实际用量" : "正在读取用量")}`;
  }
  empty(message) {
    return `<div class="usage-empty">${this.icon("chart")}<span>${t(message)}</span></div>`;
  }
  summary(data) {
    const { total, comparison, window } = data;
    const label = window.current ? "较上期同期" : "较上期";
    const comparable = data.since !== null && data.since < window.previousTo;
    const delta = (now, then) => comparisonText(now, then, comparable, label);
    const unfinished = total.running + total.interrupted;
    return `<div class="usage-summary">
      ${this.kpi(t("总 Token"), countText(tokenCount(total)), "layers", "blue",
        total.metered ? "输入 " + countText(total.inputTokens) + " · 输出 " + countText(total.outputTokens) :
          total.requests ? "服务商未回传 Token" : "",
        delta(tokenCount(total), tokenCount(comparison)))}
      ${this.kpi(t("调用次数"), countText(total.requests), "chart", "green",
        data.byModel.length ? data.byModel.length + " 个模型 · " + total.metered + " 次报告 Token" : "",
        delta(total.requests, comparison.requests))}
      ${this.kpi(t("成功率"), rate(total), "check", "orange",
        countText(total.succeeded) + " 成功 · " + countText(total.failed) + " 失败",
        unfinished ? total.running + " 进行中 · " + total.interrupted + " 已中断" : "")}
      ${this.kpi(t("平均耗时"), elapsed(total.averageMs), "history", "purple",
        total.p95 !== null ? "P95 " + elapsed(total.p95) + " · " + total.timed + " 次成功调用" : "",
        total.cacheReported && total.cacheInput ? "缓存命中 " + percent(total.cachedTokens / total.cacheInput) : "")}
    </div>`;
  }
  kpi(title, value, glyph, tone, detail, note = "") {
    return `<article class="usage-kpi"><div><span class="tile-icon tone-${tone}">${this.icon(glyph)}</span><span>${title}</span></div>
      <strong>${e(value)}</strong>${detail ? `<p>${e(detail)}</p>` : ""}${note ? `<small>${e(note)}</small>` : ""}</article>`;
  }
  report(data) {
    return this.summary(data) + `<div class="usage-insights">${this.chart(data)}${this.breakdown(data)}</div>
      ${this.modelTable(data)}${this.log(data)}`;
  }
  chart(data) {
    const calls = this.metric === "calls";
    const values = data.trend.map(bucket => calls ? bucket.requests : tokenCount(bucket));
    const maximum = Math.max(1, ...values.filter(value => value !== null));
    const unit = calls ? "调用" : "Token";
    const parts = calls ? ["其余调用", "失败"] : ["输入", "输出"];
    return `<section class="usage-panel usage-chart">
      <header><h2>${t("用量趋势")}</h2><div class="segmented" role="group" aria-label="趋势指标">
        ${this.button("metric", "Token", "", calls ? "" : "active", `data-value="tokens" aria-pressed="${!calls}"`)}
        ${this.button("metric", t("调用"), "", calls ? "active" : "", `data-value="calls" aria-pressed="${calls}"`)}</div></header>
      ${data.total.requests ? `<div class="usage-scrubber" data-usage-point-detail></div>
        <div class="usage-plot">
          <div class="usage-y-axis" aria-hidden="true">${[1, .75, .5, .25, 0].map(ratio =>
            `<span>${compactNumber.format(Math.round(maximum * ratio))}</span>`).join("")}</div>
          <div class="usage-chart-scroll"><div class="usage-points" data-usage-series="${this.metric}">
            ${data.trend.map((bucket, index) => {
              const value = values[index];
              const share = value ? (calls ? bucket.failed : bucket.outputTokens) / value : 0;
              const tick = data.period === "day" ? index % 4 === 0 : data.period === "week" || index === 0 || (index + 1) % 5 === 0;
              const when = data.period === "day" ? clock.format(bucket.start) : usageDate(bucket.start).slice(5);
              const accessible = when + " · " + (bucket.future ? "未到达" : value === null ? "Token 未回传" : countText(value) + " " + unit);
              return `<button type="button" class="usage-point" data-usage-action="point" data-usage-point="${index}"
                aria-label="${e(accessible)}" title="${e(accessible)}" data-size="${value === null ? 5 : value / maximum * 100}"
                data-share="${share * 100}" ${bucket.future ? "disabled" : ""}>
                <span class="usage-column"><span class="usage-bar${value === null ? " usage-unmetered" : ""}"><span></span></span></span>
                <span class="usage-x-tick" aria-hidden="true">${tick ? when : ""}</span></button>`;
            }).join("")}
          </div></div>
        </div><div class="usage-legend"><span>${t(parts[0])}</span><span>${t(parts[1])}</span></div>` : this.empty(t("该周期暂无模型调用"))}
    </section>`;
  }
  breakdown(data) {
    const rows = data.byModel.slice(0, 5);
    const models = this.models;
    const useTokens = data.total.totalTokens > 0;
    const total = useTokens ? data.total.totalTokens : data.total.requests;
    return `<section class="usage-panel usage-breakdown"><header><h2>${t("模型占比")}</h2>${total ? `<span>${useTokens ? "Token" : "调用"}</span>` : ""}</header>
      ${rows.length ? `<div class="usage-shares">${rows.map(item => {
        const value = useTokens ? item.totalTokens : item.requests;
        const name = models.get(item.id)?.model || item.model;
        return `<button type="button" class="usage-share" data-usage-action="model" data-value="${e(item.id)}"
          aria-label="查看 ${e(name)} 的用量">
          <span class="usage-share-name" title="${e(name)}">${e(name)}</span><strong>${percent(value / total)}</strong>
          <progress aria-label="${e(name)} 占比" max="${total || 1}" value="${value}"></progress></button>`;
      }).join("")}</div>` : this.empty(t("暂无模型占比"))}
      ${data.bySource.length ? `<div class="usage-source-summary"><h3>${t("调用来源")}</h3>
        ${data.bySource.map(item => `<button type="button" data-usage-action="source" data-value="${e(item.source)}">
          <span>${t(USAGE_SOURCES[item.source] || "其他调用")}</span><strong>${countText(item.requests)}</strong></button>`).join("")}</div>` : ""}
    </section>`;
  }
  modelRows(data) {
    const rows = new Map(data.byModel.map(row => [row.id, row]));
    const configured = new Set((this.getConfig().models || []).map(model => model.key));
    for (const [id, view] of this.models) {
      const current = rows.get(id);
      if (current) rows.set(id, { ...current, model: view.model, provider: view.provider || current.provider });
      else if ((!data.model || data.model === id) && configured.has(id)) rows.set(id, {
        ...view, requests: 0, succeeded: 0, failed: 0, metered: 0, totalTokens: 0, inputTokens: 0, outputTokens: 0,
        cachedTokens: 0, reasoningTokens: 0, cacheReported: 0, reasoningReported: 0, cacheInput: 0, averageMs: null,
      });
    }
    return [...rows.values()].sort((a, b) => (b[this.sort] ?? -1) - (a[this.sort] ?? -1) ||
      b.requests - a.requests || a.model.localeCompare(b.model, "zh-CN"));
  }
  modelTable(data) {
    const rows = this.modelRows(data);
    return `<section class="usage-panel usage-models"><header><h2>${t("各模型用量")}</h2>
      <select aria-label="模型统计排序" class="input" id="usage-sort" data-usage-filter="sort">
        ${Object.entries(sorts).map(([id, name]) => option(id, "按" + name + "排序", this.sort)).join("")}</select></header>
      ${rows.length ? `<div class="usage-table-scroll" tabindex="0" role="region" aria-label="模型统计表">
        <table><thead><tr>${["模型", "调用", "失败", "成功率", "总 Token", "输入", "输出", "缓存", "推理", "平均耗时"].map(name => `<th scope="col">${t(name)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map(row => `<tr>
          <th scope="row"><button type="button" class="usage-model-name" data-usage-action="model" data-value="${e(row.id)}">
            <strong>${e(row.model)}</strong>${row.provider ? `<small>${e(row.provider)}</small>` : ""}</button></th>
          <td>${countText(row.requests)}</td><td>${countText(row.failed)}</td><td>${rate(row)}</td>
          <td><strong>${countText(tokenCount(row))}</strong></td><td>${countText(row.metered || !row.requests ? row.inputTokens : null)}</td>
          <td>${countText(row.metered || !row.requests ? row.outputTokens : null)}</td>
          <td>${countText(row.cacheReported ? row.cachedTokens : null)}</td><td>${countText(row.reasoningReported ? row.reasoningTokens : null)}</td>
          <td>${elapsed(row.averageMs)}</td>
        </tr>`).join("")}</tbody></table></div>` : this.empty(t("暂无模型统计"))}
    </section>`;
  }
  log(data) {
    const models = this.models;
    return `<section class="usage-panel usage-log"><header><h2>${t("请求明细")}</h2>
      <select aria-label="筛选请求状态" class="input" id="usage-status" data-usage-filter="status">
        ${option("", t("全部状态"), this.filters.status)}${Object.entries(USAGE_STATUSES).map(([id, name]) => option(id, t(name), this.filters.status)).join("")}</select></header>
      ${data.recent.length ? `<div class="usage-table-scroll" tabindex="0" role="region" aria-label="模型调用明细表"><table>
        <thead><tr>${["时间", "模型", "来源", "状态", "总 Token", "输入", "输出", "缓存", "推理", "耗时"].map(name => `<th scope="col">${t(name)}</th>`).join("")}</tr></thead>
        <tbody>${data.recent.map(row => `<tr>
          <td><time datetime="${new Date(row.time).toISOString()}">${e(stamp(row.time))}</time></td>
          <td><span>${e(models.get(row.modelId)?.model || row.model)}</span>${row.provider ? `<small>${e(row.provider)}</small>` : ""}</td>
          <td>${t(USAGE_SOURCES[row.source] || "其他调用")}</td>
          <td><span class="usage-status" data-state="${e(row.status)}">${t(USAGE_STATUSES[row.status] || "未知")}</span>${row.httpStatus ? `<small>HTTP ${row.httpStatus}</small>` : ""}</td>
          <td>${countText(row.totalTokens)}</td><td>${countText(row.inputTokens)}</td><td>${countText(row.outputTokens)}</td>
          <td>${countText(row.cachedTokens)}</td><td>${countText(row.reasoningTokens)}</td><td>${elapsed(row.latencyMs)}</td>
        </tr>`).join("")}</tbody></table></div>
        <footer class="usage-pagination"><span>${countText(data.logTotal)} 条 · 第 ${data.page} / ${data.pages} 页</span>
          ${this.button("log-back", t("上一页"), "", "btn", data.page <= 1 ? "disabled" : "")}
          ${this.button("log-next", t("下一页"), "", "btn", data.page >= data.pages ? "disabled" : "")}</footer>` : this.empty(t("没有符合条件的请求"))}
    </section>`;
  }
  selectPoint(index) {
    const bucket = this.data?.trend[index];
    const target = this.root()?.querySelector("[data-usage-point-detail]");
    if (!bucket || !target || bucket.future) return;
    this.point = index;
    const when = this.data.period === "day" ? stamp(bucket.start) : usageDate(bucket.start);
    const value = tokenCount(bucket), unmetered = bucket.requests - bucket.metered;
    target.textContent = when + " · " + (value === null ? "Token 未回传" : countText(value) + " Token") +
      " · " + countText(bucket.requests) + " 次调用" + (bucket.failed ? " · " + bucket.failed + " 失败" : "") +
      (unmetered && unmetered < bucket.requests ? " · " + countText(unmetered) + " 次未回传 Token" : "");
    this.root().querySelectorAll("[data-usage-point]").forEach(point => point.classList.toggle("is-selected", Number(point.dataset.usagePoint) === index));
  }
  update() {
    const root = this.root();
    if (!root) return;
    const active = document.activeElement;
    const focusId = root.contains(active) ? active.id : "";
    const action = root.contains(active) ? active.dataset.usageAction : "";
    const value = root.contains(active) ? active.dataset.value : "";
    root.innerHTML = this.content();
    this.paintChart(root);
    const restored = focusId ? root.querySelector("#" + CSS.escape(focusId)) : action ?
      [...root.querySelectorAll("[data-usage-action]")].find(button => button.dataset.usageAction === action && button.dataset.value === value) : null;
    restored?.focus({ preventScroll: true });
  }
  paintChart(root) {
    if (!root || !this.data) return;
    root.querySelectorAll("[data-usage-point]").forEach(point => {
      point.style.setProperty("--usage-bar-height", point.dataset.size + "%");
      point.style.setProperty("--usage-bar-share", point.dataset.share + "%");
    });
    const index = this.point >= 0 ? this.point : this.data.trend.findLastIndex(bucket => bucket.requests);
    this.selectPoint(Math.max(0, index));
  }
  filter(values) {
    const next = { ...this.filters, ...values };
    if (!usageWindow(next.period, next.date)) { this.update(); return; }
    if (["period", "date", "model", "source"].some(key => next[key] !== this.filters[key])) {
      this.data = null;
      this.point = -1;
    }
    this.filters = next;
    this.error = "";
    if (this.getSync()?.authenticated) this.refresh(true);
    else this.update();
  }
  async refresh(force = false, silent = false) {
    const sync = this.getSync();
    if (!this.root() || !sync?.authenticated || this.request && !force) return;
    this.request?.abort();
    const request = new AbortController(), auth = sync.authCycle;
    this.request = request;
    if (!silent && !this.data) this.update();
    try {
      const params = new URLSearchParams(this.filters);
      const data = await sync.request("/api/model-usage?" + params, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
      });
      if (request !== this.request || auth !== sync.authCycle || !sync.authenticated || data.userId !== sync.user?.id) return;
      this.data = data;
      this.options = data.options;
      this.filters.page = data.page;
      this.error = "";
    } catch (error) {
      if (request === this.request && auth === sync.authCycle && !request.signal.aborted) this.error = error.message || "暂时无法读取用量";
    } finally {
      if (request === this.request) {
        this.request = null;
        if (auth === sync.authCycle && sync.authenticated) this.update();
      }
    }
  }
  action(button) {
    const { usageAction: action, value } = button.dataset;
    const range = usageWindow(this.filters.period, this.filters.date);
    if (action === "period") this.filter({ period: value, page: 1 });
    else if (action === "previous") this.filter({ date: range.previousDate, page: 1 });
    else if (action === "next") this.filter({ date: range.nextDate, page: 1 });
    else if (action === "current") this.filter({ date: usageDate(), page: 1 });
    else if (action === "model" || action === "source") this.filter({ [action]: value, page: 1 });
    else if (action === "metric") { this.metric = value; this.update(); }
    else if (action === "point") this.selectPoint(Number(button.dataset.usagePoint));
    else if (action === "refresh") this.refresh(true);
    else if (action === "log-back" || action === "log-next") this.filter({ page: this.data.page + (action === "log-back" ? -1 : 1) });
    else if (action === "export" && this.data) this.export();
  }
  export() {
    const data = this.data, range = data.window;
    const headers = ["起始日期", "结束日期", "模型", "服务商", "调用来源", "调用次数", "成功", "失败", "进行中", "已中断",
      "计量调用", "输入 Token", "输出 Token", "总 Token", "缓存 Token", "推理 Token", "平均耗时 (ms)"];
    const rows = this.modelRows(data).map(row => [range.firstDate, range.lastDate, row.model, row.provider,
      data.source ? USAGE_SOURCES[data.source] : "全部", row.requests, row.succeeded, row.failed, row.running ?? 0, row.interrupted ?? 0,
      row.metered, row.metered || !row.requests ? row.inputTokens : null, row.metered || !row.requests ? row.outputTokens : null,
      tokenCount(row), row.cacheReported ? row.cachedTokens : null, row.reasoningReported ? row.reasoningTokens : null, row.averageMs]);
    this.download(`${PRODUCT_NAME}-模型用量-${range.firstDate}.csv`,
      "\uFEFF" + [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  }
}
