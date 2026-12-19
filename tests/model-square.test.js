import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = file => readFileSync(path.join(root, file), "utf8");

test("model square header has no connection settings button", () => {
  const app = read("qiaozora-frontend/public/app.js");
  const start = app.indexOf("function modelsPage()");
  const end = app.indexOf("function syncModelSquare", start);
  assert.ok(start >= 0 && end > start);
  const page = app.slice(start, end);
  assert.match(page, /heading\("模型广场"\)/);
  assert.doesNotMatch(page, /接入设置|localAdminUrl|connection-help/);
  assert.match(page, /id="model-square-tabs"/);
  assert.match(page, /id="model-square-provider"/);
  assert.match(page, /model-square-search/);
  assert.match(page, /id="model-square-results"/);
  assert.match(app, /model-square-use", t\("开始对话"\)/);
  assert.doesNotMatch(read("qiaozora-frontend/public/locale.js"), /"接入设置":/);
});
