# ADR 0005：组、机位共享与每人独立拍摄状态（Phase 2）

- 状态：已实施完成（Phase 2，2026-12-27，分支 `feat/phase2-backup-import` + `feat/phase2-groups-sharing`；本地闸门 220/220 + 隔离走查通过；待用户审核与上线切换）
- 关联：ADR 0001（账号隔离）、ADR 0002（本地备份/回收站/图片）、ADR 0004（Phase 1 契约）

## 1. 背景与拍板

Phase 2 用户拍板：

- 每个注册用户都能创建并管理自己的机位；**每个组成员都能把自己名下的机位分享到组**（不是只有建组者能发布/共享机位，也不存在「组拥有机位」——机位始终归发布者自己管理）。
- 组角色三级：`owner`（群主）/ `admin`（管理员）/ `member`（成员）。
- 组共享权限 v1：组员**只读查看**机位与图片、只能修改**自己的拍摄状态**；不能修改位置/参数/照片、不能删除/恢复/彻底删除、不能分享/改分享设置。
- 成员补备注、成员上传图片**先不做**（留待后续阶段）。
- 邀请方式：随机邀请码（支持过期时间与使用次数）。
- 组内共享图片不提供原图（防原图盗用），只提供压缩图（web/thumb），但压缩图保留原图的 EXIF/GPS 信息（sharp `.withMetadata()`，已验证 WebP 保留 EXIF；若不满足则回退 JPEG）。
- 地图上共享机位暂不加区分（同色同形）；列表卡片/详情显示「共享」徽标、所有者用户名与来源组。
- 备份导入恢复在 Phase 2 前先补齐。

## 2. 数据库（迁移 version 3 `groups_and_sharing`）

新增表（表名用 `spot_groups` 避开 SQL 关键字）：

```sql
spot_groups (id PK, name, description, owner_id -> users, created_at, updated_at)
group_members (group_id -> spot_groups, user_id -> users, role 'owner'|'admin'|'member', joined_at, PK(group_id,user_id))
group_invites (code PK, group_id, created_by, expires_at, max_uses, used_count, created_at)
spot_shares (spot_id -> spots, group_id -> spot_groups, shared_by, created_at, PK(spot_id,group_id))
spot_user_status (spot_id -> spots, user_id -> users, visit_status, updated_at, PK(spot_id,user_id))
```

- **个人拍摄状态兼容设计**：`spots.visit_status` 仍是机位所有者自己的状态（老数据零迁移）；共享成员的状态存 `spot_user_status`（默认 `unvisited`），互不影响。`SpotDTO.visitStatus` 返回**当前登录用户视角**的状态；`PATCH /api/spots/:id/status` 统一处理（所有者写 `spots`，共享成员写 `spot_user_status`；探索机位仍强制未访问）。
- 级联：用户/组/机位删除由 FK 级联清理；成员被移除/退组时，同时清理该成员在本组的 `spot_shares`（其自己分享到本组的机位）。

## 3. 权限矩阵

| 操作 | 机位所有者 | 同组共享成员 | 组 owner/admin |
| --- | --- | --- | --- |
| 查看机位字段/照片/共享元数据 | ✅ | ✅（只读，`access='shared'`） | 按成员身份 |
| 查看图片 | original/web/thumb | 仅 web/thumb（original → 403） | 按成员身份 |
| 修改参数/照片管理/删除/恢复/purge | ✅ | ❌（已可见资源 403） | ❌ |
| 修改自己的拍摄状态 | ✅ | ✅（只写自己的 `spot_user_status`） | 按成员身份 |
| 分享自己的未删除机位到自己所在的组 | ✅ | — | — |
| 取消分享 / 从本组移除分享 | ✅（自己的机位） | ❌ | 组 owner/admin 可从本组移除 |
| 改群名称/简介 | — | — | owner/admin |
| 生成邀请码 | — | — | owner/admin |
| 移除成员 | — | — | owner：可移除 admin/member；admin：仅可移除 member |
| 调整成员角色（admin/member） | — | — | 仅 owner |
| 退组 | — | 可退（owner 不可退，需删组） | admin 可退 |
| 删组 | — | — | 仅 owner |

- 非成员对组相关接口统一 404（不泄露组存在）；无关用户对机位继续 404；共享成员对所有者专属操作 403。

## 4. 接口契约（Phase 2）

新增 DTO：`GroupDTO`、`GroupMemberDTO`、`GroupDetailDTO`、`GroupInviteDTO`、`SpotShareDTO`；`SpotDTO` 新增 `ownerId`、`ownerUsername`、`access: 'owner'|'shared'`、`sharedGroups: {id,name}[]`；`visitStatus` 改为当前用户视角。新增 `ImportBackupResult`。

端点：

- 组：`GET/POST /api/groups`、`GET/PATCH/DELETE /api/groups/:id`、`DELETE/PATCH /api/groups/:id/members/:userId`、`POST /api/groups/:id/leave`、`POST /api/groups/:id/invites`、`POST /api/invites/redeem`。
- 分享：`GET/POST /api/spots/:id/shares`、`DELETE /api/spots/:id/shares/:groupId`。
- 状态：`PATCH /api/spots/:id/status`。
- 备份导入：`POST /api/me/import`（请求体直接为 ZIP 二进制流；服务端流式写入临时文件后用文件版 ZIP 读取器按需逐条读取，**不设整个 ZIP 大小上限**，也不整包进内存；仅保留格式安全限制：条目数 ≤20000、单条目解压 ≤100MB、拒绝路径穿越/重复条目/加密/非法 schema；临时文件导入结束后即删除；创建新 ID，不覆盖已有，不导入回收站/组分享；原图原始字节落盘，web/thumb 重生成）。
- `GET /api/spots` active 模式返回「自己的 + 组共享给我的」并集（按 spot id 去重，附 `ownerUsername/access/sharedGroups`）；`?deleted=1` 只返回自己的回收站。
- 媒体：共享成员请求 `original` 返回 403；所有者软删除后共享成员不可见/媒体 404。

## 5. 图片元数据

`services/images.ts` 的 web/thumb 生成改为 `.withMetadata()` 保留 EXIF/GPS（原图/所有者仍原样）；`storeImportedPhoto` 导入原图原样落盘。已验证 sharp 输出 WebP 的 `metadata().exif` 非空且保留；共享成员不能取原图。

## 6. 验收

- 本地闸门：typecheck / test（**220/220**）/ build 全绿；现有 213 条测试全部保持通过（fixtures 补新 DTO 字段）。
- 新增 `backupImport.test.ts`（5 条）与 `groupsSharing.test.ts`（7 条）：导入 round-trip / 原图字节与封面恢复 / 非法 ZIP·schema·路径穿越；组 CRUD、邀请码过期/次数、三级角色、分享权限、跨用户 403/404、每人独立状态与筛选、分享撤销/成员移除/软删除即时失效、共享图保留 EXIF 且原图 403。
- 隔离走查（临时数据目录 + PORT 3111）：API 端到端（两账号建组/邀请码加入/分享/独立状态/共享图 EXIF 保留/原图 403/群组详情）；IAB 浏览器走查：账号面板「我的组」、群组详情（成员/角色/邀请/删除）、共享成员列表卡片徽标/来自 PhaseA/个人状态已出片、只读详情（无编辑/上传入口、可改状态、来源组显示）。
- 线上 v0.2.0 未触碰；Phase 2 待用户审核后再决定合入/推送/发布 `v0.3.0`。
