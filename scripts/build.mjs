import { cp, mkdir, rm, writeFile } from "node:fs/promises";

const output = new URL("../dist/", import.meta.url);
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const name of [
  "index.html",
  "styles.css",
  "home.css",
  "home-orbit.webp",
  "creation.css",
  "data-center.css",
  "utility-pages.css",
  "creation-art.webp",
  "app.js",
  "recycle-bin-core.js",
  "recycle-bin.js",
  "recycle-bin.css",
  "core.js",
  "locale.js",
  "sync.js",
  "auth.js",
  "auth.css",
  "public-home.css",
  "public-home.js",
  "model-universe.js",
  "account-settings.js",
  "intel.js",
  "intel.css",
  "usage.css",
  "usage-core.js",
  "usage.js",
  "chat-center.js",
  "model-brand.js",
  "chat-runs.js",
  "chat-center.css",
  "workflows.css",
  "workflow-core.js",
  "workflows.js",
  "automation-center.js",
  "creative-studio.js",
  "workspace-studios.css",
  "brand.js",
  "qiaozora.png",
  "favicon.svg",
]) {
  await cp(
    new URL(`../public/${name}`, import.meta.url),
    new URL(name, output),
  );
}
await cp(new URL("../public/model-logos", import.meta.url), new URL("model-logos", output), { recursive: true });
await writeFile(new URL(".nojekyll", output), "");
console.log("静态站点已构建到 dist/，支持 GitHub Pages 项目子路径。");
