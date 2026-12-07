import { escapeHtml as e } from "./core.js";
import { t } from "./locale.js";

export const creativePages = [
  ["office", "办公", "briefcase"],
  ["copywriting", "文案写作", "pen"],
  ["image-design", "图像提示词", "image"],
  ["video-generation", "视频脚本", "video"],
  ["creative-ideas", "创作灵感", "bulb"],
];

const studios = {
  office: {
    tone: "blue", category: "办公",
    description: "把会议材料、工作进展或沟通要点整理成可以交付的内容。",
    brief: "粘贴会议纪要、项目进展或邮件背景。请写清要交付的内容及其中已确认的信息。",
    fields: [["deliverable", "交付类型", ["会议纪要", "工作汇报", "商务邮件", "行动计划"]],
      ["reader", "阅读对象", "例如 项目组、客户或管理层"], ["tone", "表达方式", ["正式清晰", "简洁直接", "友好专业"]],
      ["format", "交付格式", ["分节文档", "项目列表", "表格", "邮件正文"]]],
    templates: [
      ["会议纪要", "梳理决定、负责人和截止时间。", { deliverable: "会议纪要", format: "分节文档" }, "以下是会议记录。请区分已确认的决定、待确认的问题和下一步行动。\n\n会议记录："],
      ["项目周报", "汇总成果、进度、风险与下周计划。", { deliverable: "工作汇报", format: "表格" }, "根据以下本周进展整理项目周报。请标明各项状态、风险和下周负责人。\n\n进展与数据："],
      ["客户跟进邮件", "把上次沟通结果整理成下一步计划。", { deliverable: "商务邮件", format: "邮件正文" }, "根据以下沟通背景写一封跟进邮件，说明已达成的共识、需对方确认的内容和下一步安排。\n\n沟通背景："],
    ],
    output: "先给结论，再按交付类型组织正文。缺失的日期、负责人和数字用「待确认」标出。",
  },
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
    description: "为海报、产品图和插画撰写图像提示词，明确比例、风格、光线与排除项；这里不直接生成图片。",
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
    output: "先给可复制的图像提示词，再列负向提示词、构图及画幅参数。提示词明确主体、景别、光线、材质和留白。",
    note: "可将图像提示词带入新对话，再用图像生成工具出图。",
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
  constructor({ host, icon, button, draftChat, promptEditor, copy, toast }) {
    Object.assign(this, { host, icon, button, draftChat, promptEditor, copy, toast });
    this.drafts = new Map();
  }
  clear() { this.drafts.clear(); }
  render(page) {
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
  mount() {
    const root = this.host.querySelector("[data-creative-studio]");
    if (!root) return;
    const page = root.dataset.creativeStudio;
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
};
