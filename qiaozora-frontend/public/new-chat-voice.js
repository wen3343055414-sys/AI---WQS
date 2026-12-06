import { language, t } from "./locale.js";

const voiceErrors = {
  "not-allowed": "麦克风权限未开启。请在浏览器的站点设置中允许麦克风。",
  "service-not-allowed": "浏览器未允许语音识别服务。",
  "audio-capture": "无法使用麦克风。请检查设备连接后重试。",
  "no-speech": "没有听到语音，请重试。",
  network: "浏览器语音服务暂时无法连接，请稍后重试。",
};

export function voiceButtons(icon) {
  const control = (action, label, glyph) => `<button type="button" class="new-chat-tool new-chat-${action}" data-action="new-chat-${action}"
    title="${t(label)}" aria-label="${t(label)}" aria-pressed="false">${icon(glyph)}</button>`;
  return control("dictation", "听写", "mic") + control("voice", "语音聊天", "waveform");
}

export function voiceStatus(icon) {
  return `<div class="new-chat-voice-strip" data-voice-strip hidden>
    <span class="new-chat-voice-indicator" aria-hidden="true">${icon("waveform")}</span>
    <p data-voice-status role="status"></p>
    <button type="button" class="new-chat-model-link" data-action="new-chat-voice-continue" hidden>${t("继续说话")}</button>
  </div>`;
}

function speakableText(text) {
  return text.replace(/```[\s\S]*?```/g, " ").replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#*`_>]+/g, "").replace(/\s+/g, " ").trim();
}

export class NewChatVoice {
  constructor({ app, send, checkModel, toast }) {
    Object.assign(this, { app, send, checkModel, toast });
    this.turn = null;
    this.recognition = null;
    this.utterance = null;
  }

  get input() { return this.app.querySelector(".new-chat-input textarea"); }

  paint() {
    const form = this.input?.form;
    if (!form) return;
    const turn = this.turn;
    for (const mode of ["dictation", "voice"]) {
      const button = form.querySelector(`[data-action="new-chat-${mode}"]`);
      button.setAttribute("aria-pressed", String(turn?.mode === mode));
    }
    const strip = form.querySelector("[data-voice-strip]");
    strip.hidden = !turn;
    strip.dataset.phase = turn?.phase || "";
    const status = strip.querySelector("[data-voice-status]");
    const message = t(turn?.message || "");
    if (status.textContent !== message) status.textContent = message;
    strip.querySelector('[data-action="new-chat-voice-continue"]').hidden = turn?.phase !== "ready";
  }

  setPhase(turn, phase, message) {
    if (this.turn !== turn) return;
    Object.assign(turn, { phase, message });
    this.paint();
  }

  stop() {
    this.turn = null;
    const recognition = this.recognition;
    this.recognition = null;
    recognition?.abort();
    if (this.utterance) {
      this.utterance = null;
      window.speechSynthesis.cancel();
    }
    this.paint();
  }

  syncRoute(draftKey) {
    if (this.turn && this.turn.draftKey !== draftKey) this.stop();
  }

  toggle(mode) {
    if (this.turn?.mode === mode) {
      if (mode === "dictation" && this.turn.phase === "listening") {
        this.setPhase(this.turn, "finishing", "正在完成听写…");
        this.recognition?.stop();
      } else this.stop();
      return;
    }
    this.stop();
    const input = this.input;
    if (!input) return;
    if (!window.isSecureContext) throw new Error(t("请通过 HTTPS 或本机地址使用麦克风。"));
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) throw new Error(t("当前浏览器不支持语音识别。"));
    if (mode === "voice") {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) throw new Error(t("当前浏览器不支持语音朗读。"));
      this.checkModel();
    }
    const turn = { mode, draftKey: input.form.dataset.draft };
    this.turn = turn;
    this.listen(turn);
  }

  continue() {
    if (this.turn?.phase !== "ready") return;
    this.checkModel();
    this.listen(this.turn);
  }

  listen(turn) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition();
    let transcript = "", error = "";
    this.recognition = recognition;
    recognition.lang = language;
    recognition.continuous = turn.mode === "dictation";
    recognition.onstart = () => {
      if (this.recognition === recognition && turn.phase === "starting")
        this.setPhase(turn, "listening", turn.mode === "dictation" ? "正在听写…" : "正在聆听…");
    };
    recognition.onresult = event => {
      if (this.recognition !== recognition) return;
      let text = "";
      for (let i = event.resultIndex; i < event.results.length; i++)
        if (event.results[i].isFinal) text += event.results[i][0].transcript;
      if (!text.trim()) return;
      transcript += text;
      if (turn.mode === "dictation") this.insert(text, turn.draftKey);
    };
    recognition.onerror = event => {
      if (this.recognition === recognition && event.error !== "aborted")
        error = voiceErrors[event.error] || "语音识别未完成，请重试。";
    };
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.recognition = null;
      if (turn.mode === "dictation") {
        this.stop();
        if (error && (error !== voiceErrors["no-speech"] || !transcript)) this.toast(t(error), true);
        else this.input?.focus({ preventScroll: true });
      } else if (error || !transcript.trim()) {
        this.setPhase(turn, "ready", error || voiceErrors["no-speech"]);
      } else void this.reply(turn, transcript.trim().slice(0, 20000));
    };
    this.setPhase(turn, "starting", "正在连接麦克风…");
    try { recognition.start(); }
    catch {
      this.stop();
      throw new Error(t("无法使用麦克风。请检查设备连接后重试。"));
    }
  }

  insert(text, draftKey) {
    const input = this.input;
    if (input?.form.dataset.draft !== draftKey) return;
    const start = input.selectionStart, end = input.selectionEnd;
    const prefix = /[A-Za-z0-9]$/.test(input.value.slice(0, start)) && /^[A-Za-z0-9]/.test(text) ? " " : "";
    const remaining = input.maxLength - input.value.length + end - start;
    if (remaining <= 0) return;
    input.setRangeText((prefix + text).slice(0, remaining), start, end, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async reply(turn, transcript) {
    this.setPhase(turn, "waiting", "模型正在回复…");
    try {
      const answer = await this.send(transcript, turn.draftKey, turn);
      if (this.turn !== turn) return;
      const spoken = speakableText(answer || "");
      if (spoken) this.speak(turn, Array.from(spoken.matchAll(/.{1,180}(?:\s|$)|.{1,180}/gu), match => match[0]));
      else this.setPhase(turn, "ready", "本轮没有可朗读的回复。");
    } catch (error) {
      if (this.turn !== turn) return;
      this.setPhase(turn, "ready", "语音消息未发送。");
      this.toast(error.message, true);
    }
  }

  speak(turn, parts, index = 0) {
    this.setPhase(turn, "speaking", "正在朗读回复…");
    const utterance = new SpeechSynthesisUtterance(parts[index]);
    utterance.lang = /\p{Script=Han}/u.test(parts[index]) ? "zh-CN" : language;
    this.utterance = utterance;
    utterance.onend = () => {
      if (this.utterance !== utterance || this.turn !== turn) return;
      this.utterance = null;
      if (index + 1 < parts.length) this.speak(turn, parts, index + 1);
      else this.setPhase(turn, "ready", "可以继续说话。");
    };
    utterance.onerror = () => {
      if (this.utterance !== utterance) return;
      this.utterance = null;
      this.setPhase(turn, "ready", "朗读暂不可用，回复已显示在对话中。");
    };
    window.speechSynthesis.speak(utterance);
  }
}
