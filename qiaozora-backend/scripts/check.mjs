import { execFileSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { publicWorkbenchMethods, workbenchOpenApi } from "../src/http/contract.js";
import adminOpenApi from "../src/http/openapi-admin.json" with { type: "json" };
import database from "../db/migrations.json" with { type: "json" };

for (const directory of ["src", "admin/src"]) {
  for (const name of await readdir(directory, { recursive: true })) {
    if (/\.(?:js|mjs)$/.test(name)) execFileSync(process.execPath, ["--check", join(directory, name)], { stdio: "inherit" });
  }
}
if (!publicWorkbenchMethods("/api/v1/health")?.includes("GET") ||
    ![workbenchOpenApi, adminOpenApi].every(spec => spec.openapi === "3.1.0" && Object.keys(spec.paths).length) ||
    !Number.isInteger(database.version)) throw new Error("Invalid API contract or migration manifest.");
console.log("后端源码、API 契约与迁移版本已校验。");
