import { cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { normalizeApiBase } from "../public/api-client.js";
import release from "../package.json" with { type: "json" };

const config = JSON.stringify({
  apiBase: normalizeApiBase(process.env.QIAOZORA_API_BASE),
  frontendVersion: process.env.FRONTEND_VERSION || release.version,
});
for (const [input, directory] of [["public", "dist"], ["admin", "dist-admin"]]) {
  const source = new URL(`../${input}/`, import.meta.url);
  const output = new URL(`../${directory}/`, import.meta.url);
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name === "model-logos") {
      await cp(new URL(entry.name, source), new URL(entry.name, output), { recursive: true,
        filter: name => /(?:model-logos|[\w-]+\.(?:svg|md|txt))$/.test(name) });
    } else if (entry.isFile() && /^[\w-]+\.(?:html|css|js|png|webp|svg)$/.test(entry.name)) {
      await cp(new URL(entry.name, source), new URL(entry.name, output));
    }
  }
  if (input === "admin") {
    await cp(new URL("../public/api-client.js", import.meta.url), new URL("api-client.js", output));
  }
  await writeFile(new URL("runtime-config.json", output), config + "\n");
  await writeFile(new URL(".nojekyll", output), "");
}
console.log("已构建工作台 dist/ 和管理界面 dist-admin/。");
