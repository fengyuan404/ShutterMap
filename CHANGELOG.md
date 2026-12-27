# Changelog

本项目的显著变更都记录在此。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)（**只在发布节点升级**，不是每次 git 提交都升版本；规则见 `docs/adr/0003-development-workflow-and-versioning.md`）。

## [Unreleased]

### Fixed

- 修复回收站同毫秒连续删除时 `deleted_at` 相同导致「超出上限清理最旧条目」顺序不确定的问题：同一用户软删除时间戳通过 `nextDeletedAt` 保证严格递增；新增同毫秒连续删除回归测试（测试 221/221）

## [0.3.0] - 2026-12-27

### Added

- **Phase 2：组、机位共享与每人独立拍摄状态**（2026-12-27 发布并上线 `v0.3.0`）：
  - 数据库迁移 version 3 `groups_and_sharing`：`spot_groups` / `group_members` / `group_invites` / `spot_shares` / `spot_user_status` 表与索引
  - 三级组角色 `owner` / `admin` / `member`；建组/改名/删组、成员加入/退出/移除/角色调整、随机邀请码（有效期/次数限制）与兑换加入
  - 每个组成员都可以把自己名下的机位分享到所在组；机位始终归所有者，只有所有者能修改位置/参数/照片/删除，组 owner/admin 可移除本组分享
  - 组员以只读身份查看共享机位（`SpotDTO.access='shared'`、`ownerUsername`、`sharedGroups`）；共享成员不能取原图（`403`），仅可获取压缩 web/thumb；原图仅所有者可读
  - 每人独立拍摄状态：`PATCH /api/spots/:id/status`；所有者状态存 `spots.visit_status`，共享成员状态存 `spot_user_status`，互不影响；列表/筛选按当前用户视角返回
  - 图片管线 web/thumb 使用 sharp `.withMetadata()` 保留 EXIF/GPS（共享压缩图仍保留元数据）；共享图仍为 WebP 压缩档
  - 前端：账号面板「我的组」→ GroupPanel（建组/邀请码/成员管理/角色/退组/删组）；机位详情「分享」→ ShareSpotModal（勾选组分享/取消）；共享机位卡片/详情「共享 · 来自 XXX」徽标与来源组、只读模式（隐藏编辑/上传/删除/改封面/互转，保留个人状态切换）；PhotoViewer 只读模式；导出仅自己的机位
  - 筛选面板新增「来源」筛选（全部 / 我的 / 共享，含计数；纯前端过滤并联动列表/地图/类型/状态计数；回收站模式不显示；清除筛选同时重置来源）
  - **本地备份导入恢复** `POST /api/me/import`：请求体直接上传 Phase 1 导出的 ZIP 二进制流（不设整个 ZIP 大小上限，服务端流式落临时文件 + 文件版 ZIP 按需逐条读取，结束即删）；校验 manifest schemaVersion 1、条目数/单条目大小/路径穿越/重复条目安全；恢复为当前用户的新机位/照片（新 ID，不覆盖已有、不导入回收站/组分享）；原图原始字节落盘（保留 EXIF/GPS）、web/thumb 重生成、封面/说明/时间戳/EXIF 恢复；账号面板新增「导入备份（选择 ZIP）」
  - 测试：新增 `backupImport.test.ts`（5 条）、`groupsSharing.test.ts`（7 条），全量 **220/220**；隔离服务 API + IAB 浏览器走查通过

### Changed

- `SpotDTO` 新增 `ownerId` / `ownerUsername` / `access` / `sharedGroups`；`visitStatus` 语义改为当前用户视角；`GET /api/spots` 返回自己的 + 共享可见并集（回收站仍仅自己）
- 媒体权限升级：共享成员仅 web/thumb（original 403），所有者软删除后共享成员不可见/媒体 404
- 导出/备份仍仅包含自己的机位；`AppConfigDTO` 无变化

## [0.2.0] - 2026-12-27

### Added

- 多用户改造 Phase 0 地基：新增 ADR 文档（账号与隔离、本地备份/回收站/图片、开发工作流与版本、Phase 1 契约与迁移）
- 版本化数据库迁移框架：`schema_migrations` 表 + 基线迁移 version 1 + `runMigrations`（事务、幂等、失败回滚、防降级）+ 迁移测试
- 初始 `CHANGELOG.md` 与发布/版本规范
- **多用户改造 Phase 1（账号 + 数据隔离 + 本地备份）**：
  - 数据库迁移 version 2：`users` / `sessions` 表、`spots.owner_id` 与 `(owner_id, deleted_at)` 索引
  - 邮箱 + 密码 + 用户名开放注册，邮箱验证字段预留（Phase 1 不做）；`crypto.scrypt` 密码哈希；不透明会话 cookie（`sm_session`，HttpOnly/SameSite=Lax/生产 Secure/30 天滚动）；登录/登出/me/改密码（吊销全部会话）；Origin/CSRF 校验与登录/注册限流
  - 全部机位/照片/回收站/导出/地理编码接口按当前用户隔离；无权限/不存在统一 404；受保护媒体 `GET /api/media/:photoId/:variant`（`private, no-store`），移除公开 `/media/*`
  - 本地备份导出 `GET /api/me/export`：流式 ZIP（`manifest.json` schemaVersion 1 + `spots.json` + `spots.geojson` + 原图原始字节不二次压缩/保留 EXIF/GPS + web 图）；服务器不保存备份
  - 回收站每用户保留最近 20 个已删除机位（`TRASH_KEEP_PER_USER` 可配置），超出自动彻底删除（含图片文件）
  - 移除服务端备份（`/api/backups`、网页备份面板、`services/backup.ts`、`pnpm backup`、备份 cron 与目录约定）、演示模式（`SHUTTERMAP_DEMO`/`demoMode`/`DemoBanner`/`push-demo`）
  - 前端登录/注册页、AuthGate、账号面板（备份我的数据 / 修改密码 / 退出登录）、401 统一处理；PWA 禁用 `/api` 与私有媒体运行时缓存并在启动/退出/401 时清理旧 `api`/`media` cache
  - 管理 CLI：`pnpm user:reset-password <email>`、`pnpm legacy:claim <email>`；新增 `docs/adr/0001–0004` 对应的新环境变量（会话天数、回收站保留数、cookie Secure）

### Changed

- `src/server/db.ts` 的增量 ALTER 升级收编为版本化迁移基线，行为与既有 schema 保持一致
- `docs/DEVELOPMENT.md` / `docs/DEPLOYMENT.md` 标注 Phase 1 多用户改造目标与替代关系（演示模式下线、本地备份、服务端不存备份）
- 补充 Phase 3（账号与安全运营完善）与 Phase 4（公开上线与规模化准备）的后续阶段规划（`AGENTS.md` §4、`docs/DEVELOPMENT.md` §11.13）
- `HealthResponse` 移除全局 `spotCount`（仅 `{ ok, version }`）；`AppConfigDTO` 移除 `demoMode`；`PhotoDTO` / `SpotDTO.coverThumbUrl` 改为受保护媒体 URL

## [0.1.0] - 2026-12-21

### Added

- 摄影机位管理 MVP（M0–M4）：地图、机位 CRUD、样张/EXIF、筛选、移动端与 PWA
- V2 迭代：网页备份、回收站、天地图底图/搜索、缩放聚合、太阳方位/黄金时刻、FOV 锥、区域标记、探索机位、高德导出、卫星影像源、可观测性（Prometheus + Grafana）
- 公开演示实例（`SHUTTERMAP_DEMO`）与香港 VPS 公网部署（Docker Compose + Caddy 自动 HTTPS）
- GitHub Actions CI（typecheck + test + build）

> 更早的历史明细见 `docs/DEVELOPMENT.md` 与本地维护的 `AGENTS.md`。
