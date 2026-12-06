import { escapeHtml as e } from "./core.js";
import { t } from "./locale.js";
import { modelAvatarSource } from "./model-brand.js";

const efforts = {
  auto: ["自动", "沿用当前模型的默认设置。"],
  low: ["轻量", "适合简单问题和较快的回复。"],
  medium: ["均衡", "兼顾推理深度与回复速度。"],
  high: ["深入", "适合需要分析多个步骤的问题。"],
  max: ["最强", "为复杂问题分配更多推理资源。"],
};

export function reasoningLevels(model, withPlugins) {
  const available = withPlugins && model.reasoningWithTools === false ? [] : model.reasoningEfforts;
  return ["auto", ...Object.keys(efforts).filter(key => key !== "auto" && Array.isArray(available) && available.includes(key))];
}

export function selectedReasoning(model, preference, withPlugins) {
  return reasoningLevels(model, withPlugins).includes(preference) ? preference : "auto";
}

function modelMark(model, icon) {
  const source = modelAvatarSource(model, { preferBrand: true });
  return `<span class="new-chat-model-mark" aria-hidden="true">${source ?
    `<img src="${e(source)}" alt="" draggable="false">` : icon("orbit")}</span>`;
}

export function reasoningButton(icon) {
  return `<details class="new-chat-reasoning">
    <summary class="new-chat-tool new-chat-effort-trigger" aria-label="${t("选择推理强度")}" title="${t("选择推理强度")}">
      ${icon("reasoning")}<span data-new-chat-effort-label>${t("自动")}</span>${icon("down")}
    </summary>
    <div class="new-chat-reasoning-panel" data-new-chat-effort-panel role="group" aria-label="${t("推理强度")}"></div>
  </details>`;
}

export function paintReasoning(details, model, preference, withPlugins, icon) {
  const levels = reasoningLevels(model, withPlugins);
  const selected = levels.includes(preference) ? preference : "auto";
  const panel = details.querySelector("[data-new-chat-effort-panel]");
  const unavailable = withPlugins && model.reasoningWithTools === false ? "此模型使用插件时沿用默认推理设置。" :
    model.ready ? "当前模型使用默认推理设置。" : "接入模型后可选择该模型支持的推理档位。";
  panel.innerHTML = `<header class="new-chat-effort-header">
      <span class="new-chat-effort-emblem">${icon("reasoning")}</span>
      <h2>${t("推理强度")}</h2>
      <button type="button" class="new-chat-tool" data-action="new-chat-effort-reset"
        aria-label="${t("恢复默认推理强度")}" title="${t("恢复默认推理强度")}">${icon("refresh")}</button>
    </header>
    <div class="new-chat-effort-model">${model.ready ? `${modelMark(model, icon)}<span title="${e(model.name || model.model)}">${e(model.name || model.model)}</span>` :
      `<span>${t("尚未选择模型")}</span>`}<output data-effort-output for="new-chat-effort"></output></div>
    ${levels.length > 1 ? `<div class="new-chat-effort-scale">
      <input type="range" id="new-chat-effort" min="0" max="${levels.length - 1}" step="1"
        aria-label="${t("推理强度")}" aria-describedby="new-chat-effort-description" data-levels="${levels.join(" ")}">
      <div class="new-chat-effort-ticks" aria-hidden="true">${levels.map(key => `<span>${t(efforts[key][0])}</span>`).join("")}</div>
    </div>` : ""}
    <p id="new-chat-effort-description">${levels.length === 1 ? t(unavailable) : ""}</p>`;
  paintEffortValue(details, selected);
}

export function paintEffortValue(details, value, preview = false) {
  const [label, description] = efforts[value];
  details.querySelector("[data-effort-output]").textContent = t(label);
  if (!preview) details.querySelector("[data-new-chat-effort-label]").textContent = t(label);
  const slider = details.querySelector("#new-chat-effort");
  if (slider) {
    slider.value = slider.dataset.levels.split(" ").indexOf(value);
    slider.setAttribute("aria-valuetext", t(label));
    slider.style.setProperty("--effort-percent", `${(Number(slider.value) / Number(slider.max)) * 100}%`);
    details.querySelector("#new-chat-effort-description").textContent = t(description);
  }
}

export function paintModelRail(rail, models, activeKey, pending, icon) {
  const paused = rail.dataset.paused === "true";
  rail.hidden = pending && !models.length;
  const chips = models.map(model => `<div class="new-chat-model-chip${model.key === activeKey ? " selected" : ""}">
    ${modelMark(model, icon)}<span title="${e(model.name || model.id)}">${e(model.name || model.id)}</span></div>`).join("");
  rail.innerHTML = `<header class="new-chat-model-rail-header">
      <h2>${icon("orbit")}${t("已接入模型")} <span>${models.length.toLocaleString()}</span></h2>
      <div class="new-chat-model-rail-actions">
        ${models.length ? `<button type="button" class="new-chat-tool new-chat-model-motion" data-action="new-chat-model-motion"
          aria-label="${t("暂停模型滚动")}" aria-pressed="${paused}" title="${t(paused ? "继续模型滚动" : "暂停模型滚动")}">
          <span data-model-motion-pause>${icon("pause")}</span><span data-model-motion-play>${icon("play")}</span></button>
          <button type="button" class="new-chat-model-link" data-action="new-chat-model-picker">${t("选择模型")}${icon("chevron")}</button>` :
          `<a class="new-chat-model-link" href="#models">${t("前往模型广场")}${icon("chevron")}</a>`}
      </div>
    </header>
    ${models.length ? `<div class="new-chat-model-viewport">
      <div class="new-chat-model-track">
        <div class="new-chat-model-group">${chips}</div><div class="new-chat-model-group" aria-hidden="true">${chips}</div>
      </div>
    </div>` : `<p class="new-chat-model-empty">${t("接入的模型会在这里显示。")}</p>`}`;
  rail.style.setProperty("--model-rail-duration", `${Math.max(36, models.length * 5)}s`);
}

export function modelPickerList(models, defaultModel, selectedKey, icon) {
  const choice = (key, label, description, model) => `<button type="button" class="new-chat-model-option" data-action="new-chat-select-model"
      data-id="${e(key)}" aria-pressed="${selectedKey === key}">
      ${modelMark(model, icon)}<span><strong>${e(label)}</strong><small>${e(description)}</small></span>
      ${selectedKey === key ? icon("check") : ""}
    </button>`;
  return `<div class="dialog-body new-chat-model-picker">
      <input class="input" id="new-chat-model-search" type="search" placeholder="${t("搜索已接入模型")}" aria-label="${t("搜索已接入模型")}" autofocus>
      <div class="new-chat-model-options">
        ${defaultModel ? choice("", t("使用默认模型"), defaultModel.name || defaultModel.id, defaultModel) : ""}
        ${models.filter(model => model.key).map(model => choice(model.key, model.name || model.id, [model.provider, model.id !== model.name ? model.id : ""].filter(Boolean).join(" · "), model)).join("")}
        <p data-new-chat-model-empty hidden>${t("没有匹配的模型")}</p>
      </div>
    </div>`;
}
