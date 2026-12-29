import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("菜单当前项为滑动玻璃胶囊：半透明毛玻璃 + 边缘细高光", async () => {
  const [css, js, index] = await Promise.all([
    read("qiaozora-frontend/public/menu-capsule.css"),
    read("qiaozora-frontend/public/menu-capsule.js"),
    read("qiaozora-frontend/public/index.html"),
  ]);
  // 胶囊本体：胶囊圆角、半透明底、backdrop blur、inset 高光描边。
  assert.match(css, /\.menu-capsule \{[^}]*border-radius: 999px/);
  assert.match(css, /\.menu-capsule \{[^}]*backdrop-filter: blur\(10px\) saturate\(1\.45\)/);
  assert.match(css, /inset 0 0 0 1px var\(--menu-capsule-edge\)/);
  assert.match(css, /inset 0 1px 0 var\(--menu-capsule-highlight\)/);
  // 三主题各有胶囊变量，玻璃更透。
  assert.match(css, /body\[data-theme="dark"\] :is\(\.sidebar, \.page-sidebar\)/);
  assert.match(css, /body\[data-theme="glass"\] :is\(\.sidebar, \.page-sidebar\)/);
  assert.match(css, /body\[data-theme="glass"\] \.menu-capsule \{[^}]*blur\(14px\)/);
  // 当前项本身透明、去旧指示条，胶囊承担底色。
  assert.match(css, /\.nav-link\.active[^{]*\{[^}]*background: transparent/);
  assert.match(css, /\.nav-link\.active::after \{ content: none; \}/);
  // 动画：WAAPI 滑向新位置，移动中拉长、到位压扁回弹，约 440ms。
  assert.match(js, /capsule\.animate\(/);
  assert.match(js, /const DURATION = 440/);
  assert.match(js, /stretch = Math\.min\(distance \* 0\.45/);
  assert.match(js, /overshoot/);
  assert.match(js, /prefers-reduced-motion: reduce/);
  // 主侧栏与副侧栏都覆盖，指示器不拦截点击、不进无障碍树。
  assert.match(js, /querySelectorAll\("\.sidebar, \.page-sidebar"\)/);
  assert.match(css, /\.menu-capsule \{[^}]*pointer-events: none/);
  assert.match(js, /setAttribute\("aria-hidden", "true"\)/);
  // 入口挂载在 brand-theme 之后覆盖选中底色。
  assert.ok(index.indexOf("menu-capsule.css") > index.indexOf("brand-theme.css"));
  assert.match(index, /menu-capsule\.js/);
});
