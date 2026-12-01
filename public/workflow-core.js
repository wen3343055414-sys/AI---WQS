export const MAX_WORKFLOWS = 24;
export const MAX_WORKFLOW_NODES = 16;
export const MAX_WORKFLOW_EDGES = 64;
export const WORKFLOW_PLANE = { width: 1200, height: 680, nodeWidth: 198, nodeHeight: 108 };
export const WORKFLOW_STAGES = {
  plan: { title: "需求规划", icon: "list", tone: "blue", assistant: "general",
    prompt: "拆解项目目标、功能范围和验收标准。产出开发人员可以直接使用的实施清单。" },
  design: { title: "界面设计", icon: "pen", tone: "purple", assistant: "general",
    prompt: "根据目标和上游产出设计页面结构、状态和关键交互，给出可以实现的界面规格。" },
  develop: { title: "功能开发", icon: "code", tone: "green", assistant: "coding",
    prompt: "根据目标和上游产出给出实现方案、关键代码、文件组织与验证方法。" },
  review: { title: "测试审查", icon: "check", tone: "orange", assistant: "coding",
    prompt: "检查上游产出是否满足目标，列出测试、边界条件和需要修正的问题。" },
  deliver: { title: "交付汇总", icon: "folder", tone: "cyan", assistant: "writing",
    prompt: "整合上游产出，交付项目方案、实现要点、验收清单和剩余事项。" },
};
export const WORKFLOW_STATUS = {
  pending: "待运行", running: "运行中", success: "已完成", failed: "失败",
  blocked: "上游未完成", stopping: "正在停止", cancelled: "已停止", interrupted: "已中断",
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
export function workflowNode(id, stage, x, y) {
  const defaults = WORKFLOW_STAGES[stage];
  return { id, stage, title: defaults.title, prompt: defaults.prompt, modelKey: "", ...workflowPosition(x, y) };
}
export function projectWorkflow(id, newId, name, goal, modelKeys = []) {
  const nodes = [
    workflowNode(newId(), "plan", 46, 234),
    workflowNode(newId(), "design", 354, 108),
    workflowNode(newId(), "develop", 354, 360),
    workflowNode(newId(), "review", 666, 234),
    workflowNode(newId(), "deliver", 978, 234),
  ];
  nodes[1].modelKey = modelKeys[0] || "";
  nodes[2].modelKey = modelKeys[1] || modelKeys[0] || "";
  const edges = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4]].map(([from, to]) => ({
    from: nodes[from].id, to: nodes[to].id,
  }));
  return { id, name, goal, nodes, edges };
}
