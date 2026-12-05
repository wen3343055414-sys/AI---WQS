import { apiEvents } from "./api-client.js";

export const chatRunning = run => run?.status === "running";

export class ChatRuns {
  constructor({ getSync, flush, apply, update, notice }) {
    Object.assign(this, { getSync, flush, apply, update, notice });
    this.runs = new Map();
    this.pending = new Map();
    this.events = new Map();
    this.applying = new Set();
    this.cycle = 0;
    this.paint = 0;
  }
  clear() {
    this.cycle++;
    for (const stream of this.events.values()) stream.close();
    this.events.clear();
    this.runs.clear();
    this.pending.clear();
    clearTimeout(this.paint);
    this.paint = 0;
  }
  get(id) { return this.runs.get(id); }
  busy() { return [...this.runs.values()].some(chatRunning) || [...this.pending.values()].includes("start"); }
  path(id) { return "/api/chat-runs/" + encodeURIComponent(id); }
  repaint() {
    if (!this.paint) this.paint = setTimeout(() => { this.paint = 0; this.update(); }, 60);
  }
  applyResult(run) {
    // Saving a result can synchronously mount its pending task again through workspace status callbacks.
    if (this.applying.has(run.id)) return;
    this.applying.add(run.id);
    try { this.apply(run); }
    finally { this.applying.delete(run.id); }
  }
  receive(run) {
    if (!this.getSync()?.authenticated || run.userId !== this.getSync().user?.id) return;
    if (chatRunning(run) && this.runs.get(run.id) && !chatRunning(this.runs.get(run.id))) return;
    this.runs.delete(run.id);
    this.runs.set(run.id, run);
    if (!chatRunning(run)) {
      this.events.get(run.id)?.close();
      this.events.delete(run.id);
      const expired = [...this.runs.values()].filter(item => item && !chatRunning(item)).slice(0, -24);
      expired.forEach(item => this.runs.delete(item.id));
      this.applyResult(run);
    }
    this.repaint();
  }
  watch(id) {
    if (this.events.has(id)) return;
    const cycle = this.cycle, stream = apiEvents(this.path(id) + "/events");
    this.events.set(id, stream);
    stream.addEventListener("snapshot", event => {
      if (this.cycle !== cycle) return;
      this.receive(JSON.parse(event.data));
    });
    stream.addEventListener("delta", event => {
      if (this.cycle !== cycle || !this.getSync()?.authenticated) return;
      const { index, text } = JSON.parse(event.data);
      const step = this.get(id)?.steps[index];
      if (step?.status === "running") { step.partial = (step.partial + text).slice(0, 50_000); this.repaint(); }
    });
    stream.onerror = () => {
      if (this.cycle !== cycle || stream.readyState !== EventSource.CLOSED) return;
      this.events.delete(id);
      this.pending.delete(id);
      this.refresh(id);
    };
  }
  async refresh(id) {
    const sync = this.getSync();
    if (!sync?.authenticated || this.pending.has(id)) return;
    const cycle = this.cycle;
    this.pending.set(id, "read");
    try {
      const run = await sync.request(this.path(id));
      if (cycle !== this.cycle) return;
      this.receive(run);
      if (chatRunning(run)) this.watch(id);
    } catch (error) {
      if (cycle !== this.cycle) return;
      if (error.status === 404) this.runs.set(id, null);
      else if (error.status !== 401) this.notice("对话进度暂时无法读取。", true);
    } finally {
      if (cycle === this.cycle && this.pending.get(id) === "read") this.pending.delete(id);
    }
  }
  mount(task) {
    if (!task?.roomOptions || task.pluginIds?.length) return;
    const run = this.get(task.id);
    if (!this.runs.has(task.id)) this.refresh(task.id);
    else if (chatRunning(run)) this.watch(task.id);
    else if (run && task.status === "pending") this.applyResult(run);
  }
  async start(id) {
    const sync = this.getSync(), cycle = this.cycle;
    if (!sync?.authenticated || this.busy()) throw new Error("请先完成当前回复。");
    this.pending.set(id, "start");
    this.repaint();
    try {
      if (!await this.flush() || cycle !== this.cycle) return;
      const run = await this.post(id);
      if (cycle !== this.cycle) return;
      this.receive(run);
      if (chatRunning(run)) this.watch(id);
    } finally {
      if (cycle === this.cycle) { this.pending.delete(id); this.repaint(); }
    }
  }
  async stop(id) {
    const cycle = this.cycle;
    const run = await this.post(id, "/stop");
    if (cycle === this.cycle) this.receive(run);
  }
  post(id, suffix = "") {
    const sync = this.getSync();
    return sync.request(this.path(id) + suffix, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: sync.user?.id }) });
  }
}
