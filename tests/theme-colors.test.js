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

  // 玻璃主题：极光底 + 半透明表面 + 毛玻璃，颜色仍只在色板文件。
  for (const token of [
    'body[data-theme="glass"]', "backdrop-filter: blur(18px) saturate(1.5)",
    "--surface: color-mix(in srgb, #1a2666 44%, transparent)",
    "--nav-active: color-mix(in srgb, var(--brand-cyan) 16%, transparent)",
  ]) assert.ok(theme.includes(token), `brand-theme.css 缺少玻璃主题 ${token}`);
  assert.doesNotMatch(theme, /--sidebar-glow: #/);

  // 色板最后加载，覆盖所有界面样式。
  const sheets = [...index.matchAll(/href="\.\/([a-z-]+\.css)"/g)].map((m) => m[1]);
  assert.equal(sheets.at(-1), "brand-theme.css");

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
