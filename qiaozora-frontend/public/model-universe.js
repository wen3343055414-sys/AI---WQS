// Orbit colors mirror the desaturated brand tokens in brand-theme.css
// (--dark-accent / --brand-lavender / --dark-pink); canvas needs literal values.
export const MODEL_ORBITS = Object.freeze([
  { id: "dialogue", label: "通用与推理", radius: 0.41, duration: 78, direction: 1, phase: -0.77, color: "#4dd8ff" },
  { id: "development", label: "开发与行业", radius: 0.70, duration: 126, direction: -1, phase: 0.21, color: "#a597ff" },
  { id: "creative", label: "图像与视频", radius: 1, duration: 184, direction: 1, phase: -0.17, color: "#e9a8ff" },
]);

// Product families and their publishers. This directory is independent of configured endpoints.
export const MODEL_UNIVERSE = Object.freeze([
  ["gpt", "GPT", "OpenAI", "openai", "dialogue", "通用对话、推理、编程与多模态理解。", "https://openai.com/api/"],
  ["claude", "Claude", "Anthropic", "anthropic", "dialogue", "处理长文档、分析信息和辅助编程。", "https://www.anthropic.com/claude"],
  ["gemini", "Gemini", "Google DeepMind", "gemini", "dialogue", "通过文本、图像、音频和视频理解内容。", "https://deepmind.google/models/gemini/"],
  ["deepseek", "DeepSeek", "深度求索", "deepseek", "dialogue", "适用于数学推理、代码和多轮对话。", "https://www.deepseek.com/"],
  ["qwen", "通义千问", "阿里云", "qwen", "dialogue", "覆盖多语言对话、代码与多模态理解。", "https://qwenlm.github.io/"],
  ["grok", "Grok", "xAI", "grok", "dialogue", "通用推理、代码和多模态对话。", "https://x.ai/grok"],
  ["kimi", "Kimi", "月之暗面", "kimi", "dialogue", "用于长文阅读、推理与编程。", "https://www.kimi.com/"],
  ["glm", "GLM", "智谱", "zhipu", "dialogue", "支持中文对话、开发和视觉理解。", "https://open.bigmodel.cn/"],

  ["llama", "Llama", "Meta", "meta", "development", "开放权重模型家族，用于应用开发和本地部署。", "https://ai.meta.com/llama/"],
  ["mistral", "Mistral", "Mistral AI", "mistral", "development", "涵盖通用对话、编程和多语种应用。", "https://mistral.ai/models"],
  ["phi", "Phi", "Microsoft", "microsoft", "development", "面向低资源环境的小型语言和多模态模型。", "https://www.microsoft.com/en-us/research/project/phi/"],
  ["granite", "Granite", "IBM", "ibm", "development", "用于企业文档、程序开发和检索增强生成。", "https://www.ibm.com/granite"],
  ["nemotron", "Nemotron", "NVIDIA", "nvidia", "development", "面向推理、代码和智能体开发的模型家族。", "https://www.nvidia.com/en-us/ai-data-science/nemotron/"],
  ["command", "Command", "Cohere", "cohere", "development", "用于企业知识检索、多语言与工具调用。", "https://cohere.com/command"],
  ["nova", "Nova", "Amazon", "aws", "development", "面向应用开发的文本和多模态模型家族。", "https://aws.amazon.com/nova/"],
  ["jamba", "Jamba", "AI21 Labs", "ai21", "development", "适用于长文档处理和企业语言应用。", "https://www.ai21.com/jamba/"],
  ["yi", "Yi", "零一万物", "yi", "development", "覆盖中英双语、代码和长文本场景。", "https://github.com/01-ai/Yi"],
  ["hunyuan", "腾讯混元", "腾讯", "hunyuan", "development", "涵盖语言理解、内容生成和视觉创作。", "https://hunyuan.tencent.com/"],
  ["ernie", "文心大模型", "百度", "wenxin", "development", "支持中文语言理解、知识应用和内容生成。", "https://yiyan.baidu.com/"],
  ["spark", "讯飞星火", "科大讯飞", "spark", "development", "用于中文问答、写作和行业应用。", "https://xinghuo.xfyun.cn/"],
  ["stepfun", "阶跃星辰", "StepFun", "stepfun", "development", "覆盖语言推理以及图像、音频和视频理解。", "https://www.stepfun.com/"],
  ["baichuan", "百川大模型", "百川智能", "baichuan", "development", "面向中文问答、知识检索和专业场景。", "https://www.baichuan-ai.com/"],
  ["doubao", "豆包", "字节跳动", "doubao", "development", "面向对话、编程、语音与视觉理解。", "https://www.volcengine.com/product/doubao"],
  ["minimax", "MiniMax", "MiniMax", "minimax", "development", "模型涵盖对话、代码、语音和多模态生成。", "https://www.minimax.io/"],

  ["sora", "Sora", "OpenAI", "sora", "creative", "根据文字和图像生成视频。", "https://openai.com/sora/"],
  ["veo", "Veo", "Google DeepMind", "google", "creative", "用于生成视频、镜头和叙事画面。", "https://deepmind.google/models/veo/"],
  ["midjourney", "Midjourney", "Midjourney", "midjourney", "creative", "根据文字生成风格化图像和概念画面。", "https://www.midjourney.com/"],
  ["runway", "Runway", "Runway", "runway", "creative", "用于影像生成、编辑与镜头设计。", "https://runwayml.com/"],
  ["kling", "可灵 Kling", "快手", "kling", "creative", "支持文生视频、图生视频和镜头创作。", "https://klingai.com/"],
  ["luma", "Dream Machine", "Luma AI", "luma", "creative", "根据提示词和参考画面生成视频与图像。", "https://lumalabs.ai/dream-machine"],
  ["pika", "Pika", "Pika Labs", "pika", "creative", "生成短片、特效以及基于图像的视频。", "https://pika.art/"],
  ["flux", "FLUX", "Black Forest Labs", "flux", "creative", "用于图像生成、编辑与风格探索。", "https://bfl.ai/"],
  ["stable-diffusion", "Stable Diffusion", "Stability AI", "stability", "creative", "支持文生图、图像编辑及本地创作流程。", "https://stability.ai/stable-image"],
  ["ideogram", "Ideogram", "Ideogram", "ideogram", "creative", "适用于海报、排版文字和视觉创意。", "https://ideogram.ai/"],
  ["recraft", "Recraft", "Recraft", "recraft", "creative", "生成插画、矢量图和设计素材。", "https://www.recraft.ai/"],
  ["hailuo", "海螺视频", "MiniMax", "hailuo", "creative", "根据提示词与参考图像生成视频。", "https://hailuoai.video/"],
  ["seedance", "Seedance", "字节跳动 Seed", "bytedance", "creative", "面向文本、图片和音频等参考素材的视频生成。", "https://seed.bytedance.com/zh/"],
  ["wan", "通义万相", "阿里云", "alibaba", "creative", "覆盖图像与视频生成、编辑和创作。", "https://github.com/Wan-Video/Wan2.1"],
].map(([id, name, provider, brand, orbit, description, website]) => Object.freeze({
  id, name, provider, brand, orbit, description, website,
})));
