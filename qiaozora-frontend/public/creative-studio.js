import { escapeHtml as e } from "./core.js";
import { t } from "./locale.js";

export const creativePages = [
  ["office", "办公", "briefcase"],
  ["copywriting", "文案写作", "pen"],
  ["image-design", "图像生成", "image"],
  ["video-generation", "视频脚本", "video"],
  ["creative-ideas", "创作灵感", "bulb"],
];

const studios = {
  copywriting: {
    tone: "purple", category: "写作",
    description: "为不同受众和渠道撰写发布文案，明确语气、篇幅和行动引导。",
    brief: "描述产品、核心信息和目标受众。可补充卖点、必须使用的词或已有文案。",
    fields: [["channel", "发布渠道", ["品牌官网", "小红书", "微信公众号", "短视频平台", "电子邮件"]],
      ["voice", "品牌语气", ["自然亲切", "专业克制", "活泼有趣", "简洁有力"]],
      ["length", "目标篇幅", ["约 150 字", "约 300 字", "约 600 字", "约 1,000 字"]],
      ["cta", "行动引导", "例如 查看详情、注册体验或预约演示"]],
    templates: [
      ["产品发布", "从真实卖点出发，写标题、正文和引导。", { channel: "品牌官网", voice: "简洁有力" }, "为 [产品名称] 创建发布文案，面向 [目标用户]，突出 [核心卖点] 和 [使用场景]。"],
      ["社交媒体推广", "按渠道特点调整开头、节奏和话题。", { channel: "小红书", voice: "自然亲切" }, "写一篇面向 [受众] 的种草笔记，以 [使用场景] 开场。要点：[真实体验或卖点]。"],
      ["活动邀请", "把活动亮点、时间地点和报名方式讲清楚。", { channel: "电子邮件", cta: "完成报名" }, "为 [活动名称] 写邀请文案。活动时间 [时间]，地点 [地点]，亮点 [内容]。"],
    ],
    output: "交付三条标题备选、一版完整正文和行动引导。渠道需要时添加话题标签。事实和数据只使用提供的信息。",
  },
  "image-design": {
    tone: "mint", category: "写作",
    description: "用服务端已配置的图像模型生成海报、产品图和插画，明确比例、风格、光线与排除项。",
    brief: "描述主体、场景、构图和画面用途。需要文字留白时请写明位置。",
    fields: [["ratio", "画幅比例", ["1:1", "4:5", "3:2", "9:16", "16:9"]],
      ["style", "视觉风格", ["写实摄影", "电影质感", "产品渲染", "扁平插画", "水彩手绘"]],
      ["lighting", "光线", ["柔和自然光", "棚拍柔光", "高对比侧光", "夜景霓虹", "日落暖光"]],
      ["palette", "配色", "例如 深蓝主色，银白点缀"], ["avoid", "排除元素", "例如 水印、杂乱背景或过曝"]],
    templates: [
      ["电影感海报", "设置主视角、氛围与标题留白。", { ratio: "4:5", style: "电影质感", lighting: "夜景霓虹" }, "为一部城市短片构思海报。主体站在雨夜天桥，前景有雨滴，背景为城市灯光，上方留出标题空间。"],
      ["产品主图", "突出产品材质和轮廓，适合电商展示。", { ratio: "1:1", style: "产品渲染", lighting: "棚拍柔光", avoid: "水印、道具遮挡产品" }, "为 [产品] 设计主图。描述外观 [颜色和材质]、形体特征 [特征] 与背景 [背景要求]。"],
      ["故事插画", "统一角色、场景和色彩风格。", { ratio: "3:2", style: "水彩手绘", lighting: "日落暖光" }, "为 [故事片段] 构思插画。角色 [造型] 在 [地点] 正在 [动作]，情绪为 [氛围]。"],
    ],
    output: "提示词明确主体、景别、光线、材质和留白，并列出负向提示词、构图及画幅参数。",
    note: "未配置图像模型时仍可编辑提示词、套用模板、复制或带入新对话。",
  },
  "video-generation": {
    tone: "cyan", category: "写作",
    description: "规划从开场到结尾的视频脚本与分镜，统一画幅、镜头走向、声音和字幕；这里不直接生成视频。",
    brief: "描述视频主题、主角与发生的事件。补充发布平台、镜头要求或已有素材。",
    fields: [["duration", "视频时长", ["15 秒", "30 秒", "60 秒", "90 秒"]], ["ratio", "画幅比例", ["9:16", "16:9", "1:1"]],
      ["camera", "镜头风格", ["自然纪实", "电影运镜", "固定机位", "快节奏剪辑", "动画分镜"]],
      ["audio", "声音方案", ["旁白与配乐", "对白与环境声", "仅配乐与字幕", "无声画面"]],
      ["continuity", "连续性要求", "例如 角色服装统一、同一场景光线一致"]],
    templates: [
      ["30 秒产品短片", "依次安排开场、功能演示和结尾引导。", { duration: "30 秒", camera: "快节奏剪辑" }, "为 [产品] 写一支演示短片，以 [问题场景] 开场，展示 [功能和结果]，最后引导 [行动]。"],
      ["氛围叙事", "通过连贯镜头和环境声呈现情绪。", { duration: "60 秒", ratio: "16:9", camera: "电影运镜", audio: "对白与环境声" }, "围绕 [主题] 写一段短片。主角在 [场景] 经历 [关键事件]，色彩参考 [描述]。"],
      ["教程短视频", "把操作拆成便于拍摄和复现的步骤。", { duration: "60 秒", camera: "固定机位" }, "为 [技能或流程] 设计一支教程。受众是 [群体]，必须演示的步骤为 [步骤]。"],
    ],
    output: "按时间码交付分镜表。每镜写明秒数、画面、动作、机位或运镜、声音和字幕，时长总和与设定一致。另附每镜生成提示词。",
    note: "可将分镜和生成提示词带入新对话，再用视频生成工具渲染。",
  },
  "creative-ideas": {
    tone: "purple", category: "学习",
    description: "从一个问题发散多个创作方向，并为每个方向留下可以验证的下一步。",
    brief: "写下最近遇到的问题、感兴趣的主题或想探索的机会，并注明预算、受众和时间等约束。",
    fields: [["approach", "探索方法", ["多角度发散", "用户痛点", "反向思考", "跨领域组合", "系列规划"]],
      ["count", "构思数量", ["5 个", "8 个", "12 个"]], ["target", "目标受众", "例如 需要整理日程的学生"],
      ["constraints", "资源限制", "例如 一周内可完成，只有手机拍摄"]],
    templates: [
      ["栏目选题库", "从一个主题延伸成可持续更新的系列。", { approach: "系列规划", count: "8 个" }, "为 [账号或栏目] 规划系列选题。核心主题是 [主题]，已有内容包括 [内容]。"],
      ["新产品构思", "从用户痛点到原型验证。", { approach: "用户痛点", count: "5 个" }, "根据 [用户痛点] 发散产品方案。可用资源：[资源]。优先考虑可快速验证的想法。"],
      ["跨界灵感", "从不同场景提炼可组合的做法。", { approach: "跨领域组合", count: "8 个" }, "尝试将 [领域 A] 和 [领域 B] 结合。围绕 [拟解决的问题] 思考几种可以落地的方式。"],
    ],
    output: "逐条给出名称、核心概念、适用场景、落地难度和第一步。最后选出最值得尝试的两条并说明选择依据。",
  },
};

function studioField([id, label, values], draft) {
  const value = draft[id] || "";
  const control = Array.isArray(values) ? `<select class="input" name="${id}">${values.map(option =>
    `<option${option === value ? " selected" : ""}>${option}</option>`).join("")}</select>` :
    `<input class="input" name="${id}" maxlength="240" value="${e(value)}" placeholder="${e(values)}">`;
  return `<label>${label}${control}</label>`;
}

export class CreativeStudio {
  constructor({ host, icon, button, draftChat, promptEditor, copy, toast, getConfig, getSync, refreshConfig, generateImage }) {
    Object.assign(this, { host, icon, button, draftChat, promptEditor, copy, toast, getConfig, getSync, refreshConfig, generateImage });
    this.drafts = new Map();
    this.imageResults = [];
    this.imageBusy = false;
  }
  clear() { this.drafts.clear(); }
  render(page) {
    if (page === "image-design") return this.renderImageStudio();
    const [ , title, glyph] = creativePages.find(([key]) => key === page);
    const { tone, description, brief, fields, templates, note, output } = studios[page];
    const draft = this.drafts.get(page) || {};
    return `<section class="workspace-studio creative-studio" data-creative-studio="${page}">
      <header class="studio-hero studio-hero-${tone}"><div class="studio-copy"><span class="studio-glyph">${this.icon(glyph)}</span>
        <div><h1 id="page-title" tabindex="-1">${t(title)}</h1><p>${description}</p></div></div>
        <a href="#creation" class="btn">${this.icon("pen")}${t("AI 创作")}</a></header>
      <div class="studio-layout">
        <section class="studio-card"><h2>创作草案</h2>
          <form data-studio-form class="studio-form">
            <label>创作需求<textarea class="input" name="brief" maxlength="4000" placeholder="${e(brief)}" required>${e(draft.brief || "")}</textarea></label>
            <div class="studio-fields">${fields.map(field => studioField(field, draft)).join("")}</div>
            <div class="studio-feedback"><span data-studio-count></span><p role="status" data-studio-feedback></p></div>
          </form>
        </section>
        <aside class="studio-card"><h2>创作模板</h2><div class="studio-template-list">
          ${templates.map(([name, description], index) => `<button type="button" class="studio-template" data-studio-template="${index}">
            <span class="studio-glyph">${this.icon(glyph)}</span><span><strong>${name}</strong><small>${description}</small></span>${this.icon("chevron")}</button>`).join("")}</div>
          <div class="studio-deliverable"><h3>交付要求</h3><p>${output}</p>${note ? `<p>${note}</p>` : ""}</div>
        </aside>
        <section class="studio-card studio-preview"><div class="studio-card-header"><h2>提示词预览</h2>
          <div class="studio-actions">
            ${this.button("studio-copy", "复制提示词", "copy", "btn")}
            ${this.button("studio-save", "保存为提示词", "bookmark", "btn")}
            ${this.button("studio-chat", t("带入新对话"), "arrow", "btn btn-primary")}
          </div></div>
          <pre data-studio-preview></pre>
        </section>
      </div>
    </section>`;
  }
  renderImageStudio() {
    const studio = studios["image-design"];
    const draft = this.drafts.get("image-design") || {};
    const models = this.getConfig?.()?.imageModels || [];
    const authenticated = Boolean(this.getSync?.()?.authenticated);
    const modelOptions = models.length
      ? models.map(model => `<option value="${e(model.key)}"${model.key === draft.modelKey ? " selected" : ""}>${e(model.name)} · ${e(model.provider)}</option>`).join("")
      : `<option value="">${authenticated ? "未配置图像模型" : "登录后读取图像模型"}</option>`;
    return `<section class="workspace-studio creative-studio image-studio" data-creative-studio="image-design">
      <header class="studio-hero studio-hero-mint"><div class="studio-copy"><span class="studio-glyph">${this.icon("image")}</span>
        <div><h1 id="page-title" tabindex="-1">${t("图像生成")}</h1><p>${studio.description}</p></div></div>
        <a href="#creation" class="btn">${this.icon("pen")}${t("AI 创作")}</a></header>
      <div class="image-layout">
        <section class="studio-card image-controls"><h2>生成设置</h2>
          <form data-studio-form class="studio-form">
            <label>图像模型<select class="input" name="modelKey" data-image-model ${models.length ? "" : "disabled"}>${modelOptions}</select></label>
            <label>创作需求<textarea class="input" name="brief" maxlength="4000" placeholder="${e(studio.brief)}" required>${e(draft.brief || "")}</textarea></label>
            <div class="studio-fields">${studio.fields.map(field => studioField(field, draft)).join("")}
              <label>生成数量<select class="input" name="count">${[1, 2, 3, 4].map(n =>
                `<option value="${n}"${String(n) === String(draft.count || 1) ? " selected" : ""}>${n} 张</option>`).join("")}</select></label>
            </div>
            <div class="studio-feedback"><span data-studio-count></span><p role="status" data-studio-feedback></p></div>
            <button type="button" class="btn btn-primary image-generate" data-image-generate disabled>${this.icon("image")}生成图片</button>
            <p class="studio-muted" data-image-model-note>${models.length
              ? "生成会调用所选模型并计入模型用量。"
              : "尚未配置图像模型：请管理员在服务端「模型管理」中添加 OpenAI 兼容接口的图像模型，并把模型用途设为「图像模型」。提示词编辑、模板、复制与带入新对话仍可使用。"}</p>
          </form>
        </section>
        <section class="studio-card image-canvas" aria-label="生成结果">
          <div class="studio-card-header"><h2>画布</h2>
            <div class="studio-actions">${this.button("image-refresh-models", "刷新模型", "refresh", "btn")}</div></div>
          <div data-image-stage></div>
        </section>
        <aside class="studio-card image-templates"><h2>创作模板</h2><div class="studio-template-list">
          ${studio.templates.map(([name, description], index) => `<button type="button" class="studio-template" data-studio-template="${index}">
            <span class="studio-glyph">${this.icon("image")}</span><span><strong>${name}</strong><small>${description}</small></span>${this.icon("chevron")}</button>`).join("")}</div>
          <div class="studio-deliverable"><h3>交付要求</h3><p>${studio.output}</p><p>${studio.note}</p></div>
        </aside>
        <section class="studio-card studio-preview image-preview"><div class="studio-card-header"><h2>提示词预览</h2>
          <div class="studio-actions">
            ${this.button("studio-copy", "复制提示词", "copy", "btn")}
            ${this.button("studio-save", "保存为提示词", "bookmark", "btn")}
            ${this.button("studio-chat", t("带入新对话"), "arrow", "btn btn-primary")}
          </div></div>
          <pre data-studio-preview></pre>
        </section>
      </div>
    </section>`;
  }
  mount() {
    const root = this.host.querySelector("[data-creative-studio]");
    if (!root) return;
    const page = root.dataset.creativeStudio;
    if (page === "image-design") return this.mountImageStudio(root);
    const studio = studios[page];
    const label = creativePages.find(([key]) => key === page)[1];
    const form = root.querySelector("[data-studio-form]");
    const feedback = root.querySelector("[data-studio-feedback]");
    let prompt;
    const update = () => {
      const draft = Object.fromEntries(new FormData(form));
      this.drafts.set(page, draft);
      const fields = studio.fields.filter(([key]) => draft[key].trim()).map(([key, name]) => name + "：" + draft[key].trim());
      prompt = draft.brief.trim() ? [label, "创作需求\n" + draft.brief.trim(), ...fields, "交付要求\n" + studio.output].join("\n\n") : "";
      root.querySelector("[data-studio-count]").textContent = draft.brief.length + " / 4000";
      root.querySelector("[data-studio-preview]").textContent = prompt || "填写创作需求后，预览会随输入更新。";
      for (const control of root.querySelectorAll(".studio-actions button")) control.disabled = !prompt;
    };
    update();
    form.addEventListener("input", () => { feedback.textContent = ""; update(); });
    form.addEventListener("submit", event => event.preventDefault());
    root.addEventListener("click", async event => {
      const template = event.target.closest("[data-studio-template]");
      if (template) {
        const [name, , fields, brief] = studio.templates[Number(template.dataset.studioTemplate)];
        for (const [key, , values] of studio.fields) form.elements[key].value = fields[key] ?? (Array.isArray(values) ? values[0] : "");
        if (!form.elements.brief.value.trim()) form.elements.brief.value = brief;
        update();
        feedback.textContent = "已应用「" + name + "」的设置。";
        form.elements.brief.focus();
      }
      if (!prompt) return;
      const action = event.target.closest("[data-action]")?.dataset.action;
      try {
        if (action === "studio-copy") await this.copy(prompt);
        if (action === "studio-save") this.promptEditor("", { title: label + "草案", category: studio.category, description: studio.description, content: prompt });
        if (action === "studio-chat") this.draftChat(prompt, label);
      } catch (error) { this.toast(error.message, true); }
    });
  }

  mountImageStudio(root) {
    const studio = studios["image-design"];
    const form = root.querySelector("[data-studio-form]");
    const preview = root.querySelector("[data-studio-preview]");
    const stage = root.querySelector("[data-image-stage]");
    const generate = root.querySelector("[data-image-generate]");
    const sizes = { "1:1": "1024x1024", "4:5": "1024x1280", "3:2": "1280x1024", "9:16": "1024x1792", "16:9": "1792x1024" };
    const values = () => Object.fromEntries(new FormData(form));
    const promptOf = draft => {
      const parts = [draft.brief?.trim()];
      for (const [name, label] of studio.fields) {
        const value = draft[name]?.trim();
        if (value) parts.push(`${label}：${value}`);
      }
      return parts.filter(Boolean).join("\n");
    };
    const paintStage = message => {
      if (this.imageBusy) {
        stage.innerHTML = `<div class="image-stage-state" role="status"><span class="image-spinner" aria-hidden="true"></span>
          <strong>正在生成图片…</strong><p>模型出图通常需要几十秒，请不要重复提交。</p></div>`;
        return;
      }
      if (message) {
        stage.innerHTML = `<div class="image-stage-state image-stage-error" role="alert"><strong>生成失败</strong><p>${e(message)}</p></div>`;
        return;
      }
      if (this.imageResults.length) {
        stage.innerHTML = `<div class="image-results">${this.imageResults.map((image, index) => {
          const src = image.b64 ? `data:image/png;base64,${image.b64}` : image.url;
          return `<figure class="image-result"><img src="${e(src)}" alt="生成的图片 ${index + 1}">
            <figcaption>${image.revisedPrompt ? `<span>${e(image.revisedPrompt)}</span>` : ""}
            <a class="btn" href="${e(src)}" download="qiaozora-image-${index + 1}.png" target="_blank" rel="noopener noreferrer">${this.icon("download")}下载</a></figcaption></figure>`;
        }).join("")}</div>`;
        return;
      }
      const models = this.getConfig?.()?.imageModels || [];
      stage.innerHTML = `<div class="image-stage-state"><span class="studio-glyph">${this.icon("image")}</span>
        <strong>${models.length ? "填写左侧需求，生成第一张图" : "未配置图像模型"}</strong>
        <p>${models.length ? "可先套用右侧模板，再调整画幅、风格、光线与配色。"
          : "请管理员在服务端「模型管理」中添加 OpenAI 兼容接口的图像模型，并把用途设为「图像模型」；配置后点「刷新模型」。"}</p></div>`;
    };
    const update = () => {
      const draft = values();
      this.drafts.set("image-design", draft);
      const prompt = promptOf(draft);
      preview.textContent = prompt || "填写创作需求后，预览会随输入更新。";
      root.querySelector("[data-studio-count]").textContent = `${draft.brief?.length || 0} / 4000`;
      const models = this.getConfig?.()?.imageModels || [];
      generate.disabled = this.imageBusy || !prompt || !models.length || !draft.modelKey;
      generate.innerHTML = `${this.icon("image")}${this.imageBusy ? "生成中…" : "生成图片"}`;
      root.querySelectorAll("[data-action^='studio-']").forEach(button => { button.disabled = !prompt; });
      return prompt;
    };
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("submit", event => event.preventDefault());
    root.querySelectorAll("[data-studio-template]").forEach(button => button.addEventListener("click", () => {
      const template = studio.templates[Number(button.dataset.studioTemplate)];
      for (const [name, value] of Object.entries(template[2])) if (form.elements[name]) form.elements[name].value = value;
      if (!form.elements.brief.value.trim()) form.elements.brief.value = template[3];
      root.querySelector("[data-studio-feedback]").textContent = `已填入「${template[0]}」模板。`;
      update();
    }));
    root.querySelector("[data-action='image-refresh-models']")?.addEventListener("click", async () => {
      await this.refreshConfig?.();
      const models = this.getConfig?.()?.imageModels || [];
      const select = root.querySelector("[data-image-model]");
      select.disabled = !models.length;
      select.innerHTML = models.length
        ? models.map(model => `<option value="${e(model.key)}">${e(model.name)} · ${e(model.provider)}</option>`).join("")
        : `<option value="">未配置图像模型</option>`;
      root.querySelector("[data-image-model-note]").textContent = models.length
        ? "生成会调用所选模型并计入模型用量。"
        : "尚未配置图像模型：请管理员在服务端「模型管理」中添加 OpenAI 兼容接口的图像模型，并把模型用途设为「图像模型」。提示词编辑、模板、复制与带入新对话仍可使用。";
      paintStage();
      update();
    });
    generate.addEventListener("click", async () => {
      const draft = values(), prompt = promptOf(draft);
      if (!prompt || !draft.modelKey || this.imageBusy) return;
      this.imageBusy = true;
      update();
      paintStage();
      try {
        const result = await this.generateImage({
          requestId: `image_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
          prompt, size: sizes[draft.ratio] || "1024x1024", count: Number(draft.count || 1), modelKey: draft.modelKey });
        this.imageResults = result.images || [];
        this.toast(`已生成 ${this.imageResults.length} 张图片`);
        paintStage(this.imageResults.length ? "" : "模型没有返回图片，请调整提示词后重试。");
      } catch (error) {
        paintStage(error?.message || "图像生成暂时无法完成，请稍后重试。");
      } finally {
        this.imageBusy = false;
        update();
      }
    });
    const action = (name, run) => root.querySelector(`[data-action='${name}']`)?.addEventListener("click", () => {
      const prompt = update();
      if (prompt) run(prompt);
    });
    action("studio-copy", async prompt => {
      await this.copy(prompt);
      root.querySelector("[data-studio-feedback]").textContent = "提示词已复制。";
    });
    action("studio-save", prompt => this.promptEditor("", { title: "图像生成草案", category: studio.category, description: studio.description, content: prompt }));
    action("studio-chat", prompt => this.draftChat(prompt, "图像生成"));
    paintStage();
    update();
  }
}
