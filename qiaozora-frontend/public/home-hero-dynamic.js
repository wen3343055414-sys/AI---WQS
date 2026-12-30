// 首页 hero 星球图动态（增强层，只动红框星球区域）。
// rAF 驱动：星球正弦漂浮 + 鼠标视差（位移/倾斜，离开平滑回正），
// 只写 CSS 变量做 transform 合成层动画；光晕/流光/星点在 CSS 层。
// 页面不可见或 hero 离开视口时暂停；prefers-reduced-motion 全部静止。
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = matchMedia("(hover: hover) and (pointer: fine)");

let hero = null;
let frame = 0;
let visible = true;
let target = { x: 0, y: 0 };
let current = { x: 0, y: 0 };

function injectOverlay(el) {
  if (el.querySelector(".home-hero-dynamic")) return;
  const overlay = document.createElement("div");
  overlay.className = "home-hero-dynamic";
  overlay.setAttribute("aria-hidden", "true");
  overlay.innerHTML =
    '<span class="home-hero-glow"></span>' +
    '<span class="home-hero-stars"></span>' +
    '<span class="home-hero-stars home-hero-stars-b"></span>' +
    '<span class="home-hero-sheen"></span>';
  el.append(overlay);
}

function resetVars(el) {
  el.style.setProperty("--hero-float-y", "0px");
  el.style.setProperty("--hero-px", "0px");
  el.style.setProperty("--hero-py", "0px");
  el.style.setProperty("--hero-tilt", "0deg");
}

function tick(now) {
  frame = 0;
  if (!hero || !hero.isConnected || document.hidden || !visible || reducedMotion.matches) return;
  current.x += (target.x - current.x) * 0.06;
  current.y += (target.y - current.y) * 0.06;
  const floatY = Math.sin(now / 2400) * 7;
  hero.style.setProperty("--hero-float-y", `${floatY.toFixed(2)}px`);
  hero.style.setProperty("--hero-px", `${(current.x * -10).toFixed(2)}px`);
  hero.style.setProperty("--hero-py", `${(current.y * -7).toFixed(2)}px`);
  hero.style.setProperty("--hero-tilt", `${(current.x * 1.1).toFixed(3)}deg`);
  frame = requestAnimationFrame(tick);
}

function start() {
  if (!frame && hero && !document.hidden && visible && !reducedMotion.matches) {
    frame = requestAnimationFrame(tick);
  }
}

function stop() {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}

const intersection = new IntersectionObserver(entries => {
  visible = entries.some(entry => entry.isIntersecting);
  if (visible) start(); else stop();
});

function bind(el) {
  if (hero === el) return;
  if (hero) intersection.unobserve(hero);
  hero = el;
  target = { x: 0, y: 0 };
  current = { x: 0, y: 0 };
  injectOverlay(el);
  intersection.observe(el);
  if (finePointer.matches && !el.dataset.heroDynamicBound) {
    el.dataset.heroDynamicBound = "1";
    el.addEventListener("pointermove", event => {
      const rect = el.getBoundingClientRect();
      target.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      target.y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      start();
    });
    el.addEventListener("pointerleave", () => { target = { x: 0, y: 0 }; });
  }
  if (reducedMotion.matches) resetVars(el);
  start();
}

function scan() {
  const el = document.querySelector(".home-hero");
  if (el) bind(el);
  else if (hero && !hero.isConnected) { stop(); hero = null; }
}

new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop(); else start();
});
reducedMotion.addEventListener?.("change", () => {
  if (reducedMotion.matches) { stop(); if (hero) resetVars(hero); }
  else start();
});
scan();
