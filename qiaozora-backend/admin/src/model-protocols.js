import { randomBytes } from 'node:crypto';
import { customRequest, customReply } from './custom-model-protocol.js';
export const CUSTOM_PROTOCOL = 'custom-json';
export const PROTOCOLS = Object.freeze({ openai: 'OpenAI 兼容', anthropic: 'Anthropic Messages', gemini: 'Gemini 原生', [CUSTOM_PROTOCOL]: '自定义 HTTP JSON' });
export const MAX_MODEL_CHAT_BYTES = 2_000_000;
const imagePrefixes = { 'image/png': 'iVBORw0KGgo', 'image/jpeg': '/9j/', 'image/webp': 'UklGR' };
export function validImageParts(images) {
  return Array.isArray(images) && images.length > 0 && images.length <= 4 &&
    images.every(image => image && Object.hasOwn(imagePrefixes, image.mime) && typeof image.data === 'string' &&
      image.data.length <= 240_000 && image.data.length % 4 === 0 && image.data.startsWith(imagePrefixes[image.mime]) &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(image.data));
}
export function acceptsImageInput(config) {
  if (config.protocol === CUSTOM_PROTOCOL) return false;
  if (config.protocol === 'anthropic' || config.protocol === 'gemini') return true;
  const host = URL.canParse(config.baseUrl) ? new URL(config.baseUrl).hostname : "";
  return host !== 'api.deepseek.com' && config.preset !== 'deepseek' &&
    !/(?:^|\/)deepseek-(?:chat|reasoner|flash|v\d)/i.test(config.model || '');
}
const valid = n => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000_000;

export function parseUsage(value) {
  if (!value || ![value.prompt_tokens, value.completion_tokens, value.total_tokens].every(valid) || value.total_tokens !== value.prompt_tokens + value.completion_tokens) return null;
  const cached = value.prompt_cache_hit_tokens ?? value.prompt_tokens_details?.cached_tokens;
  const reasoning = value.completion_tokens_details?.reasoning_tokens;
  return { promptTokens: value.prompt_tokens, completionTokens: value.completion_tokens, totalTokens: value.total_tokens,
    cachedTokens: valid(cached) && cached <= value.prompt_tokens ? cached : null,
    reasoningTokens: valid(reasoning) && reasoning <= value.completion_tokens ? reasoning : null };
}

export function credentialHeaders(config, key) {
  if (config.protocol === 'anthropic') return { 'anthropic-version': '2023-06-01', ...(config.authMode === 'none' ? {} : { 'x-api-key': key }) };
  if (config.authMode === 'none') return {};
  if (config.protocol === 'gemini') return { 'x-goog-api-key': key };
  if (config.protocol === CUSTOM_PROTOCOL) return { [config.custom.keyHeader]: config.custom.keyPrefix ? `${config.custom.keyPrefix} ${key}` : key };
  return { Authorization: `Bearer ${key}` };
}

export function modelsUrl(config, cursor) {
  const url = new URL(`${config.baseUrl}/models`);
  if (config.protocol === 'gemini') { url.searchParams.set('pageSize', '100'); if (cursor) url.searchParams.set('pageToken', cursor); }
  if (config.protocol === 'anthropic') { url.searchParams.set('limit', '100'); if (cursor) url.searchParams.set('after_id', cursor); }
  return url;
}

export function parseModels(config, data, key) {
  if (!data || typeof data !== 'object') throw new Error('Invalid model directory');
  const list = config.protocol === 'gemini' ? data.models : data.data;
  if (!Array.isArray(list)) throw new Error('Invalid model directory');
  const models = [...new Set(list.filter(item => item && (config.protocol !== 'gemini' || !item.supportedGenerationMethods || Array.isArray(item.supportedGenerationMethods) && item.supportedGenerationMethods.includes('generateContent')))
    .map(item => config.protocol === 'gemini' ? typeof item.name === 'string' ? item.name.replace(/^models\//, '') : null : item.id)
    .filter(id => typeof id === 'string' && id.trim() && id.length <= 200 && !/[\x00-\x1f\x7f]/.test(id) && !(key && id.includes(key))))];
  const cursor = config.protocol === 'gemini' ? data.nextPageToken : config.protocol === 'anthropic' && data.has_more ? data.last_id : null;
  return { models, cursor: typeof cursor === 'string' && cursor.length <= 1000 ? cursor : null };
}

export function chatRequest(config, messages, maxTokens, tools = []) {
  if (config.protocol === CUSTOM_PROTOCOL) return customRequest(config, messages, maxTokens);
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const conversation = messages.filter(m => m.role !== 'system');
  if (config.protocol === 'anthropic') {
    const native = [];
    for (const message of conversation) {
      if (message.images?.length) {
        native.push({ role: 'user', content: [{ type: 'text', text: message.content }, ...message.images.map(image => ({
          type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data },
        }))] });
        continue;
      }
      if (!tools.length) { native.push(message); continue; }
      if (message.role === 'tool') {
        const block = { type: 'tool_result', tool_use_id: message.tool_call_id, content: message.content };
        const last = native.at(-1);
        if (last?.role === 'user' && Array.isArray(last.content) && last.content.every(part => part.type === 'tool_result')) last.content.push(block);
        else native.push({ role: 'user', content: [block] });
      } else if (message.tool_calls?.length) native.push({ role: 'assistant', content: [
        ...(message.content ? [{ type: 'text', text: message.content }] : []),
        ...message.tool_calls.map(call => ({ type: 'tool_use', id: call.id, name: call.function.name, input: JSON.parse(call.function.arguments) })),
      ] });
      else native.push({ role: message.role, content: message.content });
    }
    return { url: new URL(config.baseUrl + '/messages'), input: { model: config.model, system, messages: native, max_tokens: maxTokens, stream: false,
      ...(tools.length ? { tools: tools.map(tool => ({ name: tool.function.name, description: tool.function.description || '', input_schema: tool.function.parameters })) } : {}) } };
  }
  if (config.protocol === 'gemini') {
    const contents = [];
    for (const message of conversation) {
      if (message.role === 'tool') {
        const part = { functionResponse: { name: message.name, response: { content: message.content } } };
        const last = contents.at(-1);
        if (last?.role === 'user' && last.parts.every(part => part.functionResponse)) last.parts.push(part);
        else contents.push({ role: 'user', parts: [part] });
      } else if (message.tool_calls?.length) contents.push({ role: 'model', parts: [
        ...(message.content ? [{ text: message.content }] : []),
        ...message.tool_calls.map(call => ({ functionCall: { name: call.function.name, args: JSON.parse(call.function.arguments) },
          ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}) })),
      ] });
      else contents.push({ role: message.role === 'assistant' ? 'model' : 'user', parts: [
        { text: message.content },
        ...(message.images || []).map(image => ({ inlineData: { mimeType: image.mime, data: image.data } })),
      ] });
    }
    return { url: new URL(config.baseUrl + '/models/' + encodeURIComponent(config.model.replace(/^models\//, '')) + ':generateContent'),
      input: { systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { maxOutputTokens: maxTokens },
        ...(tools.length ? { tools: [{ functionDeclarations: tools.map(tool => ({
          name: tool.function.name, description: tool.function.description || '', parametersJsonSchema: tool.function.parameters,
        })) }] } : {}) } };
  }
  const url = new URL(config.baseUrl + '/chat/completions');
  const native = messages.map(message => {
    if (message.images?.length) return { role: 'user', content: [{ type: 'text', text: message.content },
      ...message.images.map(image => ({ type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.data}` } }))] };
    if (message.role === 'tool') return { role: 'tool', content: message.content, tool_call_id: message.tool_call_id };
    if (message.tool_calls?.length) return { role: 'assistant', content: message.content || null,
      tool_calls: message.tool_calls.map(call => ({ id: call.id, type: 'function', function: call.function })) };
    return message;
  });
  const input = { model: config.model, messages: native, stream: false,
    [['openai', 'minimax'].includes(config.preset) ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
    ...(tools.length ? { tools, tool_choice: 'auto' } : {}) };
  if (config.preset === 'minimax') input.reasoning_split = true;
  if (url.hostname === 'api.deepseek.com') input.thinking = { type: 'disabled' };
  return { url, input };
}

function parseTextReply(config, data) {
  if (!data || typeof data !== 'object') return { content: null, finishReason: null, usage: null };
  if (config.protocol === 'anthropic') {
    const u = data.usage;
    const prompt = u && valid(u.input_tokens) && valid(u.cache_creation_input_tokens ?? 0) && valid(u.cache_read_input_tokens ?? 0)
      ? u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null;
    const usage = prompt !== null && valid(u.output_tokens) ? parseUsage({ prompt_tokens: prompt, completion_tokens: u.output_tokens, total_tokens: prompt + u.output_tokens,
      prompt_tokens_details: { cached_tokens: u.cache_read_input_tokens }, completion_tokens_details: { reasoning_tokens: u.output_tokens_details?.thinking_tokens } }) : null;
    return { content: Array.isArray(data.content) ? data.content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('') : null,
      finishReason: ({ end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length' })[data.stop_reason], usage };
  }
  if (config.protocol === 'gemini') {
    const u = data.usageMetadata, c = data.candidates?.[0];
    const output = u && valid(u.candidatesTokenCount) && valid(u.thoughtsTokenCount ?? 0) ? u.candidatesTokenCount + (u.thoughtsTokenCount ?? 0) : null;
    const usage = output !== null ? parseUsage({ prompt_tokens: u.promptTokenCount, completion_tokens: output, total_tokens: u.totalTokenCount,
      prompt_tokens_details: { cached_tokens: u.cachedContentTokenCount }, completion_tokens_details: { reasoning_tokens: u.thoughtsTokenCount } }) : null;
    return { content: Array.isArray(c?.content?.parts) ? c.content.parts.filter(b => b && !b.thought && typeof b.text === 'string').map(b => b.text).join('') : null,
      finishReason: ({ STOP: 'stop', MAX_TOKENS: 'length' })[c?.finishReason], usage };
  }
  const content = data.choices?.[0]?.message?.content;
  return { content: Array.isArray(content) ? content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('') : content,
    finishReason: data.choices?.[0]?.finish_reason, usage: parseUsage(data.usage) };
}


function replyFiles(config, data) {
  if (config.protocol === 'gemini') {
    const parts = data?.candidates?.[0]?.content?.parts;
    return Array.isArray(parts) ? parts.filter(part => part && !part.thought).flatMap(part => {
      const inline = part.inlineData ?? part.inline_data, linked = part.fileData ?? part.file_data;
      if (typeof inline?.data === 'string') return [{ name: inline.displayName, mime: inline.mimeType ?? inline.mime_type, data: inline.data }];
      if (typeof (linked?.fileUri ?? linked?.file_uri) === 'string')
        return [{ name: linked.displayName, mime: linked.mimeType ?? linked.mime_type, url: linked.fileUri ?? linked.file_uri }];
      return [];
    }) : [];
  }
  if (config.protocol === 'anthropic') {
    return Array.isArray(data?.content) ? data.content.flatMap(part => {
      if (!part || !['image', 'document'].includes(part.type)) return [];
      const { source, title } = part;
      if (source?.type === 'base64' && typeof source.data === 'string') return [{ name: title, mime: source.media_type, data: source.data }];
      if (source?.type === 'url' && typeof source.url === 'string') return [{ name: title, mime: source.media_type, url: source.url }];
      return [];
    }) : [];
  }
  const message = data?.choices?.[0]?.message;
  const list = ['content', 'images', 'attachments'].flatMap(key => Array.isArray(message?.[key]) ? message[key] : []);
  return list.flatMap(part => {
    if (!part || typeof part !== 'object') return [];
    const image = part.image_url, video = part.video_url, file = part.file;
    const descriptor = file ?? part;
    const name = descriptor.filename ?? descriptor.name;
    const mime = descriptor.mime_type ?? descriptor.mimeType ?? descriptor.mime ??
      (image ? 'image/png' : video ? 'video/mp4' : undefined);
    const payload = descriptor.file_data ?? descriptor.data;
    const location = (typeof image === 'string' ? image : image?.url) ??
      (typeof video === 'string' ? video : video?.url) ?? descriptor.url;
    if (typeof location === 'string') return [{ name, mime, url: location }];
    if (typeof payload === 'string' && (file || name || mime)) return [
      payload.startsWith('data:') ? { name, mime, url: payload } : { name, mime, data: payload },
    ];
    return [];
  });
}

export function parseReply(config, data) {
  if (config.protocol === CUSTOM_PROTOCOL) return customReply(config.custom, data);
  const reply = parseTextReply(config, data);
  const files = replyFiles(config, data);
  if (files.length) reply.files = files;
  let calls = [];
  if (config.protocol === 'anthropic' && Array.isArray(data?.content)) calls = data.content.filter(block => block?.type === 'tool_use')
    .map(block => ({ id: block.id, name: block.name, arguments: JSON.stringify(block.input) }));
  else if (config.protocol === 'gemini' && Array.isArray(data?.candidates?.[0]?.content?.parts)) calls = data.candidates[0].content.parts.filter(part => part?.functionCall)
    .map(part => ({ id: part.functionCall.id || 'call_gemini_' + randomBytes(10).toString('hex'),
      name: part.functionCall.name, arguments: JSON.stringify(part.functionCall.args ?? {}),
      ...(typeof part.thoughtSignature === 'string' ? { thoughtSignature: part.thoughtSignature } : {}) }));
  else if (!['anthropic', 'gemini'].includes(config.protocol) && Array.isArray(data?.choices?.[0]?.message?.tool_calls)) calls = data.choices[0].message.tool_calls.map(call => ({
    id: call?.id, name: call?.function?.name, arguments: call?.function?.arguments,
  }));
  return calls.length ? { ...reply, content: reply.content || '', finishReason: 'tool_calls', toolCalls: calls } : reply;
}
