import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));

export async function startService(entry, args, environment, options = {}) {
  const file = fileURLToPath(new URL(entry, import.meta.url));
  const child = spawn(process.execPath, [file, ...args], { cwd: options.cwd || repository,
    env: { ...process.env, ...environment }, stdio: ["ignore", "pipe", "inherit", "ipc"], windowsHide: true });
  const deadline = AbortSignal.timeout(10_000);
  const origin = await new Promise((resolve, reject) => {
    let output = "";
    const aborted = () => { child.kill(); reject(new Error("服务启动超时：" + entry)); };
    deadline.addEventListener("abort", aborted, { once: true });
    child.stdout.on("data", chunk => {
      output = (output + chunk).slice(-8192);
      const match = output.match(/running at (http:\/\/(?:\[[^\]]+\]|[^:\s]+):\d+)\s/);
      if (match) { deadline.removeEventListener("abort", aborted); resolve(match[1]); }
    });
    child.once("error", error => { deadline.removeEventListener("abort", aborted); reject(error); });
    child.once("exit", code => { deadline.removeEventListener("abort", aborted); reject(new Error(`服务退出 (${code})：${entry}`)); });
  });
  return { child, origin, async stop() {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, "exit");
    child.kill();
    await closed;
  } };
}

export function startFrontend(environment, { admin = false, built = false } = {}) {
  return startService("../qiaozora-frontend/scripts/serve.mjs", [
    ...(admin ? ["--admin"] : []), ...(built ? ["--built"] : []),
  ], environment);
}
