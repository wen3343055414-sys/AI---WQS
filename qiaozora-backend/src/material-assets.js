import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { publicAddress } from "./plugin-network.js";
import { materialMime, materialName, MAX_MATERIAL_BYTES } from "./materials.js";

const maxFiles = 8;
const extensions = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif",
  "video/mp4": "mp4", "video/webm": "webm", "video/ogg": "ogv", "video/quicktime": "mov",
  "application/pdf": "pdf", "application/json": "json", "text/plain": "txt", "text/markdown": "md", "text/csv": "csv" };
const textMime = { txt: "text/plain", md: "text/markdown", markdown: "text/markdown", csv: "text/csv", json: "application/json" };

function namedDocuments(content) {
  if (typeof content !== "string") return [];
  const files = [];
  const fence = /^ {0,3}(\x60{3,}|~{3,})[^\r\n\x60]*?\bfilename="([^"\r\n]{1,240})"[ \t]*\r?\n([\s\S]*?)\r?\n {0,3}\1[ \t]*(?=\r?$)/gm;
  for (const match of content.matchAll(fence)) {
    const name = materialName(match[2]);
    const ext = name.split(".").at(-1).toLowerCase();
    if (match[3].trim() && Object.hasOwn(textMime, ext)) files.push({ name, mime: textMime[ext], text: match[3] });
  }
  return files;
}

export function pluginFiles(result) {
  const files = Array.isArray(result?.structuredContent?.files) ? result.structuredContent.files.slice(0, maxFiles) : [];
  for (const part of Array.isArray(result?.content) ? result.content : []) {
    if (part?.type === "image" || part?.type === "audio") files.push({ mime: part.mimeType, data: part.data });
    if (part?.type === "resource" && part.resource) {
      const resource = part.resource;
      files.push({ name: resource.name, mime: resource.mimeType, data: resource.blob, text: resource.text });
    }
    if (part?.type === "resource_link" && part.mimeType && /^https:\/\//i.test(part.uri || ""))
      files.push({ name: part.name, mime: part.mimeType, url: part.uri });
  }
  return files;
}

async function fetchFile(value) {
  const signal = AbortSignal.timeout(12000);
  let target = value;
  for (let hop = 0; hop < 4; hop++) {
    if (typeof target !== "string" || target.length > 8192) throw new Error("Invalid file location");
    const url = new URL(target);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) throw new Error("Invalid file location");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const family = isIP(host);
    const addresses = family ? [{ address: host, family }] : await Promise.race([
      lookup(host, { all: true }),
      new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
    ]);
    signal.throwIfAborted();
    const candidates = addresses.filter(entry => isIP(entry.address) === entry.family && publicAddress(entry.address));
    const destination = candidates.find(entry => entry.family === 4) || candidates[0];
    if (!destination) throw new Error("File location is unavailable");
    const response = await new Promise((resolve, reject) => {
      const request = https.get(url, {
        signal, agent: false, family: destination.family, headers: { 'Accept-Encoding': 'identity' },
        lookup: (_host, options, callback) => options.all ? callback(null, [destination]) : callback(null, destination.address, destination.family),
      }, response => {
        response.on("error", reject);
        resolve(response);
      });
      request.on("error", reject);
    });
    if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
      response.destroy();
      target = new URL(response.headers.location, url).href;
      continue;
    }
    if (response.statusCode !== 200 || Number(response.headers["content-length"]) > MAX_MATERIAL_BYTES) {
      response.destroy();
      throw new Error("File could not be downloaded");
    }
    const mime = materialMime(response.headers["content-type"]);
    if (mime === "text/html" || mime === "application/xhtml+xml") {
      response.destroy();
      throw new Error("File location returned a web page");
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of response) {
      length += chunk.length;
      if (length > MAX_MATERIAL_BYTES) { response.destroy(); throw new Error("File is too large"); }
      chunks.push(chunk);
    }
    return { data: Buffer.concat(chunks, length), mime };
  }
  throw new Error("File location redirected too many times");
}

async function readFile(file, index) {
  if (!file || typeof file !== "object") throw new Error("Invalid file");
  const inline = typeof file.url === "string" ? file.url.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/i) : null;
  let mime = materialMime(inline?.[1] || file.mime || file.mimeType);
  let data;
  const base64 = inline?.[2] || file.data;
  if (typeof base64 === "string") {
    if (base64.length > Math.ceil(MAX_MATERIAL_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1)
      throw new Error("Invalid file data");
    data = Buffer.from(base64, "base64");
  } else if (typeof file.text === "string") data = Buffer.from(file.text, "utf8");
  else {
    const downloaded = await fetchFile(file.url);
    if (downloaded.mime !== "application/octet-stream" && downloaded.mime !== "binary/octet-stream") mime = downloaded.mime;
    data = downloaded.data;
  }
  if (!data.length || data.length > MAX_MATERIAL_BYTES) throw new Error("Invalid file size");
  const fallback = "对话文件-" + (index + 1) + "." + (Object.hasOwn(extensions, mime) ? extensions[mime] : "bin");
  return { name: materialName(file.name, fallback), mime, data };
}

export async function saveConversationFiles(store, userId, source, key, origin, candidates) {
  if (!source || !candidates.length) return { files: [], incomplete: false };
  const results = await Promise.allSettled(candidates.slice(0, maxFiles).map(async (file, index) => {
    const id = store.materials.id(source, key, index, origin);
    const saved = store.materials.find.get(userId, id);
    // A deleted archive stays deleted when a request is replayed.
    if (saved) return saved.available ? { id: saved.id, name: saved.name } : null;
    const loaded = await readFile(file, index);
    return store.materials.save(userId, id, loaded, source, origin, new Date().toISOString());
  }));
  return {
    files: results.flatMap(item => item.status === "fulfilled" && item.value ? [item.value] : []),
    incomplete: candidates.length > maxFiles || results.some(item => item.status === "rejected"),
  };
}

export async function archiveChatReply(store, userId, source, reply) {
  const { files, ...view } = reply;
  if (!source) return { ...view, ...(Array.isArray(files) && files.length ? { files } : {}) };
  const candidates = [...(Array.isArray(files) ? files : []), ...namedDocuments(view.content)];
  const archived = await saveConversationFiles(store, userId, source, view.requestId, "generated", candidates);
  return {
    ...view,
    ...(archived.files.length ? { artifacts: archived.files } : {}),
    ...(archived.incomplete ? { archiveWarning: true } : {}),
  };
}
