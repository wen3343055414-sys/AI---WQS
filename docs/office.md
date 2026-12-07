# 宙桥办公

「AI 创作 → 办公」进入办公工作台。文件保存在当前账号的工作台数据库中，新建和导入可直接使用。点击文件可在独立标签页编辑。左栏提供新建文字、表格、演示与 PDF，以及最近使用、全部文件、按类型、已收藏和回收站分类（带真实计数），底部显示存储空间用量（含历史版本）与在线编辑器连接状态。主区有最近使用卡片、文件列表与网格两种视图（选择会保存在当前浏览器），支持拖拽导入和批量收藏、下载、移入回收站。

| 文件能力 | 操作 |
| --- | --- |
| 新建和导入 | 新建 DOCX、XLSX、PPTX、PDF，导入这些格式及 DOC、XLS、PPT、ODT、ODS、ODP、TXT、RTF、CSV；可点击导入或将文件拖入办公区 |
| 文件管理 | 搜索、分类筛选、按最近修改/名称/大小/类型排序、收藏、重命名、复制、下载、移入回收站及批量操作 |
| 回收与版本 | 回收站保留 90 天。保存时记录最近 20 个历史版本，可下载或另存为文件 |
| 文字、表格、演示及 PDF | 启用 ONLYOFFICE Docs 后使用编辑器自带的排版、批注、审阅、公式、筛选、图表、幻灯片、PDF 注释、打印及另存格式 |
| 旧版文件 | 在编辑页预览，并转换成独立的可编辑副本 |

每个文件上限 32 MB，每个账号上限 500 个文件或 512 MB，容量包含历史版本。跨账号文档分享、WPS 会员云服务及专属功能需要另外对接相应授权和接口。

## 启用在线编辑

在安装目录为前端和后端设置相同的 `QIAOZORA_OFFICE_ORIGIN`。为后端和 ONLYOFFICE Docs 设置同一个至少 32 字符的 `QIAOZORA_OFFICE_JWT_SECRET`。密钥存放在部署环境中。

使用 Docker Compose 时可启用办公服务配置。配置默认将编辑器绑定在本机的 8880 端口，编辑器从 Docker 网络读取工作台文件。

```sh
export QIAOZORA_OFFICE_JWT_SECRET="$(openssl rand -hex 32)"
docker compose -f compose.yaml -f compose.office.yaml up -d --build
```

已有 Windows 模型网关的部署在原有 Compose 文件列表末尾加上 `-f compose.office.yaml`，沿用原项目名、数据卷和模型桥配置。将办公环境变量保存在部署的私有配置中，供重启和后续更新复用。

已有自托管 ONLYOFFICE Docs 时，将它的浏览器访问地址设为 `QIAOZORA_OFFICE_ORIGIN`，将后端可访问的地址设为 `QIAOZORA_OFFICE_INTERNAL_ORIGIN`，将编辑器容器可访问的后端地址设为 `QIAOZORA_OFFICE_STORAGE_ORIGIN`。两端需要相同的 JWT 密钥。通过 HTTPS 对外提供工作台时，编辑器访问地址也使用 HTTPS。前面的代理需保留编辑器的 WebSocket 与文件下载能力。

工作台默认可管理和下载办公文件。启用在线编辑后，编辑器通过时效签名 URL 读取文件，并用 JWT 回传保存结果。文件数据及版本包含在现有工作台 SQLite 备份中。空白文件来自 [ONLYOFFICE 开源模板](https://github.com/ONLYOFFICE/document-templates/tree/main/default/new)。
