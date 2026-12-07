/* 工作台首页增强：问候、快捷提问、今日概览、更多常用功能、面板筛选。
   只增强首页 DOM，复用现有真实入口（新对话、任务编辑、各功能页路由），
   不新增数据存储；首页重渲染后由 MutationObserver 重新挂载。 */

const app = document.querySelector("#app");

const extraShortcuts = [
  ["models", "模型广场", "orbit", "purple", "浏览已接入的模型"],
  ["creation", "AI 创作", "pen", "blue", "文案、图像与视频脚本"],
  ["data-center", "数据中心", "layers", "cyan", "用量与活动概览"],
  ["plugins", "插件扩展", "puzzle", "green", "给对话加工具能力"],
];
const shortcutNotes = {
  chat: "和已接入的模型对话",
  projects: "按项目整理提示词",
  workflows: "定时与自动运行",
  knowledge: "文件与资料归档",
};
const chips = [
  ["写文案", "帮我写一份文案："],
  ["写代码", "帮我写一段代码："],
  ["做分析", "帮我分析一下："],
  ["出方案", "帮我做一个方案："],
  ["翻译润色", "帮我翻译并润色："],
];

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("zh-CN", {
    hour: "numeric", hour12: false, timeZone: "Asia/Shanghai",
  }).format(new Date()));
  if (hour < 6) return "夜深了";
  if (hour < 9) return "早上好";
  if (hour < 12) return "上午好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

const iconPaths = {"orbit": "<circle cx=\"12\" cy=\"12\" r=\"8\"/><path d=\"M4.8 15.4C2 17.7 8 17 13.7 13.7 19.3 10.4 23 5.5 19 7.1\"/><circle cx=\"12\" cy=\"12\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/>", "pen": "<path d=\"m16 3 5 5-12 12-6 1 1-6L16 3Zm-3 3 5 5M3 21l3-3\"/>", "layers": "<path d=\"m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5\"/>", "puzzle": "<path d=\"M8 3H3v5a3 3 0 1 1 0 6v7h7a3 3 0 1 1 6 0h5v-7a3 3 0 1 0 0-6V3h-7a3 3 0 1 1-6 0Z\"/>", "arrow": "<path d=\"M4 12h16m-6-6 6 6-6 6\"/>", "chat": "<path d=\"M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0Z\"/><path d=\"M7 9h9M7 13h6\"/>", "list": "<path d=\"M9 5h12M9 12h12M9 19h12M3 5h.01M3 12h.01M3 19h.01\"/>", "chart": "<path d=\"M4 3v17h17M8 15v-4M13 15V7M18 15V4\"/>"};
function iconGlyph(name) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${iconPaths[name] || ""}</svg>`;
}

let pendingHomeQuestion = "";

function askHome(text, form) {
  const start = app.querySelector('.home-hero [data-action="new-chat"]');
  const feedback = form?.querySelector(".home-quick-feedback");
  if (!start) {
    if (feedback) {
      feedback.textContent = "未能打开新对话，问题已保留在输入框中，请重试。";
      feedback.hidden = false;
    }
    form?.elements.quick.focus();
    return;
  }
  pendingHomeQuestion = text;
  start.click();
  let tries = 0;
  const fill = () => {
    const input = document.querySelector("#message-input");
    if (input) {
      pendingHomeQuestion = "";
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      input.form?.requestSubmit();
      return;
    }
    if (++tries < 40) setTimeout(fill, 100);
    else if (pendingHomeQuestion === text) location.hash = "#home";
  };
  fill();
}

function enhanceHero(hero) {
  const content = hero.querySelector(".home-hero-content");
  if (!content || content.querySelector(".home-quick")) return;
  const name = app.querySelector("[data-home-name]")?.textContent?.trim();
  const title = content.querySelector("h1");
  if (title) {
    const line = document.createElement("p");
    line.className = "home-greeting";
    line.textContent = name ? `${greeting()}，${name}。今天想让哪个模型帮你？` : `${greeting()}。今天想让哪个模型帮你？`;
    title.after(line);
  }
  const form = document.createElement("form");
  form.className = "home-quick";
  form.innerHTML = `
    <input type="text" name="quick" maxlength="20000" autocomplete="off"
      placeholder="直接提问，Enter 发送到新对话…" aria-label="快捷提问">
    <button type="submit" class="home-quick-send">发送</button>
    <p class="home-quick-feedback" role="status" hidden></p>`;
  form.addEventListener("submit", event => {
    event.preventDefault();
    const text = form.elements.quick.value.trim();
    if (text) askHome(text, form);
  });
  content.append(form);
  if (pendingHomeQuestion) {
    form.elements.quick.value = pendingHomeQuestion;
    const feedback = form.querySelector(".home-quick-feedback");
    feedback.textContent = "未能打开新对话，问题已保留在输入框中，请重试。";
    feedback.hidden = false;
    pendingHomeQuestion = "";
  }
  const chipRow = document.createElement("div");
  chipRow.className = "home-chips";
  for (const [label, prefix] of chips) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "home-chip";
    chip.textContent = label;
    chip.addEventListener("click", () => {
      const input = form.elements.quick;
      input.value = prefix;
      input.focus();
    });
    chipRow.append(chip);
  }
  content.append(chipRow);
}

function enhanceOverview(main) {
  if (main.querySelector(".home-overview")) return;
  const columns = main.querySelector(".home-columns");
  const total = name => {
    const value = Number(columns?.dataset[name]);
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  };
  const conversationTotal = total("homeConversationTotal");
  const pendingTotal = total("homePendingTotal");
  const overdue = total("homeOverdueTotal");
  const stats = [
    ["chat", "blue", conversationTotal, "未归档真实对话", "#tasks"],
    ["list", "green", pendingTotal, overdue ? `待办任务 · ${overdue} 已逾期` : "待办任务", "#todo"],
    ["orbit", "purple", "广场", "模型广场", "#models"],
    ["chart", "cyan", "用量", "模型用量与额度", "#usage"],
  ];
  const strip = document.createElement("section");
  strip.className = "home-overview";
  strip.setAttribute("aria-label", "今日概览");
  strip.innerHTML = stats.map(([glyph, tone, value, label, href]) => `
    <a class="home-stat home-tone-${tone}" href="${href}">
      <span class="home-stat-icon">${iconGlyph(glyph) || "•"}</span>
      <span class="home-stat-copy"><strong>${value}</strong><small>${label}</small></span>
    </a>`).join("");
  main.querySelector(".home-hero")?.after(strip);
}

function enhanceShortcuts(main) {
  const grid = main.querySelector(".home-shortcut-grid");
  if (!grid || grid.dataset.enhanced) return;
  grid.dataset.enhanced = "1";
  for (const card of grid.querySelectorAll(".home-shortcut")) {
    const id = card.getAttribute("href")?.slice(1);
    const note = shortcutNotes[id];
    const strong = card.querySelector("strong");
    if (note && strong && !card.querySelector("small")) {
      const copy = document.createElement("span");
      copy.className = "home-shortcut-copy";
      strong.replaceWith(copy);
      copy.append(strong);
      const small = document.createElement("small");
      small.textContent = note;
      small.setAttribute("aria-hidden", "true");
      copy.append(small);
    }
  }
  for (const [id, label, glyph, tone, note] of extraShortcuts) {
    if (grid.querySelector(`a[href="#${id}"]`)) continue;
    const card = document.createElement("a");
    card.className = `home-shortcut-extra home-tone-${tone}`;
    card.href = `#${id}`;
    card.innerHTML = `
      <span class="home-shortcut-icon">${iconGlyph(glyph)}</span>
      <span class="home-shortcut-copy"><strong>${label}</strong><small aria-hidden="true">${note}</small></span>
      ${iconGlyph("arrow")}`;
    grid.append(card);
  }
}

function enhancePanels(main) {
  for (const panel of main.querySelectorAll(".home-panel")) {
    const header = panel.querySelector("header");
    if (!header || header.querySelector(".home-panel-tools")) continue;
    const tools = document.createElement("div");
    tools.className = "home-panel-tools";
    const isPending = panel.querySelector("#home-pending-title");
    if (isPending && !panel.querySelector('[data-action="new-todo"]')) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "btn btn-tinted";
      add.dataset.action = "new-todo";
      add.textContent = "新建任务";
      tools.append(add);
    }
    const rows = panel.querySelectorAll(".home-row");
    if (rows.length > 1) {
      const filter = document.createElement("input");
      filter.type = "search";
      filter.className = "home-filter";
      filter.placeholder = "筛选…";
      filter.setAttribute("aria-label", "筛选本面板内容");
      filter.addEventListener("input", () => {
        const query = filter.value.trim().toLowerCase();
        let visible = 0;
        for (const row of panel.querySelectorAll(".home-row")) {
          const hit = !query || row.textContent.toLowerCase().includes(query);
          row.hidden = !hit;
          if (hit) visible++;
        }
        let empty = panel.querySelector(".home-filter-empty");
        if (!visible && query) {
          if (!empty) {
            empty = document.createElement("p");
            empty.className = "home-filter-empty";
            empty.textContent = "没有匹配的内容";
            panel.append(empty);
          }
          empty.hidden = false;
        } else if (empty) empty.hidden = true;
      });
      tools.append(filter);
    }
    if (tools.children.length) header.append(tools);
  }
}

function enhance() {
  const main = app?.querySelector(".main-home");
  const hero = main?.querySelector(".home-hero");
  if (!main || !hero) return;
  enhanceHero(hero);
  enhanceOverview(main);
  enhanceShortcuts(main);
  enhancePanels(main);
}

if (app) {
  new MutationObserver(() => enhance()).observe(app, { childList: true, subtree: true });
  enhance();
}
