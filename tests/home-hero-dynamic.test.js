import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("首页 hero 星球图动态：漂浮/光晕/流光/星点/视差，reduced-motion 静止", async () => {
  const [css, js, index] = await Promise.all([
    read("qiaozora-frontend/public/home-hero-dynamic.css"),
    read("qiaozora-frontend/public/home-hero-dynamic.js"),
    read("qiaozora-frontend/public/index.html"),
  ]);
  // 星球只做 transform 合成层动画（漂浮变量 + 视差位移 + 倾斜）。
  assert.match(css, /\.home-hero-art \{[^}]*transform: translate3d\(var\(--hero-px\), calc\(var\(--hero-float-y\) \+ var\(--hero-py\)\), 0\)/);
  assert.match(css, /rotate\(var\(--hero-tilt\)\)/);
  // 呼吸光晕、流光扫过、星点微闪三层动态都在红框覆盖层内且不拦截点击。
  assert.match(css, /\.home-hero-dynamic \{[^}]*pointer-events: none/);
  assert.match(css, /@keyframes hero-glow-breathe/);
  assert.match(css, /@keyframes hero-sheen-sweep/);
  assert.match(css, /@keyframes hero-stars-twinkle/);
  // 三主题光效适配：深色灰阶、玻璃品牌色。
  assert.match(css, /body\[data-theme="dark"\] \.home-hero \{[^}]*--hero-glow: color-mix\(in srgb, var\(--gray-text\)/);
  assert.match(css, /body\[data-theme="glass"\] \.home-hero \{[^}]*--hero-glow: color-mix\(in srgb, var\(--brand-violet\)/);
  // reduced-motion 全部静止。
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.home-hero-art \{ transform: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.home-hero-dynamic > span \{ animation: none; \}/);
  // JS：正弦漂浮、视差回正、不可见/离屏暂停、reduced-motion 不启动。
  assert.match(js, /Math\.sin\(now \/ 2400\) \* 7/);
  assert.match(js, /pointerleave/);
  assert.match(js, /document\.hidden/);
  assert.match(js, /IntersectionObserver/);
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(js, /setAttribute\("aria-hidden", "true"\)/);
  // 入口挂载在 brand-theme 之后，不破坏既有主题融合 filter。
  assert.ok(index.indexOf("home-hero-dynamic.css") > index.indexOf("brand-theme.css"));
  assert.match(index, /home-hero-dynamic\.js/);
});
