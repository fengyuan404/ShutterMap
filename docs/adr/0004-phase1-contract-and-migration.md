# ADR 0004：Phase 1 接口契约、数据库迁移与测试清单

- 状态：已实施并上线（Phase 1，v0.2.0，2026-12-27；已合入 main、推送 GitHub、替换香港 VPS 线上演示站；测试 208/208）；实现细节与偏差以 `docs/DEVELOPMENT.md §11` 与代码为准
- 关联：ADR 0001（账号与隔离）、ADR 0002（本地备份与回收站）、ADR 0003（工作流与版本）

## 1. 数据库迁移

迁移框架位于 `src/server/db.ts`：`schema_migrations(version, name, applied_at)`，启动时按版本号事务执行未应用迁移；数据库版本高于程序版本时拒绝启动。**version 1 = baseline（已实现，Phase 0）**。

Phase 1 追加 **version 2**（不修改 version 1）：

```sql
CREATE TABLE users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL,              -- 应用层统一小写归一后存库
  username          TEXT NOT NULL,              -- 必填，展示名（唯一，大小写不敏感校验）
  password_hash     TEXT NOT NULL,              -- scrypt$N$r$p$salt$hash
  email_verified_at TEXT,                       -- Phase 1 恒 NULL，预留邮箱验证
  role              TEXT NOT NULL DEFAULT 'user', -- 目前仅 'user'；CLI/管理预留
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_users_email ON users(email);
CREATE UNIQUE INDEX idx_users_username ON users(username COLLATE NOCASE);

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,                -- SHA-256(cookie token)
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

ALTER TABLE spots ADD COLUMN owner_id TEXT REFERENCES users(id);
CREATE INDEX idx_spots_owner_deleted ON spots(owner_id, deleted_at);
```

- `owner_id` 允许 `NULL` 仅用于老库未认领数据；所有新写入必须设置 `owner_id`；普通查询只返回 `owner_id = 当前用户` 的行。
- 旧本地数据认领：CLI（如 `scripts/claim-legacy` / `pnpm legacy:claim <email>`）把 `owner_id IS NULL` 的机位归到指定账号；未认领数据对任何用户不可见。演示站种子数据不迁移。
- 迁移测试：老库（version 1）→ version 2 后数据保留、`owner_id` 为 NULL、索引存在；重新打开幂等；版本高于程序拒绝启动已有测试。

## 2. 接口契约（Phase 1）

### 2.1 公开 / 需登录

- **公开**：`GET /api/config`、`GET /api/health`、`POST /api/auth/register`、`POST /api/auth/login`、静态资源 / PWA shell。
- **需登录**：其余全部 `/api/*`，未登录返回 `401 { error }`。
  - 新增：`GET /api/auth/me`、`POST /api/auth/logout`、`PATCH /api/auth/password`、`GET /api/me/export`。
  - 现有：`/api/spots*`、`/api/spots/:id/photos`、`/api/photos*`、`/api/export`、`/api/geocode*` 全部限定当前用户；`/api/spots/:id` 等资源不存在或不属于当前用户均返回 `404`。
  - **移除**：`GET/POST /api/backups`（连同客户端 BackupManager 与服务端 backup 路由/备份目录使用）。
  - 保留运维端点 `/metrics`（独立端口，不属于客户端契约）。

### 2.2 认证端点

| Method | Path | 请求 | 响应 |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | `{ email, password, username }` | `201 UserDTO`（注册成功即建立会话并 Set-Cookie）；400 校验失败 / 409 邮箱或用户名已存在 / 429 限流 |
| POST | `/api/auth/login` | `{ email, password }` | `200 UserDTO` + Set-Cookie；失败统一 `401 { error: '邮箱或密码错误' }`；429 限流 |
| POST | `/api/auth/logout` | — | `204`，删除当前会话并清 cookie |
| GET | `/api/auth/me` | — | `UserDTO`；未登录 401 |
| PATCH | `/api/auth/password` | `{ currentPassword, newPassword }` | `204`；校验失败 400/401；成功后吊销该用户全部会话（需重新登录） |
| GET | `/api/me/export` | — | `application/zip` 附件（流式）；未登录 401 |

- `UserDTO = { id, email, username, createdAt, updatedAt }`（绝不返回 `password_hash`；`email_verified_at` 可暂不暴露或只暴露 null）。
- 输入约束建议：email 合法且 ≤254（小写归一）；password 8–200；username 2–30（去首尾空格，唯一大小写不敏感）。
- 会话 cookie 名：`sm_session`；`HttpOnly; SameSite=Lax; Path=/`；HTTPS 生产加 `Secure`；Max-Age 30 天，活跃滚动续期。token 用 `crypto.randomBytes(32)` base64url，DB 存 SHA-256。
- 非 GET 请求校验 `Origin`/`Sec-Fetch-Site`（同源允许；缺 Origin 的同源请求按开发/测试兼容策略处理并在测试中覆盖）。
- 限流（单进程内存或 SQLite，可配置阈值）：登录/注册关键保护；地理编码/上传沿用并补充按用户/IP 的基础限流。测试需要可注入时钟或阈值关闭。

### 2.3 DTO 与响应变更

- `PhotoDTO.fileWeb / fileThumb / fileOriginal` 与 `SpotDTO.coverThumbUrl` 改为**受保护媒体 URL**：
  - `GET /api/media/:photoId/:variant`（variant: `web` | `thumb` | `original`）；
  - 必须登录且照片所属机位归当前用户；无权限/不存在一律 404；
  - 响应头 `Cache-Control: private, no-store`（Phase 1 保守策略；后续可调短缓存），正确 Content-Type；
  - 不再存在公开 `/media/*` 静态路由。
- `AppConfigDTO`：**移除 `demoMode` 字段**（演示站下线）；其余天地图字段保持不变。
- `HealthResponse`：`{ ok: true, version: string }`（**移除全局 `spotCount`**）。
- 删除 `BackupInfo` / `BackupResult` 及备份相关客户端 API；`SpotCreateInput`/`SpotUpdateInput`/`SpotDTO` 字段在 Phase 1 保持不变（不提前暴露组/权限字段）。
- 错误语义补充：401 未登录/凭证错误；403 已登录但禁止（Phase 1 资源类尽量统一 404）；409 注册冲突；429 限流。

### 2.4 本地备份导出格式（`schemaVersion: 1`）

`GET /api/me/export` 返回 ZIP，文件名 `shuttermap-backup-YYYYMMDD-HHmm.zip`，内容：

```
manifest.json      { format: 'shuttermap-backup', schemaVersion: 1, exportedAt, appVersion, counts: { spots, photos, originals? } }
spots.json         SpotDTO 字段全集（含 lat/lng、directionsDeg、focal、tags、notes、visitStatus、kind、isExplore、fovLengthM、deletedAt 应为 null 等）
spots.geojson      可选：Point FeatureCollection（属性为机位元数据）
media/originals/.. 原始上传文件（原样字节，不重压缩、不移除 EXIF/GPS）
media/web/..       网页压缩图
```

- 导出范围：当前用户未删除机位；按 `photos` 记录映射文件；缺失文件时在 manifest 记录 warning 而不崩溃。
- 流式/临时文件实现，响应结束后清理临时产物；不写入 `backups/`、不保留服务端备份。
- 导入恢复不在 Phase 1（Phase 2 前补）；schemaVersion 预留给导入校验。

### 2.5 回收站

- 沿用软删除/恢复/purge；在软删除后（及必要的启动清理）按 `deleted_at DESC` 统计该用户已删除机位，超过 `TRASH_KEEP_PER_USER`（默认 **20**）的旧条目自动彻底删除记录与三档文件。
- 其他用户无法看到、恢复、purge。

## 3. 前端 / PWA 变更

- 新增登录/注册页面（邮箱、密码、用户名）与 AuthGate；`GET /api/auth/me` 决定登录态；`lib/api.ts` 统一处理 401 → 清登录态回登录页。
- 账号菜单：当前用户名/邮箱、退出登录、修改密码、备份我的数据（下载 ZIP）、管理员 CLI 重置密码说明（文档）。
- 移除 `DemoBanner`、`demoMode` 相关分支、`BackupManager` 与备份 API 调用；导入相关能力待 Phase 2 前补。
- 不再公开 `/media` 后，图片 URL 由 DTO 下发 `/api/media/...`，组件无需自拼。
- PWA（`vite.config.ts`）：Phase 1 **禁用 `/api/*` 与受保护图片的运行时缓存**，只保留 app shell 与地图公共瓦片缓存；退出登录/401/版本升级时清理旧 cache（`api`、`media`）；避免换账号后离线缓存泄漏。
- 认证/登录页需支持手机视口，登录后复用现有全部功能。

## 4. 服务端/运维配置

- 新环境变量（暂定名，实现时统一写入 `.env.example`）：
  - `SHUTTERMAP_TRASH_KEEP_PER_USER`（默认 20）
  - `SHUTTERMAP_SESSION_DAYS`（默认 30）
  - `SHUTTERMAP_COOKIE_SECURE`（生产默认 true，本地 http 调试可 false）
  - 若限流阈值可配，加对应变量或常量写入文档
- 移除：`SHUTTERMAP_BACKUP_DIR`、`BACKUP_KEEP`、`SHUTTERMAP_DEMO`（Phase 1 清理演示代码与部署切换后）；`SHUTTERMAP_KEEP_ORIGINALS` 默认 true（Phase 1 保留原图）。
- 新增 CLI：`user:reset-password <email>`、`legacy:claim <email>`（仅服务器/本地终端使用；不在 HTTP API 暴露）。
- 部署切换（Phase 1 完成后，需用户确认）：停演示重置 cron → 清演示数据 → 部署 tag `v0.2.0` → 去掉 `SHUTTERMAP_DEMO` 与旧备份环境变量 → 启动迁移 → 注册/登录/隔离/备份/回收站/PWA 回归检查。
- `README.md` 按用户要求在 Phase 1 上线后再更新。

## 5. Phase 1 测试清单

- 认证：注册（校验/重复邮箱大小写/重复用户名/成功自动登录）、登录、登出、会话过期、改密码吊销全部会话、cookie 属性、CSRF/Origin、限流。
- 隔离（核心）：用户 A/B 互相不可见、不可改、不可删、不可恢复/purge、不可上传/读/删照片、不可导出；未登录访问所有私有接口与媒体 URL 401/404；`/media/*` 公开访问失效。
- 媒体：`/api/media/:photoId/:variant` 归属校验、三档内容类型、`no-store`、未登录 401、他人 404。
- 导出：ZIP 结构/manifest/原图字节未变（EXIF/GPS 保留）/无服务端备份残留；导出不含他人机位。
- 回收站：20 条上限自动清理（含文件删除）、恢复/purge 归属校验。
- 迁移：version 1 老库 → version 2（用户表/会话表/owner_id/索引）；未认领数据不可见；CLI 认领测试；迁移幂等/失败回滚/版本过高拒绝。
- 演示清理：config 无 demoMode、health 无 spotCount、备份接口 404。
- 手工走查：两个浏览器会话注册两个账号、建点上传、隔离验证、本地备份解压验证、回收站、手机视口登录、PWA 更新与退出清理缓存。
