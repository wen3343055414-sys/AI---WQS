# 宙桥 QIAOZORA 前端

此目录是独立的 Node.js 24.10+ 构建工程。浏览器端沿用原生 HTML、CSS 和 JavaScript。工作台在 `public/`，Windows 管理界面在 `admin/`。

```sh
npm ci
npm test
npm run build
npm start
```

`npm start` 默认监听 `127.0.0.1:3000`。留空 `QIAOZORA_API_UPSTREAM` 时，可打开公开首页并进入原有浏览器演示。独立构建生成 `dist/` 和 `dist-admin/`。只部署对应用途的目录。`npm run start:admin` 默认监听回环端口 3101，可作为本机管理 API 的静态服务。

## 配置工作台 API

- 同源反向代理使用浏览器默认 `/api`，并在前端服务设置 `QIAOZORA_API_UPSTREAM`。可设为本机、容器网络或独立服务器的 HTTP/HTTPS origin。使用 HTTPS 上游时，代理使用上游 Host，后端需允许实际前端 Origin。
- 单独的静态托管可设置构建产物中的 `runtime-config.json`。构建后可直接替换该文件。示例字段为 `{"apiBase":"https://api.example.test/api/v1","frontendVersion":"0.3.0"}`。使用实际 API 域名，并在 API 服务允许前端的精确 Origin。
- 静态平台设置 CSP 时，将 API origin 加入 `connect-src`、`img-src`、`media-src`。运行此工程的静态服务时根据配置生成相应策略。
- 管理后台沿用本机同源入口。将管理界面服务限制在回环地址，并通过管理 API 的静态转发保留 Cookie、登录和 CSRF 行为。

HTTP JSON、流事件、文件与头像使用统一的浏览器 API 客户端。API 地址是公开配置，私密配置由后端保管。

## 镜像与发布

```sh
docker build -t qiaozora-frontend:0.3.0 .
docker run --rm -p 127.0.0.1:3000:8080 qiaozora-frontend:0.3.0
```

镜像在 `/_health` 返回前端版本。部署时可用镜像标签或摘要独立升级、回退，也可独立替换静态托管文件。若直接使用本目录建立独立仓库，`v*` 标签或手动工作流可发布 GHCR 镜像。
