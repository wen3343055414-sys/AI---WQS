import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("品牌图标跟随界面主题：工作台单色版、官网与登录用融合官网配色的同形状图标", async () => {
  const [brand, theme, adminTheme, app, office, consoleJs, light, adminLight, monoOnDark, monoOnLight, homeIcon, favicon, adminFavicon] =
    await Promise.all([
      read("qiaozora-frontend/public/brand.js"),
      read("qiaozora-frontend/public/brand-theme.css"),
      read("qiaozora-frontend/admin/brand-theme.css"),
      read("qiaozora-frontend/public/app.js"),
      read("qiaozora-frontend/public/office-editor.js"),
      read("qiaozora-frontend/admin/console.js"),
      read("qiaozora-frontend/public/qiaozora-light.svg"),
      read("qiaozora-frontend/admin/qiaozora-light.svg"),
      read("qiaozora-frontend/public/qiaozora-mono-on-dark.svg"),
      read("qiaozora-frontend/public/qiaozora-mono-on-light.svg"),
      read("qiaozora-frontend/public/qiaozora.svg"),
      read("qiaozora-frontend/public/favicon.svg"),
      read("qiaozora-frontend/admin/favicon.svg"),
    ]);

  // 浅色版资产：浅色底、同一套品牌渐变，用户端与管理端一致。
  assert.equal(adminLight, light);
  assert.match(light, /#eef1ff/);
  assert.match(light, /#2563ff/);
  assert.match(light, /#b244ff/);
  assert.doesNotMatch(light, /#060a26/);

  // 官网 / 登录图标与工作台单色版同一圆环形状，颜色融合官网深蓝与青紫渐变；
  // 用户端与管理端 favicon 与它一致。
  assert.equal(favicon, homeIcon);
  assert.equal(adminFavicon, homeIcon);
  assert.match(homeIcon, /<circle cx="31" cy="31" r="16\.4"/);
  assert.match(homeIcon, /#060a26/);
  assert.match(homeIcon, /#00e6ff/);
  assert.match(homeIcon, /#d244ff/);

  // productIcon 统一带共享类名，默认是官网深色版图标。
  assert.match(brand, /PRODUCT_ICON = "\.\/qiaozora\.svg"/);
  assert.match(brand, /PRODUCT_ICON_LIGHT = "\.\/qiaozora-light\.svg"/);
  assert.match(brand, /class="product-icon \$\{className\}" src="\$\{PRODUCT_ICON\}"/);

  // 单色版资产：同一圆环形状，深底近白灰阶、浅底深灰近黑，均无品牌彩色。
  for (const mono of [monoOnDark, monoOnLight]) {
    assert.match(mono, /<circle cx="31" cy="31" r="16\.4"/);
    assert.doesNotMatch(mono, /#00e6ff|#2563ff|#b244ff|#d244ff|linearGradient/);
  }
  assert.match(monoOnDark, /#f2f2f2/);
  assert.match(monoOnLight, /#1a1a1a/);

  // 工作台图标随主题单色：浅色深版、深色与玻璃浅版；
  // 始终彩色的官网 / 登录表面除外。
  assert.match(
    theme,
    /body:not\(\[data-theme="dark"\]\):not\(\[data-theme="glass"\]\) \.product-icon:not\(\.atlas-brand-icon\):not\(\.atlas-core-icon\):not\(\.auth-logo\) \{\s*content: url\("\.\/qiaozora-mono-on-light\.svg"\);/,
  );
  assert.match(
    theme,
    /body:is\(\[data-theme="dark"\], \[data-theme="glass"\]\) \.product-icon:not\(\.atlas-brand-icon\):not\(\.atlas-core-icon\):not\(\.auth-logo\) \{\s*content: url\("\.\/qiaozora-mono-on-dark\.svg"\);/,
  );
  // 工作台字标英文行单色随主题，官网 / 登录渐变保留。
  assert.match(theme, /\.brand-name \.brand-caption \{[^}]*background: none;[^}]*color: var\(--muted\);/);
  assert.match(theme, /\.auth-brand \.brand-caption \{\s*background: var\(--brand-gradient\);/);

  // 外观预览卡与侧栏一致：浅色卡单色深版、深色与玻璃卡单色浅版。
  assert.match(theme, /\.theme-choice\[data-id="light"\] \.theme-preview::before \{[^}]*qiaozora-mono-on-light\.svg/);
  assert.match(theme, /\.theme-choice\[data-id="dark"\] \.theme-preview::before \{[^}]*qiaozora-mono-on-dark\.svg/);
  assert.match(theme, /\.theme-choice\[data-id="glass"\] \.theme-preview::before \{[^}]*qiaozora-mono-on-dark\.svg/);

  // 标签页图标随主题同步（工作台 applyTheme、办公编辑、管理端）。
  assert.match(brand, /export function syncProductFavicon\(theme\)/);
  assert.match(app, /syncProductFavicon\(document\.body\.dataset\.theme\)/);
  assert.match(office, /syncProductFavicon\(theme\)/);
  assert.match(consoleJs, /syncAdminFavicon/);
  assert.match(consoleJs, /'\/qiaozora-light\.svg'/);

  // 服务器运维浅色登录区用浅色图标，深色侧栏保持原图标。
  assert.match(
    adminTheme,
    /\.operations-page \.auth-brand \.brand-icon \{\s*content: url\("\/qiaozora-light\.svg"\);/,
  );
});
