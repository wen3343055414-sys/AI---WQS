export const USAGE_PERIODS = { day: "每日", week: "每周", month: "每月" };
export const USAGE_SOURCES = {
  "new-chat": "新对话", chat: "AI 对话", image: "图像生成", workflow: "工作流", plugin: "插件协作", brief: "信息简报", "external-api": "API 调用", other: "其他调用",
};
export const USAGE_STATUSES = { success: "成功", failed: "失败", running: "进行中", interrupted: "已中断" };
const DAY = 86400000, HOUR = 3600000, SHANGHAI = 8 * HOUR;
const utcDay = ms => new Date(ms).toISOString().slice(0, 10);

export function usageDate(ms = Date.now()) { return utcDay(ms + SHANGHAI); }

export function usageWindow(period, date, now = Date.now()) {
  if (!Object.hasOwn(USAGE_PERIODS, period) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > usageDate(now)) return null;
  const target = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(target) || utcDay(target) !== date || date < "0002-01-01") return null;
  let from = target, to, previous, bucketMs = DAY;
  if (period === "day") {
    to = from + DAY;
    previous = from - DAY;
    bucketMs = HOUR;
  } else if (period === "week") {
    from -= ((new Date(target).getUTCDay() + 6) % 7) * DAY;
    to = from + 7 * DAY;
    previous = from - 7 * DAY;
  } else {
    const month = new Date(target);
    month.setUTCDate(1);
    from = month.getTime();
    month.setUTCMonth(month.getUTCMonth() + 1);
    to = month.getTime();
    month.setUTCMonth(month.getUTCMonth() - 2);
    previous = month.getTime();
  }
  const cutoff = Math.min(to, now + SHANGHAI + 1);
  const current = cutoff < to;
  const previousTo = current ? Math.min(from, previous + cutoff - from) : from;
  return {
    from: from - SHANGHAI, to: cutoff - SHANGHAI, periodEnd: to - SHANGHAI,
    previousFrom: previous - SHANGHAI, previousTo: previousTo - SHANGHAI,
    firstDate: utcDay(from), lastDate: utcDay(to - 1), previousDate: utcDay(previous), nextDate: utcDay(to),
    current, bucketMs, bucketCount: (to - from) / bucketMs,
  };
}

export function usageQuery(params, now = Date.now()) {
  const period = params.get("period") ?? "week";
  const date = params.get("date") || usageDate(now);
  const model = params.get("model") || "", source = params.get("source") || "", status = params.get("status") || "";
  const page = params.get("page") ?? "1";
  const window = usageWindow(period, date, now);
  if (!window || model && !/^(?:model_[A-Za-z0-9_-]{1,64}|label_[a-f0-9]{32})$/.test(model) ||
    source && !Object.hasOwn(USAGE_SOURCES, source) || status && !Object.hasOwn(USAGE_STATUSES, status) ||
    !/^[1-9]\d{0,6}$/.test(page)) return null;
  return { period, date, model, source, status, page: Number(page), window };
}
