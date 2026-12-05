# 宙桥 QIAOZORA 前后端拆分

## 审计基线

基线为 `origin/main` 的 `097727bb1e80c8db00d6579fdd4ec4a021647c0e`。云端原 `work` 停在品牌升级前，保留该分支并以远端基线建立独立任务分支。

| 审计范围 | 基线实现 |
| --- | --- |
| 工作台和管理界面 | 原生 HTML、CSS、JavaScript ES Modules。Node 业务服务可同时托管工作台资源。Windows 管理服务直接读取管理页面文件 |
| 数据和网络 | Node.js 24 与 SQLite，工作台后端导入浏览器状态、回收站和工作流模块。聊天协作使用 SSE，数据和执行状态使用轮询 |
| 构建与部署 | Docker 已有 Nginx 前端和 Node 后端，两个镜像共用根验证阶段。后端包含页面文件，前端启动要求后端健康 |
| Windows 管理 | 本机管理界面、独立账号与 CSRF、服务控制、备份、域名网关、模型桥、DPAPI 和定时更新。Linux 与 Windows 的既有联合部署使用 CI 验收过的提交 |
| 存量数据 | 工作台 `workspace.sqlite`、插件密钥和备份在 `workspace-data` 卷。管理库 `admin.sqlite`、桥接令牌及配置位于原 Windows 安装目录 |

### 页面和能力

| 界面 | 现有入口 |
| --- | --- |
| 公开首页与账号 | `/`、登录和注册窗口、账号／邮箱、短信入口状态、找回提示 |
| 工作空间 | `#home`、`#new-chat`、`#chat`、`#tasks`、`#todo`、`#projects`、`#prompts`、`#knowledge`、`#models`、`#plugins`、`#settings` |
| 数据和信息 | `#data-center`、`#usage`、`#recycle-bin`、`#intelligence`。继续支持会话和项目子路径及 `#prompts/projects` 跳转 |
| 自动化 | `#workflows`、`#computer`、`#agent-collaboration`、`#schedules`、`#triggers`、`#run-logs`、`#run-audit` |
| 创作与扩展 | `#creation`、`#office`、`#copywriting`、`#image-design`、`#video-generation`、`#creative-ideas`、`#more` |
| 本机管理 | `http://127.0.0.1:3100/` 的服务器总览、服务管理、运行日志、数据备份、版本与更新、操作记录、API 接口设置、域名与网站 |
| Windows 网关 | 已启用时由本机 `3200` 端口转发工作台，沿用原网络、域名及登录限制 |

基线通过 192 项 Node.js 和 91 项 Python 测试，以及 Chromium 的工作台、登录、管理、插件、信息采集、聊天与窄屏检查。Linux 跳过 Windows DPAPI 实测。两份 OpenAPI 记录已有业务接口和新增规范端点。[工作台 OpenAPI](../qiaozora-backend/src/http/openapi-workbench.json) · [管理 OpenAPI](../qiaozora-backend/src/http/openapi-admin.json)

## 工程边界和改动

```mermaid
flowchart LR
  W[工作台浏览器] --> F[工作台静态前端]
  F --> B[宙桥工作台 API]
  B --> D[(工作台 SQLite)]
  B --> M[Windows 管理 API 与原模型桥]
  U[管理员浏览器] --> A[管理静态前端]
  A --> M
  M --> N[(原管理 SQLite 与 DPAPI)]
  M --> P[已配置的模型服务商]
```

| 路径 | 变更 |
| --- | --- |
| `qiaozora-frontend/public/`、`qiaozora-frontend/admin/` | 工作台和管理页面分别构建。HTML、CSS、Logo、图标与图像逐文件保留 |
| `qiaozora-frontend/public/api-client.js` | 统一 HTTP、SSE 和 API 资源链接。页面脚本只修改请求、头像和资料的接入点 |
| `qiaozora-backend/src/`、`qiaozora-backend/admin/` | 工作台与管理 API 独立于静态页面，后端自持状态校验、工作流、回收站及会话规则 |
| `qiaozora-backend/src/http/` | API v1、旧路径兼容、精确来源校验、可选访问日志、OpenAPI 与网关路由清单 |
| Compose、Windows 入口和 CI | 两套独立 Docker 构建及版本流水线。既有安装器继续通过兼容入口使用 3000、3100、3200 和原发布路径 |

浏览器默认使用 `/api/*`，也可配置为 `/api/v1/*`。两者调用同一处理器，共用会话、账户归属校验与工作区修订号。资料服务保留下载文件名与 Range，聊天保留流式响应。管理 API 可选通过固定回环地址转发管理前端，保留原同源身份认证与 CSRF。

工作台数据库以 `users` 关联工作空间、会话、账号资料和登录记录。对话、待办、项目与工作流图位于工作空间 JSON。材料、用量、插件、回收、工作流执行、自动化和情报位于各自表中。旧 `owner`、`workspace`、`sessions` 和 `auth_legacy` 保留兼容。Windows 管理库另行保存管理会话、操作记录、任务、模型配置与用量、域名开关及网站草稿。

此次拆分沿用原 SQLite 结构、密钥位置和持久卷。迁移版本通过 [数据库清单](../qiaozora-backend/db/migrations.json) 管理。切换前使用既有更新器备份，或在运行的后端内调用 `node src/backup.mjs`。回退代码继续挂载当前数据。SQLite 数据目录由一个后端实例管理，可独立增加 CPU 和内存。水平扩展到多个写实例需要协调调度和持久化。

## 独立运行和发布

[前端工程](../qiaozora-frontend/README.md) 与 [后端工程](../qiaozora-backend/README.md) 各自支持 `npm ci`、`npm test` 和 `npm run build`。在同机开发时可将 API 启动在 `3102`，前端配置 `QIAOZORA_API_UPSTREAM=http://127.0.0.1:3102`。原仓库根 `npm start` 仍可启动联调，访问 3000。

### 同机容器

使用被维护的 Compose 项目名及数据卷。原安装通常使用 `ai-wqs-server`。

```sh
docker compose -p ai-wqs-server build frontend
docker compose -p ai-wqs-server up -d --no-deps --wait frontend

docker compose -p ai-wqs-server build backend
docker compose -p ai-wqs-server up -d --no-deps --wait backend
```

`FRONTEND_VERSION` 和 `BACKEND_VERSION` 可分别指定镜像标签，`APP_VERSION` 供旧安装器使用。回滚时将目标服务版本指回上一已验证镜像，用 `up -d --no-deps --no-build --wait` 切换该服务。原按完整 Git SHA 更新的 Windows、Linux 流程继续服务于已有联合部署。

### 分服务器和静态托管

| 部署模式 | 做法 |
| --- | --- |
| 不同服务器 | 分别运行前端和 API，使用前端 HTTPS 入口将 `/api/` 转发到实际 API 地址，或在浏览器配置独立 API origin |
| 静态平台和独立 API | 发布 `qiaozora-frontend/dist/`。修改 `runtime-config.json` 的 `apiBase` 可切换 API。后端使用 `FRONTEND_ORIGINS` 放行前端完整 Origin。GitHub Pages 支持 `QIAOZORA_API_BASE` 仓库变量 |
| Windows 管理界面 | 单独运行管理静态前端，仅供本机管理 API 转发。原入口沿用 3100。Windows 模型桥使用既有配置 |

生产域名由实际部署配置决定。HTTPS 在入口终止，SSE 转发关闭响应缓冲。优先使用同源反向代理或同一站点的 HTTPS 子域名，以保留 Strict Cookie。跨站直连可配置 `COOKIE_SECURE=true` 与 `COOKIE_SAME_SITE=None`，浏览器仍可能拦截第三方 Cookie，可使用同源 API 重写。

### 版本与独立仓库

前端和后端各有包版本与流水线。前端发布版本见 `/_health`，后端见 `/api/status`，API 主版本见 `X-Qiaozora-API-Version`，数据版本见迁移清单。原仓库中的 `frontend-v*` 与 `backend-v*` 标签分别触发镜像发布。导出后使用各项目自带的 `v*` 发布流程。

原仓库和历史保留。本地可生成两条可分别迁移的项目分支。

```sh
git subtree split --prefix=qiaozora-frontend -b export/qiaozora-frontend
git subtree split --prefix=qiaozora-backend -b export/qiaozora-backend
```

后续破坏性接口变更采用兼容后端先行，验证新旧 API 后更新前端，再淘汰旧路径。数据库变更先在备份副本演练。

## 验收证据

- 工作台 Docker 前端与后端分别构建、仅启动其中一个容器并查询其健康检查，再联合验证 HTTP。前端用新镜像单独更新和回滚，后端重建容器切换发布配置时保留前端容器、Cookie 与工作空间。
- 原前端接新 API、新前端接原 API，通过登录与工作空间验收。临时 SQLite 从基线服务切到新后端再切回，保留会话、对话、提示词和保存版本，通过完整性与外键检查。
- Chromium 覆盖工作台、管理后台、模型桥、插件、工作流、资料、用量及手机导航。跨 Origin v1 另外验证带会话的请求、聊天 SSE、头像和附件。
- 使用相同数据、时钟、视口和动画设置，对 12 个场景按 1440 与 390 像素宽度分别截图。24 对受控截图均通过像素差异检查。管理端另有桌面和窄屏截图及操作检查。
- 正式部署验收仍需目标 Windows 用户的 DPAPI、实际模型服务商、生产 DNS/TLS 和生产数据核验。
