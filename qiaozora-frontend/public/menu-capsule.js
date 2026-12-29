// 菜单当前项滑动玻璃胶囊指示器（增强层，不改菜单结构与路由）。
// 主侧栏与各副侧栏各注入一枚绝对定位胶囊；应用整页重渲染后按容器
// 记住上一位置，当前项变化时用 WAAPI 滑向新位置：移动中沿纵向拉长，
// 到位先压扁再弹性回弹。快速连续切换从当前视觉位置续滑，不跳变。
const DURATION = 440;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
// key -> { rect, href, visible, anim: { from, to, start, stretch } | null }
const state = new Map();
let signature = "";
let scheduled = false;
let resizeObserver = null;

const px = value => `${value.toFixed(2)}px`;
const geometry = rect => ({
  left: px(rect.left), top: px(rect.top),
  width: px(rect.width), height: px(rect.height),
});
const centerY = rect => rect.top + rect.height / 2;

function place(capsule, rect) {
  Object.assign(capsule.style, geometry(rect));
  capsule.hidden = false;
}

// 动画中途被新切换打断时，估算胶囊当前视觉位置作为新起点。
function visualRect(entry, now) {
  if (!entry?.anim) return entry?.rect;
  const p = Math.min(1, (now - entry.anim.start) / DURATION);
  if (p >= 1) return entry.rect;
  const eased = 1 - (1 - p) ** 3;
  const { from, to, stretch } = entry.anim;
  const height = to.height + stretch * Math.sin(Math.PI * Math.min(1, p * 1.35));
  const center = centerY(from) + (centerY(to) - centerY(from)) * eased;
  return {
    left: from.left + (to.left - from.left) * eased,
    top: center - height / 2,
    width: from.width + (to.width - from.width) * eased,
    height,
  };
}

function slide(capsule, from, to) {
  const direction = Math.sign(centerY(to) - centerY(from)) || 1;
  const distance = Math.abs(centerY(to) - centerY(from));
  const stretch = Math.min(distance * 0.45, to.height * 0.95);
  const overshoot = Math.min(7, 2 + distance * 0.07);
  const midCenter = centerY(from) + (centerY(to) - centerY(from)) * 0.74;
  const stretched = to.height + stretch;
  const squashed = to.height * 0.92;
  const rebound = to.height * 1.035;
  capsule.animate([
    geometry(from),
    { ...geometry({ ...to, top: midCenter - stretched / 2, height: stretched }), offset: 0.38 },
    { ...geometry({ ...to, top: centerY(to) + direction * overshoot - squashed / 2, height: squashed }), offset: 0.68 },
    { ...geometry({ ...to, top: centerY(to) - direction * overshoot * 0.35 - rebound / 2, height: rebound }), offset: 0.85 },
    geometry(to),
  ], { duration: DURATION, easing: "cubic-bezier(.25, 1.12, .35, 1)" });
  return stretch;
}

function sync() {
  scheduled = false;
  const containers = [...document.querySelectorAll(".sidebar, .page-sidebar")];
  if (!containers.length) return;
  const seen = new Set();
  const parts = [];
  const jobs = [];
  for (const container of containers) {
    const key = container.id || container.dataset.pageSidebar || "sidebar";
    seen.add(key);
    const box = container.getBoundingClientRect();
    const visible = !container.hidden && box.width > 0 && box.height > 0;
    const active = visible ? container.querySelector(".nav-link.active") : null;
    const href = active?.getAttribute("href") || "";
    parts.push(`${key}:${visible ? href : "-"}`);
    // 整页重渲染会换掉胶囊节点：同 href 也要重新注入 / 定位。
    const capsule = container.querySelector(":scope > .menu-capsule");
    const stale = visible && active && capsule?.dataset.activeHref !== href;
    jobs.push({ container, key, box, visible, active, href, stale });
  }
  const next = parts.join("|");
  if (next === signature && !jobs.some(job => job.stale)) return;
  signature = next;
  const now = performance.now();
  for (const { container, key, box, visible, active, href } of jobs) {
    let capsule = container.querySelector(":scope > .menu-capsule");
    if (!capsule) {
      capsule = document.createElement("div");
      capsule.className = "menu-capsule";
      capsule.setAttribute("aria-hidden", "true");
      container.prepend(capsule);
    }
    const previous = state.get(key);
    if (!visible || !active) {
      capsule.hidden = true;
      state.set(key, { rect: previous?.rect, href, visible: false, anim: null });
      continue;
    }
    const item = active.getBoundingClientRect();
    const target = {
      left: item.left - box.left, top: item.top - box.top,
      width: item.width, height: item.height,
    };
    capsule.dataset.activeHref = href;
    place(capsule, target);
    const from = previous?.visible ? visualRect(previous, now) : null;
    const shouldSlide = from && previous.href !== href && !reducedMotion.matches &&
      Math.abs(centerY(from) - centerY(target)) > 2;
    const stretch = shouldSlide ? slide(capsule, from, target) : 0;
    state.set(key, {
      rect: target, href, visible: true,
      anim: shouldSlide ? { from, to: target, start: now, stretch } : null,
    });
  }
  for (const key of state.keys()) if (!seen.has(key)) state.delete(key);
  watchResize(containers);
}

// 侧栏折叠 / 拖拽改宽时胶囊贴合当前项（不播滑动动画）。
function watchResize(containers) {
  resizeObserver?.disconnect();
  if (typeof ResizeObserver !== "function") return;
  resizeObserver = new ResizeObserver(() => {
    for (const container of containers) {
      if (!container.isConnected || container.hidden) continue;
      const capsule = container.querySelector(":scope > .menu-capsule");
      const active = container.querySelector(".nav-link.active");
      if (!capsule || !active || capsule.getAnimations().length) continue;
      const box = container.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (!item.width) continue;
      const target = {
        left: item.left - box.left, top: item.top - box.top,
        width: item.width, height: item.height,
      };
      place(capsule, target);
      const key = container.id || container.dataset.pageSidebar || "sidebar";
      const entry = state.get(key);
      if (entry) entry.rect = target;
    }
  });
  for (const container of containers) resizeObserver.observe(container);
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(sync);
}

const app = document.querySelector("#app");
if (app) {
  new MutationObserver(schedule).observe(app, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["hidden", "class"],
  });
  // 菜单内部滚动时胶囊跟随当前项。
  document.addEventListener("scroll", event => {
    const scroller = event.target;
    if (!(scroller instanceof Element)) return;
    const container = scroller.closest(".sidebar, .page-sidebar");
    if (!container) return;
    const capsule = container.querySelector(":scope > .menu-capsule");
    const active = container.querySelector(".nav-link.active");
    if (!capsule || !active || capsule.getAnimations().length) return;
    const box = container.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    place(capsule, {
      left: item.left - box.left, top: item.top - box.top,
      width: item.width, height: item.height,
    });
  }, true);
  schedule();
}
