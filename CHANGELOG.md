# 更新日志

## v0.0.15（2026-12-23）

### 新增：游乐场工具配置与附件上传

- 游乐场 8 项输入工具（文件、图片、截图、拍照、搜索、参数、清空对话、模型选择）支持启用与排序；四个附件项可分别配置名称、说明、允许的 MIME、单文件大小上限与单条消息数量上限，默认全部开启，由后端统一校验。
- 新增管理员页面 `/playground-menu` 与管理员侧边栏入口「游乐场管理」（仅超级管理员可见）。
- 配置统一保存在 `SidebarModulesAdmin.chat.playgroundMenu`，保存时保留该配置中的其它字段。
- 附件改为后端保存并返回文件 ID 与受控访问地址，消息只持久化轻量元数据，不再保存 data URL。
  - 新增接口：`POST /api/playground/files`、`GET /api/playground/files/:id`。
  - 上传目录由 `--upload-dir` 指定（默认 `./uploads/playground`，容器内即 `/data/uploads/playground`），按用户分目录保存，默认保留 30 天。
- 修复带附件发送对话时报 400 的问题：转发前将附件引用物化为上游可识别的内联内容，并同步重写请求体。

### 镜像

- `ghcr.io/axzcnzxis/myapi:v0.0.15`（多架构：`linux/amd64`、`linux/arm64`）
- `ghcr.io/axzcnzxis/myapi:latest`
- 本版本镜像仅发布到 GitHub Container Registry（GHCR）。

### 部署与升级

1. 拉取新镜像并重建 `myapi`（无需重建 postgres / redis）：

```bash
docker pull ghcr.io/axzcnzxis/myapi:v0.0.15
docker compose pull myapi
docker compose up -d --no-deps myapi
```

2. 本版本无新增数据库表或列，无需手工迁移；现有渠道、设置与数据保持不变。
3. 附件保存在 `./data/uploads/playground/`，已由现有 `./data:/data` 挂载持久化，无需新增卷。
4. 如需固定版本，可在 `.env` 设置 `MYAPI_IMAGE=ghcr.io/axzcnzxis/myapi:v0.0.15` 后重建 `myapi`。
5. 回滚：将镜像切回 `ghcr.io/axzcnzxis/myapi:v0.0.14` 并重建 `myapi` 即可。
