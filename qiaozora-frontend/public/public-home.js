import { escapeHtml as e } from "./core.js";
import { PRODUCT_NAME, productIcon, productWordmark } from "./brand.js";
import { modelBrandImage } from "./model-brand.js";
import { MODEL_ORBITS, MODEL_UNIVERSE } from "./model-universe.js";

const modelById = new Map(MODEL_UNIVERSE.map(model => [model.id, model]));
const orbitById = new Map(MODEL_ORBITS.map(orbit => [orbit.id, orbit]));
const speeds = [0.5, 1, 2];
const fullCircle = Math.PI * 2;
const arrow = '<span aria-hidden="true">↗</span>';
const wordmark = productIcon("atlas-brand-icon") + `<span>${productWordmark}</span>`;
const defaultSubtitle = "探索来自全球的对话、推理、图像与视频模型，在一个工作空间里把想法变成作品。";
const modelImage = model => '<img src="' + e(modelBrandImage(model.brand)) + '" alt="" width="32" height="32">';

function nodeMarkup(model) {
  return `<button type="button" class="orbit-node" data-model="${model.id}" data-orbit="${model.orbit}"
    aria-label="${e(model.name + " · " + model.provider)}" aria-pressed="false">
    <span class="orbit-avatar">${modelImage(model)}</span><span class="orbit-node-name" aria-hidden="true">${e(model.name)}</span></button>`;
}
function cardMarkup(model) {
  return `<button type="button" class="atlas-model" data-model="${model.id}" data-orbit="${model.orbit}" data-from-directory>
    <span class="atlas-model-icon">${modelImage(model)}</span>
    <span class="atlas-model-identity"><strong>${e(model.name)}</strong><small>${e(model.provider)}</small></span>
    <span class="atlas-model-arrow" aria-hidden="true">↗</span></button>`;
}
function homeMarkup() {
  return `<a class="atlas-skip" href="#public-main" data-section="public-main">跳到主要内容</a>
  <header class="atlas-header"><div class="atlas-header-inner">
    <a class="atlas-brand" href="#public-main" data-section="public-main" aria-label="宙桥 QIAOZORA 首页">${wordmark}</a>
    <nav class="atlas-nav" aria-label="官网导航">
      <a href="#model-orbit" data-section="model-orbit">模型宇宙</a>
      <a href="#model-directory" data-section="model-directory">模型目录</a>
      <a href="#work-space" data-section="work-space">工作空间</a>
    </nav>
    <div class="atlas-account">
      <button id="public-login" class="atlas-button atlas-button-quiet" type="button" data-portal="login">登录</button>
      <button id="public-register" class="atlas-button atlas-button-primary" type="button" data-portal="register">开始使用 ${arrow}</button>
    </div>
  </div></header>
  <main id="public-main" class="atlas-main" tabindex="-1">
    <section class="atlas-hero" aria-labelledby="atlas-title">
      <div class="atlas-hero-grid" aria-hidden="true"></div>
      <p class="atlas-eyebrow"><span aria-hidden="true"></span>全球 AI 模型生态</p>
      <h1 id="atlas-title">让全球 AI 模型<br><em>在宙桥相遇</em></h1>
      <p class="atlas-subtitle">${defaultSubtitle}</p>
      <div class="atlas-hero-actions">
        <a class="atlas-button atlas-button-primary" href="#model-orbit" data-section="model-orbit">探索模型宇宙 <span aria-hidden="true">↓</span></a>
        <button class="atlas-button atlas-button-outline" type="button" data-portal="enter">进入工作台 ${arrow}</button>
      </div>
      <p class="atlas-connection" role="status" hidden></p>
    </section>
    <section class="atlas-orbit" id="model-orbit" aria-labelledby="orbit-title">
      <header class="atlas-orbit-header">
        <div><h2 id="orbit-title" tabindex="-1">模型小宇宙</h2>
          <p>${MODEL_ORBITS.length} 层生态环 · ${MODEL_UNIVERSE.length} 个模型家族</p></div>
        <div class="orbit-controls" role="group" aria-label="轨道控制">
          <button type="button" data-orbit-action="motion">暂停</button>
          <button type="button" data-orbit-action="speed">速度 ×1</button>
          <button type="button" data-orbit-action="gravity" aria-pressed="true">引力线</button>
          <button type="button" data-orbit-action="tour" aria-pressed="false">巡游</button>
        </div>
      </header>
      <div class="orbit-scene">
        <canvas class="orbit-paint" aria-hidden="true"></canvas>
        <div class="orbit-core" aria-label="宙桥 QIAOZORA">
          ${productIcon("atlas-core-icon")}
          <span>宙桥</span>
        </div>
        ${MODEL_UNIVERSE.map(nodeMarkup).join("")}
      </div>
      <ul class="orbit-legend" aria-label="生态环">
        ${MODEL_ORBITS.map(orbit => `<li data-orbit="${orbit.id}"><i aria-hidden="true"></i>${orbit.label}</li>`).join("")}
      </ul>
      <div class="orbit-detail" aria-label="所选模型"></div>
    </section>
    <section id="model-directory" class="atlas-section" aria-labelledby="directory-title">
      <div class="atlas-section-heading">
        <div><h2 id="directory-title" tabindex="-1">模型目录</h2>
          <p>按类别浏览，或搜索模型与服务商。</p></div>
        <label class="atlas-search">
          <span class="atlas-search-icon" aria-hidden="true"></span>
          <span class="atlas-visually-hidden">搜索模型与服务商</span>
          <input type="search" placeholder="搜索模型与服务商" data-model-query>
        </label>
      </div>
      <div class="atlas-directory-controls">
        <div class="atlas-filters" role="group" aria-label="模型分类">
          <button type="button" data-orbit-filter="all" aria-pressed="true">全部</button>
          ${MODEL_ORBITS.map(orbit => `<button type="button" data-orbit-filter="${orbit.id}" aria-pressed="false">${orbit.label}</button>`).join("")}
        </div>
        <p class="atlas-result-count" role="status"></p>
      </div>
      <div class="atlas-models">${MODEL_UNIVERSE.map(cardMarkup).join("")}</div>
      <p class="atlas-empty" hidden>没有匹配的模型。试试其他关键词或分类。</p>
    </section>
    <section id="work-space" class="atlas-section atlas-workspace" aria-labelledby="workspace-title">
      <div class="atlas-section-heading">
        <div><h2 id="workspace-title" tabindex="-1">从探索到创作</h2>
          <p>把模型对话、创作和工作流放进同一个工作空间。</p></div>
      </div>
      <div class="atlas-use-cases">
        <article><span class="atlas-use-icon" aria-hidden="true">✦</span><h3>AI 对话</h3><p>开始一段单聊，或组织多个模型一起讨论。</p></article>
        <article><span class="atlas-use-icon" aria-hidden="true">◈</span><h3>AI 创作</h3><p>起草文案、图像提示词和视频脚本。</p></article>
        <article><span class="atlas-use-icon" aria-hidden="true">⌘</span><h3>自动化</h3><p>将重复步骤编排为工作流，追踪节点与结果。</p></article>
      </div>
      <div class="atlas-start">
        <div><h3>开始使用宙桥</h3><p>登录后，在模型广场查看当前工作空间已接入的模型。</p></div>
        <button class="atlas-button atlas-button-primary" type="button" data-portal="enter">进入工作台 ${arrow}</button>
      </div>
    </section>
  </main>
  <footer class="atlas-footer">
    <a class="atlas-brand" href="#public-main" data-section="public-main" aria-label="宙桥 QIAOZORA 首页">${wordmark}</a>
    <span><a class="atlas-support" hidden>联系客服</a><span>模型标识归各服务商所有。</span></span>
  </footer>`;
}

function starField() {
  let seed = 29183;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 155 }, () => [random(), random(), 0.35 + random() ** 3 * 1.45, 0.14 + random() * 0.66]);
}

export class PublicHome {
  constructor(root, { login, enterDemo, retry }) {
    this.root = root;
    this.login = login;
    this.enterDemo = enterDemo;
    this.retry = retry;
    this.reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    this.running = !this.reduceMotion.matches;
    this.speed = 1;
    this.gravity = true;
    this.tour = false;
    this.selected = "deepseek";
    this.filter = "all";
    this.stars = starField();
    this.orbitTime = 0;
    this.tourTime = 0;
    this.visible = true;
    this.frame = this.frame.bind(this);
  }

  mount() {
    this.root.innerHTML = homeMarkup();
    this.scene = this.root.querySelector(".orbit-scene");
    this.canvas = this.scene.querySelector("canvas");
    this.context = this.canvas.getContext("2d");
    this.rings = MODEL_ORBITS.map(orbit => ({
      ...orbit,
      nodes: MODEL_UNIVERSE.filter(model => model.orbit === orbit.id).map(model => ({
        id: model.id,
        element: this.scene.querySelector(`[data-model="${model.id}"]`),
      })),
    }));
    this.cards = [...this.root.querySelectorAll(".atlas-model")].map(element => {
      const model = modelById.get(element.dataset.model);
      return { element, model, terms: `${model.id} ${model.name} ${model.provider} ${model.description}`.toLowerCase() };
    });
    this.root.addEventListener("click", event => this.click(event));
    this.scene.addEventListener("pointerover", event => {
      if (event.pointerType === "mouse" && event.target.closest(".orbit-node")) this.hoveringPlanet = true;
    });
    this.scene.addEventListener("pointerout", event => {
      if (!event.relatedTarget?.closest?.(".orbit-node")) {
        this.hoveringPlanet = false;
        this.queueFrame();
      }
    });
    this.scene.addEventListener("focusout", () => this.queueFrame());
    this.root.querySelector("[data-model-query]").addEventListener("input", () => this.filterModels());
    new ResizeObserver(() => this.measure()).observe(this.scene);
    new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.queueFrame();
    }).observe(this.scene);
    document.addEventListener("visibilitychange", () => this.queueFrame());
    this.reduceMotion.addEventListener("change", () => {
      this.running = !this.reduceMotion.matches;
      this.updateControls();
      this.queueFrame();
    });
    this.filterModels();
    this.select(this.selected);
    this.updateControls();
  }

  show(mode, setupRequired = false) {
    this.mode = mode;
    this.setupRequired = setupRequired;
    if (!this.scene) this.mount();
    this.applySite();
    for (const control of this.root.querySelectorAll('[data-portal="enter"]')) {
      control.innerHTML = (mode === "demo" ? "打开工作台演示" : mode === "offline" ? "重试连接" : setupRequired && this.site?.registration !== false ? "创建账号" : "进入工作台") + " " + arrow;
    }
    const status = this.root.querySelector(".atlas-connection");
    status.hidden = mode !== "offline";
    status.textContent = mode === "offline" ? "工作台连接暂不可用，你仍可以浏览模型目录。" : "";
    this.root.hidden = false;
    document.title = `${this.site?.name || PRODUCT_NAME} · 全球 AI 模型生态`;
    this.measure();
    this.queueFrame();
  }

  setSite(site) {
    const changed = ['name', 'tagline', 'email', 'registration'].some(key => this.site?.[key] !== site?.[key]);
    this.site = site;
    if (changed && this.scene) this.applySite();
  }

  setWorkspaceLink(url = "") {
    const status = this.root.querySelector(".atlas-connection");
    status.hidden = !url;
    status.replaceChildren();
    if (!url) return;
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "在新标签页打开工作台";
    status.append("登录成功。", link);
    link.focus();
  }

  applySite() {
    const name = this.site?.name || PRODUCT_NAME, guest = this.mode === 'guest', registration = this.site?.registration !== false;
    for (const link of this.root.querySelectorAll('.atlas-brand')) {
      const label = link.querySelector(':scope > span');
      if (name === PRODUCT_NAME) label.innerHTML = productWordmark;
      else label.textContent = name;
      link.setAttribute('aria-label', name + ' 首页');
    }
    this.root.querySelector('.atlas-subtitle').textContent = this.site?.tagline || defaultSubtitle;
    const support = this.root.querySelector('.atlas-support'), email = this.site?.email;
    support.hidden = !email;
    if (email) support.href = 'mailto:' + encodeURIComponent(email).replace('%40', '@');
    else support.removeAttribute('href');
    this.root.querySelector('#public-login').hidden = !guest || this.setupRequired && registration;
    this.root.querySelector('#public-register').hidden = !guest || !registration;
  }

  hide() {
    this.root.hidden = true;
    if (this.animation) cancelAnimationFrame(this.animation);
    this.animation = 0;
    this.lastFrame = 0;
  }

  jump(id) {
    const section = this.root.querySelector("#" + id);
    const heading = section.querySelector("h2[tabindex]") || section;
    heading.focus({ preventScroll: true });
    section.scrollIntoView({ behavior: this.reduceMotion.matches ? "instant" : "smooth", block: "start" });
  }

  click(event) {
    const link = event.target.closest("[data-section]");
    if (link && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      this.jump(link.dataset.section);
      return;
    }
    const control = event.target.closest("button");
    if (!control) return;
    const { model, fromDirectory, orbitAction, orbitFilter, portal } = control.dataset;
    if (model) {
      this.select(model);
      if (fromDirectory !== undefined) this.jump("model-orbit");
    } else if (orbitFilter) {
      this.filter = orbitFilter;
      this.filterModels();
    } else if (orbitAction) {
      if (orbitAction === "motion") this.running = !this.running;
      if (orbitAction === "speed") this.speed = speeds[(speeds.indexOf(this.speed) + 1) % speeds.length];
      if (orbitAction === "gravity") this.gravity = !this.gravity;
      if (orbitAction === "tour") {
        this.tour = !this.tour;
        this.tourTime = 0;
      }
      this.updateControls();
      this.draw();
      this.queueFrame();
    } else if (portal) {
      if (this.mode === "demo") this.enterDemo();
      else if (this.mode === "offline") this.retry();
      else this.login(this.site?.registration !== false && (portal === "register" || this.setupRequired));
    }
  }

  select(id) {
    const model = modelById.get(id);
    this.selected = id;
    for (const button of this.scene.querySelectorAll(".orbit-node")) {
      button.setAttribute("aria-pressed", String(button.dataset.model === id));
    }
    const detail = this.root.querySelector(".orbit-detail");
    detail.dataset.orbit = model.orbit;
    detail.innerHTML = `<span class="atlas-model-icon">${modelImage(model)}</span>
      <div class="orbit-detail-text"><div><strong>${e(model.name)}</strong><span>${e(model.provider)} · ${orbitById.get(model.orbit).label}</span></div>
      <p>${e(model.description)}</p></div>
      <a class="atlas-button atlas-button-outline" href="${e(model.website)}" target="_blank" rel="noopener noreferrer">官方资料 ${arrow}</a>`;
    this.draw();
  }

  filterModels() {
    const query = this.root.querySelector("[data-model-query]").value.trim().toLowerCase();
    let count = 0;
    for (const { element, model, terms } of this.cards) {
      const match = (this.filter === "all" || model.orbit === this.filter) && terms.includes(query);
      element.hidden = !match;
      if (match) count++;
    }
    for (const control of this.root.querySelectorAll("[data-orbit-filter]")) {
      control.setAttribute("aria-pressed", String(control.dataset.orbitFilter === this.filter));
    }
    this.root.querySelector(".atlas-result-count").textContent = count + " 个模型家族";
    this.root.querySelector(".atlas-empty").hidden = count !== 0;
  }

  updateControls() {
    const action = value => this.root.querySelector(`[data-orbit-action="${value}"]`);
    action("motion").textContent = this.running ? "Ⅱ 暂停" : "▷ 播放";
    action("speed").textContent = "速度 ×" + this.speed;
    action("gravity").setAttribute("aria-pressed", String(this.gravity));
    action("tour").setAttribute("aria-pressed", String(this.tour));
  }

  measure() {
    const { width, height } = this.scene.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    const insetX = width < 600 ? 29 : 70;
    const insetY = width < 600 ? 29 : 54;
    this.bounds = { width, height, dpr, cx: width / 2, cy: height / 2,
      rx: width / 2 - insetX, ry: height / 2 - insetY };
    this.draw();
  }

  draw() {
    if (!this.bounds) return;
    const { width, height, dpr, cx, cy, rx, ry } = this.bounds;
    const ctx = this.context;
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#c9ddff";
      for (const [x, y, radius, opacity] of this.stars) {
        ctx.globalAlpha = opacity;
        ctx.beginPath();
        ctx.arc(x * width, y * height, radius, 0, fullCircle);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    for (const ring of this.rings) {
      const a = rx * ring.radius;
      const b = ry * ring.radius;
      if (ctx) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, a, b, 0, 0, fullCircle);
        ctx.strokeStyle = ring.color + "4D";
        ctx.lineWidth = 1;
        ctx.setLineDash(ring.id === "dialogue" ? [] : [2, 6]);
        ctx.stroke();
      }
      for (const [index, node] of ring.nodes.entries()) {
        const angle = ring.phase + fullCircle * (index / ring.nodes.length + ring.direction * this.orbitTime / ring.duration);
        const x = cx + a * Math.cos(angle);
        const y = cy + b * Math.sin(angle);
        node.element.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
        if (!ctx || !this.gravity) continue;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(x, y);
        ctx.setLineDash(node.id === this.selected ? [4, 5] : []);
        ctx.strokeStyle = ring.color + (node.id === this.selected ? "B0" : "16");
        ctx.stroke();
      }
    }
  }

  queueFrame() {
    if (!this.animation && !this.root.hidden && this.visible && !document.hidden && this.running) {
      this.animation = requestAnimationFrame(this.frame);
    }
  }

  frame(time) {
    this.animation = 0;
    if (this.root.hidden || !this.visible || document.hidden || !this.running) {
      this.lastFrame = 0;
      return;
    }
    const delta = this.lastFrame ? Math.min((time - this.lastFrame) / 1000, 0.05) : 0;
    this.lastFrame = time;
    if (!this.hoveringPlanet && !document.activeElement?.matches(".orbit-node:focus-visible")) {
      this.orbitTime += delta * this.speed;
      this.tourTime += delta;
      if (this.tour && this.tourTime >= 5) {
        const index = (MODEL_UNIVERSE.findIndex(model => model.id === this.selected) + 1) % MODEL_UNIVERSE.length;
        this.select(MODEL_UNIVERSE[index].id);
        this.tourTime = 0;
      } else this.draw();
    }
    this.queueFrame();
  }
}
