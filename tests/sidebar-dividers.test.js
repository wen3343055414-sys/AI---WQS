import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const block = (css, selector) => {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `${selector} exists`);
  return css.slice(start, css.indexOf("}", start));
};

test("侧边栏分隔线已删除，其他边框不动", async () => {
  const [styles, settings, home, brand] = await Promise.all([
    read("qiaozora-frontend/public/styles.css"),
    read("qiaozora-frontend/public/settings.css"),
    read("qiaozora-frontend/public/home.css"),
    read("qiaozora-frontend/public/brand-theme.css"),
  ]);
  assert.doesNotMatch(block(styles, ".page-sidebar-nav {"), /border-top/);
  assert.doesNotMatch(block(styles, ".page-sidebar-heading + .page-sidebar-nav {"), /border-top/);
  assert.doesNotMatch(block(styles, ".sidebar-settings-wrap {"), /border-top/);
  assert.doesNotMatch(block(settings, ".settings-nav-group {"), /border-top/);
  assert.doesNotMatch(block(home, ".home-sidebar-heading {"), /border-bottom/);
  // 首页副侧栏标题区底色与主题一致：透明，不单独铺渐变色块。
  assert.match(block(home, ".home-sidebar-heading {"), /background: transparent/);
  assert.doesNotMatch(block(styles, ".page-sidebar-heading {"), /background/);
  // 分组标题颜色跟随主题，无白色胶囊衬底与阴影。
  const title = block(brand, ".page-sidebar-group-title {");
  assert.match(title, /color: var\(--text\)/);
  assert.match(title, /background: transparent/);
  assert.match(title, /box-shadow: none/);
  assert.match(block(styles, ".page-sidebar-group-title {"), /font-size: 18px/);
  // 副侧栏右边缘竖线保留。
  assert.match(block(styles, ".page-sidebar {"), /border-right: 1px solid var\(--line\)/);
});
