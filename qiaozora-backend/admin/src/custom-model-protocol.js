import { HttpError } from './store.js';

const bindings = ['model', 'messages', 'prompt', 'maxTokens'];
const variable = /^\{\{([A-Za-z]+)\}\}$/;
const badTemplate = () => new HttpError(400, '请求体模板需要为有效的 JSON 对象，并包含 {{messages}} 或 {{prompt}}。');

export function validateCustomProtocol(input) {
  if (!input || typeof input !== 'object') throw new HttpError(400, '请填写自定义接口的请求和响应映射。');
  const { request, responsePath, output, mime = '', keyHeader = 'Authorization', keyPrefix = 'Bearer' } = input;
  if (!request || typeof request !== 'object' || Array.isArray(request) || JSON.stringify(request).length > 6000) throw badTemplate();
  const used = new Set();
  function inspect(value, depth = 0) {
    if (depth > 16) throw badTemplate();
    if (value && typeof value === 'object') return Object.values(value).forEach(item => inspect(item, depth + 1));
    const name = typeof value === 'string' && variable.exec(value)?.[1];
    if (!name) return;
    if (!bindings.includes(name)) throw new HttpError(400, '请求体模板包含不支持的变量。');
    used.add(name);
  }
  inspect(request);
  if (!used.has('messages') && !used.has('prompt')) throw badTemplate();
  if (typeof responsePath !== 'string' || responsePath.length > 260 || !/^(?:\/(?:[^~]|~[01])*)?$/.test(responsePath) ||
      /[\x00-\x1f\x7f]/.test(responsePath)) throw new HttpError(400, '响应字段需要使用 JSON Pointer 路径，例如 /result/text。');
  if (!['text', 'url', 'base64'].includes(output) || output !== 'text' &&
      (typeof mime !== 'string' || mime.length > 90 || !/^(?:image|video|audio)\/[a-z0-9][a-z0-9.+-]*$/.test(mime) || mime === 'image/svg+xml'))
    throw new HttpError(400, '请选择响应格式，并为媒体填写有效的 MIME 类型。');
  if (typeof keyHeader !== 'string' || !/^(?:authorization|api-?key|token|x-[a-z0-9][a-z0-9-]{0,60})$/i.test(keyHeader) ||
      /^(?:x-(?:admin-|model-bridge$|platform-bridge$|forwarded-|original-))/i.test(keyHeader) ||
      typeof keyPrefix !== 'string' || !/^[a-z0-9_-]{0,24}$/i.test(keyPrefix))
    throw new HttpError(400, '自定义密钥请求头或前缀格式无效。');
  return { request, responsePath, output, ...(output === 'text' ? {} : { mime }), keyHeader: keyHeader.toLowerCase(), keyPrefix };
}

export function customRequest(config, messages, maxTokens) {
  const values = { model: config.model, messages: messages.map(({ role, content }) => ({ role, content })),
    prompt: messages.findLast(message => message.role === 'user')?.content ?? '', maxTokens };
  function substitute(value) {
    if (Array.isArray(value)) return value.map(substitute);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substitute(item)]));
    const name = typeof value === 'string' && variable.exec(value)?.[1];
    return name && Object.hasOwn(values, name) ? values[name] : value;
  }
  return { url: new URL(config.baseUrl), input: substitute(config.custom.request) };
}

export function customReply({ responsePath, output, mime }, data) {
  const value = responsePath === '' ? data : responsePath.slice(1).split('/').reduce((item, part) => {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
    return item && typeof item === 'object' && Object.hasOwn(item, key) ? item[key] : undefined;
  }, data);
  if (typeof value !== 'string' || !value.trim()) return { content: null };
  const reply = { content: '', finishReason: 'stop', usage: null };
  if (output === 'text') return { ...reply, content: value };
  if (output === 'base64' && value.length % 4 !== 1 && /^[A-Za-z0-9+/]+={0,2}$/.test(value))
    return { ...reply, files: [{ mime, data: value }] };
  if (output === 'url' && value.length <= 8192 && URL.canParse(value)) {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash)
      return { ...reply, files: [{ mime, url: url.href }] };
  }
  return { content: null };
}
