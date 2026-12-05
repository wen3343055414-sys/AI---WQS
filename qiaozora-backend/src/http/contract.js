import { legacyPath } from "./boundary.js";
import workbenchOpenApi from "./openapi-workbench.json" with { type: "json" };

export { workbenchOpenApi };
const direct = new Map(), parameterized = [];
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

for (const [path, operations] of Object.entries(workbenchOpenApi.paths)) {
  if (path === "/setup" || path === "/openapi.json") continue;
  const { parameters, ...methods } = operations;
  const allowed = Object.keys(methods).map(name => name.toUpperCase());
  if (!parameters) direct.set("/api" + path, allowed);
  else {
    const pattern = path.split(/(\{\w+\})/).map(part => {
      if (!part.startsWith("{")) return escape(part);
      const parameter = parameters.find(item => item.name === part.slice(1, -1));
      return "(?:" + parameter.schema.pattern.slice(1, -1) + ")";
    }).join("");
    parameterized.push([new RegExp("^/api" + pattern + "$"), allowed]);
  }
}

export function publicWorkbenchMethods(path) {
  const route = legacyPath(path);
  return direct.get(route) || parameterized.find(([pattern]) => pattern.test(route))?.[1];
}
