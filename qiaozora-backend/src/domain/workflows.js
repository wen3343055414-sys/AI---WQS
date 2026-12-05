export const MAX_WORKFLOWS = 24;
export const MAX_WORKFLOW_NODES = 16;
export const MAX_WORKFLOW_EDGES = 64;
export const WORKFLOW_PLANE = { width: 1200, height: 680, nodeWidth: 198, nodeHeight: 108 };
export const WORKFLOW_STAGES = {
  plan: { assistant: "general" },
  design: { assistant: "general" },
  develop: { assistant: "coding" },
  review: { assistant: "coding" },
  deliver: { assistant: "writing" },
};
export function isWorkflowId(value) {
  return typeof value === "string" && /^workflow-[A-Za-z0-9_-]{1,72}$/.test(value);
}
const isNodeId = value => typeof value === "string" && /^node-[A-Za-z0-9_-]{1,72}$/.test(value);
const isText = (value, size) => typeof value === "string" && value.length <= size;
const isModel = value => typeof value === "string" && (value === "" || /^model_[A-Za-z0-9_-]{1,64}$/.test(value));
export function workflowPosition(x, y) {
  const plane = WORKFLOW_PLANE;
  const clamp = (value, max) => Math.max(0, Math.min(max, Math.round(value)));
  return { x: clamp(x, plane.width - plane.nodeWidth), y: clamp(y, plane.height - plane.nodeHeight) };
}
export function workflowParents(workflow, id) {
  return workflow.edges.filter(edge => edge.to === id).map(edge => edge.from);
}
function reachable(edges, from, to) {
  const visited = new Set(), queue = [from];
  while (queue.length) {
    const id = queue.pop();
    if (id === to) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    for (const edge of edges) if (edge.from === id) queue.push(edge.to);
  }
  return false;
}
export function canConnectWorkflow(workflow, from, to) {
  return from !== to && workflow.edges.length < MAX_WORKFLOW_EDGES &&
    workflow.nodes.some(node => node.id === from) && workflow.nodes.some(node => node.id === to) &&
    !workflow.edges.some(edge => edge.from === from && edge.to === to) &&
    !reachable(workflow.edges, to, from);
}
export function validateWorkflow(workflow) {
  if (!workflow || !isWorkflowId(workflow.id) || !isText(workflow.name, 70) || !workflow.name.trim() ||
    !isText(workflow.goal, 6000) || !Array.isArray(workflow.nodes) || workflow.nodes.length > MAX_WORKFLOW_NODES ||
    !Array.isArray(workflow.edges) || workflow.edges.length > MAX_WORKFLOW_EDGES) return false;
  if (!workflow.nodes.every(node => node && isNodeId(node.id) && Object.hasOwn(WORKFLOW_STAGES, node.stage) &&
    isText(node.title, 60) && node.title.trim() && isText(node.prompt, 4000) && node.prompt.trim() &&
    isModel(node.modelKey) && Number.isInteger(node.x) && Number.isInteger(node.y) &&
    node.x === workflowPosition(node.x, node.y).x && node.y === workflowPosition(node.x, node.y).y)) return false;
  if (new Set(workflow.nodes.map(node => node.id)).size !== workflow.nodes.length) return false;
  const built = { nodes: workflow.nodes, edges: [] };
  for (const edge of workflow.edges) {
    if (!edge || !canConnectWorkflow(built, edge.from, edge.to)) return false;
    built.edges.push(edge);
  }
  return true;
}
export function validateWorkflows(items) {
  return Array.isArray(items) && items.length <= MAX_WORKFLOWS && items.every(validateWorkflow) &&
    new Set(items.map(item => item.id)).size === items.length;
}
