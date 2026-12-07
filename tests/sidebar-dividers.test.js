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
  const [styles, settings, home] = await Promise.all([
    read("qiaozora-frontend/public/styles.css"),
    read("qiaozora-frontend/public/settings.css"),
    read("qiaozora-frontend/public/home.css"),
  ]);
  assert.doesNotMatch(block(styles, ".page-sidebar-nav {"), /border-top/);
  assert.doesNotMatch(block(styles, ".page-sidebar-heading + .page-sidebar-nav {"), /border-top/);
  assert.doesNotMatch(block(styles, ".sidebar-settings-wrap {"), /border-top/);
  assert.doesNotMatch(block(settings, ".settings-nav-group {"), /border-top/);
  assert.doesNotMatch(block(home, ".home-sidebar-heading {"), /border-bottom/);
  // 首页副侧栏标题区底色与主题一致：透明，不单独铺渐变色块。
  assert.match(block(home, ".home-sidebar-heading {"), /background: transparent/);
  assert.doesNotMatch(block(styles, ".page-sidebar-heading {"), /background/);
  // 副侧栏右边缘竖线保留。
  assert.match(block(styles, ".page-sidebar {"), /border-right: 1px solid var\(--line\)/);
});
