import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { allowedAddress } from './model-settings.js';
import { HttpError } from './store.js';
import { chatRequest, credentialHeaders, parseReply } from './model-protocols.js';
export { parseUsage } from './model-protocols.js';

const errors = {
  400: '模型接口拒绝了请求，请检查模型 ID 和对话长度。',
  401: '模型接口认证失败，请在服务端检查 API 密钥。',
  402: '模型账户余额不足，请在服务商账户充值后重试。',
  403: '模型接口拒绝访问，请检查密钥权限。',
  404: '未找到模型或对话接口，请检查 Base URL 和模型 ID。',
  422: '模型接口参数无效，请检查模型 ID 和对话内容。',
  429: '模型服务请求过于频繁，请稍后重试。',
};
export class ProviderError extends HttpError {
  constructor(message, code = 'provider_error', usage = null) { super(502, message); this.code = code; this.usage = usage; }
}
// No redirects, raw provider errors, or credentials in diagnostics. DNS is pinned
// after validation, with the same address restrictions as the settings probe.
export async function completeChat(config, apiKey, messages, { resolver = lookup, maxTokens = 4096, tools = [] } = {}) {
  const { url, input } = chatRequest(config, messages, maxTokens, tools);
  const includesImages = messages.some(message => message.images?.length);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const payload = JSON.stringify(input);
  let request, expired = false, timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { expired = true; request?.destroy(); reject(new ProviderError('模型回复超时。请稍后重试，或在服务端增加超时。', 'provider_timeout')); }, config.timeoutSeconds * 1000);
  });
  const operation = (async () => {
    const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await resolver(hostname, { all: true });
    if (expired) throw new ProviderError('模型回复超时。', 'provider_timeout');
    const destination = addresses.find(item => item.family === 4 && allowedAddress(item.address, url.protocol)) || addresses.find(item => allowedAddress(item.address, url.protocol));
    if (!destination) throw new ProviderError('模型接口解析到不支持的网络地址，已停止请求。', 'unsafe_address');
    return new Promise((resolve, reject) => {
      const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), 'User-Agent': 'ZhiZuoTai-Server/2.0', ...credentialHeaders(config, apiKey) };
      request = (url.protocol === 'https:' ? https : http).request(url, {
        method: 'POST', headers, agent: false, family: destination.family,
        lookup: (_host, options, callback) => options.all ? callback(null, [destination]) : callback(null, destination.address, destination.family),
      }, response => {
        if (response.statusCode !== 200) {
          response.destroy();
          const status = response.statusCode;
          if (includesImages && [400, 415, 422].includes(status)) {
          reject(new ProviderError('模型接口拒绝了图片，请确认当前模型支持识图，或换用其他模型。', `provider_http_${status}`));
          return;
        }
        reject(new ProviderError(errors[status] || (status >= 300 && status < 400 ? '模型接口返回重定向，密钥未转发，请在服务端填写最终接口地址。' : `模型服务返回 HTTP ${status}，请稍后重试。`), `provider_http_${status}`));
          return;
        }
        let size = 0; const chunks = [];
        response.on('data', chunk => {
          size += chunk.length;
          if (size > 2_000_000) { response.destroy(); reject(new ProviderError('模型响应过大，已停止读取。', 'response_too_large')); }
          else chunks.push(chunk);
        });
        response.on('error', () => reject(new ProviderError('模型连接中断，请稍后重试。', 'response_interrupted')));
        response.on('end', () => {
          let data;
          try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
          catch { reject(new ProviderError('模型接口返回了无效的 JSON。', 'invalid_response')); return; }
          const { usage, content, finishReason, toolCalls, files } = parseReply(config, data);
          const hasCalls = Array.isArray(toolCalls) && toolCalls.length > 0;
          const validCalls = !hasCalls || tools.length && toolCalls.length <= 4 && new Set(toolCalls.map(call => call.id)).size === toolCalls.length && toolCalls.every(call => {
            if (typeof call.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(call.id) ||
              !tools.some(tool => tool.function.name === call.name) || typeof call.arguments !== 'string' || call.arguments.length > 40_000 ||
              call.thoughtSignature !== undefined && (typeof call.thoughtSignature !== 'string' || call.thoughtSignature.length > 16384)) return false;
            try { const args = JSON.parse(call.arguments); return args && typeof args === 'object' && !Array.isArray(args); } catch { return false; }
          });
          const text = typeof content === 'string' && content.trim() ? content : files?.length && !hasCalls ? '已生成附件。' : content;
          if (!validCalls || typeof text !== 'string' || (!text.trim() && !hasCalls) || text.length > 50_000 ||
            apiKey && JSON.stringify({ text, toolCalls, files }).includes(apiKey)) {
            reject(new ProviderError('模型接口未返回可显示的回复或有效工具请求，请检查模型配置后重试。', 'invalid_response', usage)); return;
          }
          if (!['stop', 'length', ...(hasCalls ? ['tool_calls'] : [])].includes(finishReason)) { reject(new ProviderError('模型未正常完成回复，请稍后重试。', 'incomplete_response', usage)); return; }
          resolve({ content: text, model: config.model, finishReason, usage, ...(hasCalls ? { toolCalls } : {}), ...(files?.length ? { files } : {}) });
        });
      });
      request.on('error', reject);
      request.end(payload);
    });
  })();
  try { return await Promise.race([operation, deadline]); }
  catch (error) {
    if (error instanceof ProviderError) throw error;
    if (['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) throw new ProviderError('无法解析模型接口域名，请检查网络与地址。', 'provider_dns');
    if (/CERT|TLS|SSL/.test(error.code || '')) throw new ProviderError('模型接口 HTTPS 证书验证失败。', 'provider_tls');
    throw new ProviderError('无法连接模型接口，请检查网络、地址与端口。', 'provider_unavailable');
  } finally { clearTimeout(timer); }
}
