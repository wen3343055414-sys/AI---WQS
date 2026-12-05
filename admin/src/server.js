// Entry point for existing Windows launchers and release archives.
import { fileURLToPath } from "node:url";
import { startFrontend } from "../../scripts/processes.mjs";

process.env.AI_WQS_ADMIN_HOME ||= fileURLToPath(new URL("../", import.meta.url));
const { main } = await import("../../qiaozora-backend/admin/src/server.js");
const ui = await startFrontend({ QIAOZORA_FRONTEND_HOST: "127.0.0.1", QIAOZORA_FRONTEND_PORT: "0",
  QIAOZORA_API_UPSTREAM: "", QIAOZORA_API_BASE: "/api" }, { admin: true });
try {
  ui.child.once("exit", () => process.kill(process.pid, "SIGTERM"));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void ui.stop(); });
  await main(ui.origin);
} catch (error) {
  await ui.stop();
  throw error;
}
