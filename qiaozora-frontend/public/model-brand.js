import { apiUrl } from "./api-client.js";

export const MODEL_BRAND_ASSETS = Object.freeze({
  deepseek: "deepseek.svg",
  openai: "openai.svg",
  anthropic: "anthropic.svg",
  google: "google.svg",
  qwen: "qwen.svg",
  kimi: "kimi.svg",
  minimax: "minimax.svg",
  zhipu: "zhipu.svg",
  gemini: "gemini.svg",
  grok: "grok.svg",
  meta: "meta.svg",
  mistral: "mistral.svg",
  microsoft: "microsoft.svg",
  ibm: "ibm.svg",
  nvidia: "nvidia.svg",
  cohere: "cohere.svg",
  aws: "aws.svg",
  ai21: "ai21.svg",
  yi: "yi.svg",
  hunyuan: "hunyuan.svg",
  wenxin: "wenxin.svg",
  spark: "spark.svg",
  stepfun: "stepfun.svg",
  baichuan: "baichuan.svg",
  doubao: "doubao.svg",
  sora: "sora.svg",
  midjourney: "midjourney.svg",
  runway: "runway.svg",
  kling: "kling.svg",
  luma: "luma.svg",
  pika: "pika.svg",
  flux: "flux.svg",
  stability: "stability.svg",
  ideogram: "ideogram.svg",
  recraft: "recraft.svg",
  hailuo: "hailuo.svg",
  bytedance: "bytedance.svg",
  alibaba: "alibaba.svg",
});

const families = [
  ["deepseek", /^(?:deepseek|深度求索)(?:[-_.\s]|$)/i],
  ["sora", /^sora(?:[-_.\s]|$)/i],
  ["gemini", /^gemini(?:[-_.\s]|$)/i],
  ["openai", /^(?:gpt|chatgpt|codex|dall-e|o[134])(?:[-_.\s]|$)/i],
  ["anthropic", /^claude(?:[-_.\s]|$)/i],
  ["google", /^(?:imagen|veo)(?:[-_.\s]|$)/i],
  ["alibaba", /^(?:wan(?:x|[ -]?2)?|通义万相)(?:[-_.\s0-9]|$)/i],
  ["qwen", /^(?:qwen|qwq|qvq|通义|千问)(?:[\d_.\-\s]|$)/i],
  ["kimi", /^(?:kimi|moonshot)(?:[-_.\s]|$)/i],
  ["minimax", /^minimax(?:[-_.\s]|$)/i],
  ["zhipu", /^(?:glm|cogview|cogvideox|zhipu|智谱)(?:[-_.\s0-9]|$)/i],
];
const additionalFamilies = {
  grok: "grok|xai", meta: "llama", mistral: "mistral|mixtral|codestral|pixtral",
  microsoft: "phi", ibm: "granite", nvidia: "nemotron", cohere: "command|cohere",
  aws: "nova", ai21: "jamba|ai21", yi: "yi", hunyuan: "hunyuan|混元",
  wenxin: "ernie|wenxin|文心", spark: "spark|讯飞星火", stepfun: "step|stepfun|阶跃",
  baichuan: "baichuan|百川", doubao: "doubao|豆包", midjourney: "midjourney",
  runway: "runway", kling: "kling|可灵", luma: "luma|dream.machine", pika: "pika",
  flux: "flux", stability: "stable.diffusion|stability", ideogram: "ideogram",
  recraft: "recraft", hailuo: "hailuo|海螺", bytedance: "seedance|seedream",
};
for (const [brand, names] of Object.entries(additionalFamilies)) {
  families.push([brand, new RegExp(`^(?:${names})(?:[-_.\\s0-9]|$)`, "i")]);
}
const providers = Object.freeze({
  deepseek: "deepseek", "深度求索": "deepseek",
  openai: "openai", anthropic: "anthropic", "anthropic claude": "anthropic",
  gemini: "gemini", google: "google", "google gemini": "gemini",
  qwen: "qwen", "阿里云百炼": "qwen", "通义千问": "qwen",
  kimi: "kimi", moonshot: "kimi", "月之暗面 kimi": "kimi",
  xai: "grok", "x.ai": "grok", meta: "meta", mistral: "mistral", microsoft: "microsoft",
  ibm: "ibm", nvidia: "nvidia", cohere: "cohere", bedrock: "aws", amazon: "aws", ai21: "ai21",
  "百度": "wenxin", "腾讯": "hunyuan", "科大讯飞": "spark", "字节跳动": "doubao", "快手": "kling",
  minimax: "minimax", zhipu: "zhipu", "智谱 glm": "zhipu", "智谱": "zhipu",
});

export function modelBrandImage(brand) {
  const file = Object.hasOwn(MODEL_BRAND_ASSETS, brand) ? MODEL_BRAND_ASSETS[brand] : "";
  return file ? `./model-logos/${file}` : "";
}

export function modelAvatarSource(model, { preferBrand = false } = {}) {
  const uploaded = Number.isSafeInteger(model.avatarRevision) && /^model_[A-Za-z0-9_-]{1,64}$/.test(model.key)
    ? apiUrl(`/api/model-avatars/${model.key}?rev=${model.avatarRevision}`) : "";
  if (uploaded && !preferBrand) return uploaded;
  const id = (model.id || "").trim();
  const family = id.split("/").at(-1);
  const brand = families.find(([, pattern]) => pattern.test(family))?.[0] ||
    [model.preset, model.provider?.trim().toLowerCase()].find(value => Object.hasOwn(providers, value));
  const owner = Object.hasOwn(MODEL_BRAND_ASSETS, brand) ? brand : providers[brand];
  return modelBrandImage(owner) || uploaded;
}
