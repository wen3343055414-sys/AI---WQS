import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const base = process.env.OFFICE_TEST_ORIGIN || "http://127.0.0.1:3000";
const output = "artifacts/office";
await mkdir(output, { recursive: true });

function wordText(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > bytes.length) return "";
  let offset = bytes.readUInt32LE(end + 16);
  while (offset < bytes.length - 46 && bytes.readUInt32LE(offset) === 0x02014b50) {
    const nameLength = bytes.readUInt16LE(offset + 28);
    const name = bytes.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (name === "word/document.xml") {
      const local = bytes.readUInt32LE(offset + 42);
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const data = bytes.subarray(start, start + bytes.readUInt32LE(offset + 20));
      const xml = (bytes.readUInt16LE(offset + 10) === 8 ? inflateRawSync(data) : data).toString("utf8");
      return xml.replace(/<[^>]*>/g, "");
    }
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return "";
}

const setup = await fetch(base + "/api/setup", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ password: randomBytes(18).toString("hex") }) });
assert.equal(setup.status, 200);
const { user } = await setup.json();
const cookie = setup.headers.get("set-cookie").split(";")[0];
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ url: base, name: "wqs_session", value: cookie.slice("wqs_session=".length), httpOnly: true }]);
  const api = (url, body) => context.request.fetch(base + "/api/office" + url,
    body ? { method: "POST", data: { ...body, userId: user.id } } : {});
  let page = await context.newPage();
  const setupResponsive = async () => {
    await page.goto(base + "/#office");
    await page.getByRole("heading", { name: "办公", exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector("[data-office-connection]")?.textContent === "在线编辑");
  };
  await setupResponsive();
  assert.ok(await page.locator(".main-office").evaluate(main => {
    const workspace = main.closest(".workspace").getBoundingClientRect(), bounds = main.getBoundingClientRect();
    return bounds.top === 0 && Math.abs(bounds.left - workspace.left) < 1 && Math.abs(bounds.right - innerWidth) < 1 &&
      getComputedStyle(document.querySelector(".workspace > .topbar")).display === "none";
  }), "Office should fill its workspace from the top");
  await page.screenshot({ path: output + "/office-desktop.png" });
  await page.locator(".office-nav .office-create-card", { hasText: "新建文档" }).click();
  await page.getByLabel("文件名称", { exact: true }).fill("办公编辑验收");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForURL(/office-editor\.html/);
  const editorReady = () => page.waitForFunction(() =>
    /在线编辑|编辑器已同步|有待保存/.test(document.querySelector("#office-editor-status")?.textContent), undefined, { timeout: 100_000 });
  await editorReady();
  const first = new URL(page.url()).searchParams.get("id");
  const viewer = page.frameLocator("#office-editor-host iframe").locator("#id_viewer_overlay");
  await viewer.click({ timeout: 30_000 });
  await page.keyboard.type("Qiaozora Office save fixture", { delay: 30 });
  await page.keyboard.press("Control+s");
  await page.screenshot({ path: output + "/office-word-editor.png" });
  await page.close();
  let xml = "";
  const deadline = Date.now() + 70_000;
  while (Date.now() < deadline) {
    const response = await api("/files/" + first + "/download");
    xml = wordText(await response.body());
    if (xml.includes("Qiaozora Office save fixture")) break;
    await new Promise(resolve => setTimeout(resolve, 1800));
  }
  assert.match(xml, /Qiaozora Office save fixture/, "ONLYOFFICE should write edited text back to the workbench");
  assert.ok((await (await api("/files/" + first + "/history")).json()).versions.length >= 2);
  console.log("An actual Word edit is saved in SQLite and listed in version history.");
  const csv = await context.request.post(base + "/api/office/upload?" + new URLSearchParams({ name: "转换验收.csv", userId: user.id }), {
    headers: { "Content-Type": "application/octet-stream" }, data: Buffer.from("Name,Count\nDocuments,4\n"),
  });
  assert.equal(csv.status(), 201);
  const original = await csv.json();
  const converted = await api("/files/" + original.id + "/convert", {});
  assert.equal(converted.status(), 200, await converted.text());
  const editable = await converted.json();
  assert.equal(editable.extension, "xlsx");
  assert.notEqual(editable.id, original.id);
  page = await context.newPage();
  for (const extension of ["xlsx", "pptx", "pdf"]) {
    const response = await api("/files", { name: "办公编辑验收", extension });
    assert.equal(response.status(), 201);
    const file = await response.json();
    await page.goto(base + "/office-editor.html?id=" + file.id + "&theme=dark");
    await editorReady();
    await page.screenshot({ path: output + "/office-" + extension + "-editor.png" });
  }
  // 办公工作台新界面：分类导航、视图切换持久化、批量操作、搜索、拖拽导入，无 AI 办公。
  await setupResponsive();
  assert.equal(await page.getByRole("link", { name: /AI 办公/ }).count(), 0);
  assert.equal(await page.getByRole("button", { name: /AI 办公/ }).count(), 0);
  for (const label of ["最近使用", "全部文件", "文字", "表格", "演示", "PDF", "已收藏", "回收站"]) {
    assert.ok(await page.locator(".office-nav-link", { hasText: label }).count() >= 1,
      "office nav should include " + label);
  }
  assert.match(await page.locator("[data-office-usage]").innerText(), /\/ 512\.0 MB/);
  await page.getByRole("button", { name: "网格视图", exact: true }).click();
  await page.locator(".office-file-grid").waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "办公", exact: true }).waitFor();
  await page.locator(".office-file-grid").waitFor();
  await page.getByRole("button", { name: "列表视图", exact: true }).click();
  await page.locator(".office-file-rows").waitFor();
  await page.locator("[data-office-select]").first().check();
  await page.locator("[data-office-batch]").waitFor();
  await page.getByRole("button", { name: /批量收藏/ }).click();
  await page.waitForFunction(() => document.querySelector("#toast")?.textContent.includes("批量收藏"));
  await page.getByLabel("搜索办公文件").fill("不存在的文件名xyz");
  await page.getByText("没有匹配的办公文件").waitFor();
  await page.getByRole("button", { name: /清除搜索/ }).click();
  await page.locator(".office-file-rows").waitFor();
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["Name,Count\nDrag,1\n"], "拖拽导入验收.csv", { type: "text/csv" }));
    const hub = document.querySelector("[data-office-hub]");
    hub.dispatchEvent(new DragEvent("dragenter", { bubbles: true, dataTransfer: transfer }));
    hub.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: transfer }));
  });
  await page.getByText("拖拽导入验收.csv").first().waitFor();
  await page.goto(base + "/#office/assistant");
  await page.locator("[data-office-hub]").waitFor();
  assert.equal(await page.getByRole("link", { name: /AI 办公/ }).count(), 0);
  await page.screenshot({ path: output + "/office-workbench.png" });
  console.log("Office workbench nav, views, batch, search, drag import and AI-office removal passed.");
  await page.setViewportSize({ width: 360, height: 800 });
  await setupResponsive();
  assert.ok(await page.locator(".main-office").evaluate(main => main.scrollWidth === main.clientWidth && document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: output + "/office-mobile.png" });
  console.log("Office hub, all four live editors, editor save and revision history passed.");
} finally { await browser.close(); }
