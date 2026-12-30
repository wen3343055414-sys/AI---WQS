import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";
import { recordLegacyDemoExchange as recordExchange } from "../tests/legacy-history-fixture.js";
import { WorkspaceStore } from "../qiaozora-backend/src/store.js";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : "playwright");
const directory = await mkdtemp(path.join(tmpdir(), "wqs-auth-ui-"));
const output = path.resolve("artifacts/auth");
await mkdir(output, { recursive: true });
const child = spawn(process.execPath, ["scripts/start-workbench.mjs"], { env: { ...process.env, HOST: "127.0.0.1", PORT: "0", DATA_DIR: directory, APP_VERSION: "auth-preview" }, stdio: ["ignore", "pipe", "pipe"] });
let browser;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("UI server startup timed out")), 10000);
    child.stdout.on("data", data => { const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/); if (match) { clearTimeout(timer); resolve(match[0]); } });
    child.once("error", reject);
    child.once("exit", code => { clearTimeout(timer); if (code) reject(new Error("UI server exited")); });
  });
  const password = randomBytes(18).toString("hex");
  const bobPassword = randomBytes(18).toString("hex");
  const setup = await fetch(base + "/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get("set-cookie").split(";")[0];
  const planFixture = new WorkspaceStore(directory);
  try {
    planFixture.platform.commerce.savePlan({ name: "浏览器验收套餐", tier: "专业版", amount: 3900, quota: 200, active: true });
  } finally { planFixture.close(); }
  const initial = await (await fetch(base + "/api/workspace", { headers: { Cookie: cookie } })).json();
  initial.state.prompts[0].title = "原有工作空间记录";
  const olderSessionId = recordExchange(initial.state, "", "整理产品方案", "AI 对话", "2026-11-14T02:00:00.000Z");
  recordExchange(initial.state, olderSessionId, "椰风计划只存在于消息正文，请补充执行步骤。", "AI 对话", "2026-11-14T03:00:00.000Z");
  const newerSessionId = recordExchange(initial.state, "", "规划本周工作", "AI 对话", "2026-11-15T03:00:00.000Z");
  const saved = await fetch(base + "/api/workspace", { method: "PUT", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ state: initial.state, baseRevision: initial.revision }) });
  assert.equal(saved.status, 200);
  browser = await chromium.launch({
    channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"],
    ignoreDefaultArgs: ["--disable-popup-blocking"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await context.addInitScript(({ origin, workspace }) => {
    if (location.origin === origin) localStorage.setItem("zhizuotai.workspace.v1", JSON.stringify(workspace));
  }, { origin: base, workspace: initial.state });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base, { waitUntil: "networkidle" });
  const modal = page.locator(".server-access");
  const portal = page.locator("#public-home");
  const openLogin = async () => {
    await page.locator("#public-login").click();
    await page.locator(".server-access[open]").waitFor();
  };
  const submitToWorkspace = async (label, { blocked = false, check } = {}) => {
    const before = new URL(page.url());
    const submit = modal.getByRole("button", { name: label, exact: true });
    let opener = submit;
    if (blocked) {
      await page.evaluate(() => { window.open = () => null; });
      await submit.click();
      opener = portal.getByRole("link", { name: "在新标签页打开工作台" });
      await opener.waitFor();
      assert.equal(await opener.getAttribute("target"), "_blank");
      assert.equal(context.pages().length, 1);
    }
    const [workspace] = await Promise.all([context.waitForEvent("page"), opener.click()]);
    workspace.on("pageerror", error => errors.push(error.message));
    await workspace.locator("#sidebar").waitFor();
    await modal.waitFor({ state: "hidden" });
    assert.equal(await portal.isVisible(), true);
    assert.equal(await page.locator("#app").isVisible(), false);
    before.searchParams.set("view", "website");
    assert.equal(page.url(), before.href);
    const destination = new URL(workspace.url());
    assert.equal(destination.origin, before.origin);
    assert.equal(destination.hash, before.hash || "#home");
    assert.equal(destination.searchParams.has("view"), false);
    assert.equal(await workspace.evaluate(() => window.opener), null);
    await check?.(workspace);
    await workspace.close();
    // Continue the remaining workbench checks in the test's original Page object.
    await page.goto(destination.href);
    await page.locator("#sidebar").waitFor();
  };
  await portal.waitFor();
  const siteAccent = await portal.locator(".atlas-button-primary").first().evaluate(button =>
    getComputedStyle(button).backgroundImage);
  assert.match(siteAccent, /linear-gradient/);
  assert.match(await portal.locator("h1").innerText(), /在宙桥相遇/);
  assert.equal(await modal.evaluate(element => element.open), false);
  assert.equal(await page.locator("#app").isVisible(), false);
  const planets = portal.locator(".orbit-node");
  assert.ok(await planets.count() >= 35, "The directory should span the major global model families");
  const logosReady = () => page.waitForFunction(() =>
    [...document.querySelectorAll(".orbit-node img, .atlas-model img")].every(img => img.complete && img.naturalWidth > 0));
  await logosReady();
  const contained = () => page.waitForFunction(() => {
    const scene = document.querySelector(".orbit-scene").getBoundingClientRect();
    const canvas = document.querySelector(".orbit-paint");
    const pixelRatio = Math.min(devicePixelRatio || 1, 2);
    return scene.width > 0 && document.documentElement.scrollWidth <= innerWidth &&
      canvas.width === Math.round(scene.width * pixelRatio) && canvas.height === Math.round(scene.height * pixelRatio) &&
      [...document.querySelectorAll(".orbit-avatar")].every(node => {
        const b = node.getBoundingClientRect();
        return b.width > 0 && b.top >= scene.top && b.left >= scene.left &&
          b.right <= scene.right && b.bottom <= scene.bottom;
      });
  });
  const assertPortalGutters = async () => {
    const { width, gutters } = await portal.evaluate(root => {
      const page = root.getBoundingClientRect();
      const sections = root.querySelectorAll(".atlas-header-inner, .atlas-orbit, .atlas-section, .atlas-footer");
      return { width: page.width, gutters: [...sections].map(section => {
        const bounds = section.getBoundingClientRect();
        return [bounds.left - page.left, page.right - bounds.right];
      }) };
    });
    const [left, right] = gutters[0];
    assert.ok(left >= 10 && left <= width * .05 && Math.abs(left - right) <= 1,
      `The homepage should fill a ${width}px viewport with even side gutters: ${gutters[0]}`);
    assert.ok(gutters.every(([start, end]) => Math.abs(start - left) <= 1 && Math.abs(end - right) <= 1),
      "The header, model orbit, directory, workspace, and footer should share page gutters");
  };
  await contained();
  await assertPortalGutters();
  const positions = () => planets.evaluateAll(nodes => nodes.slice(0, 1)
    .concat(nodes.find(node => node.dataset.orbit === "development"), nodes.find(node => node.dataset.orbit === "creative"))
    .map(node => [node.offsetWidth, node.style.transform]));
  const firstPositions = await positions();
  await page.waitForFunction(previous => {
    const nodes = [...document.querySelectorAll(".orbit-node")];
    const sample = [nodes[0], nodes.find(n => n.dataset.orbit === "development"), nodes.find(n => n.dataset.orbit === "creative")];
    return sample.every((node, index) => node.style.transform !== previous[index][1]);
  }, firstPositions);
  const angles = () => page.evaluate(() => {
    const field = document.querySelector(".orbit-scene").getBoundingClientRect();
    return [...document.querySelectorAll(".orbit-node[data-orbit]")]
      .filter((node, index, all) => index === all.findIndex(item => item.dataset.orbit === node.dataset.orbit))
      .map(node => {
        const box = node.getBoundingClientRect();
        return Math.atan2(box.top + box.height / 2 - field.top - field.height / 2,
          box.left + box.width / 2 - field.left - field.width / 2);
      });
  });
  const previousAngles = await angles();
  await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const differences = (await angles()).map((next, index) =>
    Math.atan2(Math.sin(next - previousAngles[index]), Math.cos(next - previousAngles[index])));
  assert.ok(differences[0] > 0 && differences[1] < 0 && differences[2] > 0, "The rings turn in alternating directions");
  await portal.getByRole("button", { name: /暂停/ }).click();
  const frozen = await positions();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual(await positions(), frozen);
  await portal.getByRole("button", { name: "速度 ×1", exact: true }).click();
  await portal.getByRole("button", { name: "速度 ×2", exact: true }).waitFor();
  const gravity = portal.getByRole("button", { name: "引力线", exact: true });
  await gravity.click();
  assert.equal(await gravity.getAttribute("aria-pressed"), "false");
  await gravity.click();
  const tour = portal.getByRole("button", { name: "巡游", exact: true });
  await tour.click();
  assert.equal(await tour.getAttribute("aria-pressed"), "true");
  await tour.click();
  const query = portal.getByRole("searchbox", { name: "搜索模型与服务商" });
  await query.fill("Black Forest Labs");
  assert.equal(await portal.locator(".atlas-model:not([hidden])").count(), 1);
  await portal.locator(".atlas-model:not([hidden])").click();
  await portal.locator(".orbit-detail").getByText("FLUX", { exact: true }).waitFor();
  assert.equal(await portal.locator(".orbit-detail a").getAttribute("href"), "https://bfl.ai/");
  await query.fill("");
  await portal.getByRole("button", { name: "图像与视频", exact: true }).click();
  assert.ok(await portal.locator(".atlas-model:not([hidden])").count() < await planets.count());
  await portal.getByRole("button", { name: "全部", exact: true }).click();
  await page.locator('.orbit-node[data-model="deepseek"]').click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(output, "qiaozora-home-desktop.png"), fullPage: true });
  for (const width of [2048, 2560, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 2048 ? 1112 : 844 });
    await contained();
    await assertPortalGutters();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (width === 2048) {
      const columns = await portal.locator(".atlas-models").evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(" ").length);
      assert.ok(columns > 4, "The model directory should show more columns on a wide display");
      await page.screenshot({ path: path.join(output, "qiaozora-home-wide.png"), fullPage: true });
    }
    if (width === 390) await page.screenshot({ path: path.join(output, "qiaozora-home-mobile.png") });
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await portal.getByRole("button", { name: /播放/ }).waitFor();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const offlineContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const offline = await offlineContext.newPage();
    await offline.route("**/api/status", route => route.fulfill({ status: 404, body: "{}" }));
    await offline.goto(base + "/#home");
    await offline.locator(".atlas-hero").getByRole("button", { name: /重试连接/ }).waitFor();
    assert.equal(await offline.locator("#public-home").isVisible(), true);
    assert.equal(await offline.evaluate(() => document.body.classList.contains("server-locked")), true);
    assert.equal(await offline.getByRole("button", { name: /演示/ }).count(), 0);
  } finally { await offlineContext.close(); }
  await page.locator("#public-register").click();
  await modal.getByRole("heading", { name: "创建你的账号", exact: true }).waitFor();
  await modal.getByRole("button", { name: "返回首页", exact: true }).click();
  await modal.waitFor({ state: "hidden" });
  await openLogin();
  assert.match(await page.title(), /宙桥 QIAOZORA/);
  assert.match(await page.locator(".auth-brand").innerText(), /宙桥\s+QIAOZORA/);
  await page.locator(".auth-brand img").evaluate(logo => logo.decode());
  await page.keyboard.press("Control+k");
  assert.equal(await page.locator("#dialog[open]").count(), 0);
  assert.doesNotMatch(await modal.innerText(), /本机|服务器|数据库/);
  assert.equal(await page.getByRole("tab").count(), 2);
  assert.equal(await page.locator("#auth-account").inputValue(), "admin");
  await page.screenshot({ path: path.join(output, "login-account-desktop.png") });
  assert.equal(await page.locator(".auth-social").count(), 0);
  assert.equal(await page.getByRole("button", { name: "忘记密码？", exact: true }).count(), 0);
  await page.getByText("忘记密码请联系管理员重置", { exact: true }).waitFor();
  assert.equal(await page.locator("#auth-account").inputValue(), "admin");
  await page.locator("#auth-password").fill("visibility-test");
  await page.getByRole("button", { name: "显示密码", exact: true }).click();
  assert.equal(await page.locator("#auth-password").getAttribute("type"), "text");
  await page.getByRole("button", { name: "隐藏密码", exact: true }).click();
  assert.equal(await page.locator("#auth-password").getAttribute("type"), "password");
  await page.getByRole("tab", { name: "账号密码", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: "邮箱密码", exact: true }).getAttribute("aria-selected"), "true");
  assert.equal(await page.getByRole("tab", { name: "手机验证码", exact: true }).count(), 0);
  await page.screenshot({ path: path.join(output, "login-email-desktop.png") });
  await page.getByRole("button", { name: "去注册", exact: true }).click();
  await page.getByRole("heading", { name: "创建你的账号", exact: true }).waitFor();
  assert.doesNotMatch(await modal.innerText(), /本机|服务器|数据库/);
  assert.equal(await page.locator("#auth-account").inputValue(), "");
  await page.screenshot({ path: path.join(output, "register-desktop.png") });
  await modal.getByRole("button", { name: "返回首页", exact: true }).click();
  await query.fill("DeepSeek");
  await query.scrollIntoViewIfNeeded();
  const websiteScroll = await page.evaluate(() => scrollY);
  assert.ok(websiteScroll > 0);
  await page.locator("#public-register").click();
  await page.locator("#auth-account").fill("bob");
  await page.locator("#auth-email").fill("bob@example.test");
  await page.locator("#auth-password").fill(bobPassword);
  await page.locator("#auth-confirm").fill("different-password");
  await page.getByRole("button", { name: "注册并登录", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "两次输入的密码不一致" }).waitFor();
  assert.ok(await page.locator("#auth-confirm").evaluate(element => element === document.activeElement));
  await page.locator("#auth-confirm").fill(bobPassword);
  await submitToWorkspace("注册并登录", { async check(workspace) {
    assert.equal((await (await workspace.request.get(base + "/api/status")).json()).user.account, "bob");
    assert.equal(await query.inputValue(), "DeepSeek");
    assert.equal(await page.evaluate(() => scrollY), websiteScroll);
    await page.reload();
    await portal.waitFor();
    assert.equal(await page.locator("#app").isVisible(), false);
    const [reopened] = await Promise.all([context.waitForEvent("page"), page.locator("#public-register").click()]);
    await reopened.locator("#sidebar").waitFor();
    await reopened.close();
    assert.equal(await portal.isVisible(), true);
  } });
  await page.goto(base + "/#prompts");
  assert.equal(await page.getByRole("heading", { name: "原有工作空间记录", exact: true }).count(), 0);
  await page.getByRole("button", { name: "新建提示词", exact: true }).click();
  await page.locator('#prompt-form input[name="title"]').fill("Bob 的独立提示词");
  await page.locator('#prompt-form textarea[name="content"]').fill("这是新账号的独立工作空间。");
  const promptSaved = page.waitForResponse(response => response.url().endsWith("/api/workspace") && response.request().method() === "PUT");
  await page.locator('#prompt-form button[type="submit"]').click();
  assert.ok((await promptSaved).ok());
  const logout = async () => {
    await page.goto(base + "/#settings");
    await page.locator('[data-sync="logout"]').click();
    await openLogin();
  };
  await logout();
  await page.getByRole("tab", { name: "邮箱密码", exact: true }).click();
  await page.locator("#auth-email").fill("bob@example.test");
  await page.locator("#auth-password").fill(bobPassword);
  await submitToWorkspace("登录");
  await page.goto(base + "/#prompts");
  await page.getByRole("heading", { name: "Bob 的独立提示词", exact: true }).waitFor();
  await logout();
  await page.getByRole("tab", { name: "账号密码", exact: true }).click();
  await page.locator("#auth-account").fill("admin");
  await page.getByLabel("记住账号", { exact: true }).check();
  await page.locator("#auth-password").fill(password);
  await submitToWorkspace("登录");
  await page.goto(base + "/#prompts");
  await page.getByRole("heading", { name: "原有工作空间记录", exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Bob 的独立提示词", exact: true }).count(), 0);
  const remembered = await page.evaluate(() => JSON.parse(localStorage.getItem("zhizuotai.auth.preferences.v1")));
  assert.deepEqual(remembered, { method: "account", account: "admin" });
  assert.equal(Object.hasOwn(remembered, "password"), false);
  await logout();
  await page.reload({ waitUntil: "networkidle" });
  await openLogin();
  assert.equal(await page.locator("#auth-account").inputValue(), "admin");
  assert.equal(await page.getByLabel("记住账号", { exact: true }).isChecked(), true);
  await page.getByLabel("记住账号", { exact: true }).uncheck();
  await page.locator("#auth-password").fill(password);
  await submitToWorkspace("登录", { blocked: true });
  assert.equal(await page.evaluate(() => localStorage.getItem("zhizuotai.auth.preferences.v1")), null);
  const assertSidebarHeaderToggle = async () => {
    const toggle = page.locator("#sidebar .sidebar-header > [data-menu-button]");
    assert.equal(await page.locator("[data-menu-button]").count(), 1);
    assert.equal(await page.locator(".topbar [data-menu-button]").count(), 0);
    assert.equal(await page.locator("#sidebar .sidebar-header > *").count(), 1);
    // The sidebar expands with a transition after navigation; wait for the
    // logo geometry to settle before asserting containment.
    await page.waitForFunction(() => {
      const element = document.querySelector("#sidebar .sidebar-header > [data-menu-button]");
      const logo = element?.querySelector("img.brand-mark")?.getBoundingClientRect();
      const bounds = element?.getBoundingClientRect();
      const sidebar = element?.closest("#sidebar")?.getBoundingClientRect();
      return logo?.width > 0 && logo.left >= bounds.left && logo.right <= bounds.right &&
        bounds.left >= sidebar.left && bounds.right <= sidebar.right;
    });
    assert.ok(await toggle.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const logo = element.querySelector("img.brand-mark")?.getBoundingClientRect();
      const sidebar = element.closest("#sidebar").getBoundingClientRect();
      return element instanceof HTMLButtonElement && logo?.width > 0 && logo.left >= bounds.left &&
        logo.right <= bounds.right && bounds.left >= sidebar.left && bounds.right <= sidebar.right;
    }), "The logo must be the only sidebar header control");
  };
  const navigationHrefs = ["#home", "#creation", "#models", "#automation", "#connectors", "#plugins", "#data-center", "#more"];
  const creationNav = page.locator('#sidebar nav a[href="#creation"]');
  const creationSidebar = page.locator("#creation-sidebar");
  const assertSidebarGroupTitle = async (kind, name) => {
    const title = page.locator(`#${kind}-sidebar`).getByRole("heading", { name, exact: true });
    await title.waitFor();
    assert.ok(await title.evaluate((element, kind) => {
      const panel = element.closest(`#${kind}-sidebar`);
      const panelBounds = panel.getBoundingClientRect();
      const nav = panel.querySelector(".page-sidebar-nav");
      const first = panel.querySelector(".page-sidebar-nav .nav-link");
      const bounds = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      // 主题前景色：深色星白、浅色深色，解析 --text 变量后与标题计算色比对。
      const probe = document.createElement("span");
      probe.style.color = "var(--text)";
      document.body.append(probe);
      const themeText = getComputedStyle(probe).color;
      probe.remove();
      return element.tagName === "H2" && bounds.width > 0 && bounds.height > 0 &&
        bounds.top >= panelBounds.top && Math.abs(bounds.left - panelBounds.left - 24) < 1 &&
        (!nav || bounds.bottom <= nav.getBoundingClientRect().top) &&
        (!first || bounds.bottom <= first.getBoundingClientRect().top) &&
        // 分组标题颜色跟随主题：18px 加粗、透明底无阴影，不回退白色胶囊黑字。
        parseFloat(style.fontSize) === 18 && parseInt(style.fontWeight, 10) >= 700 &&
        style.color === themeText &&
        style.backgroundColor === "rgba(0, 0, 0, 0)" && style.backgroundImage === "none" &&
        style.boxShadow === "none" && parseFloat(style.borderTopLeftRadius) === 0;
    }, kind), `${kind} sidebar group title "${name}" should sit above the navigation items as 18px bold theme-colored text with no capsule background`);
  };
  const assertCreationGroupTitle = () => assertSidebarGroupTitle("creation", "创作");
  const creationNewChat = creationSidebar.getByRole("button", { name: "新对话", exact: true });
  const aiChatEntry = creationSidebar.getByRole("link", { name: "AI 对话", exact: true });
  const creationTasks = creationSidebar.getByRole("link", { name: "任务", exact: true });
  const projectsLink = creationSidebar.getByRole("link", { name: "项目", exact: true });
  const openCreationLink = async (link) => {
    await creationNav.click();
    await link.click();
    if (link === creationNewChat && await page.evaluate(() => matchMedia("(max-width: 760px), (hover: none)").matches)) {
      await page.locator("#new-chat-list .new-chat-list-create").click();
    }
  };
  const openHistory = async () => {
    await page.locator('#sidebar a.sidebar-settings').click();
    await page.locator('.data-settings a[href="#tasks"]').click();
  };
  const assertNavigation = async () => {
    await assertSidebarHeaderToggle();
    assert.deepEqual(await page.locator("#sidebar nav a.nav-link").evaluateAll(links => links.map(link => link.getAttribute("href"))), navigationHrefs);
    assert.equal(await page.locator("#sidebar .local-card").count(), 0);
    assert.equal(await page.locator('#sidebar a[href="#tasks"]').count(), 0);
    assert.equal(await page.locator('#sidebar nav a[href="#home"]').innerText(), "首页");
    assert.equal(await page.locator('#sidebar nav a[href="#automation"]').innerText(), "自动化");
    assert.equal(await page.locator('#sidebar nav a[href="#connectors"]').innerText(), "连接器");
    assert.equal(await page.locator('#sidebar nav a[href="#plugins"]').innerText(), "插件扩展");
    assert.equal(await page.locator("#sidebar .sidebar-new-chat").count(), 0);
  };
  const waitDesktopSidebar = async (expanded, width) => {
    await page.waitForFunction(({ expanded, width }) => {
      const sidebar = document.querySelector("#sidebar"), workspace = document.querySelector(".workspace");
      const bounds = sidebar.getBoundingClientRect(), left = workspace.getBoundingClientRect().left;
      const panel = document.querySelector(".app-shell.page-sidebar-open .page-sidebar:not([hidden])");
      const edge = panel?.getBoundingClientRect().right ?? bounds.right;
      const expectedWidth = expanded ? (width ?? (innerWidth > 1250 ? 232 : 210)) : 68;
      return Math.abs(bounds.left) < 1 && Math.abs(left - edge) < 1 &&
        Math.abs(bounds.width - expectedWidth) < 1 && !sidebar.inert;
    }, { expanded, width });
    assert.equal(await page.locator("[data-menu-button]").getAttribute("aria-expanded"), String(expanded));
    assert.equal(await page.locator("[data-menu-button]").getAttribute("aria-label"), expanded ? "收起侧边栏" : "展开侧边栏");
    assert.equal(await page.locator("[data-menu-button]").getAttribute("title"), null);
    assert.equal(await page.locator("#sidebar .sidebar-header [data-menu-button]").count(), 1);
    if (expanded) await assertSidebarHeaderToggle();
  };
  const sidebarToggle = page.locator("[data-menu-button]");
  const quickInput = page.getByRole("combobox", { name: "搜索任务、提示词、对话与资料" });
  const quickResults = page.getByRole("listbox", { name: "搜索结果" });
  const openQuickSearch = async () => {
    await sidebarToggle.press("Control+k");
    await quickInput.waitFor();
  };
  await openQuickSearch();
  assert.ok(await quickInput.evaluate(element => element === document.activeElement));
  await page.screenshot({ path: path.join(output, "quick-search-desktop.png") });
  await quickInput.fill("新对话");
  assert.equal(await quickResults.getByRole("option", { name: "新对话", exact: true }).count(), 1);
  await quickInput.fill("");
  await quickInput.press("ArrowDown");
  await quickResults.getByRole("option", { name: "新建任务", selected: true }).waitFor();
  await quickInput.dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  assert.equal(await page.locator("#todo-form").count(), 0);
  await quickInput.press("Enter");
  await page.locator("#todo-form").waitFor();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert.ok(await sidebarToggle.evaluate(element => element === document.activeElement));
  await page.keyboard.press("Control+k");
  await quickInput.fill("椰风计划");
  await quickResults.getByRole("option", { name: /整理产品方案.*椰风计划/ }).waitFor();
  await page.locator('[data-action="search-scope"][data-id="todo"]').click();
  await page.locator("[data-search-empty]").filter({ hasText: "没有匹配结果" }).waitFor();
  assert.equal(await quickInput.getAttribute("aria-activedescendant"), null);
  await page.locator('[data-action="search-scope"][data-id="chat"]').click();
  assert.equal(await quickInput.inputValue(), "椰风计划");
  assert.equal(await quickResults.getByRole("option").count(), 1);
  await quickInput.press("Enter");
  await page.waitForURL("**/#chat/" + olderSessionId);
  await page.locator("#messages .message").nth(3).waitFor();
  await openQuickSearch();
  await quickInput.press("Escape");
  assert.ok(await sidebarToggle.evaluate(element => element === document.activeElement));
  await openQuickSearch();
  await quickInput.fill("任务");
  await quickResults.getByRole("option", { name: "任务", exact: true, selected: true }).waitFor();
  await quickInput.press("Enter");
  await page.waitForURL("**/#todo");

  await page.goto(base + "/#chat/" + olderSessionId);
  await page.locator("#messages .message").nth(3).waitFor();
  await waitDesktopSidebar(true);
  await assertNavigation();
  const sidebarHint = sidebarToggle.locator("[data-sidebar-toggle-label]");
  await page.mouse.move(0, 0);
  assert.equal(await sidebarHint.isVisible(), false);
  await sidebarToggle.hover();
  await sidebarHint.waitFor();
  assert.equal(await sidebarHint.innerText(), "收起侧边栏");
  const pinnedGroup = page.locator("#chat-session-list .chat-pinned-group");
  const pinnedConversation = pinnedGroup.locator('a[href="#chat/' + olderSessionId + '"]');
  const conversationActions = page.locator('[data-chat-session="' + olderSessionId + '"] > .row-actions');
  await conversationActions.locator("summary").click();
  const [pinSaved] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith("/api/workspace") && response.request().method() === "PUT"),
    conversationActions.getByRole("button", { name: "置顶会话", exact: true }).click(),
  ]);
  assert.ok(pinSaved.ok());
  assert.equal(await pinnedConversation.getAttribute("aria-current"), "page");
  const chatLinks = page.locator("#chat-session-list a");
  assert.equal(await chatLinks.count(), 2);
  await page.locator("#chat-search").fill("椰风计划");
  assert.equal(await chatLinks.count(), 1);
  assert.equal(await pinnedConversation.count(), 1);
  await page.locator("#chat-search").fill("暂无匹配的测试关键词");
  assert.equal(await chatLinks.count(), 0);
  await page.locator("#chat-search").fill("");
  assert.equal(await chatLinks.count(), 2);
  const expandedWidth = await page.locator(".workspace").evaluate(element => element.clientWidth);
  await page.locator("#message-input").fill("侧边栏切换保留的草稿");
  const messageBefore = await page.locator("#messages").innerText();
  const scrollBefore = await page.locator("#messages").evaluate(element => {
    element.scrollTop = 0;
    return element.scrollTop;
  });
  await page.screenshot({ path: path.join(output, "sidebar-expanded-desktop.png"), style: "#toast { visibility: hidden }" });
  await page.getByRole("button", { name: "收起侧边栏", exact: true }).click();
  await waitDesktopSidebar(false);
  await sidebarToggle.hover();
  await sidebarHint.waitFor();
  assert.equal(await sidebarHint.innerText(), "展开侧边栏");
  assert.ok(await sidebarHint.evaluate(element => {
    const sidebar = element.closest("#sidebar");
    return getComputedStyle(sidebar).overflow === "visible" &&
      element.getBoundingClientRect().left >= sidebar.getBoundingClientRect().right;
  }), "The icon rail should leave room for the hover label");
  await page.mouse.move(0, 0);
  await sidebarHint.waitFor({ state: "hidden" });
  assert.ok(await page.locator(".workspace").evaluate(element => element.clientWidth) > expandedWidth,
    "The icon rail must free space for the workspace");
  assert.equal(await page.locator(".chat-sidebar").isVisible(), true);
  assert.equal(await page.locator("#messages").innerText(), messageBefore);
  assert.equal(await page.locator("#messages").evaluate(element => element.scrollTop), scrollBefore);
  assert.equal(await page.locator("#message-input").inputValue(), "侧边栏切换保留的草稿");
  assert.equal(await page.locator("#sidebar").getAttribute("aria-hidden"), "false");
  const railControls = page.locator("#sidebar :is(.nav-link, .sidebar-new-chat)");
  assert.equal(await railControls.count(), navigationHrefs.length + 2);
  assert.ok(await railControls.evaluateAll(controls => controls.every(control =>
    (control.hasAttribute("data-plan-quota-trigger") ? control.getAttribute("aria-haspopup") === "dialog" :
      control.title && control.title === control.getAttribute("aria-label")) &&
    !control.querySelector(".sidebar-nav-label").getClientRects().length &&
    [...control.querySelectorAll(".icon")].filter(icon => icon.getClientRects().length).length === 1)));
  const quotaTrigger = page.getByRole("button", { name: "套餐与额度", exact: true });
  const quotaPopup = page.getByRole("dialog", { name: "套餐与额度", exact: true });
  await quotaTrigger.hover();
  await quotaPopup.waitFor();
  await page.mouse.move(700, 100);
  await quotaPopup.waitFor({ state: "hidden" });
  await page.locator("#sidebar .brand").focus();
  assert.equal(await page.locator("#sidebar .brand").getAttribute("aria-label"), "展开侧边栏");
  assert.equal(await page.locator("#sidebar .brand-name").isVisible(), false);
  await page.locator("#sidebar .brand-mark").evaluate(logo => logo.decode());
  await page.keyboard.press("Tab");
  assert.ok(await page.locator('#sidebar nav a[href="#home"]').evaluate(element => element === document.activeElement));
  await page.keyboard.press("Tab");
  assert.ok(await creationNav.evaluate(element => element === document.activeElement));
  await page.keyboard.press("Tab");
  assert.ok(await page.locator('#sidebar a[href="#models"]').evaluate(element => element === document.activeElement));
  await page.screenshot({ path: path.join(output, "sidebar-collapsed-desktop.png"), style: "#toast { visibility: hidden }" });
  await page.locator("#message-input").focus();
  await page.keyboard.press("Control+Shift+S");
  await waitDesktopSidebar(true);
  assert.equal(await page.locator("#message-input").evaluate(element => element === document.activeElement), true);
  await page.keyboard.press("Control+Shift+S");
  await waitDesktopSidebar(false);
  await page.locator("#message-input").fill("");
  await creationNav.press("Enter");
  await creationNewChat.waitFor();
  assert.ok(await creationNewChat.evaluate(el => el === document.activeElement));
  for (const item of [aiChatEntry, creationTasks, projectsLink]) {
    await page.keyboard.press("Tab");
    assert.ok(await item.evaluate(el => el === document.activeElement));
  }
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "项目", exact: true }).waitFor();
  await page.waitForURL("**/#projects");
  await openHistory();
  await page.getByRole("heading", { name: "历史对话", exact: true }).waitFor();
  assert.ok(await page.locator('#sidebar a.sidebar-settings').evaluate(link => link.classList.contains("active")));
  await waitDesktopSidebar(false);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "历史对话", exact: true }).waitFor();
  await waitDesktopSidebar(false);
  assert.equal(await page.evaluate(() => localStorage.getItem("zhizuotai.sidebar.collapsed.v1")), "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "展开侧边栏", exact: true }).waitFor();
  await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
  await page.getByRole("button", { name: "收起侧边栏", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 960 });
  await waitDesktopSidebar(false);
  await page.locator("[data-menu-button]").focus();
  await page.keyboard.press("Enter");
  await waitDesktopSidebar(true);
  assert.ok(await sidebarToggle.evaluate(element => element === document.activeElement), "Focus remains on the logo after expanding");
  await page.keyboard.press("Space");
  await waitDesktopSidebar(false);
  await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
  await waitDesktopSidebar(true);
  assert.equal(await page.evaluate(() => localStorage.getItem("zhizuotai.sidebar.collapsed.v1")), "false");
  const storageFallback = await context.newPage();
  storageFallback.on("pageerror", error => errors.push(error.message));
  await storageFallback.addInitScript(() => {
    const get = Storage.prototype.getItem, set = Storage.prototype.setItem;
    Storage.prototype.getItem = function(key) {
      if (key === "zhizuotai.sidebar.collapsed.v1") throw new DOMException("Layout storage unavailable", "SecurityError");
      return get.call(this, key);
    };
    Storage.prototype.setItem = function(key, value) {
      if (key === "zhizuotai.sidebar.collapsed.v1") throw new DOMException("Layout storage unavailable", "SecurityError");
      return set.call(this, key, value);
    };
  });
  await storageFallback.goto(base + "/#home", { waitUntil: "networkidle" });
  await storageFallback.waitForFunction(() => !document.querySelector(".server-access").open);
  await storageFallback.getByRole("button", { name: "收起侧边栏", exact: true }).click();
  await storageFallback.getByRole("button", { name: "展开侧边栏", exact: true }).click();
  assert.equal(await storageFallback.locator("[data-menu-button]").getAttribute("aria-expanded"), "true");
  await storageFallback.close();

  await page.goto(base + "/");
  await assertNavigation();
  assert.equal(await page.locator("#chat-session-list, #sidebar-search").count(), 0);
  const syncedPin = (await (await context.request.get(base + "/api/workspace")).json()).state.sessions.find(session => session.id === olderSessionId);
  assert.equal(syncedPin.pinned, true);
  await page.getByRole("heading", { name: "首页", exact: true }).waitFor();
  const home = page.locator(".main-home");
  const homeNav = page.locator('#sidebar nav a[href="#home"]');
  const homeSidebar = page.locator("#home-sidebar");
  const homeResize = page.locator("[data-home-sidebar-resize]");
  const homeNewChat = homeSidebar.getByRole("button", { name: "新对话", exact: true });
  const hoverSidebarFrom = async (trigger, sidebar, hash) => {
    await page.waitForURL("**/" + hash);
    await trigger.hover();
    await sidebar.waitFor();
    assert.equal(new URL(page.url()).hash, hash);
    assert.equal(await trigger.getAttribute("aria-controls"), await sidebar.getAttribute("id"));
    assert.equal(await trigger.getAttribute("aria-expanded"), "true");
  };
  const hoverHomeFrom = hash => hoverSidebarFrom(homeNav, homeSidebar, hash);
  const assertSidebarAdjoins = async sidebar => {
    await page.waitForFunction(id => {
      const rail = document.getElementById(id).getBoundingClientRect();
      const primary = document.querySelector("#sidebar").getBoundingClientRect();
      const workspace = document.querySelector(".workspace").getBoundingClientRect();
      return Math.abs(rail.left - primary.right) < 1 && Math.abs(rail.right - workspace.left) < 1;
    }, await sidebar.getAttribute("id"));
  };
  const dragPageSidebar = async (handle, offset) => {
    const width = Number(await handle.getAttribute("aria-valuenow")) + offset;
    const bounds = await handle.boundingBox();
    assert.ok(bounds);
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + offset, y, { steps: 6 });
    assert.equal(Number(await handle.getAttribute("aria-valuenow")), width);
    await page.mouse.up();
    return width;
  };
  assert.equal(await homeNav.getAttribute("aria-current"), "page");
  assert.equal(await homeNav.getAttribute("aria-expanded"), "false");
  assert.equal(await homeSidebar.isVisible(), false);
  const navigationItems = items => items.map(item => item.getAttribute("href") || item.dataset.action);
  const homeSidebarItems = ["new-chat"];
  const creativeSidebarItems = ["new-chat", "#chat", "#todo", "#projects", "#office", "#copywriting", "#image-design", "#video-generation", "#creative-ideas"];
  assert.deepEqual(await homeSidebar.locator("nav .nav-link").evaluateAll(navigationItems), homeSidebarItems);
  await page.mouse.move(850, 110);
  await page.waitForTimeout(600); // 等玻璃胶囊滑到位再量几何
  const homeNavStyle = await homeNav.evaluate(link => {
    const style = getComputedStyle(link);
    const capsuleEl = document.querySelector("#sidebar .menu-capsule");
    const capsule = capsuleEl ? getComputedStyle(capsuleEl) : null;
    const capRect = capsuleEl?.getBoundingClientRect();
    const actRect = link.getBoundingClientRect();
    return {
      color: style.backgroundColor,
      shadow: style.boxShadow,
      capsuleHref: capsuleEl?.dataset.activeHref,
      radius: capsule?.borderRadius,
      backdrop: capsule?.backdropFilter,
      capsuleShadow: capsule?.boxShadow,
      capsuleImage: capsule?.backgroundImage,
      dTop: capRect ? Math.abs(capRect.top - actRect.top) : null,
      dLeft: capRect ? Math.abs(capRect.left - actRect.left) : null,
      dWidth: capRect ? Math.abs(capRect.width - actRect.width) : null,
      dHeight: capRect ? Math.abs(capRect.height - actRect.height) : null,
    };
  });
  // 当前项底为半透明玻璃胶囊：链接本身透明无指示条，胶囊贴合当前项，
  // 毛玻璃模糊 + 边缘 inset 细高光。
  assert.equal(homeNavStyle.color, "rgba(0, 0, 0, 0)",
    "Active navigation is transparent over the glass capsule");
  assert.equal(homeNavStyle.shadow, "none",
    "Active navigation drops the old inset indicator bar");
  assert.equal(homeNavStyle.capsuleHref, "#home",
    "Glass capsule tracks the active menu item");
  assert.equal(homeNavStyle.radius, "999px", "Menu capsule is pill shaped");
  assert.match(homeNavStyle.backdrop, /blur\(10px\) saturate/,
    "Menu capsule is frosted glass");
  assert.match(homeNavStyle.capsuleShadow, /inset/,
    "Menu capsule edge carries a fine highlight");
  assert.notEqual(homeNavStyle.capsuleImage, "none",
    "Menu capsule carries a glass sheen gradient");
  assert.ok(homeNavStyle.dTop < 1 && homeNavStyle.dLeft < 1 &&
    homeNavStyle.dWidth < 1 && homeNavStyle.dHeight < 1,
    "Glass capsule aligns exactly with the active item");
  await homeNav.hover();
  await homeSidebar.waitFor();
  await homeSidebar.hover();
  assert.equal(await homeNav.getAttribute("aria-expanded"), "true");
  await home.getByRole("heading", { name: "首页", exact: true }).hover();
  await homeSidebar.waitFor({ state: "hidden" });
  await homeNav.click();
  await homeSidebar.waitFor();
  assert.ok(await homeNewChat.evaluate(button => button === document.activeElement));
  const handleBounds = await homeResize.boundingBox();
  const resizeX = handleBounds.x + handleBounds.width / 2, resizeY = handleBounds.y + 280;
  await page.mouse.move(resizeX, resizeY);
  await page.mouse.down();
  await page.mouse.move(resizeX + 52, resizeY);
  assert.equal(await homeResize.getAttribute("aria-valuenow"), "232");
  await page.mouse.up();
  await page.waitForFunction(() => {
    const panel = document.querySelector("#home-sidebar").getBoundingClientRect();
    return Math.abs(panel.left - document.querySelector("#sidebar").getBoundingClientRect().right) < 1 &&
      Math.abs(panel.right - document.querySelector(".workspace").getBoundingClientRect().left) < 1;
  });
  await homeResize.press("ArrowLeft");
  assert.equal(await homeResize.getAttribute("aria-valuenow"), "222");
  await page.keyboard.press("Escape");
  await homeSidebar.waitFor({ state: "hidden" });
  assert.ok(await homeNav.evaluate(link => link === document.activeElement));
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await homeSidebar.isVisible(), false);
  await homeNav.click();
  assert.equal(await homeResize.getAttribute("aria-valuenow"), "222");
  const homeSidebarHeading = homeSidebar.locator(".home-sidebar-heading");
  const homeSidebarSearch = homeSidebarHeading.getByRole("button", { name: "搜索工作空间", exact: true });
  const sidebarSearchDialog = page.locator("#dialog.sidebar-search-dialog");
  const sidebarSearchScopes = sidebarSearchDialog.getByRole("group", { name: "搜索范围", exact: true });
  const sidebarTitle = homeSidebarHeading.locator(".home-sidebar-title");
  assert.equal(await sidebarTitle.textContent(), "宙桥 QIAOZORA");
  assert.equal(await homeSidebar.locator(".page-sidebar-group-title").count(), 0,
    "Home sidebar keeps its product heading instead of a group title");
  assert.equal(await sidebarTitle.locator("img, svg").count(), 0);
  assert.equal(await homeSidebarHeading.getByRole("link").count(), 0);
  assert.ok(await homeSidebarHeading.evaluate(header => {
    const bounds = header.getBoundingClientRect();
    const panel = header.parentElement.getBoundingClientRect();
    const toolbar = document.querySelector(".topbar").getBoundingClientRect();
    return Math.abs(bounds.top - panel.top) < 1 && Math.abs(bounds.bottom - toolbar.bottom) < 1;
  }), "The Home sidebar header should fill the band beside the toolbar");
  assert.equal(await home.locator(".home-start").evaluate(button => getComputedStyle(button).backgroundImage), siteAccent);
  await page.screenshot({ path: path.join(output, "home-sidebar-desktop.png") });
  await homeNewChat.focus();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await homeSidebarSearch.evaluate(button => button === document.activeElement));
  await homeSidebarSearch.click();
  await sidebarSearchDialog.waitFor();
  assert.ok(await quickInput.evaluate(input => document.activeElement === input));
  assert.equal(await quickInput.getAttribute("placeholder"), "搜索宙桥…");
  assert.deepEqual(await sidebarSearchScopes.getByRole("button").allTextContents(), ["全部", "对话", "操作", "资料空间", "模型"]);
  assert.ok(await sidebarSearchDialog.evaluate(dialog =>
    dialog.querySelector(".search-results").getBoundingClientRect().bottom <=
      dialog.querySelector(".global-search-scopes").getBoundingClientRect().top + 1));
  await quickResults.getByRole("group", { name: "快捷操作", exact: true })
    .getByRole("option", { name: "打开资料空间", exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, "home-sidebar-search-desktop.png") });
  await sidebarSearchScopes.click({ position: { x: 3, y: 4 } });
  await sidebarSearchDialog.waitFor({ state: "hidden" });
  assert.ok(await homeSidebarSearch.evaluate(button => button === document.activeElement));

  await homeSidebarSearch.click();
  await sidebarSearchDialog.waitFor();
  await quickInput.fill("椰风计划");
  await sidebarSearchScopes.getByRole("button", { name: "对话", exact: true }).click();
  await quickResults.getByRole("option", { name: /整理产品方案.*椰风计划/ }).click();
  await page.waitForURL("**/#chat/" + olderSessionId);
  await sidebarSearchDialog.waitFor({ state: "hidden" });
  await homeSidebar.waitFor({ state: "hidden" });
  await page.goto(base + "/#home");
  await page.waitForFunction(() => document.querySelector(".home-hero-art")?.naturalWidth > 0);
  // 首页最近对话 / 待办任务面板已删除，历史对话与任务在各自界面保留。
  assert.equal(await home.getByRole("region", { name: "最近对话", exact: true }).count(), 0);
  assert.equal(await home.getByRole("region", { name: "待办任务", exact: true }).count(), 0);
  assert.equal(await home.locator(".home-columns, .home-panel").count(), 0);
  assert.deepEqual(await home.locator(".home-shortcut").evaluateAll(links => links.map(link => link.getAttribute("href"))),
    ["#chat", "#projects", "#automation", "#knowledge"]);
  await home.getByRole("link", { name: "自动化", exact: true }).waitFor();
  const homeSearch = home.getByRole("button", { name: "搜索工作空间", exact: true });
  await homeSearch.click();
  await quickInput.waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await homeSearch.evaluate(element => element === document.activeElement));
  const homeToolbar = page.locator("[data-home-toolbar]");
  assert.match(await homeToolbar.locator(".home-space-label").innerText(), /个人空间/);
  assert.equal(await homeToolbar.getByRole("button", { name: /团队空间|切换空间/ }).count(), 0);
  const toolbarSearch = homeToolbar.getByRole("button", { name: "搜索模型、对话、智能体、模板…", exact: true });
  await toolbarSearch.click();
  await quickInput.fill("椰风计划");
  await quickResults.getByRole("option", { name: /整理产品方案.*椰风计划/ }).waitFor();
  await quickInput.press("Escape");
  assert.ok(await toolbarSearch.evaluate(element => element === document.activeElement));
  assert.equal(await homeToolbar.getByRole("button", { name: "使用帮助", exact: true }).count(), 0);
  assert.equal(await homeToolbar.locator("[data-home-notifications] summary").count(), 1);
  assert.equal(await homeToolbar.locator(".home-account-trigger").count(), 1);
  await homeToolbar.locator(".home-account-trigger").click();
  await homeToolbar.locator(".home-account-menu header").getByText("admin", { exact: true }).waitFor();
  await homeToolbar.locator(".home-account-trigger").press("Escape");
  assert.equal(await page.locator("#sidebar [data-home-quota]").count(), 0);
  await quotaTrigger.hover();
  await quotaPopup.waitFor();
  const livePlan = await (await context.request.get(base + "/api/platform/plan-usage")).json();
  await quotaPopup.getByText(livePlan.plan.name, { exact: true }).waitFor();
  const expectedDaily = `${livePlan.day.calls.toLocaleString("zh-CN")} / ${livePlan.day.limit ?? "不限"}`;
  assert.equal(await quotaPopup.locator("[data-plan-quota-calls]").innerText(), expectedDaily);
  assert.ok(await quotaPopup.evaluate(panel => {
    const box = panel.getBoundingClientRect(), sidebar = document.querySelector("#sidebar").getBoundingClientRect();
    return getComputedStyle(panel).position === "fixed" && box.left >= sidebar.right && box.left - sidebar.right <= 12 &&
      innerHeight - box.bottom <= 18 && box.width <= 320;
  }));
  await quotaPopup.getByRole("button", { name: "升级套餐", exact: true }).click();
  const plans = page.locator("[data-home-plans]");
  const selectedPlan = plans.locator(".home-plan-option").filter({ hasText: "浏览器验收套餐" });
  await selectedPlan.getByRole("radio").check();
  await plans.getByRole("button", { name: "提交升级订单", exact: true }).click();
  await plans.locator(".home-order-list").getByText("浏览器验收套餐", { exact: true }).waitFor();
  const orders = await (await context.request.get(base + "/api/platform/orders")).json();
  assert.equal(orders.find(order => order.product === "浏览器验收套餐")?.status, "pending");
  await page.screenshot({ path: path.join(output, "home-upgrade-plan.png"), style: "#toast { visibility: hidden }" });
  const budgetForm = page.locator("[data-home-budget-form]");
  await budgetForm.getByLabel("月度 Token 预算").fill("5000");
  await budgetForm.getByRole("button", { name: "保存预算", exact: true }).click();
  await quotaTrigger.hover();
  const quotaProgress = quotaPopup.locator(".home-quota-progress");
  await quotaProgress.waitFor();
  assert.equal(await quotaProgress.getAttribute("max"), "5000");
  await page.screenshot({ path: path.join(output, "plan-quota-home.png"), style: "#toast { visibility: hidden }" });
  await page.mouse.move(700, 100);
  await quotaPopup.waitFor({ state: "hidden" });
  for (const pageId of ["models", "chat", "workflows", "settings"]) {
    await page.goto(base + `/#${pageId}`);
    await page.waitForFunction(() => {
      const sidebar = document.querySelector("[data-page-sidebar]:not([hidden])") || document.querySelector("#sidebar");
      return Math.abs(document.querySelector(".workspace").getBoundingClientRect().left - sidebar.getBoundingClientRect().right) < 0.5;
    });
    const before = await page.locator(".workspace").boundingBox();
    await quotaTrigger.hover();
    await quotaPopup.getByText(livePlan.plan.name, { exact: true }).waitFor();
    assert.ok(page.url().endsWith(`/#${pageId}`));
    assert.ok(Math.abs((await page.locator(".workspace").boundingBox()).x - before.x) < 0.5,
      "Opening the popup should not shift the workspace");
    const details = quotaPopup.getByRole("link", { name: "查看套餐详情", exact: true });
    await details.hover();
    await page.waitForTimeout(250);
    assert.ok(await details.isVisible(), "The popup should stay available as the pointer moves inside");
    await page.mouse.move(700, 100);
    await quotaPopup.waitFor({ state: "hidden" });
  }
  await quotaTrigger.press("Enter");
  const quotaDetails = quotaPopup.getByRole("link", { name: "查看套餐详情", exact: true });
  assert.ok(await quotaDetails.evaluate(element => element === document.activeElement));
  await page.keyboard.press("Escape");
  await quotaPopup.waitFor({ state: "hidden" });
  assert.ok(await quotaTrigger.evaluate(element => element === document.activeElement));
  await quotaTrigger.press("Enter");
  await quotaDetails.press("Enter");
  await page.waitForURL("**/#settings/plan");
  await quotaPopup.waitFor({ state: "hidden" });
  await page.goto(base + "/#home");
  await page.screenshot({ path: path.join(output, "navigation-home-desktop.png"), style: "#toast { visibility: hidden }" });
  const moreNav = page.locator('#sidebar nav a[href="#more"]');
  const automationNav = page.locator('#sidebar nav a[href="#automation"]');
  const automationSidebar = page.locator("#automation-sidebar");
  const automationResize = automationSidebar.getByRole("separator", { name: "调整自动化侧栏宽度", exact: true });
  const computerNav = automationSidebar.getByRole("link", { name: "电脑操作", exact: true });
  const dataCenterNav = page.locator('#sidebar nav a[href="#data-center"]');
  const dataCenterSidebar = page.locator("#data-center-sidebar");
  const dataCenterResize = dataCenterSidebar.getByRole("separator", { name: "调整数据中心侧栏宽度", exact: true });
  const modelUsageNav = dataCenterSidebar.getByRole("link", { name: "模型用量", exact: true });
  const dataCenter = page.locator(".main-data-center");
  const dataCenterTitle = dataCenter.getByRole("heading", { name: "数据中心", exact: true });
  await dataCenterNav.click();
  await dataCenterTitle.waitFor();
  // Seeded sessions are historical demo exchanges; real conversation totals exclude them.
  assert.equal(await dataCenter.locator('a[href="#tasks"] strong').textContent(), "0");
  const trendBars = dataCenter.locator(".data-center-bars li");
  assert.equal(await trendBars.count(), 7);
  await dataCenter.getByRole("button", { name: "最近 30 天", exact: true }).click();
  assert.equal(await trendBars.count(), 30);
  assert.equal(await dataCenter.getByRole("button", { name: "最近 30 天", exact: true }).getAttribute("aria-pressed"), "true");
  await hoverSidebarFrom(dataCenterNav, dataCenterSidebar, "#data-center");
  await assertSidebarGroupTitle("data-center", "数据");
  assert.deepEqual(await dataCenterSidebar.locator("nav .nav-link").evaluateAll(navigationItems), ["#usage"]);
  await assertSidebarAdjoins(dataCenterSidebar);
  const dataCenterWidth = await dragPageSidebar(dataCenterResize, 38);
  assert.equal(await page.evaluate(() => localStorage.getItem("zhizuotai.data-center.sidebar.width.v1")), String(dataCenterWidth));
  await page.screenshot({ path: path.join(output, "data-center-sidebar-desktop.png") });
  await dataCenterTitle.hover();
  await dataCenterSidebar.waitFor({ state: "hidden" });
  assert.equal(await dataCenterNav.getAttribute("aria-expanded"), "false");
  await dataCenterNav.press("Enter");
  await modelUsageNav.waitFor();
  assert.ok(await modelUsageNav.evaluate(link => link === document.activeElement));
  await page.keyboard.press("Escape");
  await dataCenterSidebar.waitFor({ state: "hidden" });
  assert.ok(await dataCenterNav.evaluate(link => link === document.activeElement));
  await hoverHomeFrom("#data-center");
  await dataCenterTitle.hover();
  await homeSidebar.waitFor({ state: "hidden" });
  const dataDownload = page.waitForEvent("download");
  await dataCenter.getByRole("button", { name: "工作空间备份", exact: true }).click();
  assert.equal(JSON.parse(await readFile(await (await dataDownload).path(), "utf8")).sessions.length, 2);
  await page.screenshot({ path: path.join(output, "data-center-desktop.png") });
  // 非首页满屏：主区填满侧栏右侧剩余视口（宽到右缘、高到底缘），无横向溢出；
  // 除用户明确要求只显示大字「敬请期待」的「更多」页外，不出现敬请期待空页。
  // 桌面顶栏隐藏，窄屏顶栏保留菜单按钮占 62px。
  const assertFullbleed = async (target, route) => {
    // 在等待函数内原子地量几何：枢纽页异步刷新会重渲染换 DOM，
    // 分开等待与测量会量到重渲染瞬间的零尺寸（时序偶发，非布局问题）。
    const measure = expected => {
      const element = document.querySelector("#main.main-fullbleed");
      if (element?.dataset.route !== expected) return false;
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 100 || bounds.height <= 100) return false;
      const workspace = element.closest(".workspace").getBoundingClientRect();
      return {
        route: element.dataset.route,
        mobile: matchMedia("(max-width: 760px)").matches,
        left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom,
        width: bounds.width, height: bounds.height,
        workspaceLeft: workspace.left, workspaceRight: workspace.right,
        innerWidth, innerHeight,
        scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
        documentScrollWidth: document.documentElement.scrollWidth,
        comingSoon: element.innerText.includes("敬请期待") || element.innerText.includes("Coming soon"),
      };
    };
    let geometry;
    try {
      geometry = await (await target.waitForFunction(measure, route.split("/")[0], { timeout: 10000 })).jsonValue();
    } catch {
      // 超时说明布局真的没就绪：直接量一次，让断言带上实际几何报错。
      geometry = await target.evaluate(measure, route.split("/")[0]) ||
        { route, mobile: false, left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0,
          workspaceLeft: 0, workspaceRight: 0, innerWidth: 0, innerHeight: 0,
          scrollWidth: 0, clientWidth: 0, documentScrollWidth: 0, comingSoon: false };
    }
    assert.equal(geometry.comingSoon, route.split("/")[0] === "more",
      route + (route.split("/")[0] === "more"
        ? " should be the user-requested coming-soon page"
        : " must not be a coming-soon page"));
    assert.ok(Math.abs(geometry.right - geometry.innerWidth) <= 1,
      `${route} main should reach the right edge: ${JSON.stringify(geometry)}`);
    assert.ok(Math.abs(geometry.bottom - geometry.innerHeight) <= 1,
      `${route} main should reach the bottom edge: ${JSON.stringify(geometry)}`);
    assert.ok(Math.abs(geometry.top - (geometry.mobile ? 62 : 0)) <= 1,
      `${route} main should start at the top${geometry.mobile ? " below the mobile toolbar" : ""}: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.left >= geometry.workspaceLeft - 1 && geometry.width > geometry.innerWidth * .5,
      `${route} main should fill the workspace width: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.scrollWidth <= geometry.clientWidth + 1 &&
      geometry.documentScrollWidth <= geometry.innerWidth + 1,
      `${route} must not overflow horizontally: ${JSON.stringify(geometry)}`);
    return geometry;
  };
  const assertUtilityHub = async (target, route, title) => {
    await target.waitForURL("**/#" + route);
    const sidebar = route === "computer" ? "#automation-sidebar" : "#sidebar";
    await target.locator(`${sidebar} a[href="#${route}"][aria-current="page"]`).waitFor({ state: "attached" });
    const main = target.locator(".main-utility");
    await main.getByRole("heading", { name: title, exact: true }).waitFor();
    assert.ok(await main.locator(".utility-metric").count() >= 4,
      route + " should summarize real workspace status");
    assert.equal(await main.locator(".utility-groups").count(), 0,
      route + " should not render the removed bottom entry panels");
    assert.ok((await main.innerText()).trim().length > title.length + 40,
      route + " should have real content, not a placeholder");
    if (route === "computer") {
      // AI 智能体控制台三区：任务指挥 / 执行舞台（未连接桌面代理诚实空状态）/ 状态与动作日志。
      for (const zone of [".agent-command", ".agent-stage", ".agent-log", ".agent-state"]) {
        assert.equal(await main.locator(zone).count(), 1, "computer console zone " + zone);
      }
      assert.equal(await main.locator("#computer-task-input").count(), 1,
        "computer console should offer a real task input");
      assert.ok(await main.locator(".agent-example").count() >= 3,
        "computer console should offer example tasks");
      assert.equal(await main.locator('[data-action="computer-start"]').count(), 1,
        "computer console should offer a real dispatch button");
      for (const href of ["#workflows", "#agent-collaboration",
        "#run-logs", "#plugins", "#models"]) {
        assert.ok(await main.locator(`a[href="${href}"]`).count() >= 1,
          "computer console should retain entry " + href);
      }
      assert.equal(await main.getByRole("heading", { name: "连接与工具", exact: true }).count(), 0,
        "computer console should not render the removed connections panel");
      // 执行舞台全屏：按钮在标题行右侧，打开后只含舞台内容，Esc 与关闭钮均可退出。
      const stageFullscreenButton = main.locator('[data-action="computer-stage-fullscreen"]');
      assert.equal(await stageFullscreenButton.count(), 1,
        "computer stage should offer a fullscreen button");
      await stageFullscreenButton.click();
      const stageOverlay = target.locator(".agent-stage-fullscreen");
      await stageOverlay.waitFor();
      assert.equal(await stageOverlay.locator(".agent-screen").count(), 1,
        "stage fullscreen should contain the desktop screen frame");
      assert.equal(await stageOverlay.locator(".agent-check").count(), 3,
        "stage fullscreen should keep the three connection checks");
      for (const href of ["#plugins", "#run-logs"]) {
        assert.ok(await stageOverlay.locator(`a[href="${href}"]`).count() >= 1,
          "stage fullscreen should retain entry " + href);
      }
      assert.equal(await stageOverlay.locator(".agent-command, .agent-log").count(), 0,
        "stage fullscreen should contain only the stage panel content");
      const stageGeometry = await stageOverlay.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return { left: bounds.left, top: bounds.top, right: bounds.right,
          bottom: bounds.bottom, width: bounds.width, height: bounds.height,
          innerWidth, innerHeight,
          scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
      });
      assert.ok(Math.abs(stageGeometry.left) <= 1 && Math.abs(stageGeometry.top) <= 1 &&
        Math.abs(stageGeometry.width - stageGeometry.innerWidth) <= 1 &&
        Math.abs(stageGeometry.height - stageGeometry.innerHeight) <= 1 &&
        Math.abs(stageGeometry.right - stageGeometry.innerWidth) <= 1 &&
        Math.abs(stageGeometry.bottom - stageGeometry.innerHeight) <= 1,
        "stage fullscreen should fill the whole viewport edge to edge: " + JSON.stringify(stageGeometry));
      assert.ok(stageGeometry.scrollWidth <= stageGeometry.clientWidth + 1,
        "stage fullscreen must not overflow horizontally: " + JSON.stringify(stageGeometry));
      await target.keyboard.press("Escape");
      await stageOverlay.waitFor({ state: "detached" });
      await stageFullscreenButton.click();
      await stageOverlay.waitFor();
      await stageOverlay.locator('[data-action="computer-stage-fullscreen-close"]').click();
      await stageOverlay.waitFor({ state: "detached" });
      const example = main.locator(".agent-example").first();
      const exampleText = (await example.innerText()).trim();
      await example.click();
      assert.equal(await main.locator("#computer-task-input").inputValue(), exampleText,
        "example task should fill the task input without sending");
    }
    await assertFullbleed(target, route);
  };
  // 「更多」主区域按用户要求全部删除，只剩居中大字「敬请期待」：无卡片/入口/按钮残留。
  const assertMoreComingSoon = async (target, text = "敬请期待") => {
    await target.waitForURL("**/#more");
    await target.locator('#sidebar a[href="#more"][aria-current="page"]')
      .waitFor({ state: "attached" });
    const main = target.locator(".main-utility");
    const heading = main.getByRole("heading", { name: text, exact: true });
    await heading.waitFor();
    // 只查敬请期待容器本身：主区顶部可能有全局同步横幅，不属于本页内容。
    const comingSoon = main.locator(".more-coming-soon");
    assert.equal((await comingSoon.innerText()).trim(), text,
      "more main should contain only the coming-soon text");
    assert.equal(await main.locator(".utility-metric, .utility-link, .utility-panel").count(), 0,
      "more main should not keep hub cards or links");
    assert.equal(await comingSoon.locator("button, a").count(), 0,
      "more coming-soon should not contain buttons or links");
    const geometry = await heading.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const mainBounds = element.closest(".main").getBoundingClientRect();
      return {
        fontSize: parseFloat(getComputedStyle(element).fontSize),
        centerDx: Math.abs(bounds.left + bounds.width / 2 - (mainBounds.left + mainBounds.width / 2)),
        centerDy: Math.abs(bounds.top + bounds.height / 2 - (mainBounds.top + mainBounds.height / 2)),
        mainHeight: mainBounds.height,
      };
    });
    assert.ok(geometry.fontSize >= 40,
      "more coming-soon text should be large: " + JSON.stringify(geometry));
    assert.ok(geometry.centerDx <= 2 && geometry.centerDy <= geometry.mainHeight * .15,
      "more coming-soon text should be centered: " + JSON.stringify(geometry));
    await assertFullbleed(target, "more");
  };
  await hoverSidebarFrom(automationNav, automationSidebar, "#data-center");
  await assertSidebarGroupTitle("automation", "自动化");
  assert.deepEqual(await automationSidebar.locator("nav .nav-link").evaluateAll(navigationItems),
    ["#automation", "#workflows", "#agent-collaboration", "#computer", "#schedules", "#run-logs", "#triggers", "#run-audit"]);
  await computerNav.click();
  await assertUtilityHub(page, "computer", "电脑操作");
  await moreNav.click();
  await assertMoreComingSoon(page);

  // 办公工作台：无 AI 办公入口，旧 #office/assistant 链接回落办公文件页。
  await page.goto(base + "/#office/assistant");
  await page.getByRole("heading", { name: "办公", exact: true }).waitFor();
  await page.locator("[data-office-hub]").waitFor();
  assert.equal(await page.getByRole("link", { name: /AI 办公/ }).count(), 0,
    "office should not offer an AI office entry");
  assert.equal(await page.getByRole("button", { name: /AI 办公/ }).count(), 0,
    "office should not offer an AI office button");
  for (const label of ["最近使用", "全部文件", "已收藏", "回收站"]) {
    assert.ok(await page.locator(".office-nav-link", { hasText: label }).count() >= 1,
      "office nav should include " + label);
  }
  await page.getByRole("button", { name: "网格视图", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "网格视图", exact: true }).getAttribute("aria-pressed"), "true");
  await page.getByRole("button", { name: "列表视图", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "列表视图", exact: true }).getAttribute("aria-pressed"), "true");
  await page.goto(base + "/#more");
  await page.getByRole("heading", { name: "敬请期待", exact: true }).waitFor();

  await automationSidebar.waitFor({ state: "hidden" });
  await hoverSidebarFrom(automationNav, automationSidebar, "#more");
  await automationResize.press("Escape");
  await automationSidebar.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#more");
  assert.equal(await automationNav.getAttribute("aria-expanded"), "false");

  await automationNav.click();
  await page.waitForURL("**/#automation");
  const automationOverview = page.locator("[data-automation-page=overview]");
  await automationOverview.getByRole("heading", { name: "自动化总览", exact: true }).waitFor();
  assert.equal(await page.locator("#workflow-board").count(), 0,
    "Automation should land on the overview, not the workflow canvas");
  await automationOverview.getByRole("button", { name: "新建工作流", exact: true }).first().waitFor();
  for (const href of ["#workflows", "#schedules", "#triggers", "#run-logs", "#run-audit", "#agent-collaboration"]) {
    assert.ok(await automationOverview.locator(`a[href="${href}"]`).count() >= 1,
      "Automation overview should link to " + href);
  }
  await assertFullbleed(page, "automation");
  await page.screenshot({ path: path.join(output, "automation-overview-desktop.png") });
  await automationOverview.locator('.automation-entry[href="#workflows"]').click();
  await page.waitForURL("**/#workflows");
  const workflowBoard = page.locator("#workflow-board");
  // No workflows yet: a real empty state with a creation entry, not a preview graph.
  await workflowBoard.getByText("还没有工作流", { exact: true }).waitFor();
  const nodeCount = await workflowBoard.locator(".flow-node").count();
  assert.equal(nodeCount, 0);
  await hoverSidebarFrom(automationNav, automationSidebar, "#workflows");
  await assertSidebarAdjoins(automationSidebar);
  const automationWidth = await dragPageSidebar(automationResize, 42);
  assert.equal(await page.evaluate(() => localStorage.getItem("zhizuotai.automation.sidebar.width.v1")), String(automationWidth));
  assert.equal(await workflowBoard.locator(".flow-node").count(), nodeCount);
  await page.screenshot({ path: path.join(output, "automation-sidebar-desktop.png") });
  await workflowBoard.locator(".flow-empty-state").hover();
  await automationSidebar.waitFor({ state: "hidden" });
  assert.equal(await automationNav.getAttribute("aria-expanded"), "false");

  await hoverSidebarFrom(automationNav, automationSidebar, "#workflows");
  await automationSidebar.getByRole("link", { name: "定时任务", exact: true }).click();
  const schedules = page.locator("[data-automation-page=schedules]");
  await schedules.getByRole("link", { name: "创建工作流", exact: true }).click();
  await page.waitForURL("**/#workflows");
  await workflowBoard.getByRole("button", { name: "新建工作流", exact: true }).click();
  const definition = page.getByRole("dialog", { name: "新建工作流", exact: true });
  await definition.locator('[name="name"]').fill("浏览器验收工作流");
  await definition.getByLabel("项目目标").fill("验证工作流设置。");
  await definition.getByRole("button", { name: "创建工作流", exact: true }).click();
  await page.waitForURL("**/#workflows/workflow-*");
  const workflowHash = new URL(page.url()).hash;
  // 画布重新设计：进度环、节点状态徽标、悬浮缩放胶囊。
  await workflowBoard.locator(".flow-progress-ring").waitFor();
  assert.ok(await workflowBoard.locator(".flow-node .flow-node-state").count() >= 1,
    "workflow nodes should show status badges");
  assert.equal(await workflowBoard.locator(".flow-zoom").evaluate(el => getComputedStyle(el).borderRadius), "999px",
    "workflow zoom should be a floating capsule");
  assert.equal(await workflowBoard.locator(".flow-breadcrumb").count(), 1,
    "workflow toolbar should show breadcrumb hierarchy");
  assert.ok(await workflowBoard.locator(".flow-stage-note").count() >= 5,
    "workflow palette cards should carry one-line notes");
  assert.match(await workflowBoard.locator("[data-flow-count]").innerText(), /节点 · .* 连线/,
    "workflow toolbar capsule should show real node/edge counts");
  await page.screenshot({ path: path.join(output, "workflow-canvas-redesign.png") });
  await hoverSidebarFrom(automationNav, automationSidebar, workflowHash);
  await automationSidebar.getByRole("link", { name: "定时任务", exact: true }).click();
  await schedules.getByRole("button", { name: "新建定时任务", exact: true }).click();
  const scheduleDialog = page.getByRole("dialog", { name: "新建定时任务", exact: true });
  await scheduleDialog.getByLabel("规则名称").fill("浏览器验收计划");
  await scheduleDialog.getByLabel("工作流", { exact: true }).selectOption({ index: 1 });
  await scheduleDialog.locator('[name="firstAt"]').fill("2035-07-20T12:00");
  await scheduleDialog.getByRole("button", { name: "保存", exact: true }).click();
  const schedule = page.getByRole("row").filter({ hasText: "浏览器验收计划" });
  await schedule.waitFor();
  await page.screenshot({ path: path.join(output, "automation-schedules.png") });
  await schedule.getByRole("button", { name: "暂停", exact: true }).click();
  await schedule.getByText("已暂停", { exact: true }).waitFor();
  await page.goto(base + "/#automation");
  await automationOverview.getByRole("heading", { name: "自动化总览", exact: true }).waitFor();
  const overviewFlow = automationOverview.locator(".automation-flow", { hasText: "浏览器验收工作流" });
  await overviewFlow.waitFor();
  assert.match(await overviewFlow.innerText(), /浏览器验收计划/);
  await overviewFlow.getByRole("link", { name: "编辑工作流", exact: true }).click();
  await page.waitForURL("**/" + workflowHash);
  await workflowBoard.getByRole("link", { name: "自动化总览", exact: true }).click();
  await page.waitForURL("**/#automation");
  await automationOverview.getByRole("heading", { name: "自动化总览", exact: true }).waitFor();
  await page.goto(base + "/#video-generation");
  await page.getByRole("heading", { name: "视频脚本", exact: true }).waitFor();
  await page.getByRole("button", { name: /30 秒产品短片/ }).click();
  await page.getByLabel("视频时长").selectOption("15 秒");
  assert.match(await page.locator("[data-studio-preview]").innerText(), /视频时长：15 秒/);
  await page.screenshot({ path: path.join(output, "video-studio.png") });

  await moreNav.click();
  await assertMoreComingSoon(page);
  await hoverSidebarFrom(automationNav, automationSidebar, "#more");
  assert.equal(Number(await automationResize.getAttribute("aria-valuenow")), automationWidth);
  await page.locator("#page-title").hover();
  await automationSidebar.waitFor({ state: "hidden" });
  await page.goto(base + "/#home");
  // 首页最近对话面板已删除（#174），直接按会话路由进入历史对话。
  const historyHash = "#chat/" + olderSessionId;
  await page.goto(base + "/" + historyHash);
  await page.waitForURL("**/" + historyHash);
  await page.reload({ waitUntil: "networkidle" });
  const chatInput = page.locator("#message-input");
  await chatInput.focus();
  await hoverSidebarFrom(creationNav, creationSidebar, historyHash);
  assert.deepEqual(await creationSidebar.locator("nav .nav-link").evaluateAll(navigationItems),
    creativeSidebarItems);
  await aiChatEntry.hover();
  assert.ok(await chatInput.evaluate(input => input === document.activeElement));
  await assertSidebarAdjoins(creationSidebar);
  await page.screenshot({ path: path.join(output, "creation-sidebar-from-chat.png") });
  await hoverSidebarFrom(dataCenterNav, dataCenterSidebar, historyHash);
  await creationSidebar.waitFor({ state: "hidden" });
  assert.equal(Number(await dataCenterResize.getAttribute("aria-valuenow")), dataCenterWidth);
  await modelUsageNav.click();
  await page.getByRole("heading", { name: "模型用量", exact: true }).waitFor();
  await hoverHomeFrom("#usage");
  await page.waitForFunction(() => {
    const panel = document.querySelector("#home-sidebar").getBoundingClientRect();
    const primary = document.querySelector("#sidebar").getBoundingClientRect();
    const workspace = document.querySelector(".workspace").getBoundingClientRect();
    return Math.abs(panel.left - primary.right) < 1 && Math.abs(panel.right - workspace.left) < 1;
  });
  await page.screenshot({ path: path.join(output, "home-sidebar-from-usage.png") });
  await moreNav.click();
  await assertMoreComingSoon(page);
  await homeSidebar.waitFor({ state: "hidden" });
  await sidebarToggle.click();
  await waitDesktopSidebar(false);
  await hoverHomeFrom("#more");
  await page.locator("#page-title").hover();
  await homeSidebar.waitFor({ state: "hidden" });
  await sidebarToggle.click();
  await waitDesktopSidebar(true);
  await homeNav.click();
  await homeSidebar.waitFor();
  const creationResize = page.locator("[data-creation-sidebar-resize]");
  await creationNav.click();
  await page.waitForURL("**/#creation");
  const creationHeading = page.getByRole("heading", { name: "AI 创作", exact: true });
  await creationHeading.waitFor();
  await homeSidebar.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.querySelector(".creation-hero img")?.naturalWidth === 1200);
  await creationSidebar.waitFor();
  await assertCreationGroupTitle();
  assert.equal(await creationNav.getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator('#sidebar a:is([href="#chat"], [href="#projects"])').count(), 0);
  assert.deepEqual(await creationSidebar.locator("nav .nav-link").evaluateAll(navigationItems),
    creativeSidebarItems);
  assert.equal(await aiChatEntry.innerText(), "AI 对话");
  await aiChatEntry.hover();
  assert.equal(await creationNav.getAttribute("aria-expanded"), "true");
  await creationHeading.hover();
  await creationSidebar.waitFor({ state: "hidden" });
  assert.equal(await creationNav.getAttribute("aria-expanded"), "false");
  const brief = page.getByLabel("创作需求", { exact: true });
  await brief.fill("检验侧栏展开时保留创作需求");
  await creationNav.hover();
  await creationSidebar.waitFor();
  await creationResize.hover();
  const studioBox = await creationResize.boundingBox();
  const studioStart = Number(await creationResize.getAttribute("aria-valuenow"));
  const studioX = studioBox.x + studioBox.width / 2, studioY = studioBox.y + 300;
  await page.mouse.move(studioX, studioY);
  await page.mouse.down();
  await page.mouse.move(studioX + 48, studioY, { steps: 8 });
  assert.equal(Number(await creationResize.getAttribute("aria-valuenow")), studioStart + 48);
  await page.mouse.up();
  await page.waitForFunction(() => {
    const rail = document.querySelector("#creation-sidebar").getBoundingClientRect();
    const sidebar = document.querySelector("#sidebar").getBoundingClientRect();
    const main = document.querySelector(".workspace").getBoundingClientRect();
    return Math.abs(rail.left - sidebar.right) < 1 && Math.abs(rail.right - main.left) < 1;
  });
  assert.equal(await brief.inputValue(), "检验侧栏展开时保留创作需求");
  assert.equal(await page.evaluate(() => localStorage.getItem("zhizuotai.home.sidebar.width.v1")), "222");
  await page.screenshot({ path: path.join(output, "creation-sidebar-desktop.png") });
  await creationNav.click();
  await creationHeading.hover();
  assert.equal(await creationSidebar.isVisible(), true);
  await hoverHomeFrom("#creation");
  await creationSidebar.waitFor({ state: "hidden" });
  await homeNewChat.hover();
  assert.equal(new URL(page.url()).hash, "#creation");
  await creationHeading.hover();
  await homeSidebar.waitFor({ state: "hidden" });
  await creationSidebar.waitFor();
  assert.equal(await brief.inputValue(), "检验侧栏展开时保留创作需求");
  await creationNav.click();
  await creationSidebar.waitFor({ state: "hidden" });
  await creationHeading.hover();
  await page.reload({ waitUntil: "networkidle" });
  await creationHeading.waitFor();
  await creationSidebar.waitFor({ state: "hidden" });
  assert.equal(await creationNav.getAttribute("aria-expanded"), "false");
  await creationNav.press("Enter");
  await creationSidebar.waitFor();
  assert.ok(await creationNewChat.evaluate(el => el === document.activeElement));
  assert.equal(Number(await creationResize.getAttribute("aria-valuenow")), studioStart + 48);
  await creationResize.press("ArrowLeft");
  assert.equal(Number(await creationResize.getAttribute("aria-valuenow")), studioStart + 38);
  await creationResize.press("Escape");
  await creationSidebar.waitFor({ state: "hidden" });
  assert.ok(await creationNav.evaluate(link => link === document.activeElement));
  const continueInChat = page.getByRole("button", { name: "带入新对话", exact: true });
  assert.equal(await continueInChat.isDisabled(), true);
  await brief.fill("介绍本周发布的应用功能");
  await page.getByRole("button", { name: "电影感海报", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "图像生成", exact: true }).getAttribute("aria-pressed"), "true");
  assert.match(await brief.inputValue(), /雨夜天桥/);
  await page.getByRole("button", { name: "文案", exact: true }).click();
  assert.equal(await brief.inputValue(), "介绍本周发布的应用功能");
  await page.getByRole("button", { name: "30 秒短片", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "视频脚本", exact: true }).getAttribute("aria-pressed"), "true");
  await page.screenshot({ path: path.join(output, "creation-desktop.png") });
  await continueInChat.click();
  await page.waitForURL("**/#new-chat");
  const handoffDraft = page.locator("#message-input");
  assert.match(await handoffDraft.inputValue(), /视频脚本[\s\S]*30 秒的手冲咖啡/);
  await handoffDraft.focus();
  await hoverHomeFrom("#new-chat");
  assert.match(await handoffDraft.inputValue(), /视频脚本[\s\S]*30 秒的手冲咖啡/);
  assert.ok(await handoffDraft.evaluate(input => input === document.activeElement));
  await handoffDraft.hover();
  await homeSidebar.waitFor({ state: "hidden" });
  const newChatList = page.locator("#new-chat-list");
  await newChatList.waitFor({ state: "hidden" });
  await hoverSidebarFrom(creationNav, creationSidebar, "#new-chat");
  await creationNewChat.hover();
  await newChatList.waitFor();
  assert.equal(await creationNewChat.getAttribute("aria-expanded"), "true");
  assert.equal(new URL(page.url()).hash, "#new-chat");
  assert.ok(await handoffDraft.evaluate(input => input === document.activeElement));
  await newChatList.getByRole("button", { name: "新对话", exact: true }).hover();
  assert.ok(await creationSidebar.isVisible());
  await handoffDraft.hover();
  await newChatList.waitFor({ state: "hidden" });
  await creationSidebar.waitFor({ state: "hidden" });
  await handoffDraft.fill("");
  await page.goto(base + "/#home");
  await home.getByRole("heading", { name: "首页", exact: true }).waitFor();
  await home.getByRole("button", { name: "新对话", exact: true }).click();
  await page.waitForURL("**/#new-chat");
  await homeNav.click();
  await homeNewChat.click();
  await page.waitForURL("**/#new-chat");
  await openCreationLink(creationTasks);
  await page.getByRole("heading", { name: "任务", exact: true }).waitFor();
  await page.waitForURL("**/#todo");
  await page.screenshot({ path: path.join(output, "sidebar-navigation-desktop.png") });
  await page.goto(base + "/#chat/" + olderSessionId);
  await page.locator("#messages .message").nth(3).waitFor();
  await pinnedConversation.waitFor();
  await page.locator("#message-input").fill("保留历史会话未发送草稿");
  await openCreationLink(creationNewChat);
  await page.waitForFunction(() => location.hash === "#new-chat" && document.querySelector("#message-input")?.form.dataset.draft === "new" && document.activeElement?.id === "message-input");
  assert.equal(await page.locator("#message-input").inputValue(), "");
  const noChatRails = async () => {
    assert.equal(await page.locator("#chat-session-panel, #chat-members-panel, [data-action='chat-mode'], [data-action='chat-team'], [data-action='chat-open-panel']").count(), 0);
    await creationSidebar.waitFor({ state: "hidden" });
    assert.equal(await page.locator(".new-chat-start").getByRole("button", {
      name: /^(写文案|总结文档|翻译润色|分析数据|头脑风暴)$/,
    }).count(), 0);
  };
  await noChatRails();
  await page.getByRole("heading", { name: "今天想聊点什么？", exact: true }).waitFor();
  // 新对话页标题上方与聊天空状态一模一样：双轨道环动态 + 时段问候胶囊。
  const newChatHeading = page.locator(".new-chat-heading");
  await newChatHeading.locator(".chat-welcome-greeting").waitFor();
  assert.equal(await newChatHeading.locator(".chat-hero-center").count(), 1,
    "New conversation hero keeps the center mark");
  assert.equal(await newChatHeading.locator(".chat-hero-orbit").count(), 2,
    "New conversation hero keeps both orbit rings");
  assert.match(await newChatHeading.locator(".chat-welcome-greeting").innerText(),
    /^(夜深了|早上好|上午好|中午好|下午好|晚上好)$/,
    "New conversation greeting capsule follows the time of day");
  assert.ok(await newChatHeading.locator(".chat-hero-orbit").first().evaluate(element =>
    getComputedStyle(element).animationName.includes("chat-hero-spin")),
    "New conversation orbit rings keep the spin animation");
  assert.equal(await page.locator('.new-chat-start [data-action="plugin-picker"]').count(), 0,
    "Home composer must not show the plugin button");
  assert.equal(await page.locator('.new-chat-start [data-action="chat-upload"]').count(), 1,
    "Home composer upload button stays");
  assert.equal(await page.locator('.new-chat-start #message-form button[type="submit"]').count(), 1,
    "Home composer send button stays");
  assert.equal(await page.locator('#sidebar nav a[href="#plugins"]').count(), 1,
    "Sidebar plugin extensions entry stays");
  assert.ok(await page.locator(".new-chat-start").evaluate(element => {
    const page = element.getBoundingClientRect(), composer = element.querySelector("#message-form").getBoundingClientRect();
    const heading = element.querySelector("h1").getBoundingClientRect();
    return Math.abs(composer.left + composer.width / 2 - (page.left + page.width / 2)) < 2 &&
      heading.bottom < composer.top && composer.width <= 780 && composer.bottom < page.bottom - 48;
  }), "New conversation must keep the composer centered below the greeting");
  await page.screenshot({ path: path.join(output, "new-conversation-light.png") });
  await page.locator("#message-input").fill("新对话的临时输入");
  await openCreationLink(aiChatEntry);
  await page.locator(".chat-layout").waitFor();
  assert.equal(await page.getByRole("button", { name: "总结文档", exact: true }).count(), 0);
  assert.equal(await page.locator("#message-input").inputValue(), "");
  await page.locator("#message-input").fill("AI 对话的临时输入");
  await page.goto(base + "/#new-chat");
  await page.locator(".new-chat-start").waitFor();
  assert.equal(await page.locator("#message-input").inputValue(), "新对话的临时输入");
  await openCreationLink(creationNewChat);
  await page.waitForFunction(() => document.activeElement?.id === "message-input");
  assert.equal(await page.locator("#message-input").inputValue(), "");
  await openCreationLink(aiChatEntry);
  await page.locator(".chat-layout").waitFor();
  assert.equal(await page.locator(".chat-mode-switch").count(), 0);
  assert.equal(await page.locator("#message-input").inputValue(), "AI 对话的临时输入");
  await page.locator("#message-input").fill("");
  await pinnedConversation.click();
  await page.waitForFunction(id => document.querySelector("#message-input")?.form.dataset.draft === id, olderSessionId);
  assert.equal(await page.locator("#message-input").inputValue(), "保留历史会话未发送草稿");
  await page.locator("#message-input").fill("");
  await openHistory();
  await page.getByRole("heading", { name: "历史对话", exact: true }).waitFor();
  const historyLinks = page.locator("#history-results .conversation-link");
  const historyScope = page.getByRole("group", { name: "历史对话范围" });
  await historyScope.getByRole("button", { name: "置顶", exact: true }).click();
  assert.deepEqual(await historyLinks.evaluateAll(links => links.map(link => link.getAttribute("href"))), ["#chat/" + olderSessionId]);
  await historyScope.getByRole("button", { name: "全部", exact: true }).click();
  const newerConversation = page.locator('[data-history-session="' + newerSessionId + '"]');
  await newerConversation.locator("summary").click();
  await newerConversation.getByRole("button", { name: "重命名对话", exact: true }).click();
  await page.locator('#session-name-form [name="title"]').fill("本周执行计划");
  const renameSaved = page.waitForResponse(response =>
    response.url().endsWith("/api/workspace") && response.request().method() === "PUT" &&
    response.request().postDataJSON().state.sessions.some(item => item.id === newerSessionId && item.title === "本周执行计划"));
  await page.getByRole("button", { name: "保存名称", exact: true }).click();
  assert.ok((await renameSaved).ok());
  await newerConversation.getByRole("link", { name: "继续对话：本周执行计划" }).waitFor();
  assert.equal(await historyLinks.count(), 2, "Three requests from two sessions must produce two history entries");
  assert.deepEqual(await historyLinks.evaluateAll(links => links.map(link => link.getAttribute("href"))), ["#chat/" + newerSessionId, "#chat/" + olderSessionId]);
  await page.locator("#history-search").fill("椰风计划");
  assert.equal(await historyLinks.count(), 1);
  assert.equal(await historyLinks.first().getAttribute("href"), "#chat/" + olderSessionId);
  await page.locator("#history-search").fill("不存在的历史检索词");
  await page.getByText("没有找到相关对话", { exact: true }).waitFor();
  assert.equal(await historyLinks.count(), 0);
  await page.locator("#history-search").fill("");
  assert.equal(await historyLinks.count(), 2);
  await page.screenshot({ path: path.join(output, "navigation-history-desktop.png") });
  await page.locator('#history-results a[href="#chat/' + olderSessionId + '"]').click();
  await page.locator("#messages").getByText("椰风计划只存在于消息正文，请补充执行步骤。", { exact: true }).waitFor();
  assert.equal(await page.locator("#messages .message").count(), 4);
  await openHistory();
  const readyDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出对话", exact: true }).click();
  const historyDownload = await readyDownload;
  assert.equal(historyDownload.suggestedFilename(), "宙桥 QIAOZORA-历史对话.json");
  const exportedHistory = JSON.parse(await readFile(await historyDownload.path(), "utf8"));
  assert.deepEqual(exportedHistory.map(session => session.id), [newerSessionId, olderSessionId]);
  assert.equal(exportedHistory.find(session => session.id === olderSessionId).messages.length, 4);
  const persistedHistory = await (await context.request.get(base + "/api/workspace")).json();
  assert.equal(persistedHistory.state.sessions.length, 2);
  assert.equal(persistedHistory.state.tasks.length, 3, "Navigation changes must retain the original request records");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "历史对话", exact: true }).waitFor();
  assert.equal(await historyLinks.count(), 2);

  await newerConversation.getByRole("link", { name: "继续对话：本周执行计划" }).click();
  const chatRow = page.locator('[data-chat-session="' + newerSessionId + '"]');
  await chatRow.locator("summary").click();
  await chatRow.getByRole("button", { name: "删除会话", exact: true }).click();
  const recycle = page.waitForResponse(response => response.url().endsWith("/api/recycle-bin") && response.request().method() === "POST");
  await page.locator('#dialog [data-action="confirm"]').click();
  const recycledResponse = await recycle;
  assert.ok(recycledResponse.ok(), "Moving the conversation to the recycle bin returned HTTP " + recycledResponse.status());
  await chatRow.waitFor({ state: "detached" });
  await page.locator('#sidebar a.sidebar-settings').click();
  const dataSettings = page.locator(".data-settings");
  await dataSettings.getByRole("heading", { name: "数据管理", exact: true }).waitFor();
  assert.deepEqual(await dataSettings.locator(".settings-actions > :is(a, button)").allTextContents(),
    ["历史对话", "资料空间", "工作空间备份", "恢复工作空间备份"]);
  await page.screenshot({ path: path.join(output, "settings-data-management-desktop.png") });
  await dataSettings.getByRole("link", { name: "资料空间", exact: true }).click();
  await page.getByRole("heading", { name: "资料空间", exact: true }).waitFor();
  await page.locator('#sidebar a.sidebar-settings').click();
  await dataSettings.getByRole("link", { name: "回收站", exact: true }).click();
  await page.getByRole("heading", { name: "回收站", exact: true }).waitFor();
  const recycled = page.locator(".recycle-row").filter({ hasText: "本周执行计划" });
  await recycled.waitFor();
  const dates = await recycled.locator("time").evaluateAll(nodes => nodes.map(node => Date.parse(node.dateTime)));
  assert.equal(dates[1] - dates[0], 90 * 86400_000);
  await page.screenshot({ path: path.join(output, "recycle-bin-desktop.png") });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.waitForFunction(() => document.querySelector(".workspace").getBoundingClientRect().left < 1);
  await page.screenshot({ path: path.join(output, "recycle-bin-mobile.png") });
  const recycleWidth = await page.locator(".main").evaluate(element => ({
    content: element.scrollWidth, available: element.clientWidth,
    overflow: [...element.querySelectorAll(".recycle-list, .recycle-row, .recycle-item-dates, .recycle-row .btn")]
      .filter(node => node.scrollWidth > node.clientWidth).map(node => node.className),
  }));
  assert.ok(recycleWidth.content <= recycleWidth.available, "Recycle bin must fit mobile width: " + JSON.stringify(recycleWidth));
  await page.setViewportSize({ width: 1440, height: 960 });
  await recycled.getByRole("button", { name: "恢复", exact: true }).click();
  await page.getByText("回收站为空", { exact: true }).waitFor();
  await page.getByRole("link", { name: "返回设置", exact: true }).click();
  await dataSettings.getByRole("link", { name: "历史对话", exact: true }).click();
  await newerConversation.getByRole("link", { name: "继续对话：本周执行计划" }).waitFor();
  assert.equal(await historyLinks.count(), 2);

  const waitWorkspace = async predicate => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const data = await (await context.request.get(base + "/api/workspace")).json();
      if (predicate(data.state)) return data.state;
      await page.waitForTimeout(100);
    }
    throw new Error("Feature changes were not persisted");
  };
  const createTask = async (title, notes = "") => {
    await page.locator('.page-intro [data-action="new-todo"]').click();
    await page.locator('#todo-form input[name="title"]').fill(title);
    await page.locator('#todo-form textarea[name="notes"]').fill(notes);
    await page.getByRole("button", { name: "保存任务", exact: true }).click();
    await page.locator("#todo-form").waitFor({ state: "hidden" });
  };
  await page.goto(base + "/#todo");
  await page.getByRole("heading", { name: "任务", exact: true }).waitFor();
  await assertNavigation();
  assert.equal(await page.locator(".todo-item").count(), 0);
  assert.deepEqual(await page.locator("#todo-tabs strong").allTextContents(), ["0", "0", "0"]);
  await page.locator('.page-intro [data-action="new-todo"]').click();
  await page.locator('#todo-form input[name="title"]').fill("   ");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page.locator("#form-error").filter({ hasText: "请输入" }).waitFor();
  await page.locator('#todo-form input[name="title"]').fill("规划新版本");
  await page.locator('#todo-form textarea[name="notes"]').fill("海风待办 <b>原样备注</b>");
  await page.locator('#todo-form input[name="dueDate"]').fill("2024-02-29");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page.locator("#todo-form").waitFor({ state: "hidden" });
  await createTask("整理工具入口");
  assert.equal(await page.locator(".todo-item").count(), 2);
  assert.equal(await page.locator(".todo-copy b").count(), 0, "Task notes must be rendered as text");
  await page.getByRole("button", { name: "编辑任务：规划新版本", exact: true }).click();
  assert.equal(await page.locator('#todo-form input[name="dueDate"]').inputValue(), "2024-02-29");
  await page.locator('#todo-form input[name="title"]').fill("规划新版本 · 已更新");
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page.locator("#todo-form").waitFor({ state: "hidden" });
  await page.getByRole("checkbox", { name: "标记完成：整理工具入口", exact: true }).click();
  assert.equal(await page.locator(".todo-item.is-done").count(), 1);
  assert.deepEqual(await page.locator("#todo-tabs strong").allTextContents(), ["2", "1", "1"]);
  await page.locator('#todo-tabs [data-id="已完成"]').click();
  assert.equal(await page.locator('#todo-tabs [data-id="已完成"]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".todo-item").count(), 1);
  assert.match(await page.locator(".todo-item").innerText(), /整理工具入口/);
  await page.getByRole("checkbox", { name: "恢复待办：整理工具入口", exact: true }).click();
  assert.equal(await page.locator(".todo-item").count(), 0);
  assert.ok(await page.locator('#todo-tabs [data-id="已完成"]').evaluate(element => element === document.activeElement));
  await page.locator('#todo-tabs [data-id="待完成"]').click();
  assert.equal(await page.locator(".todo-item").count(), 2);
  await page.getByRole("checkbox", { name: "标记完成：整理工具入口", exact: true }).click();
  assert.equal(await page.locator(".todo-item").count(), 1);
  await page.locator('#todo-tabs [data-id="全部"]').click();
  await page.locator("#todo-search").fill("海风待办");
  assert.equal(await page.locator(".todo-item").count(), 1);
  await page.locator("#todo-search").fill("不存在的任务");
  await page.getByText("没有符合条件的任务", { exact: true }).waitFor();
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  assert.equal(await page.locator("#todo-search").inputValue(), "");
  assert.ok(await page.locator("#todo-search").evaluate(element => element === document.activeElement));
  assert.equal(await page.locator(".todo-item").count(), 2);
  await page.getByRole("button", { name: "删除任务：规划新版本 · 已更新", exact: true }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert.equal(await page.locator(".todo-item").count(), 2);
  await createTask("临时任务");
  await page.getByRole("button", { name: "删除任务：临时任务", exact: true }).click();
  await page.locator('#dialog [data-action="confirm"]').click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".todo-item").count(), 2);
  const dateFilter = page.locator("#todo-date-filter");
  await dateFilter.selectOption("overdue");
  assert.equal(await page.locator(".todo-item").count(), 1);
  assert.match(await page.locator(".todo-deadline").innerText(), /已逾期/);
  await dateFilter.selectOption("none");
  assert.match(await page.locator(".todo-item").innerText(), /整理工具入口/);
  await dateFilter.selectOption("today");
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  assert.equal(await dateFilter.inputValue(), "all");
  assert.ok(await dateFilter.evaluate(element => element === document.activeElement));

  const [today, tomorrow] = await page.evaluate(() => {
    const calendar = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Shanghai" });
    const time = Date.now();
    return [calendar.format(time), calendar.format(time + 86400000)];
  });
  await page.goto(base + "/#chat/" + olderSessionId);
  const sourceMessage = page.locator("#messages .message.user").filter({ hasText: "椰风计划" });
  await sourceMessage.waitFor();
  await page.locator("#message-input").fill("转换成任务时保留这段草稿");
  await sourceMessage.getByRole("button", { name: "添加到任务", exact: true }).click();
  assert.equal(await page.locator("#todo-form .todo-form-source").innerText(), "来自「整理产品方案」");
  assert.match(await page.locator('#todo-form input[name="title"]').inputValue(), /椰风计划/);
  assert.match(await page.locator('#todo-form textarea[name="notes"]').inputValue(), /请补充执行步骤/);
  await page.locator('#todo-form input[name="title"]').fill("从对话跟进方案");
  await page.locator('#todo-form input[name="dueDate"]').fill(today);
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page.locator("#todo-form").waitFor({ state: "hidden" });
  assert.ok(page.url().endsWith("#chat/" + olderSessionId));
  assert.equal(await page.locator("#message-input").inputValue(), "转换成任务时保留这段草稿");
  await page.locator("#message-input").fill("");
  await waitWorkspace(state => state.todos?.some(todo => todo.title === "从对话跟进方案" &&
    todo.sourceSessionId === olderSessionId && todo.dueDate === today));

  await page.goto(base + "/#home");
  const noticeButton = homeToolbar.locator("[data-home-notifications] summary");
  await noticeButton.click();
  await homeToolbar.locator("[data-home-notice-list]").getByText("从对话跟进方案", { exact: true }).waitFor();
  await homeToolbar.getByRole("button", { name: "全部已读", exact: true }).click();
  assert.equal(await homeToolbar.locator("[data-home-unread]").isVisible(), false);
  await page.screenshot({ path: path.join(output, "home-notifications.png") });
  await page.goto(base + "/#settings/notifications");
  const settingsInbox = page.locator(".settings-inbox");
  await settingsInbox.getByText("从对话跟进方案", { exact: true }).waitFor();
  assert.ok(await settingsInbox.getByRole("button", { name: "全部已读", exact: true }).isDisabled());
  const dueReminders = page.getByRole("checkbox", { name: "任务到期提醒", exact: true });
  // 设置页周期重渲染可能替换复选框节点，单次 uncheck 偶发未生效；重试到目标状态，断言不变。
  const setDueReminders = async checked => {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (await dueReminders.isChecked() === checked) return;
      await dueReminders.click();
      await page.waitForTimeout(200);
    }
    assert.equal(await dueReminders.isChecked(), checked);
  };
  await setDueReminders(false);
  assert.equal(await settingsInbox.getByText("从对话跟进方案", { exact: true }).count(), 0);
  await page.reload();
  await dueReminders.waitFor();
  assert.equal(await dueReminders.isChecked(), false);
  await page.goto(base + "/#home");
  await noticeButton.click();
  assert.equal(await homeToolbar.locator("[data-home-notice-list]").getByText("从对话跟进方案", { exact: true }).count(), 0);
  await page.goto(base + "/#settings/notifications");
  await setDueReminders(true);
  await settingsInbox.getByText("从对话跟进方案", { exact: true }).waitFor();
  await page.goto(base + "/#todo");
  const linkedTask = page.locator(".todo-item").filter({ has: page.getByRole("heading", { name: "从对话跟进方案", exact: true }) });
  await linkedTask.waitFor();
  assert.deepEqual(await page.locator(".todo-item h2").allTextContents(), ["规划新版本 · 已更新", "从对话跟进方案", "整理工具入口"]);
  assert.equal(await linkedTask.locator(".todo-deadline").innerText(), "今天到期");
  await page.screenshot({ path: path.join(output, "tasks-deadlines-desktop.png") });
  await dateFilter.selectOption("today");
  assert.equal(await page.locator(".todo-item").count(), 1);
  await linkedTask.getByRole("link", { name: "原对话", exact: true }).click();
  await sourceMessage.waitFor();
  assert.ok(page.url().endsWith("#chat/" + olderSessionId));
  await page.goto(base + "/#todo");
  await linkedTask.getByRole("button", { name: "编辑任务：从对话跟进方案", exact: true }).click();
  await page.locator('#todo-form input[name="dueDate"]').fill(tomorrow);
  await page.getByRole("button", { name: "保存任务", exact: true }).click();
  await page.locator("#todo-form").waitFor({ state: "hidden" });
  assert.equal(await dateFilter.inputValue(), "today");
  await dateFilter.selectOption("week");
  assert.equal(await page.locator(".todo-item").count(), 1);
  assert.equal(await linkedTask.locator(".todo-deadline").getAttribute("datetime"), tomorrow);
  await dateFilter.selectOption("all");
  await linkedTask.getByRole("button", { name: "删除任务：从对话跟进方案", exact: true }).click();
  await page.locator('#dialog [data-action="confirm"]').click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  const taskState = await waitWorkspace(state => state.todos?.length === 2 && state.todos.some(todo => todo.title === "整理工具入口" && todo.done));
  assert.equal(taskState.sessions.length, 2);
  assert.equal(taskState.tasks.length, 3);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "任务", exact: true }).waitFor();
  assert.equal(await page.locator(".todo-item").count(), 2);
  assert.equal(await page.locator(".todo-item.is-done").count(), 1);
  assert.equal(await page.getByRole("progressbar", { name: "完成进度" }).getAttribute("value"), "1");
  await page.screenshot({ path: path.join(output, "features-tasks-desktop.png") });

  await page.goto(base + "/#knowledge");
  await page.getByRole("heading", { name: "资料空间", exact: true }).waitFor();
  await page.locator("#file-input").setInputFiles({ name: "协作资料.txt", mimeType: "text/plain", buffer: Buffer.from("可用于对话的资料正文") });
  const documentCard = page.locator(".document-card").filter({ hasText: "协作资料.txt" });
  await documentCard.getByRole("heading", { name: "协作资料.txt", exact: true }).waitFor();
  await hoverHomeFrom("#knowledge");
  await homeSidebarSearch.click();
  await sidebarSearchDialog.waitFor();
  await sidebarSearchScopes.getByRole("button", { name: "资料空间", exact: true }).click();
  await quickInput.fill("协作资料");
  await quickResults.getByRole("group", { name: "资料空间", exact: true })
    .getByRole("option", { name: /^协作资料\.txt/ }).waitFor();
  await page.mouse.click(2, 2);
  await sidebarSearchDialog.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#knowledge");
  await documentCard.locator("summary").focus();
  await page.keyboard.press("Enter");
  assert.equal(await documentCard.getByRole("button", { name: "编辑资料", exact: true }).isVisible(), true);
  await page.keyboard.press("Escape");
  assert.equal(await documentCard.locator("details").evaluate(element => element.open), false);
  assert.equal(await documentCard.locator("summary").evaluate(node => node === document.activeElement), true);
  await page.screenshot({ path: path.join(output, "workbench-knowledge-desktop.png") });
  await documentCard.getByRole("button", { name: "查看", exact: true }).click();
  assert.match(await page.locator(".preview-text").innerText(), /可用于对话/);
  const exportedDocument = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载文本", exact: true }).click();
  assert.equal(await readFile(await (await exportedDocument).path(), "utf8"), "可用于对话的资料正文");
  await page.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await documentCard.locator("summary").click();
  await documentCard.getByRole("button", { name: "编辑资料", exact: true }).click();
  await page.locator('#tag-form [name="name"]').fill("联调手册.txt");
  await page.locator('#tag-form [name="tag"]').fill("联调");
  await page.getByRole("button", { name: "保存资料", exact: true }).click();
  const renamed = page.locator(".document-card").filter({ has: page.getByRole("heading", { name: "联调手册.txt", exact: true }) });
  await renamed.waitFor();
  await page.locator("#document-search").fill("找不到的资料名称");
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  assert.ok(await page.locator("#document-search").evaluate(element => element === document.activeElement));
  await page.goto(base + "/#new-chat");
  await page.locator("#message-input").fill("这段新对话草稿要保留");
  await page.goto(base + "/#knowledge");
  await renamed.getByRole("button", { name: "查看", exact: true }).click();
  await page.getByRole("button", { name: "带入对话", exact: true }).click();
  await page.locator("#message-input").waitFor();
  assert.match(await page.locator("#message-input").inputValue(), /^这段新对话草稿要保留[\s\S]*资料：联调手册\.txt/);
  await page.locator("#message-input").fill("");

  await page.goto(base + "/#prompts");
  await page.getByRole("button", { name: "编辑：原有工作空间记录", exact: true }).click();
  await page.locator('#prompt-form [name="description"]').fill("复制当前编辑内容");
  await page.getByRole("button", { name: "复制为新提示词", exact: true }).click();
  assert.equal(await page.locator("#prompt-form").getAttribute("data-id"), "");
  assert.equal(await page.locator('#prompt-form [name="description"]').inputValue(), "复制当前编辑内容");
  await page.getByRole("button", { name: "保存提示词", exact: true }).click();
  await page.getByRole("heading", { name: "原有工作空间记录 副本", exact: true }).waitFor();
  await page.locator("#prompt-search").fill("找不到的提示词");
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await page.getByRole("button", { name: "编辑：原有工作空间记录 副本", exact: true }).click();
  await page.locator('#prompt-form [data-action="delete-prompt"]').click();
  await page.getByRole("button", { name: "删除提示词", exact: true }).click();
  await page.getByRole("heading", { name: "原有工作空间记录 副本", exact: true }).waitFor({ state: "hidden" });

  assert.equal(await page.getByRole("navigation", { name: "提示词库视图" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "新建项目", exact: true }).count(), 0);
  await page.goto(base + "/#prompts/projects");
  await page.getByRole("heading", { name: "项目", exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, "#projects");
  const saveProjectChange = async (label) => {
    const saved = page.waitForResponse(response => response.url().endsWith("/api/workspace") && response.request().method() === "PUT");
    await page.getByRole("button", { name: label, exact: true }).click();
    assert.ok((await saved).ok());
  };
  const createProject = async (name, description) => {
    await openCreationLink(projectsLink);
    await page.getByRole("button", { name: "新建项目", exact: true }).click();
    await page.getByLabel("项目名称").fill(name);
    await page.locator('#project-form [name="description"]').fill(description);
    await saveProjectChange("保存项目");
    await page.locator("#prompt-project-title").filter({ hasText: name }).waitFor();
    return new URL(page.url()).hash;
  };
  const releaseProject = await createProject("产品发布", "整理发布公告与产品介绍");
  assert.match(releaseProject, /^#projects\/project-/);
  assert.equal(await page.locator("#sidebar a[href='#prompts']").count(), 0);
  await page.getByRole("button", { name: "管理提示词", exact: true }).click();
  const picker = page.locator("#project-prompts-form");
  const originalPrompt = picker.getByRole("checkbox", { name: /原有工作空间记录/ });
  await originalPrompt.check();
  await picker.locator("#project-picker-search").fill("产品文案");
  await originalPrompt.waitFor({ state: "hidden" });
  await picker.getByRole("checkbox", { name: /让产品文案更有吸引力/ }).check();
  await saveProjectChange("保存选择");
  assert.equal(await page.locator("#prompt-results .prompt-card").count(), 2);
  await page.getByRole("button", { name: "新建提示词", exact: true }).click();
  await page.locator('#prompt-form [name="title"]').fill("发布公告检查");
  const announcement = "请检查这份公告是否覆盖上线时间和用户影响。";
  await page.locator('#prompt-form [name="content"]').fill(announcement);
  await saveProjectChange("保存提示词");
  await page.locator("#project-prompt-search").fill("用户影响");
  assert.equal(await page.locator("#prompt-results .prompt-card").count(), 1);
  await page.getByRole("button", { name: "使用提示词", exact: true }).click();
  await page.waitForFunction(() => location.hash === "#new-chat" && document.querySelector("#message-input"));
  assert.match(await page.locator("#message-input").inputValue(), /覆盖上线时间和用户影响/);
  await page.locator("#message-input").fill("");
  await page.goto(base + releaseProject);
  const supportProject = await createProject("客户支持", "保存客服回复与常见问题");
  await page.getByRole("button", { name: "管理提示词", exact: true }).click();
  await originalPrompt.check();
  await saveProjectChange("保存选择");
  await page.getByRole("link", { name: "所有项目", exact: true }).click();
  await page.locator("#project-search").fill("发布公告");
  assert.equal(await page.locator(".prompt-project-card").count(), 1);
  await page.locator("#project-search").fill("");
  assert.equal(await page.locator(".prompt-project-card").count(), 2);
  await page.screenshot({ path: path.join(output, "prompt-projects-desktop.png"), style: "#toast { visibility: hidden }" });
  await page.locator(`.prompt-project-card[href="${supportProject}"]`).click();
  await page.locator('summary[aria-label="项目操作：客户支持"]').click();
  await page.getByRole("button", { name: "删除项目", exact: true }).click();
  await saveProjectChange("删除项目");
  await page.locator(`.prompt-project-card[href="${releaseProject}"]`).click();
  await page.locator('summary[aria-label="项目操作：产品发布"]').click();
  await page.getByRole("button", { name: "编辑项目", exact: true }).click();
  await page.getByLabel("项目名称").fill("产品发布素材");
  await saveProjectChange("保存项目");
  await page.reload();
  await page.locator("#prompt-project-title").filter({ hasText: "产品发布素材" }).waitFor();
  await page.goto(base + releaseProject.replace("#projects/", "/#prompts/"));
  await page.waitForURL(base + "/" + releaseProject);
  await page.locator("#prompt-project-title").filter({ hasText: "产品发布素材" }).waitFor();
  assert.equal(await page.locator("#prompt-results .prompt-card").count(), 3);
  assert.ok(await page.getByRole("heading", { name: "原有工作空间记录", exact: true }).isVisible());

  await page.locator('#sidebar a[href="#plugins"]').click();
  await page.locator("#main").getByRole("heading", { name: "插件", exact: true }).waitFor();
  assert.equal(await page.locator(".plugin-catalog-card").count(), 2);
  await page.getByRole("heading", { name: "连接插件", exact: true }).waitFor();
  assert.equal(await page.getByText("内置工具", { exact: true }).count(), 0);
  assert.equal((await (await context.request.get(base + "/api/plugins")).json()).connections.length, 0);
  await page.locator('[data-action="plugin-connect-github"]').click();
  await page.locator('[name="token"]').waitFor();
  assert.equal(await page.locator('[name="token"]').getAttribute("type"), "password");
  await page.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await page.screenshot({ path: path.join(output, "features-plugins-desktop.png") });

  // 连接器：主侧栏在自动化与插件扩展之间，模板预填、Webhook 真实接收与日志。
  await page.locator('#sidebar a[href="#connectors"]').click();
  await page.locator("#main").getByRole("heading", { name: "连接器", exact: true }).waitFor();
  await page.getByText("与外部软件、系统之间的连接通道", { exact: false }).waitFor();
  await page.locator(".connector-stat").first().waitFor();
  assert.equal(await page.locator(".connector-stat").count(), 4);
  assert.equal((await (await context.request.get(base + "/api/connectors")).json()).connections.length, 0);
  await page.getByRole("tab", { name: "添加连接", exact: true }).click();
  assert.ok(await page.locator(".connector-template-card").count() >= 8,
    "connector template catalog should list external systems");
  await page.locator('[data-template="github"]').click();
  assert.equal(await page.locator('#connector-form [name="baseUrl"]').inputValue(), "https://api.github.com");
  assert.equal(await page.locator('#connector-form [name="credential"]').getAttribute("type"), "password");
  await page.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await page.locator('[data-template="webhook"]').click();
  await page.locator('#connector-form [name="name"]').fill("验收 Webhook");
  await page.getByRole("button", { name: "创建连接", exact: true }).click();
  await page.locator(".connector-card").filter({ hasText: "验收 Webhook" }).waitFor();
  const connectorList = await (await context.request.get(base + "/api/connectors")).json();
  assert.equal(connectorList.connections.length, 1);
  const hook = connectorList.connections[0];
  assert.equal(hook.kind, "webhook");
  const hookPost = await context.request.post(base + hook.hookPath, {
    headers: { "Content-Type": "application/json", "X-Qiaozora-Hook-Token": hook.hookToken },
    data: { event: "auth-ui-fixture" } });
  assert.equal(hookPost.status(), 202);
  const hookDenied = await context.request.post(base + hook.hookPath, {
    headers: { "Content-Type": "application/json", "X-Qiaozora-Hook-Token": "wrong" },
    data: { event: "denied" } });
  assert.equal(hookDenied.status(), 401);
  await page.getByRole("tab", { name: "连接日志", exact: true }).click();
  await page.locator(".connector-log").filter({ hasText: "auth-ui-fixture" }).waitFor();
  await page.screenshot({ path: path.join(output, "features-connectors-desktop.png") });
  await page.getByRole("tab", { name: "我的连接", exact: true }).click();
  await page.locator('[data-connector-action="delete"]').click();
  await page.locator('[data-action="confirm"]').click();
  await page.locator(".connector-empty").waitFor();
  assert.equal((await (await context.request.get(base + "/api/connectors")).json()).connections.length, 0);

  await page.goto(base + "/#home");
  assert.equal(await page.getByText("我的工作空间", { exact: true }).count(), 0);
  assert.equal(await page.locator('#sidebar a.sidebar-settings').count(), 1);
  assert.equal(await page.locator("#sidebar .home-sidebar-account").count(), 0);
  assert.equal(await page.locator(".home-account-trigger").count(), 1);
  await page.locator("#sidebar a.sidebar-settings").click();
  await page.getByRole("heading", { name: "账号安全与登录", exact: true }).waitFor();
  await page.getByRole("heading", { name: "个人资料", exact: true }).waitFor();
  const general = page.getByRole("region", { name: "常规设置", exact: true });
  await general.waitFor();
  assert.equal(await page.locator("#main").getByText(/^(我的工作空间|收藏提示词|资料|累计对话|导出工作空间|恢复备份)$/).count(), 0);
  const languagePicker = page.locator("#interface-language");
  assert.equal(await general.getByRole("combobox", { name: "选择语言", exact: true }).inputValue(), "zh-CN");
  assert.deepEqual(await languagePicker.locator("option").allTextContents(), ["简体中文", "English"]);
  assert.equal(await page.locator("[data-current-account]").innerText(), "admin");
  assert.equal(await page.getByRole("heading", { name: "使用帮助", exact: true }).count(), 1);
  const versions = page.getByRole("region", { name: "版本与更新", exact: true });
  await versions.getByText("当前版本", { exact: true }).waitFor();
  assert.equal(await versions.locator("[data-server-version]").innerText(), "auth-preview");
  assert.equal(await versions.locator("[data-server-version]").getAttribute("title"), "auth-preview");
  await versions.getByText("更新版本", { exact: true }).waitFor();
  await versions.getByRole("button", { name: "检查版本", exact: true }).click();
  await page.locator("#toast").filter({ hasText: "当前运行 auth-preview。" }).waitFor();
  assert.equal(await page.locator("#main").getByText(/^(默认助手|版本与连接详情|提问示例|保存状态)$/).count(), 0);
  assert.equal(await versions.locator("details").count(), 0);
  await page.getByRole("button", { name: "打开使用帮助", exact: true }).click();
  await page.getByRole("heading", { name: "欢迎使用宙桥 QIAOZORA", exact: true }).waitFor();
  assert.match(await page.locator("#dialog").innerText(), /在任务中记录待办/);
  await page.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await page.screenshot({ path: path.join(output, "settings-account-desktop.png"), style: "#toast { visibility: hidden }" });
  const status = async () => (await context.request.get(base + "/api/status")).json();
  assert.equal(await page.locator('[data-sync="add-account"]').count(), 0);
  await page.goto(base + "/#chat");
  await page.locator("#message-input").fill("退出前保留的未发送内容");
  await page.goto(base + "/#settings");
  await page.getByRole("button", { name: "退出当前账号", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("#toast")?.textContent.includes("未发送"));
  assert.equal(await modal.evaluate(element => element.open), false);
  assert.equal((await status()).user.account, "admin");
  await page.goto(base + "/#chat");
  assert.equal(await page.locator("#message-input").inputValue(), "退出前保留的未发送内容");
  await page.locator("#message-input").fill("");
  await logout();
  await modal.getByRole("heading", { name: "登录", exact: true }).waitFor();
  assert.equal(await modal.getByRole("button", { name: "跳过", exact: true }).count(), 0);
  await page.getByRole("tab", { name: "账号密码", exact: true }).click();
  await page.locator("#auth-account").fill("bob");
  await page.locator("#auth-password").fill("fixture-wrong-password");
  await modal.getByRole("button", { name: "登录", exact: true }).click();
  await modal.getByRole("alert").filter({ hasText: "账号或密码不正确" }).waitFor();
  assert.equal((await status()).authenticated, false);
  assert.equal(context.pages().length, 1);
  assert.equal(new URL(page.url()).searchParams.has("view"), false);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await portal.waitFor();
  await openLogin();
  await page.getByRole("tab", { name: "邮箱密码", exact: true }).click();
  await page.locator("#auth-email").fill("bob@example.test");
  await page.locator("#auth-password").fill(bobPassword);
  await submitToWorkspace("登录");
  await page.waitForFunction(() => document.querySelector("[data-current-account]")?.textContent === "bob");
  assert.equal(await page.locator("[data-current-email]").innerText(), "bob@example.test");
  // 切换账号：设置页入口打开与官网登录一致的大弹窗，失败不影响当前账号，成功原地刷新切换。
  const switchButton = page.getByRole("button", { name: "切换账号", exact: true });
  assert.equal(await switchButton.count(), 1);
  assert.ok(await switchButton.evaluate(element => {
    const logout = document.querySelector('[data-sync="logout"]');
    return element.getBoundingClientRect().right <= logout.getBoundingClientRect().left + 1;
  }));
  await switchButton.click();
  await modal.getByRole("heading", { name: "登录", exact: true }).waitFor();
  assert.equal(await modal.evaluate(element => element.classList.contains("switch-account")), true);
  const switchBox = await modal.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(switchBox.width >= viewport.width * 0.5 && switchBox.width <= viewport.width * 0.7,
    "switch-account dialog should span about 60% of the viewport width");
  assert.ok(switchBox.height >= viewport.height * 0.7 && switchBox.height <= viewport.height * 0.9,
    "switch-account dialog should span about 80% of the viewport height");
  await page.screenshot({ path: path.join(output, "switch-account-dialog.png") });
  await page.getByRole("tab", { name: "账号密码", exact: true }).click();
  await page.locator("#auth-account").fill("admin");
  await page.locator("#auth-password").fill("fixture-wrong-password");
  await modal.getByRole("button", { name: "登录", exact: true }).click();
  await modal.getByRole("alert").filter({ hasText: "账号或密码不正确" }).waitFor();
  assert.equal((await status()).user.account, "bob");
  assert.equal(context.pages().length, 1);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  assert.equal(await page.locator("[data-current-account]").innerText(), "bob");
  await switchButton.click();
  await page.mouse.click(8, 8);
  await modal.waitFor({ state: "hidden" });
  assert.equal((await status()).user.account, "bob");
  await switchButton.click();
  await modal.getByRole("button", { name: "返回首页", exact: true }).click();
  await modal.waitFor({ state: "hidden" });
  assert.equal((await status()).user.account, "bob");
  await switchButton.click();
  await page.getByRole("tab", { name: "账号密码", exact: true }).click();
  await page.locator("#auth-account").fill("admin");
  await page.locator("#auth-password").fill(password);
  await modal.getByRole("button", { name: "登录", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("[data-current-account]")?.textContent === "admin");
  assert.equal(context.pages().length, 1);
  assert.equal(new URL(page.url()).searchParams.has("view"), false);
  await page.reload();
  await page.waitForFunction(() => document.querySelector("[data-current-account]")?.textContent === "admin");
  await page.getByRole("button", { name: "切换账号", exact: true }).click();
  await page.getByRole("tab", { name: "邮箱密码", exact: true }).click();
  await page.locator("#auth-email").fill("bob@example.test");
  await page.locator("#auth-password").fill(bobPassword);
  await modal.getByRole("button", { name: "登录", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("[data-current-account]")?.textContent === "bob");
  const bobFeatures = await (await context.request.get(base + "/api/workspace")).json();
  assert.equal(bobFeatures.state.todos.length, 0);
  assert.equal((bobFeatures.state.promptProjects || []).length, 0);
  assert.ok(bobFeatures.state.settings.enabledTools.includes("text-stats"));
  await page.goto(base + "/#prompts");
  await page.getByRole("heading", { name: "Bob 的独立提示词", exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "原有工作空间记录", exact: true }).count(), 0);
  await logout();
  await page.getByRole("button", { name: "去注册", exact: true }).click();
  await page.locator("#auth-account").fill("charlie");
  await page.locator("#auth-email").fill("charlie@example.test");
  await page.locator("#auth-password").fill(bobPassword);
  await page.locator("#auth-confirm").fill(bobPassword);
  await submitToWorkspace("注册并登录");
  await page.waitForFunction(() => document.querySelector("[data-current-account]")?.textContent === "charlie");
  const charlieState = await (await context.request.get(base + "/api/workspace")).json();
  assert.ok(!JSON.stringify(charlieState.state).includes("Bob 的独立提示词"));
  assert.ok(!JSON.stringify(charlieState.state).includes("原有工作空间记录"));
  assert.equal(charlieState.state.todos.length, 0);
  assert.ok(charlieState.state.settings.enabledTools.includes("text-stats"));

  const editor = page.locator("#account-settings-form");
  const saveAccount = async label => {
    await editor.getByRole("button", { name: label, exact: true }).click();
    await editor.waitFor({ state: "hidden" });
  };
  await page.getByRole("button", { name: "编辑资料", exact: true }).click();
  await editor.getByLabel("用户名", { exact: true }).fill("林小舟");
  await editor.getByLabel("自我介绍", { exact: true }).fill("专注产品设计与工作流自动化。\n喜欢把复杂流程做轻。");
  const profilePng = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 108; canvas.height = 72;
    const context = canvas.getContext("2d");
    const sky = context.createLinearGradient(0, 0, 108, 72);
    sky.addColorStop(0, "#589cff"); sky.addColorStop(1, "#6c5bde");
    context.fillStyle = sky; context.fillRect(0, 0, 108, 72);
    context.fillStyle = "#e9f4ff"; context.beginPath(); context.arc(54, 29, 11, 0, 2 * Math.PI); context.fill();
    context.beginPath(); context.ellipse(54, 60, 21, 17, 0, 0, 2 * Math.PI); context.fill();
    return canvas.toDataURL().split(",")[1];
  });
  const chooser = page.waitForEvent("filechooser");
  await editor.getByRole("button", { name: "上传头像", exact: true }).click();
  await (await chooser).setFiles({ name: "fixture-avatar.png", mimeType: "image/png", buffer: Buffer.from(profilePng, "base64") });
  await editor.locator("[data-avatar-preview] img").waitFor();
  await saveAccount("保存");
  await page.locator("[data-profile-name]").filter({ hasText: "林小舟" }).waitFor();
  await page.reload();
  await page.locator("[data-profile-name]").filter({ hasText: "林小舟" }).waitFor();
  assert.equal(await page.locator("[data-current-account]").innerText(), "charlie");
  await page.waitForFunction(() => document.querySelector(".profile-settings img")?.naturalWidth === 320);
  assert.match(await page.locator("[data-profile-bio]").innerText(), /产品设计与工作流自动化/);

  await page.getByRole("button", { name: /^更改邮箱/ }).click();
  await editor.getByLabel("新邮箱").fill("charlie-updated@example.test");
  await editor.getByLabel("当前密码").fill(bobPassword);
  await saveAccount("保存");
  assert.equal(await page.locator("[data-current-email]").innerText(), "charlie-updated@example.test");
  await page.getByRole("button", { name: /^更改手机号/ }).click();
  await editor.getByLabel("新手机号").fill("+86 138-0000-0000");
  await editor.getByLabel("当前密码").fill(bobPassword);
  await saveAccount("保存");
  assert.equal(await page.locator("[data-current-phone]").innerText(), "+8613800000000");
  const newPassword = randomBytes(18).toString("hex");
  await page.getByRole("button", { name: "更改密码", exact: true }).click();
  await editor.getByLabel("当前密码").fill(bobPassword);
  await editor.getByLabel("新密码", { exact: true }).fill(newPassword);
  await editor.getByLabel("确认新密码").fill("different-fixture-password");
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await editor.getByRole("alert").filter({ hasText: "两次输入的新密码不一致" }).waitFor();
  await editor.getByLabel("确认新密码").fill(newPassword);
  await saveAccount("保存");
  await page.getByRole("button", { name: "登录记录", exact: true }).click();
  await page.locator("[data-login-records]").getByText("当前会话", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "历史登录记录", exact: true }).click();
  await page.locator("[data-login-records]").getByText(/注册登录/).waitFor();
  await page.keyboard.press("Escape");
  const themeSaved = page.waitForResponse(response => response.url().endsWith("/api/workspace") && response.request().method() === "PUT");
  await page.getByRole("button", { name: "深色", exact: true }).click();
  assert.ok((await themeSaved).ok());
  await page.locator("#toast").waitFor({ state: "hidden" });
  await page.screenshot({ path: path.join(output, "settings-profile-dark.png") });
  const deleteAccount = page.getByRole("button", { name: "注销账号", exact: true });
  const disclosure = page.getByRole("dialog", { name: "确认注销账号？", exact: true });
  assert.equal(await page.getByRole("button", { name: "更多数据操作", exact: true }).count(), 0);
  await deleteAccount.click();
  await disclosure.waitFor();
  const disclosureText = await disclosure.locator(".account-delete-disclosure :is(p, li)").allTextContents();
  assert.deepEqual(disclosureText, [
    "您确定要注销当前账号吗？", "注销账号后，请注意以下事项：",
    "账号与登录： 删除账号、个人资料、全部登录会话和登录记录，注销后无法再使用当前账号登录。",
    "工作空间与文件： 删除对话、提示词、项目、任务、工作流等工作空间数据，以及资料、办公文件、回收站项目、自动化规则和工作流运行记录。",
    "服务记录： 删除模型用量、插件连接与凭据、插件调用记录、API 密钥和当前套餐状态；当前套餐随账号删除而终止。",
    "保留记录： 历史订单和工单会解除账号关联后保留，已有备份文件不会被删除；保留订单记录不代表套餐权益继续有效。",
    "请谨慎操作，注销完成后将无法撤销。",
  ]);
  await disclosure.getByRole("button", { name: "暂不注销", exact: true }).click();
  await disclosure.waitFor({ state: "hidden" });
  assert.equal((await status()).authenticated, true);
  await deleteAccount.click();
  await disclosure.getByRole("button", { name: "确认注销", exact: true }).click();
  await editor.getByLabel("当前密码").fill(newPassword);
  await editor.getByLabel("输入「注销」确认").fill("注销");
  await editor.getByRole("button", { name: "确认注销", exact: true }).click();
  await openLogin();
  assert.equal((await status()).authenticated, false);
  await page.getByRole("tab", { name: "账号密码", exact: true }).click();
  await page.locator("#auth-account").fill("admin");
  await page.locator("#auth-password").fill(password);
  await submitToWorkspace("登录");
  assert.equal(await page.locator("[data-current-account]").innerText(), "admin");
  await page.goto(base + "/#prompts");
  await page.getByRole("heading", { name: "原有工作空间记录", exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Bob 的独立提示词", exact: true }).count(), 0);
  const returnedFeatures = await (await context.request.get(base + "/api/workspace")).json();
  assert.equal(returnedFeatures.state.todos.length, 2);
  assert.equal((await (await context.request.get(base + "/api/plugins")).json()).connections.length, 0);
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(base + "/#settings");
  assert.ok(await page.locator("#sidebar").evaluate(element => {
    const link = element.querySelector('a[href="#settings"]').getBoundingClientRect();
    const menu = element.getBoundingClientRect();
    return link.left >= menu.left && link.right <= menu.right;
  }));
  await page.goto(base + "/#settings");
  assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth));
  await page.screenshot({ path: path.join(output, "settings-account-tablet.png") });
  await page.getByRole("button", { name: "收起侧边栏", exact: true }).click();
  await waitDesktopSidebar(false);
  assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth));
  await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
  await waitDesktopSidebar(true);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(base + "/#computer");
    await assertUtilityHub(page, "computer", "电脑操作");
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await automationNav.click();
    await page.waitForURL("**/#automation");
    const overviewNav = automationSidebar.getByRole("link", { name: "自动化总览", exact: true });
    await overviewNav.waitFor();
    await assertSidebarGroupTitle("automation", "自动化");
    assert.ok(await overviewNav.evaluate(link => link === document.activeElement && document.querySelector(".main").inert));
    await computerNav.click();
    await assertUtilityHub(page, "computer", "电脑操作");
    await automationSidebar.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await moreNav.click();
    await assertMoreComingSoon(page);
    assert.equal(await page.locator("#more-sidebar").isVisible(), false);
    assert.equal(await page.locator(".main").evaluate(element => element.inert), false);
    if (width === 320) await page.screenshot({ path: path.join(output, "more-mobile-320.png") });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await creationNav.click();
    await creationSidebar.waitFor();
    await assertCreationGroupTitle();
    assert.ok(await creationNewChat.evaluate(button => document.activeElement === button && document.querySelector(".main").inert));
    assert.ok(await creationSidebar.evaluate(panel => panel.getBoundingClientRect().right <= innerWidth - 60));
    if (width === 320) await page.screenshot({ path: path.join(output, "creation-sidebar-mobile-320.png") });
    await page.locator(".creation-sidebar-backdrop").click({ position: { x: width - 25, y: 110 } });
    await creationSidebar.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await openCreationLink(aiChatEntry);
    await page.locator(".chat-layout").waitFor();
    await creationSidebar.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await dataCenterNav.click();
    await page.waitForURL("**/#data-center");
    await modelUsageNav.waitFor();
    await assertSidebarGroupTitle("data-center", "数据");
    assert.ok(await modelUsageNav.evaluate(link => link === document.activeElement && document.querySelector(".main").inert));
    assert.ok(await dataCenterSidebar.evaluate(panel => panel.getBoundingClientRect().right <= innerWidth - 60));
    if (width === 320) await page.screenshot({ path: path.join(output, "data-center-sidebar-mobile.png") });
    await page.locator(".data-center-sidebar-backdrop").click({ position: { x: width - 25, y: 110 } });
    await dataCenterSidebar.waitFor({ state: "hidden" });
    await dataCenterTitle.waitFor();
    assert.ok(await dataCenter.evaluate(main => main.scrollWidth === main.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    if (width === 320) await page.screenshot({ path: path.join(output, "data-center-mobile.png"), fullPage: true });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await dataCenterNav.click();
    await modelUsageNav.click();
    await page.getByRole("heading", { name: "模型用量", exact: true }).waitFor();
    await dataCenterSidebar.waitFor({ state: "hidden" });
    await page.goto(base + "/#home");
    assert.equal(await page.locator("[data-menu-button]").getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator(".topbar [data-menu-button] img.brand-mark").count(), 1);
    await home.getByRole("heading", { name: "首页", exact: true }).waitFor();
    assert.ok(await homeToolbar.evaluate(toolbar => {
      const bounds = toolbar.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && toolbar.scrollWidth <= toolbar.clientWidth + 1;
    }), "The Home tools must fit next to the logo on mobile");
    assert.ok(await home.evaluate(main => main.scrollWidth === main.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await home.locator(".home-shortcut-grid").evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(" ").length), 2);
    await page.screenshot({ path: path.join(output, "navigation-home-mobile-" + width + ".png") });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await homeNav.click();
    await homeSidebar.waitFor();
    assert.deepEqual(await homeSidebar.locator("nav .nav-link").evaluateAll(navigationItems), homeSidebarItems);
    assert.ok(await homeNewChat.evaluate(button => document.activeElement === button && document.querySelector(".main").inert));
    await homeSidebarSearch.click();
    await sidebarSearchDialog.waitFor();
    assert.ok(await sidebarSearchDialog.evaluate(dialog => {
      const bounds = dialog.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && dialog.scrollWidth <= dialog.clientWidth;
    }));
    if (width === 320) await page.screenshot({ path: path.join(output, "home-sidebar-search-mobile.png") });
    await sidebarSearchDialog.locator(".search-results").click({ position: { x: 3, y: 3 } });
    await sidebarSearchDialog.waitFor({ state: "hidden" });
    await homeResize.press("End");
    assert.ok(await homeSidebar.evaluate(panel => panel.getBoundingClientRect().right <= innerWidth - 60));
    await page.locator(".home-sidebar-backdrop").click({ position: { x: width - 25, y: 110 } });
    await homeSidebar.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await creationNav.click();
    await page.waitForURL("**/#creation");
    await aiChatEntry.waitFor();
    await page.goto(base + "/#home");
    await openQuickSearch();
    await quickInput.fill("整理");
    await quickResults.getByRole("option", { name: /整理产品方案/ }).waitFor();
    const palette = await page.locator("#dialog").evaluate(element => {
      const box = element.getBoundingClientRect();
      return { left: box.left, right: box.right, viewport: innerWidth, content: element.scrollWidth, client: element.clientWidth };
    });
    assert.ok(palette.left >= 0 && palette.right <= palette.viewport && palette.content <= palette.client,
      "Search must fit mobile width " + JSON.stringify(palette));
    if (width === 320) await page.screenshot({ path: path.join(output, "quick-search-mobile.png") });
    await page.getByRole("button", { name: "关闭弹窗", exact: true }).click();
    await page.screenshot({ path: path.join(output, "sidebar-closed-mobile-" + width + ".png") });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#sidebar").getBoundingClientRect().left >= -0.5);
    assert.equal(await page.locator("[data-menu-button]").getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator(".workspace").evaluate(element => element.inert), false);
    assert.equal(await page.locator(".main").evaluate(element => element.inert), true);
    await assertSidebarHeaderToggle();
    const drawerBrand = page.locator("#sidebar .brand");
    const drawerSettings = page.locator('#sidebar a.sidebar-settings');
    await drawerBrand.focus();
    await page.keyboard.press("Tab");
    assert.ok(await homeNav.evaluate(element => element === document.activeElement));
    await page.keyboard.press("Tab");
    assert.ok(await creationNav.evaluate(element => element === document.activeElement));
    assert.equal(await page.locator("#sidebar .home-sidebar-account").count(), 0);
    await drawerSettings.focus();
    await page.keyboard.press("Tab");
    assert.ok(await drawerBrand.evaluate(element => element === document.activeElement));
    await page.keyboard.press("Shift+Tab");
    assert.ok(await drawerSettings.evaluate(element => element === document.activeElement));
    await page.getByRole("button", { name: "收起侧边栏", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#sidebar").inert);
    assert.equal(await page.locator(".main").evaluate(element => element.inert), false);
    assert.equal(await page.locator(".topbar [data-menu-button]").count(), 1);
    assert.ok(await sidebarToggle.evaluate(element => element === document.activeElement));
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("[data-menu-button]").evaluate(element => element === document.activeElement), true);
    assert.equal(await page.locator("[data-menu-button]").getAttribute("aria-expanded"), "false");
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.locator(".sidebar-backdrop").click({ position: { x: width - 10, y: 100 } });
    assert.equal(await page.locator("[data-menu-button]").getAttribute("aria-expanded"), "false");
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.waitForFunction(() => {
      const menu = document.querySelector("#sidebar").getBoundingClientRect();
      return menu.left >= -0.5 && menu.right <= innerWidth + 1;
    });
    await page.mouse.move(width - 8, 120);
    await page.screenshot({ path: path.join(output, "sidebar-open-mobile-" + width + ".png"), style: "#toast { visibility: hidden }" });
    assert.ok(await page.locator("#sidebar").evaluate(element => {
      const quota = element.querySelector("[data-plan-quota-trigger]").getBoundingClientRect();
      const settings = element.querySelector(".sidebar-settings").getBoundingClientRect();
      return quota.bottom <= settings.top + 1 &&
        settings.bottom <= innerHeight + 1 && settings.bottom >= innerHeight - 100;
    }), "The Home sidebar footer should keep quota and Settings in order at the bottom");
    await page.screenshot({ path: path.join(output, "navigation-menu-mobile-" + width + ".png") });
    await quotaTrigger.click();
    await quotaPopup.waitFor();
    assert.ok(await quotaPopup.evaluate(element => {
      const panel = element.getBoundingClientRect(), trigger = document.querySelector("[data-plan-quota-trigger]").getBoundingClientRect();
      return panel.left >= 0 && panel.right <= innerWidth && panel.bottom <= trigger.top;
    }), "The mobile popup should stay inside the screen and above its button");
    if (width === 390) await page.screenshot({ path: path.join(output, "plan-quota-mobile.png") });
    await quotaPopup.getByRole("button", { name: "关闭套餐与额度", exact: true }).click();
    await quotaPopup.waitFor({ state: "hidden" });
    await page.locator('#sidebar a.sidebar-settings').click();
    const mobileSettings = page.locator("#settings-sidebar");
    const sectionsMenu = page.getByRole("button", { name: "设置分类", exact: true });
    await mobileSettings.waitFor({ state: "hidden" });
    await sectionsMenu.click();
    await mobileSettings.getByRole("link", { name: "语言选择", exact: true }).click();
    await page.waitForURL("**/#settings/language");
    await mobileSettings.waitFor({ state: "hidden" });
    await sectionsMenu.click();
    assert.equal(await mobileSettings.locator('[aria-current="page"]').innerText(), "语言选择");
    await page.keyboard.press("Escape");
    assert.equal(await sectionsMenu.getAttribute("aria-expanded"), "false");
    assert.ok(await sectionsMenu.evaluate(element => document.activeElement === element));
    await page.goto(base + "/#settings");
    await page.getByRole("heading", { name: "账号安全与登录", exact: true }).waitFor();
    await page.getByRole("heading", { name: "个人资料", exact: true }).waitFor();
    await page.getByRole("heading", { name: "常规设置", exact: true }).waitFor();
    assert.ok(await page.getByRole("combobox", { name: "选择语言", exact: true }).isVisible());
    assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth), "Settings must fit mobile width");
    await page.screenshot({ path: path.join(output, "settings-account-mobile-" + width + ".png") });
    await page.goto(base + "/#home");
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#sidebar").getBoundingClientRect().left >= -0.5);
    await assertNavigation();
    await openCreationLink(projectsLink);
    await page.getByRole("heading", { name: "项目", exact: true }).waitFor();
    assert.equal(await page.locator("body").evaluate(element => element.classList.contains("sidebar-open")), false);
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#sidebar").getBoundingClientRect().left >= -0.5);
    await openCreationLink(creationNewChat);
    await page.waitForFunction(() => location.hash === "#new-chat" && document.querySelector("#message-input")?.form.dataset.draft === "new" && document.activeElement?.id === "message-input");
    assert.equal(await page.locator("#message-input").inputValue(), "");
    assert.equal(await page.locator("body").evaluate(element => element.classList.contains("sidebar-open")), false);
    await noChatRails();
    assert.ok(await page.locator(".new-chat-start").evaluate(element => element.scrollWidth === element.clientWidth && document.documentElement.scrollWidth <= innerWidth), "New conversation must fit mobile width");
    await page.screenshot({ path: path.join(output, "new-conversation-mobile-" + width + ".png") });
    await page.goto(base + "/#chat");
    await page.getByRole("button", { name: "成员", exact: true }).click();
    await page.locator("#chat-members-panel").waitFor();
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.locator("#chat-members-panel").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.querySelector("#sidebar").getBoundingClientRect().left >= -0.5);
    await openHistory();
    await page.getByRole("heading", { name: "历史对话", exact: true }).waitFor();
    assert.equal(await historyLinks.count(), 2);
    assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth), "History must fit mobile width");
    await page.screenshot({ path: path.join(output, "navigation-history-mobile-" + width + ".png") });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#sidebar").getBoundingClientRect().left >= -0.5);
    await openCreationLink(creationTasks);
    await page.getByRole("heading", { name: "任务", exact: true }).waitFor();
    assert.equal(await page.locator(".todo-item").count(), 2);
    assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth), "Tasks must fit mobile width");
    await dateFilter.selectOption("overdue");
    assert.equal(await page.locator(".todo-item").count(), 1);
    await dateFilter.selectOption("all");
    await page.screenshot({ path: path.join(output, "features-tasks-mobile-" + width + ".png") });
    await page.getByRole("button", { name: "展开侧边栏", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#sidebar").getBoundingClientRect().left >= -0.5);
    await page.locator('#sidebar a[href="#plugins"]').click();
    await page.locator("#main").getByRole("heading", { name: "插件", exact: true }).waitFor();
    assert.equal(await page.locator(".plugin-catalog-card").count(), 2);
    assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth), "Plugins must fit mobile width");
    await page.screenshot({ path: path.join(output, "features-plugins-mobile-" + width + ".png") });
    for (const [route, heading] of [["usage", "模型用量"], ["models", "模型广场"], ["prompts", "提示词库"], ["knowledge", "资料空间"]]) {
      await page.goto(base + "/#" + route);
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth), route + " must fit mobile width " + width);
      if (width === 320) await page.screenshot({ path: path.join(output, "workbench-" + route + "-mobile-320.png"), fullPage: true });
    }
    await page.goto(base + releaseProject);
    await page.locator("#prompt-project-title").filter({ hasText: "产品发布素材" }).waitFor();
    assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth), "Prompt project must fit mobile width " + width);
    await page.getByRole("button", { name: "管理提示词", exact: true }).click();
    assert.ok(await picker.evaluate(element => element.scrollWidth <= element.clientWidth), "Project prompt picker must fit mobile width " + width);
    await page.keyboard.press("Escape");
    if (width === 320) await page.screenshot({ path: path.join(output, "prompt-project-mobile-320.png") });

  }
  await page.setViewportSize({ width: 1440, height: 960 });
  const themeChoices = page.getByRole("group", { name: "界面主题", exact: true });
  const selectTheme = async name => {
    await page.locator('#sidebar a.sidebar-settings').click();
    await themeChoices.waitFor();
    assert.deepEqual(await themeChoices.getByRole("button").allTextContents(), ["浅色", "深色", "玻璃", "系统"]);
    const saved = page.waitForResponse(response => response.url().endsWith("/api/workspace") && response.request().method() === "PUT");
    const choice = themeChoices.getByRole("button", { name, exact: true });
    await choice.click();
    assert.ok((await saved).ok());
    assert.equal(await choice.getAttribute("aria-pressed"), "true");
    assert.equal(await themeChoices.locator('button[aria-pressed="true"]').count(), 1);
  };
  await selectTheme("深色");
  assert.equal(await themeChoices.locator('[aria-pressed="true"] .icon').evaluate(icon => getComputedStyle(icon).backgroundImage), siteAccent);
  // 深色主题为黑灰系：body 近黑炭灰底；菜单当前项底为滑动玻璃胶囊
  // （半透明毛玻璃 + 边缘细高光），当前项本身透明，无蓝色调。
  await page.waitForTimeout(600); // 等玻璃胶囊滑到位再量几何
  const darkThemeStyle = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const activeEl = document.querySelector("#sidebar a.nav-link.active");
    const active = getComputedStyle(activeEl);
    const capsuleEl = document.querySelector("#sidebar .menu-capsule");
    const capsule = capsuleEl ? getComputedStyle(capsuleEl) : null;
    const capRect = capsuleEl?.getBoundingClientRect();
    const actRect = activeEl.getBoundingClientRect();
    return { bg: body.backgroundColor, text: body.color, navBg: active.backgroundColor,
      capsuleHref: capsuleEl?.dataset.activeHref, activeHref: activeEl.getAttribute("href"),
      radius: capsule?.borderRadius, backdrop: capsule?.backdropFilter,
      shadow: capsule?.boxShadow,
      dTop: capRect ? Math.abs(capRect.top - actRect.top) : null,
      dHeight: capRect ? Math.abs(capRect.height - actRect.height) : null };
  });
  assert.equal(darkThemeStyle.bg, "rgb(20, 20, 20)", "Dark theme background is near-black gray");
  assert.equal(darkThemeStyle.text, "rgb(242, 242, 242)", "Dark theme text is near-white");
  assert.equal(darkThemeStyle.navBg, "rgba(0, 0, 0, 0)", "Active nav itself is transparent over the glass capsule");
  assert.equal(darkThemeStyle.capsuleHref, darkThemeStyle.activeHref, "Glass capsule tracks the active menu item");
  assert.equal(darkThemeStyle.radius, "999px", "Menu capsule is pill shaped");
  assert.match(darkThemeStyle.backdrop, /blur\(10px\)/, "Menu capsule is frosted glass");
  assert.match(darkThemeStyle.shadow, /inset/, "Menu capsule edge carries a fine highlight");
  assert.ok(darkThemeStyle.dTop < 1 && darkThemeStyle.dHeight < 1, "Glass capsule aligns with the active item");
  await dataCenterNav.click();
  await dataCenterTitle.hover();
  await dataCenterSidebar.waitFor({ state: "hidden" });
  await page.screenshot({ path: path.join(output, "data-center-dark.png") });
  await hoverSidebarFrom(dataCenterNav, dataCenterSidebar, "#data-center");
  await assertSidebarAdjoins(dataCenterSidebar);
  await page.screenshot({ path: path.join(output, "data-center-sidebar-dark.png") });
  await hoverSidebarFrom(automationNav, automationSidebar, "#data-center");
  await computerNav.click();
  await assertUtilityHub(page, "computer", "电脑操作");
  await page.screenshot({ path: path.join(output, "computer-center-dark.png") });
  await moreNav.click();
  await assertMoreComingSoon(page);
  await page.screenshot({ path: path.join(output, "more-dark.png") });
  // 满屏扫查：主侧栏与全部副侧栏按钮进入的非首页路由逐个断言（深色桌面）。
  const fullbleedRoutes = [
    "creation", "chat", "new-chat", "todo", "projects", "prompts",
    "office", "copywriting", "image-design", "video-generation", "creative-ideas",
    "models", "automation", "workflows", "computer", "agent-collaboration", "schedules",
    "triggers", "run-logs", "run-audit", "connectors", "plugins", "data-center", "usage",
    "knowledge", "more", "tasks", "recycle-bin",
    "settings", "settings/profile", "settings/security", "settings/appearance",
    "settings/language", "settings/notifications", "settings/data",
    "settings/plan", "settings/help", "settings/version",
  ];
  const fullbleedFailures = [];
  const sweepFullbleed = async route => {
    await page.goto(base + "/#" + route);
    try {
      await assertFullbleed(page, route);
    } catch (error) {
      fullbleedFailures.push(route + ": " + error.message);
      await page.screenshot({ path: path.join(output, "fullbleed-fail-" + route.replaceAll("/", "-") + ".png") });
    }
  };
  for (const route of fullbleedRoutes) await sweepFullbleed(route);
  // 图像生成工作台：旧路由 #image-design 落到新页，模板填入与预览更新真实可用。
  await page.goto(base + "/#image-design");
  await page.locator(".image-studio").waitFor();
  assert.equal(await page.locator("#page-title").textContent(), "图像生成");
  assert.equal(await page.locator("[data-image-generate]").count(), 1);
  await page.locator("[data-studio-template]").first().click();
  assert.match(await page.locator("[data-studio-preview]").textContent(), /城市短片|画幅比例/);
  const imageStageText = await page.locator("[data-image-stage]").textContent();
  assert.match(imageStageText, /未配置图像模型|填写左侧需求/);
  if (imageStageText.includes("未配置图像模型"))
    assert.equal(await page.locator("[data-image-generate]").isDisabled(), true);
  await page.screenshot({ path: path.join(output, "image-generation-dark.png") });
  await page.screenshot({ path: path.join(output, "fullbleed-settings-version-dark.png") });
  // 首页（#98 优化后）：满屏层不作用于首页路由，不带满屏类名；
  // 新首页现实为「主区铺满（max-width: none）+ 问候 / 快捷提问」，红框四张概览卡与
  // 最近对话 / 待办任务面板均已删除，横幅 / 常用功能区块保留。
  await page.goto(base + "/#home");
  await page.locator(".home-hero").waitFor();
  assert.equal(await page.locator("#main.main-fullbleed").count(), 0);
  assert.equal(await page.locator(".workspace-fullbleed").count(), 0);
  for (const selector of [".home-hero", ".home-shortcuts",
    ".home-greeting", ".home-quick"]) {
    assert.equal(await page.locator(selector).count(), 1, "Home should keep " + selector);
  }
  for (const selector of ["#home-recent-title", "#home-pending-title", ".home-columns", ".home-panel",
    ".home-overview", ".home-stat"]) {
    assert.equal(await page.locator(selector).count(), 0, "Home should not keep " + selector);
  }
  assert.equal(await page.locator("#main").evaluate(element => getComputedStyle(element).maxWidth), "none",
    "Home main column should stay full-bleed after the home enhancement");
  // 浅色主题抽查 + 窄屏抽查，之后恢复深色桌面供后续检查。
  await page.goto(base + "/#settings/appearance");
  await page.getByRole("button", { name: "浅色", exact: true }).click();
  await page.waitForFunction(() => document.body.dataset.theme === "light");
  // 浅色主题下首页横幅必须跟随主题为浅底深字，不得仍是深蓝底白字。
  await page.goto(base + "/#home");
  await page.locator(".home-hero").waitFor();
  const lightHero = await page.locator(".home-hero").evaluate(element => {
    const style = getComputedStyle(element);
    return { color: style.color, backgroundImage: style.backgroundImage };
  });
  assert.equal(lightHero.color, "rgb(16, 23, 54)",
    `Light home hero text should be dark on a light banner, got ${lightHero.color}`);
  assert.doesNotMatch(lightHero.backgroundImage, /rgb\(18, 26, 66\)|rgb\(26, 36, 86\)/,
    `Light home hero background should not be deep blue, got ${lightHero.backgroundImage}`);
  await page.screenshot({ path: path.join(output, "home-hero-light.png") });
  for (const route of ["models", "more", "computer", "automation", "settings/plan"]) await sweepFullbleed(route);
  await page.screenshot({ path: path.join(output, "fullbleed-more-light.png") });
  await page.goto(base + "/#creation");
  await creationNav.hover();
  await creationSidebar.waitFor();
  await assertCreationGroupTitle();
  await page.screenshot({ path: path.join(output, "creation-sidebar-light.png") });
  await page.getByRole("heading", { name: "AI 创作", exact: true }).hover();
  await creationSidebar.waitFor({ state: "hidden" });
  await page.locator('#sidebar a[href="#models"]').hover();
  await page.locator("#models-sidebar").waitFor();
  await assertSidebarGroupTitle("models", "模型");
  await page.screenshot({ path: path.join(output, "models-sidebar-light.png") });
  await page.getByRole("heading", { name: "AI 创作", exact: true }).hover();
  await page.locator("#models-sidebar").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["more", "computer", "models", "creation", "automation", "settings"]) await sweepFullbleed(route);
  await page.screenshot({ path: path.join(output, "fullbleed-more-mobile-390.png") });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(base + "/#settings/appearance");
  await page.getByRole("button", { name: "深色", exact: true }).click();
  await page.waitForFunction(() => document.body.dataset.theme === "dark");
  // 首页 hero 星球图在黑灰深色下必须去饱和压暗，不得再是鲜艳蓝块。
  await page.goto(base + "/#home");
  await page.waitForFunction(() => document.querySelector(".home-hero-art")?.naturalWidth > 0);
  const heroArtFilter = await page.locator(".home-hero-art").evaluate(img => getComputedStyle(img).filter);
  assert.match(heroArtFilter, /grayscale\(0\.88\)/, `Dark home hero art should be desaturated, got ${heroArtFilter}`);
  assert.match(heroArtFilter, /brightness\(0\.72\)/, `Dark home hero art should be dimmed, got ${heroArtFilter}`);
  await page.screenshot({ path: path.join(output, "home-hero-dark.png") });
  await page.goto(base + "/#more");
  await assertMoreComingSoon(page);
  await page.locator("#page-title").hover();
  const emptySidebarPages = [["models", "模型广场", "模型"], ["connectors", "连接器", "连接"], ["plugins", "插件", "插件"], ["more", "敬请期待", "更多"]];
  let currentHash = "#more";
  for (const [index, [id, title, group]] of emptySidebarPages.entries()) {
    const trigger = page.locator(`#sidebar a[href="#${id}"]`);
    const panel = page.locator(`#${id}-sidebar`);
    const handle = panel.getByRole("separator");
    await hoverSidebarFrom(trigger, panel, currentHash);
    await assertSidebarGroupTitle(id, group);
    assert.equal((await panel.innerText()).trim(), group);
    assert.equal(await panel.locator("nav, a, button").count(), 0);
    assert.ok(await panel.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.top === 0 && Math.abs(bounds.bottom - innerHeight) < 1;
    }));
    assert.equal(await page.locator("[data-page-sidebar]:not([hidden])").count(), 1);
    await assertSidebarAdjoins(panel);
    const width = await dragPageSidebar(handle, 24 + index * 10);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), `zhizuotai.${id}.sidebar.width.v1`), String(width));

    await trigger.click();
    currentHash = "#" + id;
    const heading = page.locator("#main").getByRole("heading", { name: title, exact: true });
    await heading.waitFor();
    await hoverSidebarFrom(trigger, panel, currentHash);
    assert.equal(await handle.getAttribute("aria-valuenow"), String(width));
    await assertSidebarAdjoins(panel);
    await page.screenshot({ path: path.join(output, `empty-${id}-sidebar.png`) });
    await heading.hover();
    await panel.waitFor({ state: "hidden" });
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  }
  const settingsTrigger = page.locator('#sidebar a[href="#settings"]');
  const settingsSidebar = page.locator("#settings-sidebar");
  await hoverSidebarFrom(settingsTrigger, settingsSidebar, "#more");
  await assertSidebarGroupTitle("settings", "设置");
  assert.deepEqual(await settingsSidebar.locator(".settings-nav-group h2").allTextContents(), ["账号", "偏好设置", "数据与用量", "帮助与更新"]);
  assert.equal(await settingsSidebar.locator("[data-settings-section]").count(), 10);
  await settingsTrigger.press("Enter");
  await page.waitForURL("**/#settings");
  await settingsSidebar.waitFor();
  await assertSidebarAdjoins(settingsSidebar);
  const settingsResize = settingsSidebar.getByRole("separator");
  const settingsWidth = await dragPageSidebar(settingsResize, 22);
  assert.equal(await page.evaluate(() => localStorage.getItem("zhizuotai.settings.sidebar.width.v1")), String(settingsWidth));
  await page.screenshot({ path: path.join(output, "settings-grouped-overview.png") });
  for (const [id, label, element] of [
    ["profile", "个人资料", "[data-profile-content]"],
    ["security", "账号安全与登录", "[data-account-management]"],
    ["appearance", "外观", ".theme-options"],
    ["language", "语言选择", "#interface-language"],
    ["data", "数据管理", 'a[href="#recycle-bin"]'],
    ["notifications", "通知", ".settings-inbox"],
    ["plan", "套餐使用情况", '[data-settings-plan-usage][data-state="loaded"]'],
    ["help", "使用帮助", ".settings-help-topic"],
    ["version", "版本与更新", "[data-server-version]"],
  ]) {
    await settingsSidebar.getByRole("link", { name: label, exact: true }).click();
    await page.waitForURL(`**/#settings/${id}`);
    await page.getByRole("heading", { name: label, exact: true, level: 1 }).waitFor();
    await page.locator("#main").locator(element).first().waitFor();
    assert.equal(await settingsSidebar.locator('[aria-current="page"]').getAttribute("href"), `#settings/${id}`);
    assert.equal(await page.locator("#main .settings-overview-link").count(), 0,
      `Settings ${id} should not show the overview bar above its heading`);
    if (id === "plan") {
      const report = await (await context.request.get(base + "/api/platform/plan-usage")).json();
      assert.equal(await page.locator(".settings-plan-summary strong").innerText(), report.plan.name);
      assert.equal(await page.locator(".settings-usage-value strong").innerText(), report.day.calls.toLocaleString("zh-CN"));
      await page.screenshot({ path: path.join(output, "settings-plan-usage.png") });
    }
  }
  // 设置区重新设计：10 页共用卡片语言，详情面板按内容高度分布，
  // 版本页两块瓷砖并排且不再拉成整屏空面板；深 / 浅 / 窄屏各留截图。
  await page.goto(base + "/#settings/version");
  await page.locator("[data-server-version]").waitFor();
  const versionLayout = await page.evaluate(() => {
    const card = document.querySelector(".settings-version");
    const rows = [...card.querySelectorAll(".setting-row")];
    const main = document.querySelector("#main");
    return {
      radius: parseFloat(getComputedStyle(card).borderTopLeftRadius),
      cardHeight: card.getBoundingClientRect().height,
      mainHeight: main.getBoundingClientRect().height,
      rowsSideBySide: Math.abs(rows[0].getBoundingClientRect().top -
        rows[1].getBoundingClientRect().top) < 2,
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
    };
  });
  assert.ok(versionLayout.radius >= 16, "Settings cards should use the redesigned radius");
  assert.ok(versionLayout.cardHeight < versionLayout.mainHeight * 0.8,
    "Version card should not stretch into a full-height empty panel");
  assert.ok(versionLayout.rowsSideBySide, "Version rows should sit side by side on desktop");
  assert.equal(versionLayout.overflow, false);
  await page.screenshot({ path: path.join(output, "settings-redesign-version-dark.png") });
  await page.goto(base + "/#settings");
  await page.locator(".settings-grid").waitFor();
  assert.equal(await page.locator(".settings-grid > .settings-card").count(), 7);
  await page.screenshot({ path: path.join(output, "settings-redesign-overview-dark.png") });
  await page.goto(base + "/#settings/profile");
  await page.locator("[data-profile-content]").waitFor();
  await page.screenshot({ path: path.join(output, "settings-redesign-profile-dark.png") });
  await page.goto(base + "/#settings/appearance");
  await page.locator(".theme-options").waitFor();
  await page.screenshot({ path: path.join(output, "settings-redesign-appearance-dark.png") });
  // 滚动条与左上角品牌区跟随主题：三套主题逐一采样滑块变量、主区
  // scrollbar-color、品牌图标资产与字标颜色，断言随主题变化且深色非蓝。
  const readThemeBrandScrollbar = async () => page.evaluate(() => {
    const icon = document.querySelector("#sidebar .brand-mark");
    const caption = document.querySelector("#sidebar .brand-caption");
    const name = document.querySelector("#sidebar .brand-name");
    const main = document.querySelector("#main");
    const norm = value => value.replace(/\s+/g, " ").trim();
    return {
      theme: document.body.dataset.theme,
      thumbVar: norm(getComputedStyle(document.body).getPropertyValue("--scrollbar-thumb")),
      htmlThumbVar: norm(getComputedStyle(document.documentElement).getPropertyValue("--scrollbar-thumb")),
      mainScrollbar: getComputedStyle(main).scrollbarColor,
      mainScrollbarWidth: getComputedStyle(main).scrollbarWidth,
      iconContent: getComputedStyle(icon).content,
      captionColor: getComputedStyle(caption).color,
      captionBg: getComputedStyle(caption).backgroundImage,
      nameColor: getComputedStyle(name).color,
    };
  });
  const rgbOf = value => {
    const nums = (value.match(/[\d.]+/g) || []).map(Number);
    return value.startsWith("color(srgb") ? nums.slice(0, 3).map(n => n * 255) : nums.slice(0, 3);
  };
  const assertNeutral = (value, label) => {
    const [r, g, b] = rgbOf(value);
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 3,
      `${label} should be neutral gray, got ${value}`);
    return [r, g, b];
  };
  const glassSaved = page.waitForResponse(response => response.url().endsWith("/api/workspace") && response.request().method() === "PUT");
  await page.getByRole("button", { name: "玻璃", exact: true }).click();
  assert.ok((await glassSaved).ok());
  await page.waitForFunction(() => document.body.dataset.theme === "glass");
  assert.match(await page.locator(".settings-card").first().evaluate(card => getComputedStyle(card).backdropFilter), /blur/);
  const glassBrand = await readThemeBrandScrollbar();
  assert.equal(glassBrand.theme, "glass");
  assert.match(glassBrand.iconContent, /qiaozora-mono-on-dark\.svg/,
    "Glass brand icon should use the near-white mono variant");
  assert.equal(glassBrand.captionBg, "none",
    "Workspace QIAOZORA caption should not keep the color gradient");
  assert.match(glassBrand.thumbVar, /34%/,
    "Glass scrollbar thumb should be translucent starlight white");
  assert.equal(glassBrand.htmlThumbVar, glassBrand.thumbVar,
    "Viewport scrollbar variable should follow the glass theme");
  assert.equal(glassBrand.mainScrollbarWidth, "thin");
  await page.screenshot({ path: path.join(output, "settings-appearance-glass.png") });
  await page.reload();
  await page.locator(".theme-options").waitFor();
  assert.equal(await page.locator("body").getAttribute("data-theme"), "glass");
  await page.getByRole("button", { name: "浅色", exact: true }).click();
  await page.waitForFunction(() => document.body.dataset.theme === "light");
  await page.goto(base + "/#settings");
  await page.locator(".settings-grid").waitFor();
  const lightBrand = await readThemeBrandScrollbar();
  assert.equal(lightBrand.theme, "light");
  assert.match(lightBrand.iconContent, /qiaozora-mono-on-light\.svg/,
    "Light brand icon should use the near-black mono variant");
  assert.equal(lightBrand.captionBg, "none");
  assert.ok(Math.max(...rgbOf(lightBrand.captionColor)) < 170,
    `Light QIAOZORA caption should be dark gray, got ${lightBrand.captionColor}`);
  assert.ok(Math.max(...rgbOf(lightBrand.nameColor)) < 90,
    `Light brand name should be near-black, got ${lightBrand.nameColor}`);
  assert.equal(lightBrand.htmlThumbVar, lightBrand.thumbVar);
  assert.notEqual(lightBrand.thumbVar, glassBrand.thumbVar,
    "Scrollbar thumb variable should change between light and glass");
  await page.screenshot({ path: path.join(output, "settings-redesign-overview-light.png") });
  await page.goto(base + "/#settings/version");
  await page.locator("[data-server-version]").waitFor();
  await page.screenshot({ path: path.join(output, "settings-redesign-version-light.png") });
  await page.goto(base + "/#settings/appearance");
  await page.getByRole("button", { name: "深色", exact: true }).click();
  await page.waitForFunction(() => document.body.dataset.theme === "dark");
  const darkBrand = await readThemeBrandScrollbar();
  assert.equal(darkBrand.theme, "dark");
  assert.match(darkBrand.iconContent, /qiaozora-mono-on-dark\.svg/,
    "Dark brand icon should use the near-white mono variant");
  assert.equal(darkBrand.captionBg, "none",
    "Dark QIAOZORA caption should not keep the cyan-violet gradient");
  assertNeutral(darkBrand.captionColor, "Dark QIAOZORA caption");
  assert.ok(Math.min(...rgbOf(darkBrand.nameColor)) > 220,
    `Dark brand name should be near-white, got ${darkBrand.nameColor}`);
  const darkThumb = assertNeutral(darkBrand.mainScrollbar, "Dark scrollbar thumb");
  assert.ok(darkThumb[2] - darkThumb[0] <= 3,
    `Dark scrollbar thumb should not be blue, got ${darkBrand.mainScrollbar}`);
  assert.equal(darkBrand.htmlThumbVar, darkBrand.thumbVar,
    "Viewport scrollbar variable should follow the dark theme");
  assert.notEqual(darkBrand.thumbVar, lightBrand.thumbVar,
    "Scrollbar thumb variable should change between dark and light");
  assert.notEqual(darkBrand.thumbVar, glassBrand.thumbVar,
    "Scrollbar thumb variable should change between dark and glass");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/#settings/version");
  await page.locator("[data-server-version]").waitFor();
  assert.equal(await page.evaluate(() =>
    document.documentElement.scrollWidth > innerWidth + 1), false,
    "Settings version page should not overflow horizontally on narrow screens");
  await page.screenshot({ path: path.join(output, "settings-redesign-version-mobile-390.png") });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(base + "/#settings/version");
  await page.locator("[data-server-version]").waitFor();
  await page.reload();
  await settingsSidebar.waitFor();
  assert.equal(await settingsResize.getAttribute("aria-valuenow"), String(settingsWidth));
  assert.equal(await settingsSidebar.locator('[aria-current="page"]').getAttribute("href"), "#settings/version");
  await page.keyboard.press("Escape");
  await settingsSidebar.waitFor({ state: "hidden" });
  await page.goto(base + "/#more");
  assert.equal(await page.locator("body").getAttribute("data-theme"), "dark");
  await openCreationLink(projectsLink);
  await page.locator(".prompt-project-card").first().waitFor();
  await page.screenshot({ path: path.join(output, "prompt-projects-dark.png") });
  await page.goto(base + releaseProject);
  await page.locator("#prompt-project-title").filter({ hasText: "产品发布素材" }).waitFor();
  await page.screenshot({ path: path.join(output, "prompt-project-dark.png") });
  await openCreationLink(creationNewChat);
  await page.locator(".new-chat-start").waitFor();
  await noChatRails();
  await page.screenshot({ path: path.join(output, "new-conversation-dark.png") });
  await sidebarToggle.click();
  await waitDesktopSidebar(false);
  await page.screenshot({ path: path.join(output, "sidebar-collapsed-dark.png"), style: "#toast { visibility: hidden }" });
  await sidebarToggle.click();
  await waitDesktopSidebar(true);
  await page.goto(base + "/#chat/" + olderSessionId);
  await page.locator("#messages .message").nth(3).waitFor();
  assert.equal(await page.locator("body").getAttribute("data-theme"), "dark");
  await page.screenshot({ path: path.join(output, "sidebar-dark-desktop.png"), style: "#toast { visibility: hidden }" });
  await openQuickSearch();
  await quickInput.fill("椰风计划");
  await quickResults.getByRole("option", { name: /整理产品方案.*椰风计划/ }).waitFor();
  await page.screenshot({ path: path.join(output, "quick-search-dark.png") });
  await quickInput.press("Escape");
  await hoverHomeFrom("#chat/" + olderSessionId);
  await homeSidebarSearch.click();
  await sidebarSearchDialog.waitFor();
  await page.screenshot({ path: path.join(output, "home-sidebar-search-dark.png") });
  await quickInput.press("Escape");

  await openCreationLink(creationNewChat);
  await page.locator(".new-chat-start").waitFor();
  const resizeHandle = page.getByRole("separator", { name: "调整侧边栏宽度", exact: true });
  const storedSidebarWidth = () => page.evaluate(() => localStorage.getItem("zhizuotai.sidebar.width.v1"));
  const dragSidebarTo = async (x, release = true) => {
    await page.waitForFunction(() => {
      const handle = document.querySelector("[data-sidebar-resize]");
      const sidebar = document.querySelector("#sidebar");
      return [handle, sidebar].every(element =>
        element && !element.getAnimations().some(animation => animation.pending || animation.playState === "running"));
    });
    const box = await resizeHandle.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(Math.round(box.x + box.width / 2), y);
    await page.mouse.down();
    assert.ok(await page.locator("body").evaluate(element => element.classList.contains("sidebar-resizing")), "Pointer must start on the resize handle");
    await page.mouse.move(x, y, { steps: 5 });
    if (release) await page.mouse.up();
  };
  assert.equal(await resizeHandle.evaluate(element => getComputedStyle(element).cursor), "col-resize");
  await page.locator("#message-input").fill("拖动侧栏时保留的草稿");
  await dragSidebarTo(700);
  await waitDesktopSidebar(true, 400);
  await dragSidebarTo(120);
  await waitDesktopSidebar(true, 180);
  await dragSidebarTo(285, false);
  await waitDesktopSidebar(true, 285);
  assert.equal(await storedSidebarWidth(), "180");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await waitDesktopSidebar(true, 180);
  await resizeHandle.press("ArrowRight");
  await waitDesktopSidebar(true, 190);
  assert.equal(await resizeHandle.getAttribute("aria-valuenow"), "190");
  await dragSidebarTo(335, false);
  await waitDesktopSidebar(true, 335);
  assert.equal(await page.locator("#message-input").inputValue(), "拖动侧栏时保留的草稿");
  assert.equal(await page.locator(".workspace").evaluate(element => getComputedStyle(element).transitionDuration), "0s");
  await page.mouse.up();
  assert.equal(await storedSidebarWidth(), "335");
  await page.locator("#message-input").fill("");
  await page.mouse.move(700, 40);
  assert.equal(await resizeHandle.evaluate(element => getComputedStyle(element, "::before").content), "none");
  await page.screenshot({ path: path.join(output, "sidebar-resized-dark.png") });

  await sidebarToggle.click();
  await waitDesktopSidebar(false);
  await resizeHandle.waitFor({ state: "hidden" });
  await sidebarToggle.click();
  await waitDesktopSidebar(true, 335);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".new-chat-start").waitFor();
  await waitDesktopSidebar(true, 335);
  await page.setViewportSize({ width: 800, height: 900 });
  await waitDesktopSidebar(true, 320);
  assert.equal(await storedSidebarWidth(), "335");
  assert.ok(await page.locator(".main").evaluate(element => element.scrollWidth <= element.clientWidth));
  await page.setViewportSize({ width: 390, height: 844 });
  await resizeHandle.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1440, height: 960 });
  await waitDesktopSidebar(true, 335);

  await selectTheme("浅色");
  await homeNav.hover();
  await homeSidebar.waitFor();
  for (const panel of [page.locator("#sidebar"), homeSidebar]) {
    assert.ok(await panel.evaluate(element => {
      const style = getComputedStyle(element);
      return style.colorScheme === "light" && (style.backgroundColor.match(/\d+/g) || []).slice(0, 3).every(channel => Number(channel) >= 220);
    }));
  }
  await page.screenshot({ path: path.join(output, "settings-sidebars-light.png") });
  await selectTheme("系统");
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await page.waitForFunction(mode => document.body.dataset.theme === mode, colorScheme);
    assert.equal(await themeChoices.getByRole("button", { name: "系统", exact: true }).getAttribute("aria-pressed"), "true");
  }
  await page.screenshot({ path: path.join(output, "workbench-theme-system.png") });
  await selectTheme("浅色");
  await page.emulateMedia({ colorScheme: null });
  await page.goto(base + "/#chat/" + olderSessionId);
  await page.locator("#messages .message").nth(3).waitFor();
  await conversationActions.locator("summary").click();
  const [unpinSaved] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith("/api/workspace") && response.request().method() === "PUT"),
    conversationActions.getByRole("button", { name: "取消置顶", exact: true }).click(),
  ]);
  assert.ok(unpinSaved.ok());
  assert.equal(await pinnedGroup.count(), 0);
  assert.equal(await page.locator('#chat-session-list a[href="#chat/' + olderSessionId + '"]').count(), 1);
  await logout();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const method of ["账号密码", "邮箱密码"]) {
      await page.getByRole("tab", { name: method, exact: true }).click();
      assert.ok(await modal.evaluate(element => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().width <= innerWidth), "Login must fit width " + width);
    }
    assert.match(await modal.locator(".auth-brand").innerText(), /宙桥\s+QIAOZORA/);
    await modal.locator(".auth-brand img").evaluate(logo => logo.decode());
    await page.screenshot({ path: path.join(output, "login-mobile-" + width + ".png") });
    await page.getByRole("button", { name: "去注册", exact: true }).click();
    assert.ok(await modal.evaluate(element => element.scrollWidth <= element.clientWidth));
    await page.screenshot({ path: path.join(output, "register-mobile-" + width + ".png") });
    await page.getByRole("button", { name: "去登录", exact: true }).click();
  }
  const settingsContext = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const settingsPage = await settingsContext.newPage();
  settingsPage.on("pageerror", error => errors.push(error.message));
  try {
    const signIn = async (account, password) =>
      assert.equal((await settingsContext.request.post(base + "/api/login", { data: { account, password } })).status(), 200);
    await signIn("admin", password);
    await settingsPage.goto(base + "/#settings");
    await settingsPage.waitForFunction(() => !document.body.classList.contains("server-locked"));
    const languagePicker = settingsPage.locator("#interface-language");
    const backupDownload = settingsPage.waitForEvent("download");
    await settingsPage.getByRole("button", { name: "工作空间备份", exact: true }).click();
    const backup = JSON.parse(await readFile(await (await backupDownload).path(), "utf8"));
    assert.ok(backup.prompts.some(prompt => prompt.title === "原有工作空间记录"));
    delete backup.settings.language;
    const savedLanguage = value => settingsPage.waitForFunction(async expected => {
      const result = await (await fetch("/api/workspace", { cache: "no-store" })).json();
      return result.state?.settings.language === expected;
    }, value, { polling: 150 });

    await languagePicker.selectOption("en");
    await settingsPage.getByRole("heading", { name: "General settings", exact: true }).waitFor();
    await settingsPage.getByRole("heading", { name: "Data management", exact: true }).waitFor();
    await settingsPage.getByRole("link", { name: "Recycle bin", exact: true }).waitFor();
    assert.equal(await settingsPage.locator("html").getAttribute("lang"), "en");
    assert.equal(await settingsPage.getByRole("combobox", { name: "Choose language", exact: true }).inputValue(), "en");
    assert.ok(await settingsPage.locator("#sidebar").getByRole("link", { name: "Settings", exact: true }).isVisible());
    assert.ok(await settingsPage.getByRole("heading", { name: "Account and security", exact: true }).isVisible());
    assert.ok(await settingsPage.getByRole("button", { name: "Edit profile", exact: true }).isVisible());
    await savedLanguage("en");
    await settingsPage.reload();
    await settingsPage.getByRole("heading", { name: "General settings", exact: true }).waitFor();
    assert.equal(await languagePicker.inputValue(), "en");
    await settingsPage.locator('#sidebar nav a[href="#home"]').click();
    await settingsPage.getByRole("heading", { name: "Home", exact: true }).waitFor();
    await settingsPage.locator("#home-sidebar").getByText("宙桥 QIAOZORA", { exact: true }).waitFor();
    assert.equal(await settingsPage.getByRole("region", { name: "Pending tasks", exact: true }).count(), 0);
    assert.equal(await settingsPage.getByRole("region", { name: "Recent conversations", exact: true }).count(), 0);
    await settingsPage.locator('#sidebar a[href="#creation"]').click();
    await settingsPage.getByRole("heading", { name: "AI Studio", exact: true }).waitFor();
    await settingsPage.getByRole("complementary", { name: "AI Studio sidebar", exact: true })
      .getByRole("link", { name: "AI chat", exact: true }).waitFor();
    await settingsPage.getByRole("button", { name: "Image Generation", exact: true }).waitFor();
    await settingsPage.locator('#sidebar a[href="#data-center"]').hover();
    await settingsPage.getByRole("complementary", { name: "Data center sidebar", exact: true })
      .getByRole("link", { name: "Model usage", exact: true }).waitFor();
    await settingsPage.locator('#sidebar a[href="#automation"]').hover();
    await settingsPage.getByRole("complementary", { name: "Automation sidebar", exact: true })
      .getByRole("link", { name: "Computer", exact: true }).click();
    await assertUtilityHub(settingsPage, "computer", "Computer");
    await settingsPage.locator('#sidebar a[href="#more"]').click();
    await assertMoreComingSoon(settingsPage, "Coming soon");
    assert.equal(await settingsPage.locator('#sidebar a[href="#connectors"]').getAttribute("aria-label"), "Connectors");
    assert.equal(await settingsPage.locator('#sidebar a[href="#plugins"]').getAttribute("aria-label"), "Plugin extensions");
    await settingsPage.goto(base + "/#new-chat");
    await settingsPage.getByRole("heading", { name: "What would you like to chat about?", exact: true }).waitFor();
    assert.equal(await settingsPage.locator("#message-input").getAttribute("placeholder"), "Ask a question or describe what you want to do…");
    await settingsPage.locator('#sidebar nav a[href="#home"]').hover();
    await settingsPage.getByRole("complementary", { name: "Home sidebar", exact: true })
      .getByRole("button", { name: "New chat", exact: true }).hover();
    await settingsPage.getByRole("complementary", { name: "New chat sidebar", exact: true })
      .getByRole("button", { name: "New chat", exact: true }).waitFor();
    await settingsPage.goto(base + "/#chat/" + olderSessionId);
    const localizedRow = settingsPage.locator('[data-chat-session="' + olderSessionId + '"]');
    const title = await localizedRow.locator(".chat-session-copy strong").textContent();
    await localizedRow.locator("summary").click();
    assert.equal(await localizedRow.locator("summary").getAttribute("aria-label"), "Conversation actions for " + title);
    await localizedRow.getByRole("button", { name: "Rename conversation", exact: true }).waitFor();
    assert.equal(await settingsPage.locator(".chat-header .row-actions").count(), 0);
    await settingsPage.keyboard.press("Escape");
    await settingsPage.goto(base + "/#settings");
    const backupChooser = settingsPage.waitForEvent("filechooser");
    await settingsPage.getByRole("button", { name: "Restore workspace backup", exact: true }).click();
    await (await backupChooser).setFiles({ name: "workspace.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
    await settingsPage.getByRole("heading", { name: "Restore this workspace backup?", exact: true }).waitFor();
    await settingsPage.getByRole("button", { name: "Replace and restore", exact: true }).click();
    await settingsPage.getByText("Workspace restore submitted; syncing", { exact: true }).waitFor();
    assert.equal(await languagePicker.inputValue(), "en");
    await languagePicker.selectOption("zh-CN");
    await savedLanguage("zh-CN");
    await settingsPage.getByRole("heading", { name: "常规设置", exact: true }).waitFor();
    await languagePicker.selectOption("en");
    await savedLanguage("en");
    await signIn("bob", bobPassword);
    await settingsPage.reload();
    await settingsPage.waitForFunction(() => document.querySelector("[data-current-account]")?.textContent === "bob" &&
      !document.body.classList.contains("server-locked"));
    assert.equal(await languagePicker.inputValue(), "zh-CN");
    await settingsPage.goto(base + "/#home");
    assert.equal(await settingsPage.getByRole("region", { name: "待办任务", exact: true }).count(), 0);
    assert.equal(await settingsPage.getByRole("region", { name: "最近对话", exact: true }).count(), 0);
    await settingsPage.goto(base + "/#todo");
    await settingsPage.getByRole("button", { name: "新建任务", exact: true }).click();
    const task = settingsPage.locator("#todo-form");
    await task.getByLabel("任务名称", { exact: true }).fill("首页联调待办");
    await task.getByLabel("截止日期", { exact: true }).fill("2024-06-20");
    await task.getByRole("button", { name: "保存任务", exact: true }).click();
    await settingsPage.getByRole("button", { name: "编辑任务：首页联调待办", exact: true }).click();
    await task.getByLabel("任务名称", { exact: true }).fill("首页联调待办已编辑");
    await task.getByRole("button", { name: "保存任务", exact: true }).click();
    await settingsPage.locator(".todo-item h2", { hasText: "首页联调待办已编辑" }).waitFor();
    await settingsPage.waitForFunction(async () => {
      const result = await (await fetch("/api/workspace", { cache: "no-store" })).json();
      return result.state?.todos?.some(item => item.title === "首页联调待办已编辑");
    }, undefined, { polling: 150 });
  } finally { await settingsContext.close(); }
  assert.deepEqual(fullbleedFailures, [], "Full-bleed sweep failures:\n" + fullbleedFailures.join("\n"));
  assert.deepEqual(errors, []);
  console.log("Home passed: first sidebar entry, shortcuts, search, new chat, removed recent/task panels, isolated tasks, language, desktop and narrow layouts, and the model usage route.");
  console.log("Page sidebars passed: global Home, AI Studio, Automation and Data center hover, retained focus and drafts, pinned panel restoration, separate widths, and keyboard and mobile drawer access.");
  console.log("Data center passed: navigation above More, real conversation counts, both chart ranges, a JSON backup, and narrow layouts.");
  console.log("Projects passed: sidebar order, icon rail and mobile navigation, legacy links, create, search, reusable prompts, draft to chat, rename, safe deletion, reload, and account isolation.");
  console.log("Computer and More passed: placeholder-only content, navigation, both themes, localization and narrow screens. The plugin navigation label opens the existing plugin catalog.");
  console.log("Standalone new conversation passed: centered composer without shortcut buttons, separate draft from AI chat, sidebar hover labels, both themes, and 320/390px layouts.");
  console.log("Quick search passed: keyboard navigation, IME, scopes, content matches, creation commands, restored focus, and mobile layout.");
  console.log("Sidebar resize passed: live pointer movement, width limits, keyboard and Escape, retained draft, reload and responsive preferences.");
  console.log("Sidebar verification passed: logo toggle, desktop icon rail, keyboard and pointer navigation, retained drafts, mobile drawer focus, and searchable pinned conversations inside chat.");
  console.log("Task and plugin catalog checks passed: navigation order, help relocation, create/edit/complete/filter/delete, real connection entry, masked credentials, empty account catalog and mobile layouts.");
  console.log("Personal profile and account security passed: avatar chooser, saved photo and bio after reload, email and phone changes, password confirmation, session and history dialogs, account closure, account switching and responsive settings.");
  console.log("Data management passed: history moved to Settings, conversation recovery, retention dates and narrow layout.");
  console.log("General settings passed: removed workspace counts, switched display language, saved across reload, downloaded a JSON backup, and restored it using the renamed controls.");
  console.log("Settings sections passed: grouped navigation, resize persistence, mobile drawer, dedicated pages, shared notification preferences and live account usage.");
  console.log("Plan and quota passed: global sidebar trigger, compact anchored popup, real plan, budget, upgrade, cross-page hover, Escape and narrow layouts.");
  console.log("Navigation and conversation history passed: removed sidebar note, primary new conversation, retained drafts, unique session entries, body search, continue/export/reload, and mobile navigation. QIAOZORA homepage, model ecosystem and authentication passed, including recovery guidance, clear unavailable SMS state and account-only remembering: three login methods, registration, account/email login, legacy data, account isolation, password visibility, keyboard tabs, and 320/390px layouts.");
} catch (error) {
  console.log("::error title=auth-ui-check::" + String(error?.stack || error).slice(0, 3000).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A"));
  throw error;
} finally {
  if (browser) await browser.close();
  if (child.exitCode === null && child.signalCode === null) { const stopped = once(child, "exit"); child.kill(); await stopped; }
  await rm(directory, { recursive: true, force: true });
}
