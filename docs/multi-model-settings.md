# 多服务商 API 与模型管理

调研日期：2026-11-04 至 2026-11-05（Asia/Shanghai）。

## 参考与设计选择

用户图 1 提供现有连接表单和检测结果；图 2 提供模型列表、状态及用量信息；图 3 提供凭据生命周期与用量限制。保留智作台的浅色管理风格，将信息组织为“服务商连接 / 模型列表 / 用量与限额”。

- [Cherry Studio 服务商与模型](https://cherryai.com.cn/docs/zh-cn/mobile/providers-and-models/)：服务商与模型分层，支持模型同步、手动添加和启停。
- [Dify 模型服务商](https://github.com/langgenius/dify-docs/blob/main/en/cloud/use-dify/workspace/model-providers.mdx)：凭据集中管理，默认模型独立设置。
- [Open WebUI 多连接](https://docs.openwebui.com/getting-started/quick-start/connect-a-provider/starting-with-openai-compatible/)：多个云端/本机接口统一管理；列表检测与实际对话能力分别判断，不提供 `/models` 的接口可手动添加模型。

服务商列表提供搜索、地区筛选和状态；右侧展示连接、加密密钥、检测及该连接的模型。全局模型表支持显示名称、启停、默认模型和服务商筛选。用量按服务商和模型展示真实请求结果与 Token，限额明确属于本机管理规则。

## 从模型管理接入服务商

打开宙桥后台的「模型管理 → 接入新模型」，在「服务商API接入设置」填写厂商、模型 ID、接口协议、接口地址、API 密钥和模型类型。显示名称留空时使用模型 ID。厂商和类型可直接填写。首次接入需要模型管理和上游渠道管理权限。

OpenAI Chat Completions、Anthropic Messages 和 Gemini 原生接口可填写服务商的基础地址，也可粘贴对应生成接口的完整地址。同一地址、协议和厂商已有连接时，可留空使用已保存密钥。无需认证的本机模型也可留空。保存会发起一次真实推理请求，验证通过后同时保存渠道和模型，工作台可在「选择 AI 模型」中选用。

### 自定义 HTTP JSON

选择此协议时填写完整的 POST 接口地址，并按服务商文档配置请求和响应。模板里的变量作为完整 JSON 值替换。双引号是 JSON 模板的一部分。

```json
{
  "model": "{{model}}",
  "input": "{{prompt}}",
  "max_tokens": "{{maxTokens}}"
}
```

`{{messages}}` 会传入完整的角色和消息数组。对于响应 `{"result":{"text":"你好"}}`，将响应字段填为 `/result/text`。同步返回媒体时，可选 HTTPS 下载链接或 Base64，并填写媒体 MIME 类型。密钥通过配置的请求头发送。可将 `X-API-Key` 配空前缀，或将 `Authorization` 配 `Bearer` 前缀。需要 API 版本的地址可包含一个日期格式的 `api-version` 参数。

自定义协议读取一次同步 JSON 响应。需要签名、OAuth 刷新、异步任务轮询或原生流式输出的专有接口，需要相应的协议适配器。

## 服务商预设

服务商预设提供地址、协议和文档入口。模型 ID 从服务商目录获取或手动填写。已支持识图、插件工具和流式回复的原生协议继续按模型能力运行。

- [DeepSeek](https://api-docs.deepseek.com/api/list-models/)
- [阿里云百炼 Base URL](https://help.aliyun.com/zh/model-studio/base-url)
- [Kimi](https://platform.kimi.com/docs/api/chat)、[智谱 GLM](https://docs.bigmodel.cn/cn/guide/develop/openai/introduction)、[硅基流动](https://docs.siliconflow.cn/docs/api/chat-completions-post)、[火山方舟](https://console.volcengine.com/ark/region%3Acn-beijing/docs/models-api)
- [MiniMax OpenAI 兼容](https://platform.minimax.cn/docs/api-reference/text-openai-api)：中国站使用当前文档的 `api.minimax.cn/v1`，采用 `max_completion_tokens` 并拆分思考字段，仅保存文本回答。
- [Claude Messages](https://platform.claude.com/docs/en/api/messages/create) 与 [模型列表](https://platform.claude.com/docs/en/api/models)
- [Gemini 生成](https://ai.google.dev/api/generate-content) 与 [模型列表](https://ai.google.dev/api/models)
- [OpenAI Chat API](https://platform.openai.com/docs/api-reference/chat/create)
- [OpenRouter 模型](https://openrouter.ai/docs/api/api-reference/models/get-models)、[Mistral 模型](https://docs.mistral.ai/api/endpoint/models)、[Ollama](https://github.com/ollama/ollama/blob/main/docs/api/introduction.mdx)

预设地址可以修改，须与账户地域及计费方案匹配。「获取模型」读取服务商目录，发现的模型由管理员选择启用。「测速」向具体模型发送一次测试请求，可用于确认模型权限和推理能力。

## 数据与调用

- 每个连接的 DPAPI 加密密钥保存在管理服务中。跨域或协议变更需要重新提供凭据，自定义接口更换具体地址或鉴权头时同样需要重新输入。
- 多服务商配置使用新表；首次升级复制既有单接口配置和密文，不要求重新输入原 DeepSeek 密钥。默认模型同步为旧接口兼容快照，方便代码回退。
- 全局默认模型由管理员设置，工作台默认跟随，也可以选择其他已启用模型。密钥和具体地址只存在服务端。
- 模型请求固定到请求中选择的模型，保持去重与异常结果保护。服务商报错由用户决定是否改用另一个连接，避免跨服务商重复计费和转发。
- 用量只记录服务商返回的 usage；Claude 缓存创建/读取计入输入，Gemini 思考 Token 计入输出。缺失或不一致的数据保留为未知，不推算费用或账户余额。
- 月 Token 限额按北京时间统计本服务收到的已报告用量；达到后拒绝新请求。进行中的请求可能超出限额，未知用量无法精确计入，因此不等价于服务商账单硬上限。

## 模型头像

模型广场与 AI 对话使用同一套品牌头像。已收录品牌按模型 ID 和服务商识别。可以在管理端「API 设置 → 模型 → 编辑」的「官方头像」上传 PNG、JPG 或 WebP，上传图片优先显示，清除后恢复品牌匹配。模型目录只同步头像版本，图片在用户登录工作台后按需加载。

## 验收

验收覆盖旧配置和用量迁移、凭据隔离、配置冲突、模型启停、缺少 `/models` 的接口、四种协议的本地 HTTP 测试服务、Token 归一化、请求去重与限额。浏览器在隔离配置环境验收桌面及窄屏，正式更新继续依照精确提交 CI 和升级前备份流程。
