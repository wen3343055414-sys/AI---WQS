import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { allowedAddress } from './model-settings.js';
import { credentialHeaders, parseUsage } from './model-protocols.js';

function imageUsage(value) {
  const parsed = parseUsage(value);
  if (parsed) return parsed;
  if (!value) return null;
  const prompt = value.input_tokens ?? value.prompt_tokens, completion = value.output_tokens ?? value.completion_tokens ?? 0;
  if (![prompt, completion].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  return parseUsage({ prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion });
}
import { ProviderError } from './provider-chat.js';

// OpenAI-compatible image generation: POST {baseUrl}/images/generations.
// Only providers configured with the OpenAI-compatible protocol reach this
// module; the registry refuses image models on other protocols.
const errors = {
  400: '图像接口拒绝了请求，请检查模型 ID、提示词和画幅。',
  401: '图像接口认证失败，请在服务端检查 API 密钥。',
  402: '模型账户余额不足，请在服务商账户充值后重试。',
  403: '图像接口拒绝访问，请检查密钥权限。',
  404: '未找到图像模型或生成接口，请检查 Base URL 和模型 ID。',
  422: '图像接口参数无效，请检查模型 ID、画幅和生成数量。',
  429: '图像服务请求过于频繁，请稍后重试。',
};
export const IMAGE_SIZES = Object.freeze(['1024x1024', '1024x1280', '1280x1024', '1024x1792', '1792x1024']);
const MAX_RESPONSE_BYTES = 32_000_000;

function parseImages(data, apiKey) {
  const list = Array.isArray(data?.data) ? data.data : [];
  const images = list.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const revised = typeof item.revised_prompt === 'string' ? item.revised_prompt.slice(0, 4000) : undefined;
    if (typeof item.b64_json === 'string' && item.b64_json.length > 100 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(item.b64_json))
      return [{ b64: item.b64_json, ...(revised ? { revisedPrompt: revised } : {}) }];
    if (typeof item.url === 'string' && /^https:\/\//.test(item.url) && item.url.length <= 4096)
      return [{ url: item.url, ...(revised ? { revisedPrompt: revised } : {}) }];
    return [];
  });
  if (!images.length || apiKey && JSON.stringify(images).includes(JSON.stringify(apiKey).slice(1, -1)))
    throw new ProviderError('图像接口未返回可显示的图片，请检查模型配置后重试。', 'invalid_response', imageUsage(data?.usage));
  return { images, usage: imageUsage(data?.usage) };
}

// DNS is pinned after validating the destination, and redirects are rejected,
// matching the chat provider path.
export async function generateImage(config, apiKey, { prompt, size, count }, { resolver = lookup, signal } = {}) {
  const url = new URL(config.baseUrl + '/images/generations');
  const payload = JSON.stringify({ model: config.model, prompt, n: count, size });
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  let request, expired = false, timer, cancel;
  const failure = () => new ProviderError('图像生成已停止。', 'provider_cancelled');
  if (signal?.aborted) throw failure();
  const timeoutMs = Math.min(Math.max(config.timeoutSeconds || 30, 120), 300) * 1000;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { expired = true; request?.destroy(); reject(new ProviderError('图像生成超时。请稍后重试，或在服务端增加超时。', 'provider_timeout')); }, timeoutMs);
    cancel = () => { request?.destroy(); reject(failure()); };
    signal?.addEventListener('abort', cancel, { once: true });
  });
  const operation = (async () => {
    const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await resolver(hostname, { all: true });
    if (signal?.aborted) throw failure();
    if (expired) throw new ProviderError('图像生成超时。', 'provider_timeout');
    const destination = addresses.find(item => item.family === 4 && allowedAddress(item.address, url.protocol)) ||
      addresses.find(item => allowedAddress(item.address, url.protocol));
    if (!destination) throw new ProviderError('图像接口解析到不支持的网络地址，已停止请求。', 'unsafe_address');
    const response = await new Promise((resolve, reject) => {
      const headers = { Accept: 'application/json', 'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload), 'User-Agent': 'QIAOZORA-Server/2.0',
        ...credentialHeaders(config, apiKey) };
      request = (url.protocol === 'https:' ? https : http).request(url, {
        method: 'POST', headers, agent: false, family: destination.family,
        lookup: (_host, options, callback) => options.all ? callback(null, [destination]) : callback(null, destination.address, destination.family),
      }, resolve);
      request.on('error', reject);
      request.end(payload);
    });
    if (response.statusCode !== 200) {
      response.destroy();
      throw new ProviderError(errors[response.statusCode] ||
        (response.statusCode >= 300 && response.statusCode < 400
          ? '图像接口返回重定向，密钥未转发，请在服务端填写最终接口地址。'
          : `图像服务返回 HTTP ${response.statusCode}，请稍后重试。`), `provider_http_${response.statusCode}`);
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > MAX_RESPONSE_BYTES) { response.destroy(); throw new ProviderError('图像响应过大，已停止读取。', 'response_too_large'); }
      chunks.push(chunk);
    }
    let data;
    try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { throw new ProviderError('图像接口返回了无效的 JSON。', 'invalid_response'); }
    return { ...parseImages(data, apiKey), model: config.model };
  })();
  try { return await Promise.race([operation, deadline]); }
  catch (error) {
    if (signal?.aborted) throw failure();
    if (error instanceof ProviderError) throw error;
    if (['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) throw new ProviderError('无法解析图像接口域名，请检查网络与地址。', 'provider_dns');
    if (/CERT|TLS|SSL/.test(error.code || '')) throw new ProviderError('图像接口 HTTPS 证书验证失败。', 'provider_tls');
    throw new ProviderError('无法连接图像接口，请检查网络、地址与端口。', 'provider_unavailable');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
