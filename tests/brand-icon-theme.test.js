import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("品牌图标跟随界面主题：浅色用浅色版、深色与玻璃保持原图标", async () => {
  const [brand, theme, adminTheme, app, office, consoleJs, light, adminLight] =
    await Promise.all([
      read("qiaozora-frontend/public/brand.js"),
      read("qiaozora-frontend/public/brand-theme.css"),
      read("qiaozora-frontend/admin/brand-theme.css"),
      read("qiaozora-frontend/public/app.js"),
      read("qiaozora-frontend/public/office-editor.js"),
      read("qiaozora-frontend/admin/console.js"),
      read("qiaozora-frontend/public/qiaozora-light.svg"),
      read("qiaozora-frontend/admin/qiaozora-light.svg"),
    ]);

  // 浅色版资产：浅色底、同一套品牌渐变，用户端与管理端一致。
  assert.equal(adminLight, light);
  assert.match(light, /#eef1ff/);
  assert.match(light, /#2563ff/);
  assert.match(light, /#b244ff/);
  assert.doesNotMatch(light, /#060a26/);

  // productIcon 统一带共享类名，默认仍是原深色图标。
  assert.match(brand, /PRODUCT_ICON_LIGHT = "\.\/qiaozora-light\.svg"/);
  assert.match(brand, /class="product-icon \$\{className\}" src="\$\{PRODUCT_ICON\}"/);

  // 浅色主题换浅色图标；始终深色的官网 / 登录表面除外；深色与玻璃（深底）无覆盖规则。
  assert.match(
    theme,
    /body:not\(\[data-theme="dark"\]\):not\(\[data-theme="glass"\]\) \.product-icon:not\(\.atlas-brand-icon\):not\(\.atlas-core-icon\):not\(\.auth-logo\) \{\s*content: url\("\.\/qiaozora-light\.svg"\);/,
  );
  assert.doesNotMatch(theme, /body\[data-theme="dark"\] \.product-icon/);

  // 外观预览卡：浅色卡浅色图标、深色与玻璃卡深色图标。
  assert.match(theme, /\.theme-choice\[data-id="light"\] \.theme-preview::before \{[^}]*qiaozora-light\.svg/);
  assert.match(theme, /\.theme-choice\[data-id="dark"\] \.theme-preview::before \{[^}]*url\("\.\/qiaozora\.png"\)/);
  assert.match(theme, /\.theme-choice\[data-id="glass"\] \.theme-preview::before \{[^}]*url\("\.\/qiaozora\.png"\)/);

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
