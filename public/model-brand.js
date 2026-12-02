export const MODEL_BRAND_ASSETS = Object.freeze({
  deepseek: "deepseek.svg",
  openai: "openai.svg",
  anthropic: "anthropic.svg",
  google: "google.svg",
  qwen: "qwen.svg",
  kimi: "kimi.svg",
  minimax: "minimax.svg",
  zhipu: "zhipu.svg",
});

const families = [
  ["deepseek", /^(?:deepseek|深度求索)(?:[-_.\s]|$)/i],
  ["openai", /^(?:gpt|chatgpt|codex|sora|dall-e|o[134])(?:[-_.\s]|$)/i],
  ["anthropic", /^claude(?:[-_.\s]|$)/i],
  ["google", /^(?:gemini|imagen|veo)(?:[-_.\s]|$)/i],
  ["qwen", /^(?:qwen|qwq|qvq|wan2|通义|千问)(?:[\d_.\-\s]|$)/i],
  ["kimi", /^(?:kimi|moonshot)(?:[-_.\s]|$)/i],
  ["minimax", /^minimax(?:[-_.\s]|$)/i],
  ["zhipu", /^(?:glm|cogview|cogvideox|zhipu|智谱)(?:[-_.\s0-9]|$)/i],
];
const providers = Object.freeze({
  deepseek: "deepseek", "深度求索": "deepseek",
  openai: "openai", anthropic: "anthropic", "anthropic claude": "anthropic",
  gemini: "google", google: "google", "google gemini": "google",
  qwen: "qwen", "阿里云百炼": "qwen", "通义千问": "qwen",
  kimi: "kimi", moonshot: "kimi", "月之暗面 kimi": "kimi",
  minimax: "minimax", zhipu: "zhipu", "智谱 glm": "zhipu", "智谱": "zhipu",
});

export function modelAvatarSource(model) {
  if (Number.isSafeInteger(model.avatarRevision) && /^model_[A-Za-z0-9_-]{1,64}$/.test(model.key)) {
    return `/api/model-avatars/${model.key}?rev=${model.avatarRevision}`;
  }
  const id = (model.id || "").trim();
  const family = id.split("/").at(-1);
  const brand = families.find(([, pattern]) => pattern.test(family))?.[0] ||
    [model.preset, model.provider?.trim().toLowerCase()].find(value => Object.hasOwn(providers, value));
  const owner = Object.hasOwn(MODEL_BRAND_ASSETS, brand) ? brand : providers[brand];
  return owner ? `./model-logos/${MODEL_BRAND_ASSETS[owner]}` : "";
}
