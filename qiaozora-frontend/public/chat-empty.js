/* 聊天空状态增强：时段问候、当前模型副标题。
   增强 .chat-welcome 与新对话页 .new-chat-heading（同一问候胶囊），
   不新增数据存储；空状态重渲染后由 MutationObserver 重新挂载。 */

const app = document.querySelector("#app");
const en = () => document.documentElement.lang?.toLowerCase().startsWith("en");
const copy = {
  greeting: ["夜深了", "早上好", "上午好", "中午好", "下午好", "晚上好"],
  greetingEn: ["Up late", "Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening"],
};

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

function greetingCapsule() {
  const greet = document.createElement("p");
  greet.className = "chat-welcome-greeting";
  greet.textContent = greeting();
  return greet;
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
    heading.before(greetingCapsule());
    const sub = document.createElement("p");
    sub.className = "chat-welcome-subtitle";
    sub.textContent = subtitle(welcome);
    heading.after(sub);
  }
  // 新对话页标题上方与聊天空状态一模一样：同一 hero 标记（app.js
  // chatHeroMark）加同一时段问候胶囊。
  for (const heading of app.querySelectorAll(".new-chat-heading:not([data-enhanced])")) {
    heading.dataset.enhanced = "true";
    heading.querySelector("h1")?.before(greetingCapsule());
  }
}

new MutationObserver(enhance).observe(app, { childList: true, subtree: true });
enhance();
