import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("前端主题颜色统一：色板是唯一色值来源，选中态柔和底", async () => {
  const [theme, adminTheme, index] = await Promise.all([
    read("qiaozora-frontend/public/brand-theme.css"),
    read("qiaozora-frontend/admin/brand-theme.css"),
    read("qiaozora-frontend/public/index.html"),
  ]);

  // 深 / 浅三层阶梯与关键决定：侧栏无光晕、导航选中柔和底、首页与普通导航一致。
  for (const token of [
    "--dark-bg: #060a26", "--dark-surface: #0c1233", "--dark-raised: #121a42",
    "--dark-sidebar: #080d2b", "--light-bg: #eef1ff", "--light-surface: #ffffff",
    "--sidebar-glow: transparent", "--workspace-glow: transparent",
    "--nav-active: var(--tint)", "--nav-home: var(--tint)",
  ]) assert.ok(theme.includes(token), `brand-theme.css 缺少 ${token}`);
  assert.doesNotMatch(theme, /--nav-(active|home): linear-gradient/);

  // 深色主题为黑灰系（参考 Muse 深色界面）：灰阶阶梯 + dark 块映射灰阶、
  // 白色导航指示；深蓝阶梯仅留官网 / 登录门面与玻璃主题。
  for (const token of [
    "--gray-bg: #141414", "--gray-sidebar: #101010", "--gray-surface: #1c1c1c",
    "--gray-raised: #232323", "--gray-tint: #2c2c2c", "--gray-line: #2e2e2e",
    "--gray-text: #f2f2f2", "--gray-muted: #a3a3a3",
    "--bg: var(--gray-bg)", "--surface: var(--gray-surface)",
    "--primary: var(--gray-accent)", "--dark-bg: var(--gray-bg)",
    'body[data-theme="dark"] .nav-link.active { box-shadow: inset 3px 0 0 var(--gray-text); }',
    'body[data-theme="dark"] :is(.atlas, .server-access)',
  ]) assert.ok(theme.includes(token), `brand-theme.css 缺少黑灰深色 ${token}`);

  // 玻璃主题：极光底 + 半透明表面 + 毛玻璃，颜色仍只在色板文件。
  for (const token of [
    'body[data-theme="glass"]', "backdrop-filter: blur(18px) saturate(1.5)",
    "--surface: color-mix(in srgb, #1a2666 44%, transparent)",
    "--nav-active: color-mix(in srgb, var(--brand-cyan) 16%, transparent)",
  ]) assert.ok(theme.includes(token), `brand-theme.css 缺少玻璃主题 ${token}`);
  assert.doesNotMatch(theme, /--sidebar-glow: #/);

  // 首页 hero 星球图跟随主题：黑灰深色去饱和压暗 + 灰阶收边，
  // 玻璃保留品牌蓝紫，浅色降饱和提亮；只调呈现不换图。
  for (const token of [
    "filter: saturate(.72) brightness(1.08) contrast(.96);",
    'body[data-theme="dark"] .home-hero-art',
    "filter: grayscale(.88) saturate(.22) brightness(.68) contrast(1.06);",
    'body[data-theme="dark"] .home-hero::after',
    "color-mix(in srgb, var(--gray-raised) 30%, transparent)",
    'body[data-theme="glass"] .home-hero-art', "filter: saturate(1.05) brightness(.92) contrast(1.02);",
  ]) assert.ok(theme.includes(token), `brand-theme.css 缺少 hero 图主题融合 ${token}`);

  // 横幅表面（首页 / 创作 / 待办 hero）跟随主题：浅色浅底、深色黑灰、
  // 玻璃半透明，不再在浅色下写死深蓝底；hero 文件只引用 --banner-*。
  for (const token of [
    "--banner-bg: var(--light-surface)", "--banner-text: var(--light-text)",
    "--banner-bg: var(--gray-raised)", "--banner-text: var(--gray-text)",
    "--banner-bg: color-mix(in srgb, #1a2666 44%, transparent)",
    "--banner-text: var(--dark-text)",
    ".home-hero, .creation-hero, .todo-hero",
    "mask-image: radial-gradient(ellipse 74% 92% at 68% 50%",
  ]) assert.ok(theme.includes(token), `brand-theme.css 缺少横幅主题 ${token}`);
  for (const [file, token] of [
    ["qiaozora-frontend/public/home.css", "var(--banner-bg)"],
    ["qiaozora-frontend/public/home-enhance.css", "var(--banner-surface)"],
    ["qiaozora-frontend/public/creation.css", "var(--banner-bg)"],
    ["qiaozora-frontend/public/styles.css", "var(--banner-bg)"],
  ]) {
    const css = await read(file);
    assert.ok(css.includes(token), `${file} 横幅应引用 ${token}`);
    assert.doesNotMatch(css, /\.home-hero[^}]*var\(--dark-/, `${file} 首页横幅不得再用深蓝变量`);
    assert.doesNotMatch(css, /\.creation-hero[^}]*var\(--dark-/, `${file} 创作横幅不得再用深蓝变量`);
    assert.doesNotMatch(css, /\.todo-hero[^}]*var\(--dark-/, `${file} 待办横幅不得再用深蓝变量`);
  }

  // 滚动条跟随主题：滑块 / 轨道变量三套主题齐全，视口滚动条经 :has
  // 同步 html，不再用 html 上的 --primary（取到 :root 浅色蓝）。
  for (const token of [
    "--scrollbar-thumb: color-mix(in srgb, var(--light-muted) 42%, var(--light-line))",
    "--scrollbar-thumb: var(--gray-line-strong)",
    "--scrollbar-track: var(--gray-sidebar)",
    "--scrollbar-thumb: color-mix(in srgb, var(--brand-text) 34%, transparent)",
    ':root:has(> body[data-theme="dark"])',
    ':root:has(> body[data-theme="glass"])',
    "scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track)",
    "*::-webkit-scrollbar-thumb",
    "*::-webkit-scrollbar-button { display: none;",
  ]) assert.ok(theme.includes(token), `brand-theme.css 缺少滚动条主题 ${token}`);
  assert.doesNotMatch(theme, /html \{ scrollbar-color: color-mix\(in srgb, var\(--primary\)/);

  // 色板覆盖所有界面样式；其后仅菜单玻璃胶囊层与首页 hero 动态层，
  // 只覆盖各自区域（变量仍取自色板）。
  const sheets = [...index.matchAll(/href="\.\/([a-z-]+\.css)"/g)].map((m) => m[1]);
  assert.deepEqual(sheets.slice(-3), ["brand-theme.css", "menu-capsule.css", "home-hero-dynamic.css"]);

  // 用户端其他 CSS 不再写死颜色（遮罩 mask 的 #000 除外），只引用变量。
  const dir = new URL("../qiaozora-frontend/public/", import.meta.url);
  for (const name of await readdir(dir)) {
    if (!name.endsWith(".css") || name === "brand-theme.css") continue;
    const css = await readFile(new URL(name, dir), "utf8");
    const hard = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g)]
      .map((m) => m[0]).filter((value) => value !== "#000");
    assert.deepEqual(hard, [], `${name} 仍有写死颜色: ${hard.join(", ")}`);
  }

  // 管理后台与用户端同一套主色与选中态（柔和底 + 青色指示条）。
  assert.match(adminTheme, /--teal: #2156e8;/);
  assert.match(adminTheme, /:root\[data-theme="dark"\] \{[^}]*--teal: #4dd8ff;/);
  assert.match(adminTheme, /\.nav-item\[aria-current="page"\] \{\s*background: var\(--dark-tint\);/);
  assert.doesNotMatch(adminTheme, /nav-item\[aria-current="page"\] \{[^}]*linear-gradient/);
});
