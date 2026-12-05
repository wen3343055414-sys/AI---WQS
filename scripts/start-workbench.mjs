import { startFrontend, startService } from "./processes.mjs";

const backend = await startService("../qiaozora-backend/src/server.js", [], { HOST: "127.0.0.1", PORT: "0" });
let frontend;
try {
  frontend = await startFrontend({ QIAOZORA_FRONTEND_PORT: process.env.PORT ?? "3000",
    QIAOZORA_FRONTEND_HOST: process.env.HOST ?? "127.0.0.1", QIAOZORA_API_UPSTREAM: backend.origin });
} catch (error) {
  await backend.stop();
  throw error;
}
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  await Promise.all([backend.stop(), frontend.stop()]);
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { void stop(0); });
for (const service of [frontend, backend]) service.child.once("exit", () => { void stop(1); });
console.log(`宙桥 QIAOZORA running at ${frontend.origin}`);
