# Changelog

本项目的显著变更都记录在此。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)（**只在发布节点升级**，不是每次 git 提交都升版本；规则见 `docs/adr/0003-development-workflow-and-versioning.md`）。

## [Unreleased]

## [0.4.3] - 2026-12-28

### Changed

- **邮箱验证改为 6 位数字验证码（保留密码登录与「注册时一次性验证」模型）**：
  - 注册/未验证账号验证改为「邮箱 + 内联『获取验证码』按钮 + 6 位验证码输入」；带码注册校验通过即创建已验证账号并直接登录，不再需要去邮箱点链接后回来登录
  - 新增 `POST /api/auth/verify-email/code`（获取验证码，始终 204 防枚举，60s 冷却，IP 10/15min + 邮箱 3/15min）；`POST /api/auth/verify-email` 改为 `{email, code}`；`RegisterInput` 新增可选 `code`（强制验证模式下必填）
  - DB 迁移 **version 5 `email_codes`**：按规范化邮箱存储，只存加盐 SHA-256，10 分钟有效，一次性，最多 5 次尝试（超出作废），签发与启动时清理过期记录
  - 邮件模板改为 `buildVerificationCodeMessage`（大号等宽验证码）；移除 `POST /api/auth/verify-email/resend` 与前端 `/verify-email?token=` 深链页
  - **忘记密码、修改邮箱仍保留链接**；本地免验证开关（`SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`）行为不变（关闭时不发码、注册直接登录）
  - 前端新增 `components/EmailCodeForm.tsx`（获取验证码按钮 + 冷却倒计时 + 6 位数字自动过滤），注册页与未验证拦截页复用
  - 测试：`emailAuth.test.ts` 重写为验证码用例（发码/错误码/5 次作废/过期/重发作废旧码/历史账号验证/冷却与限流/开关关闭不发码），全量 **249/249**
## [0.4.2] - 2026-12-28

### Changed

- **本地备份改为浏览器原生下载（2026-12-28）**：账号面板「备份我的数据」不再用 `fetch + blob` 把整包读进 JS 内存（大备份时长时间转圈且无进度），改为直接触发 `/api/me/export` 原生下载，由浏览器下载管理器显示进度；导入按钮/说明补充「大备份上传与重新生成缩略图可能需数分钟」提示；移除客户端未使用的 `api.downloadMyBackup`

### Fixed

- **本地免验证模式对外统一返回 `emailVerified:true`（2026-12-28）**：`/api/auth/login` 与 `GET /api/auth/me` 在 `SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED=false` 时把返回的 `emailVerified` 视为 true（DB 中 `email_verified_at` 不变），兼容旧缓存 PWA/旧前端；避免本地开关已关闭但仍被「请先验证邮箱」页拦住

## [0.4.1] - 2026-12-27

### Added

- **标准底图本地开关（2026-12-27）**：新增环境变量 `SHUTTERMAP_STANDARD_BASEMAP_ENABLED` —— 未设置时默认 = `NODE_ENV !== 'production'`（本地 `pnpm dev/start` 显示 OSM「标准」底图；生产默认隐藏，仅保留天地图/卫星），显式 `true/false` 覆盖；`docker-compose.yml` 默认 `true`、`docker-compose.prod.yml` 默认 `false`；`AppConfigDTO` 新增 `standardBasemapEnabled`，前端底图选项按开关过滤（桌面 segmented / 手机循环按钮同步，无 Key 回落顺序 天地图 → 标准（若开启）→ 卫星）；启动日志打印 `标准底图：显示/隐藏（仅天地图/卫星）`；测试 249/249
- **邮箱验证本地开关（2026-12-27）**：新增环境变量 `SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED` —— 未设置时默认 = `NODE_ENV === 'production'`（本地 `pnpm dev/start` 非生产默认关闭：注册即标记已验证并直接登录、不发验证邮件、无需 SMTP；生产默认开启），显式 `true/false` 覆盖；`docker-compose.yml` 默认 `false`、`docker-compose.prod.yml` 默认 `true`；`AppConfigDTO` 新增 `emailVerificationRequired`，前端 AuthGate / AuthScreen / AccountModal 按开关适配（跳过待验证拦截、注册成功直接进入应用、隐藏邮箱验证徽标并切换文案）；启动日志打印 `邮箱验证：开启/关闭（本地免验证模式）`；测试 **247/247**

## [0.4.0] - 2026-12-27

### Added

- **Phase 3B：SMTP 邮箱验证与自助账号服务（2026-12-27 发布 `v0.4.0`）**：
  - 通用 SMTP 发信（`nodemailer` 依赖 + `@types/nodemailer`）：`services/mailer.ts`（SMTP / console / disabled 三通道，未配置生产环境依赖邮件接口 503、非生产与显式 `SHUTTERMAP_MAIL_TRANSPORT=console` 打印邮件到日志）、`services/emailMessages.ts`（验证/重置密码/修改邮箱确认三类中文纯文本 + HTML 模板、HTML 转义、`SHUTTERMAP_PUBLIC_URL` 深链）、`services/emailTokens.ts`（32 字节随机令牌仅存 SHA-256、一次性、过期清理）、`services/emailAuth.ts`；新增指标 `shuttermap_mail_sent_total{type,result}`（sent/failed/not_configured）
  - 强制邮箱验证（不可关闭）：`POST /api/auth/register` 201 但不建立会话，签发 24h 验证令牌并同步发信（发信失败回滚刚创建用户并 503）；`POST /api/auth/login` 密码正确但未验证 → 403 `code: EMAIL_NOT_VERIFIED`；未验证存量会话仅可访问 `GET /api/auth/me` 与 `POST /api/auth/logout`
  - 自助找回密码：`POST /api/auth/forgot-password`（始终 204 防枚举，30min 一次性令牌）与 `POST /api/auth/reset-password`（改密、若未验证同时标记已验证、清空该用户全部邮件令牌、吊销全部会话）
  - 修改邮箱：`POST /api/auth/email-change`（需登录 + 当前密码校验，向新邮箱发送 24h 确认链接）与 `POST /api/auth/email-change/confirm`（更新邮箱并标记已验证、吊销全部会话）
  - `POST /api/auth/verify-email`、`POST /api/auth/verify-email/resend`、`POST /api/auth/email-change/confirm` 等公开端点；`POST /api/auth/logout` 改为公开；`UserDTO` 新增 `emailVerified`；新增 `EmailOnlyInput` / `EmailTokenInput` / `ResetPasswordInput` / `EmailChangeInput` / `EMAIL_NOT_VERIFIED_CODE` 契约
  - 前端：`/verify-email`、`/reset-password`、`/confirm-email` 邮件深链页面（`EmailActionScreens.tsx`，GET 链接不消费令牌、页面 POST 确认、清理 URL token）、`AuthGate` 深链优先与未验证存量会话待验证页、`AuthScreen` 注册待验证提示/未验证登录重发入口/忘记密码模式、`AccountModal` 邮箱已验证徽标与修改邮箱区、`lib/api.ts` 错误 `code` 解析与 6 个新方法
  - DB 迁移 version 4 `email_tokens`（`token_hash PK`、`user_id`、`purpose`、`payload`、`expires_at`、`used_at`、`created_at` + 索引；`CURRENT_SCHEMA_VERSION = 4`）
  - 新增 CLI `pnpm user:verify-email <email>`（标记已验证并清理待用验证令牌）；`.env.example` 与两份 compose 透传 `SHUTTERMAP_PUBLIC_URL`、`SHUTTERMAP_SMTP_HOST/PORT/SECURE/USER/PASS`、`SHUTTERMAP_MAIL_FROM`、`SHUTTERMAP_MAIL_TRANSPORT`
  - 测试：新增 `emailAuth.test.ts`（15 条）与 `services/mailer.test.ts`（6 条），全量 **242/242**；`testHelpers.registerUser` 改为创建已验证用户 + API 登录，既有 11 个测试文件调用跟随

### Changed

- `POST /api/auth/register` 不再下发会话 cookie（强制邮箱验证）；`UserDTO` 新增 `emailVerified`；认证公开路由白名单扩展（ADR 0006）
- 依赖新增 `nodemailer`（dependencies）与 `@types/nodemailer`（devDependencies）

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
