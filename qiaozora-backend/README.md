# 宙桥 QIAOZORA 后端

本工程独立提供工作台 API、SQLite 数据访问、模型衔接、资料归档、聊天流、工作流和插件功能。Node.js 24.10+ 提供所需运行时。工作台 API 的生产镜像只包含后端源码。

```sh
npm ci
npm test
npm run build
PORT=3102 DATA_DIR=./data npm start
```

工作台健康检查为 `GET /api/v1/health`。接口规范由 `/api/v1/openapi.json` 提供，已有 `/api/*` 客户端使用相同处理逻辑。API 全量清单可查看 [工作台 OpenAPI](src/http/openapi-workbench.json)。`X-Qiaozora-API-Version` 标记协议主版本。`APP_VERSION` 标识当前后端发布。

## 工作台配置

| 环境变量 | 用途 |
| --- | --- |
| `HOST`、`PORT` | API 监听地址，裸进程默认 `127.0.0.1:3000` |
| `DATA_DIR` | SQLite、备份与插件密钥所在的持久化目录 |
| `FRONTEND_ORIGINS` | 可直连 API 的前端 Origin，以逗号分隔。生产使用 HTTPS |
| `COOKIE_SECURE`、`COOKIE_SAME_SITE` | 默认 Strict。HTTPS 部署设置 Secure；选用 None 时必须设置 Secure |
| `API_ACCESS_LOG` | 开关 HTTP 状态、耗时和请求 ID 日志 |
| `MODEL_GATEWAY_URL`、`MODEL_BRIDGE_TOKEN_FILE` | 已有模型桥接地址和私密令牌文件 |
| `MCP_ALLOWED_LOCAL_ORIGINS` | 管理员显式允许的本地 MCP origin |

登录和账号敏感操作保留原有限流。工作台按账号隔离会话与数据，管理请求沿用独立的管理会话及 CSRF。用户首次使用模型能力时可通过既有管理入口配置服务商。

## Windows 管理 API

`npm run start:admin` 根据 `AI_WQS_ADMIN_HOME` 读取原有稳定目录下的 `config.json` 和 `data/admin.sqlite`。Windows 现有安装入口和任务计划继续使用原地址及 DPAPI 用户身份。单独运行管理 API 时可用 `QIAOZORA_ADMIN_STATIC_ORIGIN` 指定管理界面静态服务的固定回环 HTTP origin，保留原管理访问地址。管理 API 只接受本机地址。内部模型桥接口的 URL 与认证头沿用现有配置。

管理规范见 [管理 OpenAPI](src/http/openapi-admin.json)。单独验证 Python 控制脚本可运行 `python -m unittest discover -s admin/tests -p 'test_*.py'`。

## 镜像、回滚与数据库

```sh
docker build -t qiaozora-backend:0.3.0 .
docker run --rm -p 127.0.0.1:3102:3000 -v qiaozora-workspace:/data qiaozora-backend:0.3.0
```

数据库使用独立的 [迁移清单](db/migrations.json)。平台后台沿用既有初始化流程，在现有 SQLite 中新增业务表和受限管理员的会话表。升级环境应挂载现有的持久卷，并在切换镜像前用 `node src/backup.mjs` 创建一致快照。回退时使用上一镜像并继续挂载当前数据卷。

SQLite、定时任务与聊天恢复以单一后端实例管理一个数据目录，每个部署可独立提高资源配额。若直接使用本目录建立独立仓库，`v*` 标签或手动工作流可发布 GHCR 镜像。
