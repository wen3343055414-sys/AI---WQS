import { StringDecoder } from 'node:string_decoder';

export function enableProviderStream(config, url, input) {
  if (config.protocol === 'gemini') {
    url.pathname = url.pathname.replace(/:generateContent$/, ':streamGenerateContent');
    url.searchParams.set('alt', 'sse');
  } else {
    input.stream = true;
    if (config.protocol !== 'anthropic' && ['api.openai.com', 'api.deepseek.com'].includes(url.hostname))
      input.stream_options = { include_usage: true };
  }
}

export function deepenRequest(config, url, input) {
  if (url.hostname === 'api.deepseek.com') input.thinking = { type: 'enabled' };
  else if (config.protocol === 'gemini' && /^gemini-2\.5-/i.test(config.model))
    input.generationConfig.thinkingConfig = { thinkingBudget: 4096 };
  else if (url.hostname === 'api.openai.com' && /^(?:o[134](?:-|$)|gpt-5(?:-|$))/i.test(config.model) &&
    !/^gpt-5-(?:pro|chat)/i.test(config.model)) input.reasoning_effort = 'high';
  else if (config.protocol === 'anthropic' && /^claude-(?:3-7|(?:opus|sonnet)-4)-/i.test(config.model))
    input.thinking = { type: 'enabled', budget_tokens: 4096 };
}

export async function readProviderStream(protocol, response, emit) {
  const decoder = new StringDecoder('utf8');
  let buffer = '', bytes = 0, content = '', finishReason, usage, markDone = false;
  const parts = [];
  const append = text => {
    if (typeof text !== 'string' || !text) return;
    if (content.length + text.length > 50_000) throw new Error('Stream text too large');
    content += text;
    emit(text);
  };
  function event(frame) {
    const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!data || markDone) return;
    if (data.trim() === '[DONE]') { markDone = true; return; }
    const payload = JSON.parse(data);
    if (payload.error || payload.type === 'error') throw new Error('Provider stream failed');
    if (protocol === 'anthropic') {
      if (payload.type === 'message_start') usage = payload.message?.usage;
      if (payload.type === 'message_delta') {
        finishReason = payload.delta?.stop_reason || finishReason;
        if (payload.usage) usage = { ...usage, ...payload.usage };
      }
      if (payload.type === 'content_block_start') {
        const block = payload.content_block;
        if (block?.type === 'text') append(block.text);
        else if (['image', 'document'].includes(block?.type)) parts.push(block);
      }
      if (payload.delta?.type === 'text_delta') append(payload.delta.text);
      if (payload.type === 'message_stop') markDone = true;
    } else if (protocol === 'gemini') {
      const item = payload.candidates?.[0];
      for (const part of item?.content?.parts || []) {
        if (part.thought) continue;
        append(part.text);
        if (part.inlineData || part.fileData || part.inline_data || part.file_data) parts.push(part);
      }
      finishReason = item?.finishReason || finishReason;
      usage = payload.usageMetadata || usage;
    } else {
      const choice = payload.choices?.[0];
      const delta = choice?.delta ?? choice?.message;
      append(delta?.content);
      if (Array.isArray(delta?.content)) {
        for (const part of delta.content) {
          if (part?.type === 'text') append(part.text);
          else if (part && typeof part === 'object') parts.push(part);
        }
      }
      for (const files of [delta?.images, delta?.attachments]) {
        if (Array.isArray(files)) for (const file of files) parts.push(file);
      }
      finishReason = choice?.finish_reason || finishReason;
      usage = payload.usage || usage;
    }
  }
  function processFrames() {
    let separator;
    while ((separator = /\r?\n\r?\n/.exec(buffer))) {
      const frame = buffer.slice(0, separator.index).replaceAll('\r\n', '\n');
      buffer = buffer.slice(separator.index + separator[0].length);
      event(frame);
    }
  }
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > 2_000_000) throw new Error('Stream response too large');
    buffer += decoder.write(chunk);
    processFrames();
  }
  buffer += decoder.end();
  processFrames();
  if (buffer.trim()) event(buffer.replaceAll('\r\n', '\n'));
  if (protocol === 'anthropic') return { content: [{ type: 'text', text: content }, ...parts], stop_reason: finishReason, usage };
  if (protocol === 'gemini') return { candidates: [{ content: { parts: [{ text: content }, ...parts] }, finishReason }], usageMetadata: usage };
  return { choices: [{ message: { content, attachments: parts }, finish_reason: finishReason }], usage };
}
