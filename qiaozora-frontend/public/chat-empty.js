/* 聊天空状态增强：时段问候、当前模型副标题、快捷提问卡。
   只增强 .chat-welcome 区域，复用真实输入框，不新增数据存储；
   空状态重渲染后由 MutationObserver 重新挂载。 */

const app = document.querySelector("#app");
const en = () => document.documentElement.lang?.toLowerCase().startsWith("en");
const copy = {
  greeting: ["夜深了", "早上好", "上午好", "中午好", "下午好", "晚上好"],
  greetingEn: ["Up late", "Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening"],
  starters: [
    ["pen", "tone-purple", "写文案", "帮我写一份新品发布文案", "Write copy", "Draft a product launch post for me"],
    ["code", "tone-blue", "写代码", "帮我写一个数据去重函数", "Write code", "Write a data deduplication function"],
    ["chart", "tone-pink", "做分析", "分析这组数据的趋势", "Analyze", "Analyze the trends in this data"],
    ["layers", "tone-orange", "出方案", "给我一份活动策划方案", "Plan", "Give me an event planning proposal"],
  ],
};
const iconPaths = {
  pen: '<path d="m16 3 5 5-12 12-6 1 1-6L16 3Zm-3 3 5 5M3 21l3-3"/>',
  code: '<path d="m7 6-5 6 5 6M17 6l5 6-5 6M14 3l-4 18"/>',
  chart: '<path d="M4 3v17h17M8 15v-4M13 15V7M18 15V4"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
};
const glyph = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai", hour: "numeric", hourCycle: "h23",
  }).format(new Date()));
  const index = hour < 5 ? 0 : hour < 9 ? 1 : hour < 12 ? 2 : hour < 14 ? 3 : hour < 18 ? 4 : 5;
  return (en() ? copy.greetingEn : copy.greeting)[index];
}

function subtitle(welcome) {
  const mode = welcome.querySelector(".chat-hero")?.dataset.mode || "single";
  const titleText = document.querySelector("#chat-title-members")?.textContent?.trim() || "";
  if (mode !== "single") {
    const count = titleText.match(/\d+/)?.[0];
    if (count) return en() ? `${count} members ready` : `${count} 位成员已就绪`;
    return en() ? "Add members to get started" : "添加成员后随时开始";
  }
  if (titleText) return en() ? `I'm ${titleText}, ready when you are` : `我是 ${titleText}，随时开始`;
  return en() ? "Pick a model to get started" : "选择模型后随时开始";
}

function enhance() {
  for (const welcome of app.querySelectorAll(".chat-welcome:not([data-enhanced])")) {
    welcome.dataset.enhanced = "true";
    const hero = welcome.querySelector(".chat-hero");
    if (hero && !hero.querySelector(".chat-hero-orbit-inner")) {
      const inner = document.createElement("div");
      inner.className = "chat-hero-orbit chat-hero-orbit-inner";
      hero.prepend(inner);
    }
    const heading = welcome.querySelector("h2");
    if (!heading) continue;
    const greet = document.createElement("p");
    greet.className = "chat-welcome-greeting";
    greet.textContent = greeting();
    heading.before(greet);
    const sub = document.createElement("p");
    sub.className = "chat-welcome-subtitle";
    sub.textContent = subtitle(welcome);
    heading.after(sub);
    const group = document.createElement("div");
    group.className = "chat-quick-prompts";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", en() ? "Quick prompts" : "快捷提问");
    for (const [name, tone, label, prompt, labelEn, promptEn] of copy.starters) {
      const text = en() ? promptEn : prompt;
      const card = document.createElement("button");
      card.type = "button";
      card.className = "chat-starter";
      card.setAttribute("aria-label", `${en() ? labelEn : label}：${text}`);
      card.innerHTML = `<span class="chat-starter-icon ${tone}" aria-hidden="true">${glyph(name)}</span>
        <span class="chat-starter-text"><strong></strong><small></small></span>`;
      card.querySelector("strong").textContent = en() ? labelEn : label;
      card.querySelector("small").textContent = text;
      card.addEventListener("click", () => {
        const input = document.querySelector("#message-input");
        if (!input) return;
        input.value = text;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
      group.append(card);
    }
    welcome.append(group);
  }
}

new MutationObserver(enhance).observe(app, { childList: true, subtree: true });
enhance();
