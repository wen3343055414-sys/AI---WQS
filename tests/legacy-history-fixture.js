// Test-only fixture reproducing pre-real-model history records (demo:true
// messages and status:"demo" tasks) so compatibility paths stay covered.
// Production code must not generate these records anymore.
import { uid } from "../qiaozora-frontend/public/core.js";

export function recordLegacyDemoExchange(
  state,
  sessionId,
  content,
  type = "AI 对话",
  now = new Date().toISOString(),
) {
  const text = content.trim();
  if (!text || text.length > 20_000)
    throw new Error("请输入 1–20,000 个字符。");
  let session = state.sessions.find((s) => s.id === sessionId);
  if (
    state.tasks.length >= 1000 ||
    (!session && state.sessions.length >= 1000) ||
    (session && session.messages.length > 1998)
  )
    throw new Error("记录数量已达上限，请先导出并删除部分历史。");
  if (!session) {
    session = {
      id: uid("session"),
      title: text.replace(/\s+/g, " ").slice(0, 32),
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    state.sessions.unshift(session);
  }
  session.updatedAt = now;
  session.messages.push(
    { id: uid("message"), role: "user", content: text, createdAt: now },
    {
      id: uid("message"),
      role: "assistant",
      content: "### 这是一条演示消息\n尚未连接模型服务，**没有调用 AI，也没有生成真实答案**。",
      demo: true,
      createdAt: now,
    },
  );
  state.tasks.unshift({
    id: uid("task"),
    title: text.replace(/\s+/g, " ").slice(0, 60),
    type,
    status: "demo",
    createdAt: now,
    sessionId: session.id,
  });
  return session.id;
}
