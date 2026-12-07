import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("image generation rename keeps the old route and drops contradictory copy", async () => {
  const [studio, app, locale, home] = await Promise.all([
    read("qiaozora-frontend/public/creative-studio.js"),
    read("qiaozora-frontend/public/app.js"),
    read("qiaozora-frontend/public/locale.js"),
    read("qiaozora-frontend/public/public-home.js"),
  ]);
  assert.match(studio, /\["image-design", "图像生成", "image"\]/);
  assert.doesNotMatch(studio, /这里不直接生成图片/);
  // 「更多」枢纽入口已按用户要求删除（主区域只剩敬请期待）；旧路由仍保留，
  // app 内仍有指向 #image-design 的真实入口。
  assert.match(app, /href="#image-design"/);
  assert.match(locale, /"图像生成": "Image Generation"/);
  for (const source of [studio, app, locale, home]) assert.doesNotMatch(source, /图像提示词/);
});

test("image workbench wires real generation and retained prompt actions", async () => {
  const [studio, app, css] = await Promise.all([
    read("qiaozora-frontend/public/creative-studio.js"),
    read("qiaozora-frontend/public/app.js"),
    read("qiaozora-frontend/public/workspace-studios.css"),
  ]);
  for (const label of ["生成设置", "图像模型", "创作需求", "生成数量", "生成图片", "画布", "创作模板",
    "电影感海报", "产品主图", "故事插画", "提示词预览", "复制提示词", "保存为提示词", "未配置图像模型"])
    assert.ok(studio.includes(label), label);
  assert.match(studio, /imageModels/);
  assert.match(app, /\/api\/images\/generations/);
  assert.match(css, /\.image-layout/);
  assert.doesNotMatch(css.slice(css.indexOf(".image-layout")), /#[0-9a-fA-F]{3,8}\b/);
});
