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
const providerCount = new Set(MODEL_UNIVERSE.map(model => model.provider)).size;
const CAPABILITY_COPY = {
  dialogue: { title: "对话、推理与长文档", text: "从日常问答到数学推理、代码理解和多模态内容处理，先在这里找到适合的通用模型家族。", points: ["多轮对话与写作", "推理与代码辅助", "长文档阅读理解"] },
  development: { title: "开发、检索与行业应用", text: "面向应用开发、企业知识检索和本地部署的模型家族，适合把 AI 接进自己的产品与工作流。", points: ["应用与智能体开发", "企业知识检索", "开放权重与本地部署"] },
  creative: { title: "图像、视频与设计创作", text: "从海报和插画到短片与镜头设计，用文字和参考画面生成视觉作品。", points: ["文生图与图像编辑", "文生视频与图生视频", "海报、排版与设计素材"] },
};
const PROMPT_CATEGORIES = [
  ["all", "全部提示"], ["writing", "写作"], ["coding", "编程"], ["analysis", "分析"], ["creative", "创作"],
];
const PROMPTS = [
  { id: "product-intro", category: "writing", title: "产品介绍", text: "请为一款面向中小团队的 AI 工作台写一段 200 字左右的产品介绍，突出多模型选择、资料整理和自动化工作流，语气专业但不夸张。" },
  { id: "weekly-report", category: "writing", title: "周报整理", text: "把下面零散的工作记录整理成一份周报，按已完成、进行中、风险与下周计划四部分输出，每条不超过两句话：" },
  { id: "code-review", category: "coding", title: "代码审查", text: "请审查这段代码，指出可能的 bug、性能问题和可读性问题，按严重程度排序，并给出修改后的代码片段：" },
  { id: "debug-help", category: "coding", title: "报错定位", text: "我遇到了下面的报错信息。请先解释最可能的原因，再给出排查步骤和修复方案，并说明如何验证修复成功：" },
  { id: "doc-summary", category: "analysis", title: "文档摘要", text: "请阅读这份文档，提炼核心结论、关键数据和待办事项，用条目形式输出，并标注每条结论出自文档的哪一部分：" },
  { id: "compare-options", category: "analysis", title: "方案对比", text: "请对比下面两个方案的成本、风险、实施难度和长期收益，用表格呈现，最后给出你的推荐和理由：" },
  { id: "poster-idea", category: "creative", title: "海报创意", text: "为一场城市夜跑活动设计海报创意：给出主视觉描述、配色、标题文案和排版建议，并写一段可直接用于文生图模型的提示词。" },
  { id: "video-script", category: "creative", title: "短视频脚本", text: "请写一个 30 秒短视频脚本，主题是 AI 模型聚合平台，包含分镜、旁白、字幕和结尾行动号召，节奏明快。" },
];
const FAQS = [
  ["宙桥 QIAOZORA 是什么？", "宙桥是把全球 AI 模型汇集到一个工作空间的平台。你可以在官网浏览模型家族，登录后在工作台里对话、创作、整理资料并编排自动化工作流。"],
  ["模型目录里的 38 个模型都能直接用吗？", "目录介绍的是全球主要模型家族。某个模型在你的工作空间里是否可用，取决于管理员是否已接入对应服务商，登录后在模型广场查看当前已接入的模型。"],
  ["如何开始使用？", "点击右上角「开始使用」创建账号，或用已有账号登录。进入工作台后先到模型广场确认可用模型，再发起新对话或创作。"],
  ["套餐与额度在哪里看？", "登录后在工作台左侧「套餐与额度」或设置里的「套餐使用情况」查看当前套餐、本月额度和用量预算。"],
  ["如何接入自己的模型服务商？", "管理员在模型广场的接入设置中填写服务商接口协议、地址、模型 ID 和 API Key，验证通过后模型会出现在工作台。API Key 只保存在服务端配置中，不要发给他人。"],
  ["遇到问题如何联系？", "如果站点配置了客服邮箱，页脚会显示「联系客服」入口。也可以先查看工作台设置里的使用帮助。"],
];
const PALETTE_SECTIONS = [
  ["model-orbit", "模型宇宙", "3 层生态环与模型详情"],
  ["model-directory", "模型目录", "搜索、筛选、排序与收藏模型"],
  ["model-compare", "模型对比", "最多同时对比 3 个模型"],
  ["capabilities", "能力中心", "按能力生态环浏览模型"],
  ["work-space", "工作空间", "对话、创作、自动化、项目与资料"],
  ["trust", "开始使用与安全保障", "使用流程、账号与数据说明"],
  ["prompt-library", "场景与提示词", "提示词模板与一键复制"],
  ["developers", "开发者与接入", "服务商接入与配置示例"],
  ["faq", "常见问题", "模型可用性、套餐与接入说明"],
];
const CONFIG_EXAMPLE = [
  "{",
  '  "protocol": "openai",',
  '  "baseUrl": "https://api.example.com/v1",',
  '  "model": "your-model-id",',
  '  "apiKey": "由管理员在接入设置中填写"',
  "}",
].join("\n");

function nodeMarkup(model) {
  return `<button type="button" class="orbit-node" data-model="${model.id}" data-orbit="${model.orbit}"
    aria-label="${e(model.name + " · " + model.provider)}" aria-pressed="false">
    <span class="orbit-avatar">${modelImage(model)}</span><span class="orbit-node-name" aria-hidden="true">${e(model.name)}</span></button>`;
}
function cardMarkup(model) {
  return `<button type="button" class="atlas-model" data-model="${model.id}" data-orbit="${model.orbit}" data-from-directory>
    <span class="atlas-model-icon">${modelImage(model)}</span>
    <span class="atlas-model-identity"><strong>${e(model.name)}</strong><small>${e(model.provider)}</small></span>
    <span class="atlas-model-favorite" hidden aria-hidden="true">★</span>
    <span class="atlas-model-arrow" aria-hidden="true">↗</span></button>`;
}
function homeMarkup() {
  return `<a class="atlas-skip" href="#public-main" data-section="public-main">跳到主要内容</a>
  <header class="atlas-header"><div class="atlas-header-inner">
    <a class="atlas-brand" href="#public-main" data-section="public-main" aria-label="宙桥 QIAOZORA 首页">${wordmark}</a>
    <nav class="atlas-nav" aria-label="官网导航">
      <a href="#model-orbit" data-section="model-orbit">模型宇宙</a>
      <a href="#model-directory" data-section="model-directory">模型目录</a>
      <a href="#capabilities" data-section="capabilities">能力中心</a>
      <a href="#prompt-library" data-section="prompt-library">场景提示</a>
      <a href="#developers" data-section="developers">开发者</a>
      <a href="#faq" data-section="faq">常见问题</a>
    </nav>
    <div class="atlas-account">
      <button type="button" class="atlas-search-open" data-open-palette aria-label="打开全站搜索">⌕ 搜索 <kbd>⌘K</kbd></button>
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
      <p class="atlas-announcement" role="status" hidden></p>
      <ul class="atlas-stats" aria-label="平台概览">
        <li><strong>${MODEL_UNIVERSE.length}</strong><span>模型家族</span></li>
        <li><strong>${MODEL_ORBITS.length}</strong><span>能力生态环</span></li>
        <li><strong>${providerCount}</strong><span>服务商</span></li>
        <li><strong>1</strong><span>统一工作空间</span></li>
      </ul>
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
          <button type="button" data-orbit-filter="favorites" aria-pressed="false">我的收藏 <span data-favorite-count>0</span></button>
        </div>
        <div class="atlas-directory-meta">
          <p class="atlas-result-count" role="status"></p>
          <button type="button" class="atlas-compare-jump" data-section="model-compare">模型对比 <span data-compare-count>0</span>/3</button>
          <label class="atlas-sort"><span>排序</span>
            <select data-model-sort aria-label="模型排序">
              <option value="default">默认顺序</option>
              <option value="name">按名称</option>
              <option value="provider">按服务商</option>
              <option value="orbit">按类别</option>
            </select>
          </label>
        </div>
      </div>
      <div class="atlas-recent" hidden>
        <span class="atlas-recent-label">最近查看</span>
        <div class="atlas-recent-list"></div>
        <button type="button" class="atlas-recent-clear" data-recent-clear>清除</button>
      </div>
      <div class="atlas-models">${MODEL_UNIVERSE.map(cardMarkup).join("")}</div>
      <p class="atlas-empty" hidden>没有匹配的模型。试试其他关键词或分类。</p>
    </section>
    <section id="model-compare" class="atlas-section" aria-labelledby="compare-title">
      <div class="atlas-section-heading">
        <div><h2 id="compare-title" tabindex="-1">模型对比</h2>
          <p>在模型小宇宙选中模型后点「加入对比」，最多同时对比 3 个模型家族。</p></div>
        <button type="button" class="atlas-button atlas-button-outline" data-compare-clear hidden>清空对比</button>
      </div>
      <p class="atlas-compare-status" role="status"></p>
      <div class="atlas-compare-grid"></div>
      <p class="atlas-empty atlas-compare-empty">还没有加入对比的模型。先在上方小宇宙或目录里选一个模型。</p>
    </section>
    <section id="capabilities" class="atlas-section" aria-labelledby="capabilities-title">
      <div class="atlas-section-heading">
        <div><h2 id="capabilities-title" tabindex="-1">能力中心</h2>
          <p>按能力生态环浏览模型家族，点任意模型回到小宇宙查看详情。</p></div>
      </div>
      <div class="atlas-capability-tabs" role="group" aria-label="能力分类">
        ${MODEL_ORBITS.map(orbit => `<button type="button" data-capability="${orbit.id}" data-orbit="${orbit.id}" aria-pressed="false">${orbit.label} · ${MODEL_UNIVERSE.filter(model => model.orbit === orbit.id).length}</button>`).join("")}
      </div>
      <div class="atlas-capability-panel"></div>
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
        <article><span class="atlas-use-icon" aria-hidden="true">▦</span><h3>项目</h3><p>把对话、资料和任务按项目归档，方便持续推进。</p></article>
        <article><span class="atlas-use-icon" aria-hidden="true">▤</span><h3>资料空间</h3><p>查找对话生成的文件与上传资料，随时复用。</p></article>
        <article><span class="atlas-use-icon" aria-hidden="true">◎</span><h3>模型广场</h3><p>查看工作空间已接入的模型与服务商接入状态。</p></article>
      </div>
      <div class="atlas-start">
        <div><h3>开始使用宙桥</h3><p>登录后，在模型广场查看当前工作空间已接入的模型。</p></div>
        <button class="atlas-button atlas-button-primary" type="button" data-portal="enter">进入工作台 ${arrow}</button>
      </div>
    </section>
    <section id="trust" class="atlas-section" aria-labelledby="trust-title">
      <div class="atlas-section-heading">
        <div><h2 id="trust-title" tabindex="-1">开始使用与安全保障</h2>
          <p>四步进入工作状态；账号、密钥与额度都有明确边界。</p></div>
      </div>
      <ol class="atlas-steps">
        <li><strong>1</strong><h3>创建账号或登录</h3><p>点击右上角开始使用，按站点注册设置创建账号。</p></li>
        <li><strong>2</strong><h3>确认可用模型</h3><p>在模型广场查看工作空间已接入的模型与服务商状态。</p></li>
        <li><strong>3</strong><h3>对话与创作</h3><p>选模型发起对话，或用场景提示词开始写作、编程与创作。</p></li>
        <li><strong>4</strong><h3>沉淀与自动化</h3><p>把资料归档到项目与资料空间，重复步骤编排为工作流。</p></li>
      </ol>
      <div class="atlas-trust-grid">
        <article><h3>账号与权限</h3><p>注册、登录与管理员权限在服务端校验，未登录访客只能浏览官网公开内容。</p></article>
        <article><h3>密钥不进浏览器</h3><p>服务商 API Key 由管理员在接入设置中填写并保存在服务端配置，不出现在官网页面。</p></article>
        <article><h3>额度与预算</h3><p>成员可在工作台查看套餐、本月额度与 Token 用量，并设置月度预算提醒。</p></article>
        <article><h3>资料可追溯</h3><p>对话、项目、资料与工作流运行记录保存在工作空间，方便回看与继续推进。</p></article>
      </div>
    </section>
    <section id="prompt-library" class="atlas-section" aria-labelledby="prompt-title">
      <div class="atlas-section-heading">
        <div><h2 id="prompt-title" tabindex="-1">场景与提示词</h2>
          <p>常用场景的提示词模板，复制后粘贴到工作台对话里即可使用。</p></div>
        <button class="atlas-button atlas-button-outline" type="button" data-portal="enter">进入工作台 ${arrow}</button>
      </div>
      <div class="atlas-prompt-controls">
        <div class="atlas-prompt-filters" role="group" aria-label="提示词分类">
          ${PROMPT_CATEGORIES.map(([id, label]) => `<button type="button" data-prompt-filter="${id}" aria-pressed="${id === "all"}">${label}</button>`).join("")}
        </div>
        <label class="atlas-search atlas-prompt-search">
          <span class="atlas-search-icon" aria-hidden="true"></span>
          <span class="atlas-visually-hidden">搜索提示词</span>
          <input type="search" placeholder="搜索提示词" data-prompt-query>
        </label>
      </div>
      <p class="atlas-prompt-status" role="status"></p>
      <div class="atlas-prompt-grid">
        ${PROMPTS.map(prompt => `<article class="atlas-prompt-card" data-prompt-category="${prompt.category}">
          <div class="atlas-prompt-head"><h3>${prompt.title}</h3><span>${PROMPT_CATEGORIES.find(([id]) => id === prompt.category)[1]}</span></div>
          <p>${e(prompt.text)}</p>
          <button type="button" class="atlas-button atlas-button-outline" data-copy-prompt="${prompt.id}" aria-label="复制提示词：${prompt.title}">复制提示词</button>
        </article>`).join("")}
      </div>
    </section>
    <section id="developers" class="atlas-section" aria-labelledby="developers-title">
      <div class="atlas-section-heading">
        <div><h2 id="developers-title" tabindex="-1">开发者与接入</h2>
          <p>管理员接入服务商后，工作空间成员即可在模型广场选用对应模型。</p></div>
      </div>
      <div class="atlas-developer-grid">
        <div class="atlas-developer-cards">
          <article><h3>服务商接入</h3><p>在模型广场的接入设置中填写接口协议、地址、模型 ID 与 API Key，保存时先发起一次推理验证，成功后模型才进入工作台。</p></article>
          <article><h3>接口协议</h3><p>支持 OpenAI 兼容、Anthropic Messages 与 Gemini 原生等协议，覆盖主流云端与自托管模型服务。</p></article>
          <article><h3>套餐与额度</h3><p>成员在工作台查看当前套餐、本月额度与 Token 用量，并可设置月度预算，避免超支。</p></article>
          <article><h3>账号与权限</h3><p>注册、登录与管理员权限在服务端校验；API Key 只保存在服务端配置中，不出现在浏览器页面里。</p></article>
        </div>
        <div class="atlas-config-example">
          <div class="atlas-config-head"><h3>接入配置示例</h3>
            <button type="button" class="atlas-button atlas-button-outline" data-copy-config>复制示例</button></div>
          <pre><code>${e(CONFIG_EXAMPLE)}</code></pre>
          <p>示例仅说明字段含义。真实接口地址与密钥由管理员在接入设置中填写，不要把密钥发到聊天或公开页面。</p>
        </div>
      </div>
    </section>
    <section id="faq" class="atlas-section atlas-faq" aria-labelledby="faq-title">
      <div class="atlas-section-heading">
        <div><h2 id="faq-title" tabindex="-1">常见问题</h2>
          <p>关于模型可用性、套餐额度与服务商接入的说明。</p></div>
      </div>
      <div class="atlas-faq-list">
        ${FAQS.map(([question, answer]) => `<details><summary>${question}</summary><p>${answer}</p></details>`).join("")}
      </div>
      <div class="atlas-start">
        <div><h3>准备好开始了吗</h3><p>进入工作台，选一个已接入的模型，发出你的第一条消息。</p></div>
        <button class="atlas-button atlas-button-primary" type="button" data-portal="enter">进入工作台 ${arrow}</button>
      </div>
    </section>
  </main>
  <footer class="atlas-footer">
    <a class="atlas-brand" href="#public-main" data-section="public-main" aria-label="宙桥 QIAOZORA 首页">${wordmark}</a>
    <nav class="atlas-footer-nav" aria-label="页脚导航">
      <a href="#model-orbit" data-section="model-orbit">模型宇宙</a>
      <a href="#model-directory" data-section="model-directory">模型目录</a>
      <a href="#capabilities" data-section="capabilities">能力中心</a>
      <a href="#prompt-library" data-section="prompt-library">场景提示</a>
      <a href="#developers" data-section="developers">开发者</a>
      <a href="#trust" data-section="trust">安全保障</a>
      <a href="#faq" data-section="faq">常见问题</a>
    </nav>
    <span class="atlas-footer-meta"><a class="atlas-support" hidden>联系客服</a><span>© ${new Date().getFullYear()} 宙桥 QIAOZORA · 模型标识归各服务商所有。</span></span>
  </footer>
  <button type="button" class="atlas-backtop" data-section="public-main" aria-label="回到顶部" hidden>↑</button>
  <div class="atlas-palette" hidden>
    <div class="atlas-palette-backdrop" data-palette-close></div>
    <div class="atlas-palette-panel" role="dialog" aria-modal="true" aria-label="全站搜索">
      <div class="atlas-palette-head">
        <span class="atlas-search-icon" aria-hidden="true"></span>
        <input type="search" placeholder="搜索模型、板块、提示词或问题" aria-label="全站搜索" data-palette-query>
        <button type="button" class="atlas-palette-close" data-palette-close aria-label="关闭全站搜索">✕</button>
      </div>
      <ul class="atlas-palette-results" role="listbox" aria-label="搜索结果"></ul>
      <p class="atlas-palette-hint">↑↓ 选择 · Enter 打开 · Esc 关闭</p>
    </div>
  </div>`;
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
    this.capability = "dialogue";
    this.promptFilter = "all";
    try {
      const saved = JSON.parse(localStorage.getItem("qiaozora-home-compare") || "[]");
      this.compare = Array.isArray(saved) ? saved.filter(id => modelById.has(id)).slice(0, 3) : [];
    } catch { this.compare = []; }
    const loadIds = (key, limit) => {
      try {
        const saved = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(saved) ? saved.filter(id => modelById.has(id)).slice(0, limit) : [];
      } catch { return []; }
    };
    this.favorites = loadIds("qiaozora-home-favorites", MODEL_UNIVERSE.length);
    this.recent = loadIds("qiaozora-home-recent", 6);
    this.sort = "default";
    this.paletteItems = [];
    this.paletteIndex = 0;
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
    this.root.querySelector("[data-model-sort]").addEventListener("change", event => {
      this.sort = event.target.value;
      this.filterModels();
    });
    this.root.querySelector("[data-prompt-query]").addEventListener("input", () => this.filterPrompts());
    this.root.querySelector("[data-palette-query]").addEventListener("input", () => this.renderPalette());
    document.addEventListener("keydown", event => this.keydown(event));
    addEventListener("scroll", () => {
      const backtop = this.root.querySelector(".atlas-backtop");
      if (backtop) backtop.hidden = this.root.hidden || scrollY < 600;
    }, { passive: true });
    const navObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        for (const link of this.root.querySelectorAll(".atlas-nav a, .atlas-footer-nav a")) {
          const active = link.dataset.section === entry.target.id;
          link.classList.toggle("is-active", active);
          if (active) link.setAttribute("aria-current", "true");
          else link.removeAttribute("aria-current");
        }
      }
    }, { rootMargin: "-35% 0px -55% 0px" });
    for (const [id] of PALETTE_SECTIONS) {
      const section = this.root.querySelector("#" + id);
      if (section) navObserver.observe(section);
    }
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
    this.renderCapability();
    this.renderCompare();
    this.renderFavorites();
    this.renderRecent();
    this.filterPrompts();
    this.select(this.selected);
    this.updateControls();
  }

  show(mode, setupRequired = false, authenticated = false) {
    this.mode = mode;
    this.setupRequired = setupRequired;
    this.authenticated = authenticated && mode === "guest";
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

  setAuthenticated(authenticated) {
    this.authenticated = !!authenticated && this.mode === "guest";
    if (this.scene) this.applySite();
  }

  setSite(site) {
    const changed = ['name', 'tagline', 'email', 'registration', 'announcement', 'maintenance', 'push'].some(key => this.site?.[key] !== site?.[key]);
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
    const guest = this.mode === 'guest', registration = this.site?.registration !== false;
    for (const link of this.root.querySelectorAll('.atlas-brand')) {
      link.querySelector(':scope > span').innerHTML = productWordmark;
      link.setAttribute('aria-label', PRODUCT_NAME + ' 首页');
    }
    this.root.querySelector('.atlas-subtitle').textContent = this.site?.tagline || defaultSubtitle;
    const support = this.root.querySelector('.atlas-support'), email = this.site?.email;
    support.hidden = !email;
    if (email) support.href = 'mailto:' + encodeURIComponent(email).replace('%40', '@');
    else support.removeAttribute('href');
    const announcement = this.root.querySelector('.atlas-announcement');
    const notice = this.site?.maintenance ? "工作台正在维护，请稍后重试。"
      : [this.site?.push?.title, this.site?.push?.body || this.site?.announcement].filter(Boolean).join("：");
    announcement.hidden = !notice;
    announcement.textContent = notice;
    const login = this.root.querySelector('#public-login'), register = this.root.querySelector('#public-register');
    login.hidden = !guest || this.setupRequired && registration && !this.authenticated;
    login.textContent = this.authenticated ? "切换账号" : "登录";
    register.hidden = !guest || !registration && !this.authenticated;
    register.innerHTML = (this.authenticated ? "进入工作台" : "开始使用") + " " + arrow;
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
    if (event.target.closest("[data-palette-close]") && !event.target.closest("button")) {
      this.closePalette();
      return;
    }
    const control = event.target.closest("button");
    if (!control) return;
    const { model, fromDirectory, orbitAction, orbitFilter, portal, capability, compareToggle, compareRemove, promptFilter, copyPrompt, favoriteToggle, paletteIndex } = control.dataset;
    if (control.hasAttribute("data-open-palette")) {
      this.openPalette();
    } else if (control.hasAttribute("data-palette-close")) {
      this.closePalette();
    } else if (paletteIndex !== undefined) {
      this.activatePalette(Number(paletteIndex));
    } else if (favoriteToggle) {
      this.toggleFavorite(favoriteToggle);
    } else if (control.hasAttribute("data-recent-clear")) {
      this.recent = [];
      try { localStorage.removeItem("qiaozora-home-recent"); } catch { /* 本页清除即可 */ }
      this.renderRecent();
    } else if (capability) {
      this.capability = capability;
      this.renderCapability();
    } else if (compareToggle) {
      this.toggleCompare(compareToggle);
    } else if (compareRemove) {
      this.compare = this.compare.filter(id => id !== compareRemove);
      this.saveCompare();
      this.renderCompare();
      this.select(this.selected);
    } else if (control.hasAttribute("data-compare-clear")) {
      this.compare = [];
      this.saveCompare();
      this.renderCompare();
      this.select(this.selected);
    } else if (promptFilter) {
      this.promptFilter = promptFilter;
      this.filterPrompts();
    } else if (copyPrompt) {
      void this.copyText(PROMPTS.find(prompt => prompt.id === copyPrompt)?.text || "", control, ".atlas-prompt-status");
    } else if (control.hasAttribute("data-copy-config")) {
      void this.copyText(CONFIG_EXAMPLE, control, ".atlas-prompt-status");
    } else if (model) {
      this.select(model, true);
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
      else this.login(this.site?.registration !== false && !this.authenticated && (portal === "register" || this.setupRequired),
        portal === "login" && this.authenticated);
    }
  }

  select(id, record = false) {
    const model = modelById.get(id);
    this.selected = id;
    if (record) {
      this.recent = [id, ...this.recent.filter(item => item !== id)].slice(0, 6);
      try { localStorage.setItem("qiaozora-home-recent", JSON.stringify(this.recent)); } catch { /* 本页记录即可 */ }
      this.renderRecent();
    }
    for (const button of this.scene.querySelectorAll(".orbit-node")) {
      button.setAttribute("aria-pressed", String(button.dataset.model === id));
    }
    const detail = this.root.querySelector(".orbit-detail");
    detail.dataset.orbit = model.orbit;
    detail.innerHTML = `<span class="atlas-model-icon">${modelImage(model)}</span>
      <div class="orbit-detail-text"><div><strong>${e(model.name)}</strong><span>${e(model.provider)} · ${orbitById.get(model.orbit).label}</span></div>
      <p>${e(model.description)}</p></div>
      <a class="atlas-button atlas-button-outline" href="${e(model.website)}" target="_blank" rel="noopener noreferrer">官方资料 ${arrow}</a>
      <button type="button" class="atlas-button atlas-button-outline" data-compare-toggle="${model.id}" aria-pressed="${this.compare.includes(model.id)}">${this.compare.includes(model.id) ? "已加入对比" : "加入对比"}</button>
      <button type="button" class="atlas-button atlas-button-outline" data-favorite-toggle="${model.id}" aria-pressed="${this.favorites.includes(model.id)}">${this.favorites.includes(model.id) ? "★ 已收藏" : "☆ 收藏"}</button>`;
    this.draw();
  }

  saveCompare() {
    try { localStorage.setItem("qiaozora-home-compare", JSON.stringify(this.compare)); } catch { /* 对比选择仅保存在本页 */ }
  }

  toggleCompare(id) {
    const status = this.root.querySelector(".atlas-compare-status");
    if (this.compare.includes(id)) {
      this.compare = this.compare.filter(item => item !== id);
      status.textContent = "";
    } else if (this.compare.length >= 3) {
      status.textContent = "最多同时对比 3 个模型，先移除一个再添加。";
      return;
    } else {
      this.compare = [...this.compare, id];
      status.textContent = "";
    }
    this.saveCompare();
    this.renderCompare();
    this.select(this.selected);
  }

  renderCompare() {
    const grid = this.root.querySelector(".atlas-compare-grid");
    if (!grid) return;
    grid.innerHTML = this.compare.map(id => {
      const model = modelById.get(id);
      return `<article class="atlas-compare-card" data-orbit="${model.orbit}">
        <div class="atlas-compare-head"><span class="atlas-model-icon">${modelImage(model)}</span>
          <div><strong>${e(model.name)}</strong><small>${e(model.provider)}</small></div></div>
        <p class="atlas-compare-orbit">${orbitById.get(model.orbit).label}</p>
        <p>${e(model.description)}</p>
        <div class="atlas-compare-actions">
          <a class="atlas-button atlas-button-outline" href="${e(model.website)}" target="_blank" rel="noopener noreferrer">官方资料 ${arrow}</a>
          <button type="button" class="atlas-button atlas-button-outline" data-compare-remove="${model.id}" aria-label="从对比中移除 ${e(model.name)}">移除</button>
        </div>
      </article>`;
    }).join("");
    this.root.querySelector(".atlas-compare-empty").hidden = this.compare.length !== 0;
    this.root.querySelector("[data-compare-clear]").hidden = this.compare.length === 0;
    this.root.querySelector("[data-compare-count]").textContent = String(this.compare.length);
  }

  renderCapability() {
    const panel = this.root.querySelector(".atlas-capability-panel");
    if (!panel) return;
    for (const control of this.root.querySelectorAll("[data-capability]")) {
      control.setAttribute("aria-pressed", String(control.dataset.capability === this.capability));
    }
    const orbit = orbitById.get(this.capability);
    const copy = CAPABILITY_COPY[this.capability];
    const models = MODEL_UNIVERSE.filter(model => model.orbit === this.capability);
    panel.dataset.orbit = this.capability;
    panel.innerHTML = `<div class="atlas-capability-copy">
        <h3>${copy.title}</h3><p>${copy.text}</p>
        <ul>${copy.points.map(point => `<li>${point}</li>`).join("")}</ul>
      </div>
      <div class="atlas-capability-models" aria-label="${orbit.label}模型">
        ${models.map(model => `<button type="button" class="atlas-capability-model" data-model="${model.id}" data-from-directory>
          <span class="atlas-model-icon">${modelImage(model)}</span>
          <span><strong>${e(model.name)}</strong><small>${e(model.provider)}</small></span>
        </button>`).join("")}
      </div>`;
  }

  filterPrompts() {
    for (const control of this.root.querySelectorAll("[data-prompt-filter]")) {
      control.setAttribute("aria-pressed", String(control.dataset.promptFilter === this.promptFilter));
    }
    const query = (this.root.querySelector("[data-prompt-query]")?.value || "").trim().toLowerCase();
    for (const card of this.root.querySelectorAll(".atlas-prompt-card")) {
      const inCategory = this.promptFilter === "all" || card.dataset.promptCategory === this.promptFilter;
      card.hidden = !inCategory || (query !== "" && !card.textContent.toLowerCase().includes(query));
    }
  }

  toggleFavorite(id) {
    this.favorites = this.favorites.includes(id)
      ? this.favorites.filter(item => item !== id) : [...this.favorites, id];
    try { localStorage.setItem("qiaozora-home-favorites", JSON.stringify(this.favorites)); } catch { /* 本页记录即可 */ }
    this.renderFavorites();
    this.filterModels();
    this.select(this.selected);
  }

  renderFavorites() {
    const count = this.root.querySelector("[data-favorite-count]");
    if (count) count.textContent = String(this.favorites.length);
    for (const { element, model } of this.cards || []) {
      const badge = element.querySelector(".atlas-model-favorite");
      if (badge) badge.hidden = !this.favorites.includes(model.id);
    }
  }

  renderRecent() {
    const wrap = this.root.querySelector(".atlas-recent");
    if (!wrap) return;
    wrap.hidden = this.recent.length === 0;
    wrap.querySelector(".atlas-recent-list").innerHTML = this.recent.map(id => {
      const model = modelById.get(id);
      return `<button type="button" data-model="${model.id}" data-from-directory>${e(model.name)}</button>`;
    }).join("");
  }

  keydown(event) {
    if (this.root.hidden || document.querySelector("dialog[open]")) return;
    const palette = this.root.querySelector(".atlas-palette");
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (palette.hidden) this.openPalette();
      else this.closePalette();
      return;
    }
    if (palette.hidden) return;
    if (event.key === "Escape") this.closePalette();
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      this.paletteIndex = (this.paletteIndex + step + this.paletteItems.length) % Math.max(this.paletteItems.length, 1);
      this.paintPalette();
    } else if (event.key === "Enter" && this.paletteItems.length) {
      event.preventDefault();
      this.activatePalette(this.paletteIndex);
    }
  }

  openPalette() {
    const palette = this.root.querySelector(".atlas-palette");
    this.paletteReturnFocus = document.activeElement;
    palette.hidden = false;
    const input = palette.querySelector("[data-palette-query]");
    input.value = "";
    this.renderPalette();
    input.focus();
  }

  closePalette() {
    this.root.querySelector(".atlas-palette").hidden = true;
    this.paletteReturnFocus?.focus?.();
  }

  renderPalette() {
    const query = this.root.querySelector("[data-palette-query]").value.trim().toLowerCase();
    const items = [
      ...PALETTE_SECTIONS.map(([id, title, hint]) => ({ type: "section", id, title, hint, kind: "板块" })),
      ...MODEL_UNIVERSE.map(model => ({ type: "model", id: model.id, title: model.name, hint: model.provider + " · " + orbitById.get(model.orbit).label, kind: "模型" })),
      ...PROMPTS.map(prompt => ({ type: "prompt", id: prompt.id, title: prompt.title, hint: prompt.text, kind: "提示词" })),
      ...FAQS.map(([question], index) => ({ type: "faq", id: String(index), title: question, hint: "常见问题", kind: "问题" })),
    ];
    this.paletteItems = (query
      ? items.filter(item => (item.title + " " + item.hint + " " + item.kind).toLowerCase().includes(query))
      : items.filter(item => item.type === "section")).slice(0, 12);
    this.paletteIndex = 0;
    this.paintPalette();
  }

  paintPalette() {
    const list = this.root.querySelector(".atlas-palette-results");
    list.innerHTML = this.paletteItems.length
      ? this.paletteItems.map((item, index) => `<li><button type="button" role="option" aria-selected="${index === this.paletteIndex}"
          class="${index === this.paletteIndex ? "is-active" : ""}" data-palette-index="${index}">
          <span class="atlas-palette-kind">${item.kind}</span>
          <span class="atlas-palette-title">${e(item.title)}</span>
          <span class="atlas-palette-hint">${e(item.hint)}</span>
        </button></li>`).join("")
      : '<li class="atlas-palette-empty">没有匹配的结果，试试模型名、板块名或提示词关键词。</li>';
  }

  activatePalette(index) {
    const item = this.paletteItems[index];
    if (!item) return;
    this.closePalette();
    if (item.type === "model") {
      this.select(item.id, true);
      this.jump("model-orbit");
    } else if (item.type === "prompt") {
      const prompt = PROMPTS.find(entry => entry.id === item.id);
      this.promptFilter = prompt.category;
      this.filterPrompts();
      this.jump("prompt-library");
    } else if (item.type === "faq") {
      const details = this.root.querySelectorAll("#faq details")[Number(item.id)];
      if (details) details.open = true;
      this.jump("faq");
    } else {
      this.jump(item.id);
    }
  }

  async copyText(text, button, statusSelector) {
    const status = this.root.querySelector(statusSelector);
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      try { copied = document.execCommand("copy"); } catch { copied = false; }
      area.remove();
    }
    if (status) status.textContent = copied ? "已复制到剪贴板。" : "复制失败，请手动选中文本复制。";
    if (copied && button) {
      const label = button.textContent;
      button.textContent = "已复制";
      setTimeout(() => { button.textContent = label; }, 1600);
    }
  }

  filterModels() {
    const query = this.root.querySelector("[data-model-query]").value.trim().toLowerCase();
    const grid = this.root.querySelector(".atlas-models");
    const sorted = [...this.cards].sort((a, b) => {
      if (this.sort === "name") return a.model.name.localeCompare(b.model.name, "zh-Hans-CN");
      if (this.sort === "provider") return a.model.provider.localeCompare(b.model.provider, "zh-Hans-CN");
      if (this.sort === "orbit") return a.model.orbit.localeCompare(b.model.orbit);
      return MODEL_UNIVERSE.indexOf(a.model) - MODEL_UNIVERSE.indexOf(b.model);
    });
    for (const { element } of sorted) grid.append(element);
    let count = 0;
    for (const { element, model, terms } of this.cards) {
      const inFilter = this.filter === "all" || (this.filter === "favorites"
        ? this.favorites.includes(model.id) : model.orbit === this.filter);
      const match = inFilter && terms.includes(query);
      element.hidden = !match;
      if (match) count++;
    }
    for (const control of this.root.querySelectorAll("[data-orbit-filter]")) {
      control.setAttribute("aria-pressed", String(control.dataset.orbitFilter === this.filter));
    }
    this.root.querySelector(".atlas-result-count").textContent = count + " 个模型家族";
    const empty = this.root.querySelector(".atlas-directory-empty") || this.root.querySelector("#model-directory .atlas-empty");
    empty.textContent = this.filter === "favorites" && !query
      ? "还没有收藏的模型。在小宇宙选中模型后点「收藏」，就会出现在这里。"
      : "没有匹配的模型。试试其他关键词或分类。";
    empty.hidden = count !== 0;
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
      ctx.fillStyle = "#e6f0ff"; // --dark-text in brand-theme.css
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
