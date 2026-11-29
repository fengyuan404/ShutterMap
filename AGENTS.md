# AGENTS.md — ShutterMap 开发交接文档

> **本文件是 AI 助手接手本项目的唯一入口。** 新会话上下文为空时，按此顺序工作：
> ① 通读本文件 → ② 通读 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)（设计唯一依据）→ ③ 从「§4 下一阶段开发内容」继续开发。
> 本文件每次代码改动后必须同步更新（见 §2 铁律 2），保证它永远描述仓库的最新真实状态。

---

## 1. 项目是什么

**ShutterMap（摄影机位工作台）**：自部署的单人摄影机位管理系统。以地图为核心沉淀机位（位置、朝向、焦段、样张、标签、备注），支持按朝向/焦段/标签/关键词检索；桌面与手机浏览器（PWA）均可访问。

- 核心场景：电脑端整理机位、手机端出门前筛选机位、野外一键标记当前位置、地名搜索快速定位建点。
- 全栈 TypeScript 单仓单进程：React 18 + Vite + Tailwind / Hono + better-sqlite3 / sharp + exifr。
- 部署目标：Windows 任务计划或 NAS Docker，外网走 Tailscale。

---

## 2. 协作铁律（每次会话必须遵守）

1. **所有 git 提交描述必须用中文**（第一行简洁祈使句，如 `feat: 实现机位列表接口`，必要时正文补充说明）。
2. **每完成一个改动并提交时，必须同步更新本文件**（§3 开发进度、§4 下一阶段开发内容，以及有变化的 §5–§7），AGENTS.md 的更新与对应代码改动放在**同一个提交**里。
3. **接口契约先行**：任何接口变更必须先改 `src/shared/api.ts`（zod schema + 类型），server 与 client 都从它 import；改完跑 `pnpm typecheck`，两端不跟随的改动必须当场编译报错解决。
4. **不擅改技术栈、不新增 DESIGN/DEVELOPMENT.md 之外的重量级依赖**；坐标全链路 WGS-84；绝不读取/存储照片 GPS。
5. **提交前验证**：`pnpm typecheck && pnpm test` 全绿才允许提交；涉及接口的改动必须同步更新契约冒烟测试（DEVELOPMENT.md §6.4）。
6. 提交粒度：一个功能里程碑内的一个完整可验证改动 = 一个提交，不把半成品混进主分支。

---

## 3. 开发进度

> 最后更新：2026-11-29（里程碑状态：MVP ✅；V2-1 网页备份 ✅；V2-2 回收站 ✅；天地图底图 ✅；搜索接入天地图视野内搜索 ✅；地图缩放聚合 ✅；搜索结果行政区 + 落点高亮 ✅；太阳方位/黄金时刻 ✅；FOV 锥形可视化 ✅；罗盘西半圈负角修复 ✅；机位多方位 ✅（四项队列①）；FOV 锥长自定义 ✅（四项队列②）；机位拍摄状态三态 ✅（四项队列③）；地图参考线工具 ✅ v3（四项队列④）；**多方位标点图标优化 ✅ v2**（优化队列⑤，反馈迭代）；FOV 锥长滑块 ✅（优化队列⑥）；参考线延伸线 ✅（优化队列⑦）；**多方位标点图标 v3 · 方案 A「表盘刻度」✅**（优化队列⑧）；**参考线中点徽标 ✅（2026-10-25 恢复并四轮迭代）**；**机位导出·高德「地图标记」✅（2026-10-25，导出队列①a+②a）**；**卫星档影像源切换器 ✅（2026-10-25，Esri 现行/天地图影像双源，UI 两轮反馈定稿内联源条；s2 无云源因分辨率不足同日移除；V2 候选「天地图影像档」并入交付；顺带修复手机视口工具栏溢出）**；**区域标记 ✅（2026-11-04，复用 spots 实体的第二类标记 `kind`，全链路交付）**；**探索机位 ✅（2026-11-08，独立布尔 `isExplore` + 紫色标记 + 强制未去 + 转正自动标签，全链路交付）**；**筛选工作区总开关 ✅（2026-11-08 方案 B，桌面/手机面板与结果联动收起，条件保留）**；**焦段范围筛选 ✅（2026-11-08，最广–最长双输入 + 仅最长端自定义百分比 + 定焦目标模式，交集匹配）**；**UI 文案精简与导出说明折叠 ✅（2026-11-29，工具栏悬停提示只留开关态/删整句解释、筛选面板区块标题去括号说明、导出面板模板与使用说明收纳为点击展开折叠区，下载按钮全宽）**。测试 168/168 ✅）

| 里程碑 | 内容（详见 DEVELOPMENT.md §9） | 状态 |
| --- | --- | --- |
| M0 脚手架 | Vite + Hono + SQLite 跑通、契约文件、typecheck/test 闸门、dev 代理、data/ 初始化 | ✅ 已完成 |
| M1 地图核心 | 双底图、地点搜索、三步建点、朝向箭头 marker、拖拽调整、CRUD 表单 | ✅ 已完成 |
| M2 样张与 EXIF | 多图上传、EXIF 参数读取、sharp 三档压缩、封面管理 | ✅ 已完成 |
| M3 检索筛选 | 朝向扇区/焦段容差/标签/关键词筛选，地图-列表联动 | ✅ 已完成 |
| M4 移动端与交付 | 响应式、底部抽屉、PWA、Geolocation、部署 | ✅ 已完成 |
| V2-1 网页备份 | 立即备份/无变化提示/备份列表，SQLite 在线备份 + 硬链接，保留 20 份 | ✅ 已完成 |
| V2-2 回收站 | 机位软删除/红色标记/批量恢复与彻底删除 | ✅ 已完成 |
| 天地图底图 | 第三底图：矢量+中文注记（可选档），Key 服务端持有、瓦片模板经 /api/config 下发 | ✅ 已完成 |
| 天地图搜索 | 搜索改两级：天地图视野内搜索（浏览器直连，0.2°→1.0° 两级外扩）+ 服务端代理视野偏置回退 | ✅ 已完成 |
| 地图缩放聚合 | 低缩放级别邻近机位合并为金色数字圆盘（自研网格聚合，零新依赖），点击飞近散开，工具栏开关 | ✅ 已完成 |
| 搜索体验打磨 | 候选行带行政区（region 字段，天地图 show:2）辅助分辨同名；选中后飞行落点加 10 秒脉冲图钉 | ✅ 已完成 |
| 太阳方位/黄金时刻 | 详情「光线」面板（日期选择 + 日出日落方位 + 黄金/蓝调 + 最佳光线）、地图日出日落方位虚线、列表按最佳光线排序（suncalc v2，零接口变更） | ✅ 已完成 |
| FOV 锥形可视化 | 选中机位沿朝向画全画幅水平视场扇形；焦段区间两端在详情内可勾选（默认最长焦端，双选嵌套叠加：广角虚线浅/长焦实线深），与太阳线同显，零接口变更 | ✅ 已完成 |
| 机位多方位（队列①） | 朝向单值→数组（上限 8）：契约 `directionsDeg` + DB JSON 列迁移 + 筛选任一方位命中 + 最佳光线任一朝向对准 + marker 扇形箭头 + FOV 每向一锥 + 表单多方位 chips | ✅ 已完成 |
| FOV 锥长自定义（队列②） | 锥长改机位属性 `fovLengthM`（默认 500m、契约 10m–10km、null=默认）：固定不随地图缩放（砍掉视野自适应），详情数值输入 + 快捷档直改即时 PATCH | ✅ 已完成 |
| 机位拍摄状态三态（队列③） | `visitStatus` 三态手动标记（绝不从样张推导）：DB 列默认 unvisited 零迁移；筛选面板「统计+多选」chips（拍板：仅筛选模式显示；2026-10-21 由单选改多选，选中状态 OR）+ 详情一键切换 + 卡片徽标；marker 不动 | ✅ 已完成 |
| 地图参考线工具（队列④） | v2（用户反馈迭代）：**多条线连续绘制** + 红色实线（醒目优先）+ 端点自由拖动（非受控架构）；会话级不落库零契约；顺带修复 react-leaflet MapContainer className 不可变导致的光标类失效。v3：端点脱离 React 改纯 Leaflet 命令式。**2026-10-25 中点「方位角 · 线长」徽标恢复 + 四轮迭代（屏长自适应 → 删箭头 → pill 与线平行贴线旁，见已完成明细）** | ✅ 已完成 |
| 多方位标点图标优化（优化队列⑤） | marker 主箭头（录入顺序第一个，全尺寸实心）+ **其余朝向为外圈方位刻度**（同色细短线、不降透明度，v2 反馈迭代）；8 方位呈罗盘星芒、一眼可数且互不叠压；仅改 `spotIcon`，零契约零 DB | ✅ 已完成 |
| FOV 锥长滑块（优化队列⑥） | 详情 FOV 区块新增拖动滑块：**线性刻度** 10m–10km（拍板：线性而非对数），与数值输入/快捷档三向联动、~150ms 节流即时 PATCH + 松手/change 兜底；换算纯函数 `sliderToFovLength`/`fovLengthToSlider` 进 shared；零契约零 DB | ✅ 已完成 |
| 参考线延伸线（优化队列⑦） | 双击端点沿「背离另一端」射线延伸（两端各至多一条可并存；默认长度=主线长、双击/拖回端点收回）+ 尾点拖动被约束在射线上（投影 clamp，只能改长度）；红色虚线不降透明度（拍板）；主线端点拖动时保持长度实时重投影；`shared/geo.ts` 纯函数；零契约零 DB | ✅ 已完成 |
| 多方位标点图标 v3（优化队列⑧） | 方案 A「表盘刻度」：方向层由 15px/24 viewBox 改为整盘 30px/30 viewBox，主箭头保持 8.1px 原尺寸（同日反馈取消放大）、次朝向刻度移到盘沿（r 8.8–12.4px、2.6px 圆头、墨黑）；`iconSize/anchor`、选中环、恢复徽标、聚合盘、回收站 X、无朝向圆点零改动；仅改 `spotIcon` + 1 条 CSS，零契约零 DB | ✅ 已完成 |
| 机位导出·高德「地图标记」（导出队列①a+②a） | `GET /api/export?format=amap` + 工具栏「导出」→ ExportPanel（范围二选一/文件夹默认 ShutterMap/上传查看说明，fetch+blob 下载）：机位导出为高德批量导入模板 xlsx——GCJ-02 输出端转换（存储仍 WGS-84）、拍摄状态映射颜色（1蓝/3青/5金）、朝向/焦段/标签/备注入描述列；官方模板原件入库 + 自研 zip 读写零新依赖（CSV 实测被拒故走模板填数）。真机闭环已验证（位置零目视偏差 + 手机导航动线） | ✅ 已完成 |
| 卫星档影像源切换器（2026-10-25） | 卫星底图档内单选影像源：**Esri 现行（默认）/ 天地图影像 img_w+cia_w**，解决 Esri 卫星图部分区域云层遮挡；UI 为底图控件正下方内联源条（**用户两次反馈定稿**：三档底图不动、不要独立按钮；未配置 Key 时源条不渲染）；s2cloudless 无云源曾接入、因 10m 分辨率不满足需求同日移除（可行性数据留档 §7.15）；Esri Wayback 国内不可达实测记录在案（走代理可复活）；顺带修复手机视口工具栏 `shrink-0` 溢出（见明细）；零 DB 零新依赖，契约仅 AppConfigDTO 加 img/cia 两字段 | ✅ 已完成 |
| 区域标记（2026-11-04） | 第二类标记「区域」（`kind: 'spot'\|'area'`，复用 spots 实体）：自然风光大范围目的地（景区/徒步路线），双职责（收藏想去的地方 + 看点位分布排旅行动线）；类型筛选进 FilterBar（多选 OR）、区域复用三态状态、区域 marker 青绿圆盘+双峰剪影 + 可开关的名称 pill、表单隐藏朝向/焦段、不参与聚合（独立通路留后路）、高德导出含【区域】前缀；见 DEVELOPMENT.md §7.16 | ✅ 已完成 |
| 探索机位（2026-11-08） | 地图探索时的「待确认点位」：独立布尔 `isExplore`（正交于 `kind`，仅机位可勾），DB `is_explore` 默认 0 零回填；建点/编辑表单复选框，marker 紫罗兰圆盘（`--color-explore: #a78bfa`，仅改颜色不加虚线）；状态强制未去（服务端兜底 + 详情只读）；转正（1→0）服务端自动补标签「探索转入」（去重、满 20 跳过）；FilterBar 把「探索 · N」作为与机位/区域同层多选（OR，机位=正式机位不含探索）；高德导出描述加【探索】前缀；见 DEVELOPMENT.md §7.17 | ✅ 已完成 |
| M5+ 迭代 | 分享链接、结构化最佳时机等（DEVELOPMENT.md §2.2；太阳方位/黄金时刻、FOV 锥、多方位已交付） | ⬜ 按需 |

### 已完成明细

- 仓库初始化：`.gitignore`（排除 `node_modules/`、`dist/`、`data/`）、设计文档移入 `docs/DEVELOPMENT.md`（提交 7330b6a）。
- 本文件（AGENTS.md）建立，固化协作铁律。
- **M0 脚手架**（typecheck ✅ · 测试 23/23 ✅ · 生产托管冒烟 ✅）：
  - 配置：`package.json`（type: module，pnpm 11 + `pnpm-workspace.yaml` 放行原生模块构建脚本）、`tsconfig.json`（严格模式，client/server/shared 一并检查）、`vite.config.ts`（react + tailwindcss v4 插件；`/api`、`/media` 代理到 `127.0.0.1:3001`）。
  - 契约层 `src/shared/`：`api.ts`（zod schema + 全部 DTO 与查询参数编解码）、`types.ts`、`filter.ts`（朝向环形判断/焦段区间交集/八方位/快捷档）+ 单测。
  - 服务端 `src/server/`：`db.ts`（better-sqlite3 建表 + media 三档目录自建）、`app.ts`（装配 + JSON 404）、`index.ts`（3001 端口、`/media/` 手写静态服务带穿越防护与长缓存、`dist/` 托管 + SPA fallback）、spots CRUD 路由（含服务端筛选参数支持）、health。
  - 客户端 `src/client/`：React + TanStack Query 最小 SPA，健康自检页验证代理链路。
  - 测试：`filter.test.ts` + `spots.test.ts`（契约冒烟：正例 + 400/404 反例，临时目录隔离）。
- **M1 地图核心**（typecheck ✅ · 测试 29/29 ✅ · 浏览器实测：建点/表单/marker/详情/搜索/双底图 ✅）：
  - 服务端：`services/geocoder.ts`（Photon 为主、Nominatim 备；LRU 500 条 TTL 24h；统一 UA + 1.1s 限速；fetch 可注入）+ `/api/geocode`、`/api/geocode/reverse` 路由 + 6 条单测（映射/缓存/回退/失败文案/限速）。
  - 客户端：`MapView`（OSM 标准——瓦片 CSS 压暗 / Esri 卫星切换，attribution 保留；放置模式 crosshair；选中飞行 FlyTo；首数据 FitBounds）、地图 marker（金色圆盘 divIcon + 朝向箭头 rotate + 选中取景环；渲染内联于 MapView 非独立组件，拖拽语义后由「标记防误拖」改造接管，见下文明细）、`PlaceSearch`（400ms 防抖、候选下拉、Enter 选首个、失败给地图点选兜底提示）、`SpotForm`（名称可空/罗盘拨盘拖拽 + 八方位快捷/焦段区间 + 定焦开关/标签 chips + datalist 建议/备注）、`CompassControl`（SVG 拨盘 atan2 取角 + pointer capture）、`SpotDetail`（字段 + 编辑/两步确认删除）、`Modal`（Esc 关闭）、`useSpots`/`useSpotMutations`（TanStack Query 失效刷新）。
  - 视觉（frontend-design skill 方向）：暗石色工作台 + 黄金时刻琥珀唯一强调色；签名元素"取景器 L 形角线"（面板/主按钮/选中环）；仪器数字等宽字体；`prefers-reduced-motion` 降级。
- **M2 样张与 EXIF**（typecheck ✅ · 测试 39/39 ✅ · 浏览器实测：上传→网格→大图浮层 ✅）：
  - 服务端：`services/images.ts`（sharp 三档：originals 原样（`SHUTTERMAP_KEEP_ORIGINALS=false` 可关）/ web ≤2048 q80 / thumbs ≤480 q75，`.rotate()` 吃 EXIF 方向，`{yyyyMM}/{id}` 落盘，解码失败抛 `UnsupportedImageError`→400）；`services/exif.ts`（exifr 只取拍摄参数，**不读 GPS**，失败优雅降级为空）；`routes/photos.ts`（上传 multipart `files[]` 类型白名单 + ≤50MB→413 + 单批 ≤30 张 + 失败回滚已落盘文件；首张自动成封面；PATCH caption/isCover 同步 `spots.cover_photo_id`；DELETE 连带清三档文件）。
  - **契约补充**：`GET /api/spots/:id/photos → PhotoDTO[]`（DEVELOPMENT.md §6.1 只列了上传端点；无列表端点刷新后无法展示样张，已登记进 shared/api.ts 注释）。
  - 客户端：详情面板样张网格（封面徽标）+ 上传按钮（进度态）、`PhotoViewer` 大图浮层（web 档 + 说明编辑 + 设为封面/删除两步确认 + EXIF 数据窗）、`usePhotos` hooks、编辑表单"用样张焦段填入 Xmm"预填按钮。
- **M3 检索筛选**（typecheck ✅ · 测试 39/39 ✅ · 浏览器实测：筛选面板/徽标/命中列表/地图联动 ✅）：
  - `FilterBar`（关键词、朝向八方位多选、焦段目标 ±10/20/30%、快捷档、标签 AND 多选，激活态金色高亮）+ `SpotCard`（封面缩略/朝向箭头/焦段数据窗/标签/图片数）。
  - App 持有 `FilterQuery`，前端用 `shared/filter.ts` 的 `spotMatchesQuery` 过滤（§4 个人量级）；地图只渲染命中机位；筛选按钮带条件数徽标；命中 N/共 M 计数与"清除筛选"。
  - 桌面布局：左列（搜索→筛选面板→结果列表，`max-md:hidden`）；移动端暂藏，M4 用底部抽屉承接。
- **M4 移动端与交付**（typecheck ✅ · 测试 39/39 ✅ · build 含 PWA ✅ · 手机视口实测 ✅）：
  - 响应式：手机端筛选/列表收进底部抽屉（常显全部机位 + 筛选链接），详情面板变底部底板（`max-h-[inherit]` 高度约束），地图全屏布局不动（§10）；详情展开时隐藏添加/列表按钮避免重叠。
  - Geolocation 一键建点：地图左下控件栈（定位/放大/缩小），定位成功 → flyTo + 直接进表单预填坐标；拒绝/失败给兜底文案。
  - PWA：vite-plugin-pwa 1.3（app shell precache 13 项；瓦片 CacheFirst 300 条/14 天；`/media/` CacheFirst 300 条/30 天 + 超配额清理；GET /api StaleWhileRevalidate）；manifest + `scripts/gen-icons.mjs`（sharp 生成 192/512/maskable 图标）。
  - 交付物：`README.md`、`docs/DEPLOYMENT.md`（Windows 任务计划/nssm、Tailscale 含 `tailscale serve` HTTPS、Docker 多阶段构建含 ARM 编译说明、备份与安全清单）、`Dockerfile`、`docker-compose.yml`。
- **V2-1 网页备份**（typecheck ✅ · 测试 45/45 ✅ · CLI 实测 ✅）：
  - `services/backup.ts`：`runBackup`（SQLite `db.backup()` 在线备份 + media 硬链接镜像 `mirrorHardlink`，跨卷/失败回退 `copyFile`）+ `meta.json` 数据指纹（spots MAX(updated_at) + photos MAX(created_at)）+ 滚动清理默认 20 份（`BACKUP_KEEP`）；备份根目录 `resolveBackupRoot`（默认 `<data>/../backups`，`SHUTTERMAP_BACKUP_DIR` 可覆盖）。
  - 路由：`GET /api/backups`（列表，新→旧）、`POST /api/backups`（指纹无变化 → `{changed:false}`）；CLI：`pnpm backup`。
  - 前端：工具栏备份图标 → `BackupManager` Modal（立即备份/无变化提示/成功摘要/历史列表）。
  - `backups/` 已加入 .gitignore；`docs/DEPLOYMENT.md` §5 与 `docs/DEVELOPMENT.md` §6.1/§7.6 已同步。
- **V2-2 回收站（软删除）**（typecheck ✅ · 测试 49/49 ✅ · 实机走查 ✅）：
  - 契约先行：`SpotDTO.deletedAt`、`SpotListParams.deleted`、`POST /api/spots/:id/restore` 与 `/purge`；`DELETE /api/spots/:id` 语义改为软删除（DEVELOPMENT.md §6.1 已改写）。
  - 服务端：spots 加 `deleted_at` 列（PRAGMA 检查 + ALTER 老库升级）；列表按 `deleted` 参数切换（回收站按删除时间倒序）；PATCH/上传仅对未删除机位开放；health 计数只算未删除；purge 沿用原物理删除（清三档文件+级联）。
  - 前端：工具栏「回收站」开关（激活态红色）→ 数据源切换为回收站集合；已删除机位渲染暗红圆盘 + 叉线 marker（`.spot-marker.is-deleted`）；列表卡片带勾选框，支持全选/批量恢复/批量彻底删除（两步确认）；SpotDetail 回收站模式显示恢复/彻底删除、隐藏编辑与上传；软删除 toast 提示可从回收站找回；详情展开或回收站模式时隐藏主行动按钮。
  - **样式修正**（用户反馈）：SpotCard 悬停态原 `hover:bg-white/[0.04]` 会整个替换背景导致卡片在地图上透明——改为 `hover:bg-panel` 实色 + `backdrop-blur-sm`；选中态改 `bg-panel ring-1 ring-gold/30`；回收站操作条 `bg-red-400/5` → `bg-panel/90` + blur。教训：**悬浮在地图上的元素不要用低透明度背景，hover 态也不得低于默认态的可读性**。
  - 注意：生产模式下 PWA Service Worker 会供旧版本，改完前端需连续刷新两次（或注销 SW）才能看到最新产物；`registerType: 'prompt'` 后新版本会弹提示条等用户确认，不再强制重载（见下方"接口缓存策略修复"）。
- **标记防误拖（用户反馈修复）**（typecheck ✅ · 测试 49/49 ✅ · 实机走查：默认不可拖/确定落库/取消还原/草稿保留/点选取点/移动端横幅 ✅）：
  - 问题：marker 任何时刻都可拖动且 dragend 直接 PATCH 落库，一次手误即让机位坐标永久偏移（大比例尺下可偏到别处）。
  - 改法：marker 默认一律不可拖（`draggable={s.id === movingId}`）；位置调整收敛进编辑表单——坐标行新增「更改位置」→ 关闭表单（`SpotFormDraft` 暂存未保存字段，返回时经 `draft` prop 恢复）进入移动模式：仅该机位可拖 + 点地图取点 + crosshair 光标（`.moving`）+ 底部横幅（机位名/实时草稿坐标/确定/取消）；「确定」才 PATCH 坐标并重开表单（草稿恢复、flash 提示），「取消」丢弃草稿坐标、marker 回弹原位；移动模式下点定位按钮 = 把草稿坐标移到当前定位点。MapView 增 `movingId/movingPos` props；App `onMove` 不再直接 mutate。
  - 无契约/服务端改动（PATCH 坐标本就可选）；移动期间隐藏详情面板与主行动按钮，回收站/编辑互斥入口已守住（回收站模式无编辑按钮）。
- **接口缓存策略修复（用户反馈）**（typecheck ✅ · 测试 49/49 ✅ · 实机走查：增/删/恢复全程不刷新即时生效 ✅）：
  - 问题：生产模式下几乎每个操作都要手动刷新才生效。根因是 PWA SW 对 `/api/*` 用了 `StaleWhileRevalidate`——旧缓存先返回给页面的 refetch，吞掉了变更结果；F5"生效"其实是展示 SW 后台已更新的缓存。开发模式无 SW 故此前未暴露。
  - 改法：`/api/*` 改为 `NetworkFirst`（网络优先，超时 3s 回退缓存，离线可看旧数据）；`registerType` 改 `'prompt'` + `UpdatePrompt` 组件——新版本由用户点「立即刷新」确认，不再强制重载页面（顺带解决"SW 自动刷新致状态归零"）；为此显式声明依赖 `workbox-window`（virtual:pwa-register/react 的运行时要求）。
  - **教训：给接口加 SW 缓存必须用网络优先类策略，禁止 StaleWhileRevalidate**（§7.5 已写入踩坑记录）。注意：本次构建部署后，用户首次访问会看到"有新版本可用"提示条，点一次「立即刷新」后进入新策略。
  - **SW 按"源"隔离的坑**：`127.0.0.1:3001` 与 `:3002`、`localhost` 与 `127.0.0.1` 都是不同源，各自持有独立 SW 与缓存——换端口/域名部署后，每个源都需要一次迁移（服务在线时打开页面，点提示条或自动换新）；修"缓存旧行为"问题时要确认用户实际访问的是哪个源、该源 SW 处于什么版本。另：给用户停掉测试服务器会导致其标签页退化为纯离线缓存状态（操作必然无效），收尾时要么留着并明确告知，要么提示用户自行起服务。
- **回收站双显与恢复体验（用户反馈）**（typecheck ✅ · 测试 49/49 ✅ · 实机走查：双显/开关/恢复当场变金/高亮/撤销 ✅）：
  - 双显：回收站模式地图数据源改为"正常+已删除"两组合并（`mapSpots`/`filteredMap` 与列表数据源 `filtered` 拆分），金色/红色 marker 本就按 `deletedAt` 区分，零新增标记逻辑；列表仍只显示回收站条目（勾选/批量操作语义不变）。
  - 开关：列表头新增「仅显示已删除」（`trashOnly` 状态），满足想只看红点的场景。
  - 恢复当场变金：双显后恢复的机位从红色集合"搬家"到金色集合，marker 自动换色，无需退出回收站模式；SpotDetail 底部按钮从按"回收站模式"分派改为按**机位自身 `deletedAt`** 分派（双显下会点到未删除机位，其详情应为编辑/删除）。
  - 防误恢复：恢复后出现「已恢复 N 个机位 · 撤销 · 关闭」toast（10 秒），撤销 = 再次软删除原路回回收站（零风险）；刚恢复的 marker 三重强调——**绿色辉光圆盘放大 + 上方「已恢复」文字徽标 + zIndexOffset 置顶**，光环脉冲 30 秒，密集地图上也一眼可见，方便定位刚动了哪些。选中详情在仅显模式下恢复后收起、双显下保留。
  - **开关位置教训**：窄窗口（<768px）走手机布局时左列整个隐藏，藏在列表头里的控件用户根本看不到——回收站这类全局开关要放**顶部工具栏**（双端可见），不要放进抽屉内的列表头。
- **天地图底图接入（用户需求：标准图层小区名等中文注记不全）**（typecheck ✅ · 测试 51/51 ✅ · build ✅ · 真实 Key 实机走查 ✅）：
  - 坐标可行性结论：天地图 CGCS2000 与 WGS-84 同为地心坐标系、厘米级差异，机位场景零纠偏；选 `_w` 系列（EPSG:3857 球面墨卡托切片）与 Leaflet 默认 CRS 一致，零投影改造。实测：同一视野下六个 marker 在 OSM 与天地图两层**像素位置完全一致**。
  - 契约先行：`AppConfigDTO { tiandituVecUrl, tiandituCvaUrl }` + `GET /api/config`（`routes/config.ts`）——瓦片 URL 模板（含 tk）由服务端拼好下发；Key 只存服务端 `SHUTTERMAP_TIANDITU_KEY`（trim，空串视为未配置，`AppDeps.tiandituKey` 注入）；`config.test.ts` 冒烟（null 态 + 模板态），三个既有测试构造处补 `tiandituKey: null`。
  - 前端：`BaseLayer` 扩展 `'tianditu'`，vec_w 底图 + cva_w 中文注记双层 TileLayer 叠加（DOM 顺序保证注记在上；subdomains t0–t7、maxNativeZoom 18、沿用 `.tile-dim` 压暗、attribution 加天地图）；`hooks/useConfig.ts`（staleTime Infinity）+ 配置消失时 clamp 回标准图层；切换 UI **桌面三档 segmented（`md:flex`）/ 手机单按钮循环切换（`md:hidden`）**——手机 header 右簇放不下三档 segmented，会挤爆搜索框，循环按钮反而比原双档 segmented 更窄；未配置 Key 时桌面隐藏该档、手机循环跳过。
  - PWA：SW runtimeCaching **刻意不加 tianditu 域名**（其瓦片条款禁止持久缓存/批量下载），vite.config.ts 留注释防误加；离线弱网由 OSM/Esri 缓存承担。
  - 走查记录：假 Key 下请求正确打到 t0–t7（vec+cva 双层都在发），瓦片 403 不渲染但 UI 稳定不崩；真实 Key（用户提供）下出图成功，村庄/大厦/公园/道路编号等注记明显比 OSM 全，压暗与 attribution 正常，切回 OSM/卫星无回归。
  - 文档：DEVELOPMENT.md（§2.1/§2.3/§4/§6.1/§7.1/§7.5/§8/§10）与 DEPLOYMENT.md §1（`SHUTTERMAP_TIANDITU_KEY`、白名单须含实际访问源否则 403）已同步。
- **天地图路网定向压紫 + TileLayer key 修复（用户反馈）**（typecheck ✅ · 测试 51/51 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 需求：天地图高速紫太抢眼、路网显宽。可行性实测：宽度是栅格像素不可改；全局 CSS 降饱和被用户否决（整体变灰不好看）；canvas 逐像素不可行（DataServer 无 CORS 头，ACAO=null 实测，真实浏览器跨域画布污染）。
  - 落地方案：**SVG 色相带定向滤镜**——`SvgFilters.tsx` 定义 `<filter id="tdt-calm">`（hueRotate -270° 把紫带转到红轴 → 红优势度软遮罩 → 带内 saturate 0.25 → 与原图合成），`.tile-tdt { filter: brightness(.82) contrast(1.05) saturate(.85) url(#tdt-calm) }`。实测橙路/绿地/水系/红界/棕标全部原样，只压紫；旧 Safari 降级=恢复原紫不损坏。微调：带内力度=saturate 值，带宽=遮罩系数行，带中心=hueRotate 角度。
  - **TileLayer key 修复**：四层加显式 key（osm/esri/tdt-vec/tdt-cva）。同位置复用 + setUrl 补丁更新会导致 ①attribution 残留（"©天地图 + Tiles © Esri" 并存，用户截图复现）②快速切换瓦片淡入竞态（opacity 卡 0 整图黑屏，IAB 复现）。修复后七连切换 attribution 逐步干净、稳定后 0 张 opacity=0。**教训：同位置 TileLayer 必须加 key 强制重挂，禁止依赖 setUrl 属性更新。**
  - 文档：DEVELOPMENT.md §2.1 已同步。
- **搜索改造：天地图视野内搜索为主 + 服务端偏置回退（用户反馈：搜不到/搜到外地同名）**（typecheck ✅ · 测试 58/58 ✅ · build ✅ · 真实 Key IAB 走查 ✅）：
  - 根因实测：旧链路 Photon/Nominatim **零地域偏置**（「人民公园」第一条是广州）+ OSM 中国 POI 稀疏（「万科城」郑州 0 条、结果全在外省）。
  - **Key 类型限制（重要实测）**：天地图搜索接口强制浏览器端访问——浏览器端 Key 从服务端（Node）调用一律 403「权限类型错误」（伪造 Referer 无效）。故架构为：`AppConfigDTO.tiandituSearchUrl`（服务端拼好含 tk 的 base URL，https）经 /api/config 下发，前端 `lib/search.ts` 浏览器直连。DEVELOPMENT.md §7.1 旧记载「一个 Key 通用不分端」已按实测改写。
  - 编排链：天地图视野内搜索（queryType=2，mapBound=当前视野）**两级外扩 0.2°→1.0°**——实测经开区默认视野搜「万科城」视野级 0 条、城市级命中高新区 163 条（小区名/楼栋/门岗级 POI，正是底图上看不到的那批数据）；再零结果或请求失败才静默回退 `/api/geocode`。queryType=1 全国搜索实测恒返回 0 条，不可用。
  - 服务端偏置：`/api/geocode` 新增可选 `bbox`（shared 的 `parseGeocodeQuery/geocodeQueryToString` 两端共用，编码同 spots bbox）；Photon 加 `lat/lon`（视野中心）、Nominatim 加 `viewbox` **软偏置不带 bounded**（保留"故意搜外地"），缓存 key 计入 bbox；新增 `geocode.test.ts` 路由冒烟 + geocoder bias 断言。
  - 接线：MapView 增 `onBoundsChange`（moveend/zoomend + 挂载上报 bbox/zoom，App 存 ref 不触发渲染）；PlaceSearch 改走 searchPlaces 编排（防抖 400ms / AbortController 丢弃迟到结果机制不变）。
  - **行为注记**：搜索跟随地图视野——同城优先；想搜外地先把地图挪过去再搜（视野内搜索直接命中）。未配 Key 部署行为与旧版一致（纯服务端代理，无偏置参数时无偏置）。
  - 文档：DEVELOPMENT.md §7.8 重写两级 provider、§7.1②/§6.1/§2.1/§8 同步；DEPLOYMENT.md §1（浏览器端 Key 为搜索前提）。
- **地图缩放聚合（用户反馈：缩小地图后机位标点拥挤，全国视角同城挤成一团）**（typecheck ✅ · 测试 65/65 ✅ · IAB 实机走查 ✅）：
  - 方案取舍：评估 supercluster（+8KB 依赖、渲染仍需自写）与 leaflet.markercluster（+2 依赖、亮绿默认样式需大改），最终**自研网格聚合零新依赖**——个人量级数据（几百点）性能无忧，图标完全复用金色圆盘设计语言。
  - 纯逻辑与渲染分层：`shared/cluster.ts` 的 `clusterSpots`（`UNCLUSTER_ZOOM=13`、cell ≈ 56.25/2^zoom 度 ≈ 40 屏幕像素随 zoom 减半、**经度按 cos(lat) 放宽修正高纬收缩**、质心取簇内平均、不处理跨 180° 经线）+ 7 条单测；渲染在 `MapView` 新增 `SpotLayer` 子组件（持 `useMap`）——`zoomend` 维护 zoom state，`useMemo` 分组，`clusterIcon` 34px 金盘等宽数字（>99 显示 99+）。
  - **缩放阈值 13 与 FitSpotsOnce maxZoom 对齐**：首屏 fitBounds 与列表点选 flyTo 15 永远落在无聚合区，选中机位不会藏进簇里。点击圆盘 → `flyToBounds(padding 60, maxZoom 18)` 飞近逐级散开。
  - 回收站双显表达：全金簇金盘 / 全红簇暗红盘（`.is-deleted`）/ 混合簇金盘 + 右上红角标（已删除数，`.is-mixed`），由 `deletedCount` 推导。**强制独立不参与聚合**：`selectedId` / `movingId`（拖拽草稿）/ `restoredIds`（恢复高亮）先抽出为独立 marker（`soloIds` 集合）。
  - 开关：顶部工具栏「聚合邻近机位」图标按钮（`clusterOn` 默认开、激活态金色，虚线圈+三点的 SVG），关闭后任何缩放级别逐点渲染。
  - 走查记录：zoom 8/5 下 6 机位聚成单个「6」数字盘（风格与 marker 统一）、zoom 12/13 全部独立、开关两态即时生效、React zoom state 与 map 同步。**环境坑（非应用缺陷）**：IAB 窗口不可见时 Chromium 冻结 `requestAnimationFrame`，Leaflet 所有动画缩放（flyTo/zoomOut 动画路径）停在起点——`setZoom(zoom, {animate:false})` 走同步 `_resetView` 可绕过；`document.hidden` + rAF 探针可实锤定位。
  - 已知取舍：同一坐标完全重叠的机位在最大缩放下仍叠置（不做 spiderfy/弹列表兜底），留待反馈。
- **聚合触发边界调参（用户反馈：还没缩太小就合并了，触发太快）**（typecheck ✅ · 测试 66/66 ✅ · IAB 实机复验 ✅）：
  - 三个参数全在 `shared/cluster.ts` 顶部，可继续手调：`UNCLUSTER_ZOOM` 13→**14**（街区级永远独立）、网格 40px→**28px**（`clusterCellSize` 系数 56.25→39.375，需要更近才合并）、新增 `MIN_CLUSTER_SIZE = **3**`（同格 ≥3 个才合并，**两两相邻永不合并**）。
  - 实测（6 机位 ~15km 分布）：zoom 10–13 全部独立（旧参数 zoom 11 已出现「2」盘、zoom 8 全并），zoom 8 才聚成两个「3」圆盘。
  - 注意：shared 模块改动 vite 会整页 reload；本轮实测时用户侧的 vite dev 进程曾自行退出（3001 tsx watch 仍在），后台 shell 用 `pnpm exec vite --port 5173 --strictPort` 单独重启即可。
- **搜索体验打磨：候选带行政区 + 落点高亮图钉（用户反馈：同名结果难分辨、跳转后难一眼定位）**（typecheck ✅ · 测试 66/66 ✅ · build ✅ · IAB 走查 ✅）：
  - 契约：`GeocodeResult` 加可选 `region`（向后兼容）。三处映射统一「name=纯名称、region=行政区」：天地图需 `show: 2` 请求详细 POI 档才有 province/city/county（**基本档实测为空**，region 取「市 · 区」）；Photon 拆 `[city??county??district, state, country]`；Nominatim 取 display_name 第 2–4 段。
  - UI：候选行第二行「坐标 · region」（region 缺失不显示）；输入框回填变成纯名称（顺带更干净）。
  - 落点图钉：App `searchPin` state（onPick 设置，10 秒定时清除，再次搜索重置）→ MapView 在 SpotLayer 之后渲染 `interactive=false` 的 divIcon Marker（`.search-pin` 金点 + 外扩脉冲环，zIndexOffset 2000 压过机位与聚合圆盘）；reduced-motion 由全局规则降级。样式刻意区别于机位圆盘避免误认。
  - 文档：DEVELOPMENT.md §6.2/§6.1/§7.8/§2.1 已同步。
- **太阳方位/黄金时刻（V2 队列首项，先做独立可行性验证再实现）**（typecheck ✅ · 测试 85/85 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 可行性实测（仓库外临时目录跑 suncalc 双版本对照，北京 2026-09-06 锚点）：**选 suncalc v2 而非经典 1.9**——v2 的方位角直接是罗盘制（0=北、顺时针、度），与朝向存储约定同制零换算（1.9 是"自南向西"弧度，经典换算坑）；极昼极夜返回 null + alwaysUp/alwaysDown 而非 Invalid Date；自带 TS 类型；Meeus 修正精度更高（0.28min）。两版本数值交叉一致（日出方位 81°/正午 180°/日落 279°）。
  - 纯逻辑 `shared/sun.ts`（+19 条单测，**UTC 时刻锚点断言，不依赖运行机器时区**）：蓝调 -4° 横穿点经 `addTime(-4,'blueHourEnd','blueHourStart')` 注册（实测重复注册幂等）；**黄金时刻口径 = 太阳 -4°~+6°（PhotoPills 口径）**，蓝调 = -6°~-4°；`getSunInfo`（时刻窗口 + 日出日落罗盘方位）；`bestLightTime`（日出→日落 10min 粗扫 + 最优点邻域 1min 细化，找太阳方位与朝向最小夹角；`DIRECT_LIGHT_MAX_DIFF=45` 超过判"无正面直射"）；`sortByBestLight`（升序、无直射/无朝向沉底保持原序）；`destinationPoint` 球面正解（方位线端点）；日期一律**当地正午**构造；`fromDateKey` 带回程校验（JS Date 对 `2026-13-99` 会静默滚动成合法日期）。
  - UI：详情「SUN · 光线」区块（日期选择 + 日出/日落时刻·方位八方位 + 黄金/蓝调四段 + 最佳光线偏角或"无正面直射"；已删除机位不显示）；地图 `SunLayer` 日出/日落虚线（日出 `#f5b32b`/日落 `#b07d14`，与详情行内虚线色标互为图例；线长 = 视野对角线 30% 下限 1km 随 moveend/zoomend 自适应；`interactive=false`；详情关闭/移动中/已删除不画）；列表头「按最佳光线排序」开关（卡片金色时刻徽标/「无直射」徽标，开关标签带基准日期，回收站模式隐藏且自动失效）。
  - 联动设计：`sunDateKey` 状态在 App，**详情面板与列表排序共享同一选定日期**——切到冬至后仅朝南机位有直射（实测排序当场只剩 180° 机位带时刻徽标，其余全部「无直射」沉底），符合物理事实。
  - **零接口变更**：数据全部来自已有 SpotDTO，shared/api.ts 与服务端未动，契约冒烟无新增义务。
  - 走查记录（郑州机位，IAB）：今日日出 06:00·81°东 / 冬至 07:27·118°东南即时联动；朝向 180° 最佳光线 12:22（偏 0.1°）；方位线随详情开关出现/消失（DOM stroke 计数 2→0）；排序升序+沉底正确（三个 45° 机位按各自坐标的精确日出时刻排序，分钟级差异决定先后）；手机视口抽屉内开关与徽标正常；回收站无回归。本轮 IAB 中 Playwright click 仍超时，全程用页面内 `el.click()` 通过。
  - 文档：DEVELOPMENT.md §2.2 状态标记、新增 §7.10、§8 目录已同步。
- **FOV 锥形可视化（V2 队列第 2 项，先探讨定稿四个决策点再实现）**（typecheck ✅ · 测试 98/98 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 用户定稿：仅选中机位显示（全局开关以后再做）；焦段区间两端做成详情内**可勾选选项**（单选只画该焦段、同选双锥叠加，未来升级滑动焦段）；与太阳线同显；固定全画幅但**常驻「全画幅 36mm」标注**。
  - 纯逻辑 `shared/fov.ts`（+13 条单测）：`horizontalFovDeg` 锚点 24/70/200mm≈73.7/28.8/10.3°；`fovFocalOptions` 复用 `spotFocalRange` 归一化（定焦/只录一端/大小端录反都正确）；`fovConePoints` 圆心 + 16 段弧，复用 sun.ts 的 `destinationPoint`（单测覆盖大圆路径向正东纬度微降 ~6e-7°、350° 跨北扫掠等边界）。
  - 渲染/交互：MapView `FovLayer`（react-leaflet `Polygon`，双选时广角端虚线 + fillOpacity 0.10、长焦端实线 + 0.20 嵌套区分，定焦 0.16，颜色统一金色；锥半径与太阳线共用抽出的 `viewDiagonalM` 帮手）；SpotDetail `FovSection`（chips checkbox + 小扇形图例与地图描边对应 + 全画幅标注 + hover 显示视场角）；App `fovFocals: number[] | null`（null=跟随默认最长焦端，`selectedId` 变化 useEffect 重置，残留勾选按当前可选过滤防闪错锥）；gating 与 `sunLines` 完全一致。
  - 零接口变更、零新依赖（react-leaflet Polygon 导出已确认）。
  - 走查记录（郑州机位）：45°东北与 180°南两例默认 70mm 窄锥方向/张角正确；双锥嵌套虚实深浅层次清晰（SVG fill 计数随勾选 2→1→0）；无焦段机位不显示区块；切机位勾选重置默认；关闭详情锥消失；手机底板内 chips 正常。**走查坑**：IAB 中 `el.click()` 对卡片偶发不触发、`cua.click` 坐标随列表重开漂移（点偏到地图会触发取消选中）——每步重新取坐标并以 DOM 状态断言为准；一次"地图视野漂移"判定为 rAF 冻结/恢复导致的动画错位（FovLayer 无移动视野的代码路径），非功能缺陷。
  - 文档：DEVELOPMENT.md §2.2 状态标记、新增 §7.11、§8 目录已同步。
- **罗盘西半圈负角修复（用户反馈）**（typecheck ✅ · 测试 105/105 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 问题：拨盘拖到西半圈（罗盘 180°–360°）必得负角——`Math.atan2` 返回 (-180, 180] 且 JS `%` 保留被除数符号（`-102 % 360 === -102`），西偏南拖拽显示 -102° 并原样进 POST，被契约 `directionDeg: min(0)` 拒绝（保存报「入参校验失败」）。此前未暴露：东半圈拖拽与八方位快捷按钮（`SECTOR_CENTERS` 正值）都不触发；marker 的 CSS rotate 对负角视觉等价，拖拽时看不出异常。
  - 修法：角度换算抽成纯逻辑 `shared/compass.ts`（`normalizeBearing` 四舍五入后先 +360 再取模归一化到 0–359；`compassAngleFromVector` 屏幕向量→罗盘角），CompassControl 改调用之；+7 条单测（西半圈四象限、-180 边界、正北贴线归 0/359、用户实测 -102→258 回归案例）。下游本就环形安全（`sun.ts` 自带同款归一化、`filter.ts` `angleDiff` 环形判断），洞只在输入端，单点修复；零接口变更。
  - 走查记录（生产服务 + `SHUTTERMAP_DATA_DIR` 指向临时目录隔离，真实 data/ 未动）：拨盘沿圆弧 90°→258° 拖拽，读数 258°（修复前同路径 -102°），保存成功，`GET /api/spots` 落库 `directionDeg: 258`。
  - 文档：DEVELOPMENT.md §7.2 已同步。
- **机位多方位（四项队列①，2026-09-29 用户拍板：任一朝向算最佳光线 / marker 扇形箭头 / 上限 8）**（typecheck ✅ · 测试 116/116 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 契约先行：`directionDeg: number|null` → `directionsDeg: number[]`（`z.array(int 0–359).max(8).optional()`，**空数组=未记录**）；`shared/types.ts` Spot / `shared/api.ts` schema+SpotDTO 同步。**DB**：加列 `directions_deg TEXT NOT NULL DEFAULT '[]'` 存 JSON（沿用 deleted_at 的 PRAGMA+ALTER 模式），**幂等回填** `direction_deg IS NOT NULL AND directions_deg='[]'` → `json_array(direction_deg)`（老单值=数组唯一元素）；`direction_deg` 列保留为遗留不再读写（无破坏性迁移）。
  - shared 纯逻辑：`compass.ts` 加 `normalizeDirectionsDeg`（逐个归一化 0–359 + 去重 + 保序最多 8 个，两端共用）+ `MAX_DIRECTIONS=8`；`filter.ts` 朝向筛选改「**任一朝向命中任一所选扇区**」（空数组不命中）；`sun.ts` 的 `bestLightTime` 改收数组（逐时刻取各朝向夹角最小值再全程最优，**任一朝向对准太阳即算**，两方位质量接近时先到者胜）。
  - 服务端：POST/PATCH 入库前过 `normalizeDirectionsDeg`（服务端兜底归一化），PATCH `directionsDeg` → `directions_deg` JSON.stringify；`mappers.ts` JSON 容错解析（脏数据降级空数组）。
  - 客户端：SpotForm 朝向区改多方位——拨盘编辑当前选中方位、chips（点击切换选中 / ×移除）、「＋加一个朝向」复制当前方位为新条目再拨开成扇形、上限 8 隐藏按钮；CompassControl 加可选 `arrows`（其余方位画弱化扇形箭头）；SpotDetail 朝向行多值展示（每枚箭头+度数+方位汉字）、SUN 面板逐方位最佳光线行（`最佳·90°`，单方位仍显示「最佳光线」）；SpotCard 多箭头多度数串；MapView `spotIcon` 扇形箭头（SVG `rotate(a 12 12)` per 朝向）、`FovCone.headingsDeg[]` **每向一锥**（焦段勾选对各朝向统一生效）、SpotFormDraft 跟随。
  - 测试：compass +4（多方位归一化/去重/上限/非数值跳过）、filter +1（任一命中含环形边界）、sun +2（多方位全程最优不劣于单方位、含空数组 null 态）、spots.test 契约跟随（POST 数组归一化、缺省空数组、400 反例 [360]/9 个、PATCH 数组改写与清空、GET dirSectors 任一命中）+ **老库迁移专项**（手造老 schema 库 → openDatabase 后单值 258→[258]、NULL→[]）。
  - 走查记录（生产服务 3006 端口 + `SHUTTERMAP_DATA_DIR` 临时目录隔离，真实 data/ 未动；预注入老单值库实测迁移）：老库 legacy01(265)→`[265]`、legacy02(NULL)→`[]` ✅；marker 扇形箭头 DOM 断言（双方位 2 组 rotate、单方位 1 组、无朝向 0 组）✅；详情双方位「90°东 265°西」+ 逐方位最佳光线（90°→06:08 清晨、265°→17:45 偏 0.0° 傍晚，物理正确）✅；FOV 默认 2 锥（每向 × 默认 70mm）、勾 24mm 后 4 锥（2 实线 0.2 长焦 + 2 虚线 0.1 广角嵌套）✅；表单「＋加一个朝向→北快捷→保存」API 落库 `[90,265,0]` ✅；筛选东/西/北任一命中语义（API + UI「命中 1 / 共 3」）✅；最佳光线排序双方位卡片 17:45 徽标、无朝向沉底 ✅；手机视口底板三箭头 wrap 正常 ✅。
  - 文档：DEVELOPMENT.md（§2.1/§2.2/§5/§6.2/§7.2/§7.11/§8）已同步。
- **FOV 锥长自定义（四项队列②，2026-09-29 用户拍板：默认 500m + 每机位字段；「固定不随缩放」是用户核心诉求）**（typecheck ✅ · 测试 122/122 ✅ · build ✅ · IAB+API 实机走查 ✅）：
  - 契约先行：`fovLengthM: z.number().int().min(10).max(10_000).nullable().optional()`（SpotCreateInput + SpotDTO + shared/types.ts Spot）；`shared/fov.ts` 加 `DEFAULT_FOV_LENGTH_M=500 / MIN=10 / MAX=10_000` + `resolveFovLengthM`（null/脏值→默认、越界 clamp 渲染防御）+3 条单测。
  - DB：加列 `fov_length_m INTEGER`（NULL=默认、无回填；PRAGMA+ALTER 模式第三用）。
  - 服务端：INSERT/PATCH 跟随（PATCH null=重置默认）；契约冒烟 +3（POST 正例/缺省 null、400 反例 5/20000、PATCH 1200 与置 null）。
  - 客户端：**FovLayer 砍掉 useMap/radiusM 视野自适应状态，直接用 `cone.lengthM`**（`fovRadiusM` 帮手删除）；`FovCone.lengthM` 由 App 经 `resolveFovLengthM` 派生；SpotDetail FovSection 新增「锥长」行——数值输入（失焦/回车提交、越界回退）+ 快捷档 100m/200m/500m/1km/2km（激活态高亮），**直改即时 PATCH**（App `updateFovLength`，PATCH null 可重置默认）；FovSection 显示条件不变（有朝向且有焦段）。
  - 走查记录（生产服务 3006 + 临时目录；IAB 窗口被遮挡 `document.hidden=true` 冻结 rAF，断言全程 DOM+API 双轨）：默认态 input=500、5 档齐全、双方位 2 锥；200m 档 → bbox 8px→3px（比例精确 0.4）+ API 落库；刷新持久化仍 200；数值 800 blur 提交 → API 800；500m 档恢复 → API 500。**固定不随缩放的双层数值证据**：200m 锥 zoom 13 实测 bbox 3px（理论 3.2）、zoom 14 实测 6px（理论 6.4，逐级翻倍）——旧自适应（对角线 30% 下限 1km）应为数百像素。
  - **走查中发现既有缺陷（非本次引入，登记 §4 待打磨）**：自定义缩放按钮未 stopPropagation，点击冒泡为地图空白点击取消选中——以「放大后重新选中」绕行。
  - 文档：DEVELOPMENT.md（§2.2/§5/§6.2/§7.11）已同步。
- **机位拍摄状态三态（四项队列③，2026-10-15 用户拍板：统计行做但只在筛选模式下显示）**（typecheck ✅ · 测试 125/125 ✅ · build ✅ · IAB+API 实机走查 ✅）：
  - 契约先行：`VISIT_STATUSES = ['unvisited','visited','shot']`（shared/types.ts 单一来源）入 Spot/SpotCreateInput（`z.enum(VISIT_STATUSES).optional()`，缺省服务端落 unvisited）/SpotDTO/FilterQuery（**2026-10-21 由单选改多选 `visitStatuses[]`，见下方迭代条**）；`GET /api/spots?visitStatuses=` 服务端筛选（parseSpotsQuery 枚举校验 + 路由触发条件补齐）。
  - DB：加列 `visit_status TEXT NOT NULL DEFAULT 'unvisited'`——ALTER 带默认值自动覆盖存量行，**零回填**（PRAGMA+ALTER 模式第四用）；`mappers.normalizeVisitStatus` 容错降级。
  - 客户端：FilterBar 顶部「拍摄状态（统计 · 点击筛选）」行——三枚 chip 带库内计数（统计与单选筛选合一，随 FilterBar 呈现故天然只在筛选模式下出现，桌面/手机抽屉一致）；SpotDetail「状态」行三键一键切换（即时 PATCH，回收站只读）；SpotCard 右簇徽标（shot 金「已出片」/ visited 灰「去过」/ unvisited 无徽标不加噪）；**marker 不动**（金/红/绿已满载防过载）。
  - 测试：filter +1（单选精确匹配+AND 组合）、spots +2（POST 缺省/显式/400 反例、PATCH 改写 + `?visitStatus=` 服务端筛选）、cluster fixture 跟随。**（2026-10-21 多选迭代：filter/spots 断言已改为 `visitStatuses` 多选语义）**
  - 走查记录（3006 + 临时目录，增量迁移实测）：老库重启既有行自动 `unvisited` ✅；chips 计数 1/1/1 正确、点「已出片」→ 命中 1/共 3 + 金徽标、再点取消 ✅；详情「已出片→去过未出片」→ API 落库 visited（后复原）✅；marker 无新增视觉 ✅。**走查坑**：SW prompt 机制下新构建要点「立即刷新」才换新 bundle（首测旧 bundle 未显示新 UI 即此因）。
  - 文档：DEVELOPMENT.md（§2.2/§5/§6.1/§6.2/§7.12 新增）已同步。
- **地图参考线工具（四项队列④，2026-10-15 用户拍板：交点建点首版不做）**（typecheck ✅ · 测试 129/129 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 纯逻辑：`shared/compass.ts` 加 `bearingDeg`（两点间大圆初始航向，与 sun.ts 的 `destinationPoint` 互逆，normalizeBearing 归一 0–359）+4 条单测（四方位/往返互反环形差容差 1.5°/跨 180° 经线/整数域）。
  - 交互：工具栏开关（开启变天青「结束参考线」文本态，再点清线）；地图点击优先级 = 放置/移动 > 参考线待放点 > 取消选中；放满两点后点击交还取消选中语义；App 会话级状态 `{a,b}`（a=null 未放点），端点 drag 实时上报草稿态。
  - 渲染：MapView `RefLineLayer`（虚线 Polyline + 可拖 divIcon 端点 A/B + 非交互中点方位角徽标，内嵌箭头随方位角旋转）；天青 `#7dd3fc` 测量语义与机位金色区分；zIndexOffset 端点 1500/徽标 1400。
  - **重要发现（react-leaflet v4）**：`MapContainer` props 挂载后不可变（官方明示），className 模板动态类永不生效——新增 `ContainerCursorClass` 用 `classList.toggle` 直改容器 class，**顺带修复 placing/moving crosshair 光标此前同样不生效的隐性缺陷**。
  - 走查记录（IAB）：开启 → 容器 refline 类生效 ✅；两点放置 → A/B 端点 + 虚线 + 徽标齐现，**方位角与像素几何反推精确一致（48°=48°、拖后 44°=44°）** ✅；拖 B 端点徽标实时刷新 ✅；工具开启态机位选中正常（线保留）✅；结束清空并复位 ✅；手机视口按钮在顶部工具栏可见 ✅。走查环境：SW 旧预缓存需注销 SW+清缓存才换新 bundle（prompt 流程偶尔竞态）。
  - 文档：DEVELOPMENT.md（§2.2/§7.13 新增/§8）已同步。
- **参考线工具 v2（同日用户反馈迭代：①移除中点方位角 ②支持多条线 ③端点自由拖动 + 换红色实线）**（typecheck ✅ · 测试 125/125 ✅ · build ✅ · IAB 数值验证 ✅）：
  - 用户反馈三点：中点方位角不需要；只能画一条不够，要多条线；端点拖动调整幅度受限。换红色实线（`#ef4444`，用户定稿「虚线加蓝色不显眼」）。
  - 改动：**移除**中点方位角徽标与 `bearingDeg` 纯函数（-4 测，无消费者不留死代码）；状态改 `{pending, pairs[]}`——地图点击两两配对**连续成线**（可任意多条），按钮显示「结束参考线 · N 条」；端点热区 16→22px。
  - **拖动架构重写（「调整受限」根因）**：v1 的 `drag` 实时回写 App + 受控 `position` 导致 React 与 Leaflet 争抢图标；v2 拖动期间 Leaflet 原生接管（`position` prop 恒定），虚线经本地 `live` 态实时跟随，`dragend` 才提交。**配套两坑**：①端点 DivIcon 必须模块级单例——每次渲染新建会让 react-leaflet `setIcon` 重建图标 DOM，拖拽绑定与监听失效（第二次拖不动的根因，实锤）；②marker 拖拽松手的 click 在 Leaflet 的 draggableMoved 抑制路径之外，会误加 pending——端点图标 DOM 级 click stopPropagation（每渲染幂等补挂，ref 回调时机 `_icon` 尚不存在）+ 300ms 拖后防护双保险。
  - 数值验证：合成事件拖动后线起点位移 = 拖动位移 ±0px、端点数守恒、结束清场复位。**走查局限（诚实记录）**：IAB 合成事件路径与 Leaflet Draggable 有交互伪影（圆点图标视觉滞后于提交态、诱发多余配对），不能完全代表真实鼠标；端点拖动最终手感以用户真实鼠标验收，若仍不跟手备选方案=端点改纯 Leaflet 层管理（脱离 React 受控）。
  - **v3（用户真实鼠标验收不通过后的最终方案：端点脱离 React）**：真实鼠标下 v2 依旧「非常不跟手」——实锤真正根因：react-leaflet `<Marker>` 渲染的端点，每次 drag 触发重渲染 → 位置 prop 数组身份变化 → `updateMarker` 调 `setLatLng(旧值)` 把图标往回拽。v3 `RefLineLayer` 改**纯 Leaflet 命令式**：`useRef` 持有 `L.Polyline`/`L.Marker`，每渲染后幂等同步（增删线/端点+坐标刷新）；拖动中 `drag` 直接 `polyline.setLatLngs`（零 React 参与，完全跟手），`dragend` 才提交；click 抑制改在 marker 创建时挂（`addTo` 后 `_icon` 同步存在）。**首个 v3 版本翻车**：同步代码只刷端点坐标、漏刷新建 polyline 的坐标（创建时为空）→ 线永远不可见（「线消失了」），教训：**命令式图层的每渲染同步必须覆盖全部几何**。修复后**合成事件双程验证全绿**：画线立即可见（d 坐标真实）、端点位移与拖动位移精确一致（(500,650)→(740,470)=+240,-180）、无误加 pending、清场复位 ✅。走查环境坑补充：IAB 的 cua 坐标点击在个别标签页整体失效（重开标签页恢复）、页面会被 IAB 自动重载清零状态。
  - 文档：DEVELOPMENT.md（§7.13 重写 v3/§2.2/§8）已同步。
- **多方位标点图标优化（优化队列⑤，2026-10-19 用户拍板：主箭头 + 次箭头缩小淡化、主箭头=录入顺序第一个）**（typecheck ✅ · 测试 125/125 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 改动：`MapView.spotIcon` 的 `arrows()` 一处——第 1 个朝向的 `<g>` 保持全尺寸实心箭头，其余朝向追加 `translate(12 12) scale(0.65) translate(-12 -12)` + `opacity="0.5"` 呈淡色花瓣；单朝向逐像素不变、无朝向圆点/回收站 X 盘/聚合圆盘/恢复高亮/选中取景环零改动；零契约零 DB 零新依赖。
  - 走查记录（3010 端口 + 临时数据目录 + 种子 1/2/5/8/0 方位共 6 机位）：DOM 断言逐 marker 通过——8 方位 = 1 主（无 scale/opacity）+ 7 次（45°..315°，scale 0.65 + opacity 0.5）、5 方位 = 1+4、2 方位 = 1+1、单方位 = 1 组无变化、无朝向为圆点；放大 6 倍截图目检 8/5 方位：主箭头清晰突出、次箭头呈小簇；真实比例截图 6 机位逐一可辨无糊团；聚合开关切换正常。
  - **走查环境坑（新增）**：rAF 冻结期间 Leaflet 动画缩放会把 marker 停在插值位置（`getBoundingClientRect` 返回中间态坐标）——截图断言前需重载页面回静止态；小图标目检的可靠方法 = 给目标 marker 临时 `zIndex=9999 + scale(6)`（SVG 放大不糊）后按 rect 裁剪截图。
  - **v2（2026-10-19 用户反馈迭代：缩小箭头在 30px 圆盘上「根本看不出来是多机位」）**：次朝向由「scale 0.65 + opacity 0.5 的缩小箭头」改为**外圈方位刻度**——`<g rotate(d 12 12)><path d="M12 4.6V9.2" fill="none" stroke=ink stroke-width="2" stroke-linecap="round"/></g>`（沿半径的圆头短刻度、同色不降透明度、靠「细」区分主次）；8 方位呈罗盘星芒、一眼可数且互不叠压。**用户拍板：内层 SVG 保持 15px 不放大**；主箭头/单朝向/无朝向圆点/回收站 X 盘/聚合圆盘/选中环/恢复高亮零改动；仍仅改 `spotIcon`，零契约零 DB。走查（3011 + 临时目录，种子 1/2/3/5/8/0 方位 + 回收站态）：DOM 断言逐 marker 通过（主箭头 filled 无 stroke、其余 stroke-width=2/round/fill=none/无 opacity）；6 倍放大 8/5/2 方位目检（8 方位星芒清晰、5 方位主箭头突出、2 方位呈双向箭头）；真实比例 8 方位星芒可辨；选中环/回收站 X（0 组箭头）/聚合「6」/手机视口回归通过。
- **多方位标点图标 v3 · 方案 A「表盘刻度」（优化队列⑧，2026-10-21 用户拍板）**（typecheck ✅ · 测试 140/140 ✅ · build ✅ · DOM 实机走查 ✅；IAB 截图通道本轮超时，见末尾）：
  - 诊断（前几轮不满意的根因）：标记 30px、内层 SVG 只有 15px（24 viewBox ×0.625）——v2.1 的次朝向刻度 `M12 4.6V9.2` 换算后距圆心仅 1.75–4.63px、线宽 1.25px，8 向在 r≈3.2px 处弧距 2.45px，物理上必然连成一点；主箭头也只有 8.1px。
  - 先做可视化对比（会话内预览页，不碰仓库）：现状 / A 表盘刻度 / A+ 内箭头+外刻度 / B1 全外圈 / B2 花瓣 / C 罗盘环，含 1/2/3/8 向 1× 真实像素 + 2.5× 放大 + 11 机位整体观感 + 选中/恢复/回收站 + 卫星底图。渲染中发现 B1「主箭头金叠金失去形状」、C「外环与选中环语义冲突」，A+ 最醒目；用户按「改动最小、包络不变」拍板 **A**。
  - 实现：`spotIcon` 方向层改 `viewBox="0 0 30 30"`（1 单位 = 1px）——主箭头保持旧版 `M0 -4.7 L3.5 3.44 L0 1.31 L-3.5 3.44 Z`（8.1px 长、7px 宽，与旧 24 viewBox 箭头像素级等同；**同日反馈取消放大**——放大后的整体感觉用户不喜欢），次朝向 `M0 -12.4 V-8.8`（r 8.8–12.4px、stroke-width 2.6、圆头、不降透明度）；`index.css` 新增 `.spot-marker__disc svg.spot-marker__dirs { width/height: 30px }`，未记录朝向圆点仍 15px、回收站 X 仍 13px（原规则）。
  - 零契约零 DB 零依赖：`iconSize` 仍 `[30,30]`、`iconAnchor` 仍 `[15,15]`，点击热区/Leaflet 定位/拖拽/聚合/选中环/恢复徽标全不动；服务端、shared、测试零改动（140/140 全绿）。
  - **居中坑（用户实机发现，已修）**：30px 方向层大于圆盘内容盒（30 − 2×border），`place-items:center` 对溢出项不会真正居中——实测 SVG 中心偏右下 **1.6px**，箭头跟着偏（旧版 15px 画布正好放得下，所以旧箭头是正的）。改 `position:absolute; left/top:50%; transform:translate(-50%,-50%)` 后 SVG 中心与圆盘中心 **0.00px 重合**（8/5/3/2/1 向逐一复测），箭头 bbox 中心回到旧版的 (0, −0.63px)（箭头形状本身顶尖长、尾翼短，属既有设计）。**不能按固定 2px 边框反推 left/top**——IAB 等缩放环境边框渲染为 1.6px，会再偏 0.4px；50% + translate 与边框宽度/DPR 无关。
  - 走查（3013 端口 + `SHUTTERMAP_DATA_DIR` 临时目录隔离，种子 8/5/3/2/1/0 向 6 机位）：DOM 断言逐 marker 通过——8 向 = 1 主箭头 + 7 刻度（rotate 0/45/…/315）、5 向 = 1+4、3 向 = 1+2、2 向 = 1+1、单朝向 = 1 组（30px / 30 viewBox / class 正确）、无朝向 = 15px 圆点无 `<g>`；6 个 marker 与圆盘均 30×30、无聚合盘；点击 8 向 marker 选中（`is-selected` 1 个、取景环 opacity 1、详情展开）；软删除后回收站暗红盘 + X（13px、0 组方向）✅；恢复后 `is-restored` + 「已恢复」徽标 + 虚线环 ✅；手机视口 390×844：6 个 marker、8 向 30px/8 组、列表入口在、无横向溢出 ✅；**筛选回归**：`GET /api/spots?dirSectors=S` 命中 `[90,180]` 的「东+南」机位（任一朝向命中任一扇区）✅。
  - **走查环境坑（本轮）**：IAB 截图通道 `screenshot surface preparation timed out after 3000ms`（连 `/api/health` 纯文本页也超时），DOM 断言全部通过但真实像素截图未取到；同会话稍早的预览页截图正常——判定为内嵌浏览器绘制表面问题，非应用缺陷。视觉验证以对比预览页截图（同一套 SVG 几何）+ DOM 几何双轨为准，可在真实浏览器复核。
- **FOV 锥长滑块（优化队列⑥，2026-10-19 用户拍板：线性刻度；提交时机按推荐 = ~150ms 节流即时 PATCH）**（typecheck ✅ · 测试 130/130 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 纯逻辑：`shared/fov.ts` 加 `sliderToFovLength`（t∈[0,1] → round(10 + t·9990)，t 越界 clamp、非有限值回退默认 500m）与 `fovLengthToSlider`（先过 resolveFovLengthM 再 (v−10)/9990）；+5 条单测（端点/等距/越界/往返一致）。**拍板偏离记录：队列建议对数刻度，用户明确选择线性**——低段（10–500m）行程占比小属预期行为，精调走数值输入/快捷档；日后改对数只动这两个纯函数。
  - 客户端：FovSection（SpotDetail）数值输入行下方加全宽 `<input type="range" min=0 max=1 step=0.001>`（accent 金色）——本地受控（`draggingRef` 拖动期间不被节流 PATCH 往返的 refetch 拽回）、onInput 实时联动滑块位置与数值框显示、节流提交用 ref 闭包（立即 + 尾部定时器）、原生 `change`（松手/键盘）兜底 flush 并退出拖动态；快捷档/数值输入提交后滑块随 props 同步。零契约零 DB（fovLengthM 契约原样复用）。
  - 走查记录（3010 端口 + 临时数据目录，24–70mm 机位）：初始滑块 0.049 ↔ 500m ✓；**注入 fetch 计数后 4 次快速 input 只产生 2 次 PATCH（立即 510 + 尾部 3007）**，数值框拖动中实时显示、松手后与滑块均无回弹 ✓；锥形 bbox 31×15px→192×95px（宽度比 6.19 ≈ 3007/500）确认锥长边拖边变 ✓；快捷档 1km → 滑块 0.099/数值 1000/API 1000 ✓；数值输入 350（input+focusout）→ API 350/滑块 0.034 ✓；非法值 20000 → 回退显示、不 PATCH ✓；两端 t=0/1 → 10m/10000m 落库 ✓；手机视口（390×844）底板内滑块可见可用 ✓；**走查期间抓到真实鼠标拖动的连续节流 PATCH 序列（9131→5734→7303，约 150ms 间隔）**——真实交互路径下的节流行为同样正确。
  - **走查环境坑（新增）**：IAB 下 `el.focus()` 偶发静默失败（`blur()` 随之无效 → React onBlur 不触发）；数值输入的提交断言改用「input 事件 + 显式派发 `FocusEvent('focusout')`」（React onBlur 绑定 focusout）或直接派发 Enter keydown。React 受控输入的模拟输入须用原型 value setter 绕开 React value tracker。
- **参考线延伸线（优化队列⑦，2026-10-19 用户拍板：两端各至多一条 / 双击端点切换 / 主线端点移动后保持长度重新投影 / 样式改为「红色虚线但不降透明度」）**（typecheck ✅ · 测试 140/140 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 纯逻辑：新增 `src/shared/geo.ts`——`haversineDistanceM`（球面距离）、`initialBearingDeg`（两点大圆航向，与 `destinationPoint` 互逆）、`projectPointOnRay`（点向射线投影 + clamp ≥0）；+10 条单测（距离锚点/四方位航向/投影三态：在射线上=距离、偏射=d·cos(偏角)、反向 clamp 0/往返一致）。
  - 状态与交互：`RefLineState.pairs[]` 每项加 `exts: { a: number | null; b: number | null }`（米，null=无；**尾点坐标由几何派生、不存坐标**——主线端点一动即可保持长度重投影）；双击端点（或尾点）切换创建/移除，默认长度 = 主线长度（haversine）；`bubblingMouseEvents: false` 抑制双击端点时的地图双击缩放（走查实测 zoom 14→14）；端点/尾点 tooltip 写明操作；端点拖动落位、主线端点移动均不影响 exts（长度随几何重投影）。
  - 渲染与拖动（延续 v3 命令式）：每 pair 一条 ext polyline 载两段延伸（`#ef4444` + dashArray '7 7'、opacity 0.9 与主线一致——**拍板仅以虚线区分、不降透明度**）；尾点空心红环小点（22px 热区，zIndexOffset 1400 < 端点 1500）；拖动零 React（drag 内 `projectPointOnRay` 投影吸附 + 刷线）、dragend 提交、拖回 <10m（`MIN_EXT_LENGTH_M`）视为收回；主线端点拖动时 `refreshExtGeometry` 实时重刷两侧延伸线（尾点保持长度重投影）；卸载/「结束参考线」清场含 extLines/extTails 无泄漏。
  - 走查记录（3010 + 临时数据目录）：双击 B 端 → 延伸线方位/长度与主线完全一致（Δ 精确、lenRatio 1.000、垂偏 0.00px）、未触发缩放、未误加点 ✓；尾点拖至偏离射线 70px 处 → 吸附回射线（垂偏 0.00–0.16px）、长度=指针投影（提交 4145m 跨强制重渲染保持、live/提交无跳变）✓；拖回端点 → dragend dist 0 → 收回（尾点与虚线同清）✓；两端各一条并存（一条 polyline 载两段虚线 `M…L…M…L…`）✓；拖主线端点 +40,+25 → 端点精确落位、延伸线实时跟随且长度保持（170.9px vs 171px、共线 0.2px）✓；手机视口 390px 划线 + 双击建延伸正常 ✓；「结束参考线」全清（0 端点/0 尾点/0 红 path）✓；期间用户真实鼠标操作也被观察到正常提交（真实交互路径无遗留问题）。
  - **走查环境坑（重大，新增）**：合成拖动若把 mousemove/mouseup 派发到 `document`，`e.target` 即 document——Leaflet `Draggable` 会 `addClass(e.target, 'leaflet-drag-target')`，对非元素 target 抛 `className.baseVal` 异常：第一次 move 在 `_moving = true` 前中断、mouseup 时 `finishDrag` 同一位置再抛 → **dragend 永不触发，且异常被 DOM 事件系统吞掉（evaluate 完全看不到）**，极易误判为应用缺陷（本次曾据此误查约半小时）。正确做法：mousemove/mouseup 一律派发到 `document.body`（真实元素）；排查手段：页面内注册 `window.addEventListener('error', …)` 采集未捕获异常栈。
- **文档全量审计校准（2026-09-29，用户发起）**：两份文档与代码逐项对照修正——DEVELOPMENT.md 清除头部「设计定稿，待开发」过期状态、§8 目录按实际源码重列（删去不存在的 SpotMarker/PhotoUploader/useFilter/useGeocode/useGeolocation，补 App.tsx/compass.ts/health.ts/backup.ts，去掉空的 pages/）、§3 技术栈补 suncalc/workbox-window 并把地理编码行改为天地图主源两级、§4 架构图端点/服务名修正（补 /api/config 与 /api/backups，geocode.ts→geocoder.ts，补 backup.ts）、§6.2 摘录补 AppConfigDTO/BackupInfo/BackupResult 与 SpotDTO.deletedAt、§2.2 队列补天地图影像档/HEIC 候选并标注 GeoJSON 未实现、§9 M5+ 标记已交付项；AGENTS.md 本身：§6 速览补全 shared 模块、M1 明细 marker 描述与实际代码组织对齐、§7 聚合速记参数补调参后的 14/28px/最少 3 个。src/shared/api.ts 两处「§6.1 未列出」注释已过时（文档实际已列出）一并修正。无功能变更，测试 105/105 ✅。
- **PWA 更新提示条定位修复（用户反馈：pnpm start 后提示条掉到屏幕外，只露一条边且点不了）**（typecheck ✅ · 测试 140/140 ✅ · build ✅ · IAB 实测 900/390/320 三档 ✅）：
  - 根因：`.viewfinder { position: relative }` 是**未分层**自定义规则，而 Tailwind v4 的 `fixed` 在 `utilities` 层——未分层规则优先级高于所有 `@layer`，提示条的 `fixed` 被覆盖成 `relative`，回到文档流并被排到 100% 高地图之后；仅靠 `bottom-5` 上移 20px 露出一条边，按钮点不到。
  - 改法：`.viewfinder` 的 position 移入 `@layer components`（工具类在 `utilities` 层可正常覆盖）；提示条上移 `bottom-20 md:bottom-24` 避开底部「添加机位」；加 `w-max max-w-[calc(100vw-1.5rem)] flex-wrap justify-center`——`left-1/2` + 自动宽度会把可容纳宽度限制在 50vw（390px 屏上被压成 195px 两行），`w-max` 才能按内容取宽、再由 max-w 收口。
  - 实测（getBoundingClientRect）：900×780 → 高 47、宽 359、单行、bottom 96px；390×844 → 宽 359、单行、左右各 15px；320×700 → 宽 296、两行（换行不破词）；三档均完全在视口内（`fits: true`）。探针 `viewfinder fixed` 的 computed position 由 relative 变回 fixed。
  - **教训**：自定义类与 Tailwind 工具类同元素叠加时，自定义声明必须放进对应 layer；fixed 元素用 `left-1/2` 居中时务必显式 `w-max`/`w-fit`。
- **PWA 更新按钮点击无反应修复（用户反馈：提示条已能看见，但点「立即刷新」毫无反应，点「稍后」正常）**（typecheck ✅ · 测试 140/140 ✅ · build ✅ · 产物 + 消息发送断言 ✅）：
  - 根因：`registerType: 'prompt'` 生成的 SW **没有 `clientsClaim`**（vite-plugin-pwa 只在 autoUpdate 时强制开启）。点击 → workbox 向 waiting 发 `SKIP_WAITING` → 新 SW 激活但**不接管旧页面** → 页面收不到 `controllerchange` → workbox-window 的 `controlling` 回调（唯一的自动 reload 路径）永不执行 → 看起来没反应；再次点击时 `registration.waiting` 已清空，`messageSkipWaiting` 直接空发，所以反复点、重启服务都一样。
  - 改法：① `vite.config.ts` 的 `workbox.clientsClaim = true`（`skipWaiting` 仍为 false，新 SW 仍等用户确认后才激活，激活即接管）；② UpdatePrompt 的「立即刷新」改为 `updateServiceWorker(true)` → 等 `controllerchange`（最多 1.5s）→ 无条件 `location.reload()`，不依赖库的 `controlling/isUpdate`，等待已消失时也能兜底；③ **最后兜底（防死循环）**：1.5s 后若 `registration.waiting` 仍在，先 `unregister()` 再刷新，下次导航直接走网络拿最新构建——否则旧 SW 会一直发旧 bundle，旧版的坏按钮永远修不好（用户实测「刷新 3001 仍有提示、点击仍无反应」即此：普通刷新与 Ctrl+Shift+R 都不绕过 SW）。
  - 验证：`dist/sw.js` 含 `clientsClaim()`；3013 实测点击会向 waiting worker 发送 `{type:'SKIP_WAITING'}`（hook 掉 `ServiceWorker.prototype.postMessage` 证实）。**环境限制**：本轮 IAB 标签页 `document.hidden=true`，内嵌浏览器冻结了 SW 消息处理（直接 `registration.waiting.postMessage` 也不产生 statechange），无法在本会话完成「激活 → 接管 → 自动刷新」端到端验证；需在可见的真实浏览器硬刷新一次后复验（用户侧 3001 复验）。
- **拍摄状态筛选改多选（队列③ 迭代，2026-10-21 用户反馈「三选一不方便」）**（typecheck ✅ · 测试 140/140 ✅ · build ✅）：
  - 契约先行：`FilterQuery.visitStatus?: VisitStatus` → `visitStatuses?: VisitStatus[]`（shared/types.ts）；`GET /api/spots?visitStatus=` → `?visitStatuses=a,b`（`parseSpotsQuery` 逗号拆分 + 枚举过滤，`spotsQueryToString` 跟随）；服务端路由触发条件改 `params.visitStatuses?.length`。
  - 语义：选中状态之间 **OR**（命中任一即显示）；缺省/空数组不筛；三种全选等价于状态条件不筛；与其他条件 AND。
  - 客户端：FilterBar 状态 chips 改多选 toggle（点选/取消，计数与「仅筛选模式显示」拍板不变）；App 的 `hasFilter` / `filterCount` 跟随数组长度。
  - 测试：filter 改多选断言（单/多/全选/空数组/AND）、spots 契约冒烟补 `?visitStatuses=visited,shot`；140/140 全绿。
  - 本次构建同时作为 PWA 更新链路的真实新版本（验证「有更新提示 → 点击立即刷新 → 重载生效」）。
- **参考线中点「方位角 · 线长」徽标恢复（2026-10-25 用户需求：把 v1 有过、v2 移除的角度信息加回来）**（typecheck ✅ · 测试 140/140 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 排查结论先行：v1 的 `bearingDeg` 纯函数与 `refBearingIcon` 徽标在 v2（8fdc444）删净，但**数学能力没丢**——优化队列⑦ 的 `shared/geo.ts` 重建了同款 `initialBearingDeg`（正被延伸线使用），恢复零新纯函数；v1 徽标实现可从 git 历史完整找回。拍板三项：**每条线各一枚**（v2 起多线）、**度数 + 箭头 + 线长**（v1 仅度数，升级）、**墨黑底白字红箭头**（v1 天青是旧虚线配色）。
  - 实现（延续 v3 命令式架构）：`RefLineLayer` store 增 `badges[]`（非交互 marker、zIndexOffset 1400 < 端点 1500）；DivIcon 结构固定类名锚定，`refreshBadge` **直接改 icon 内部节点 transform/textContent（不 setIcon 重建 DOM，拖动中零闪烁）**；端点 drag 处理器内实时调用 + 每渲染幂等同步兜底；度数 = A→B `initialBearingDeg` 经 `normalizeBearing` 取整归一，线长 = `haversineDistanceM`（<1km 取整米、≥1km 一位小数 km），位置 = 两端算术中点——全部由线几何派生、零独立状态，「结束参考线」随 store 一并回收；`index.css` 恢复徽标 pill 样式（墨黑底 `rgba(12,10,9,.88)` + 白字 + 红箭头 + 等宽 11px）。仅改 `MapView.tsx` + `index.css`，零契约零 DB 零新依赖。
  - 走查记录（3014 端口 + `SHUTTERMAP_DATA_DIR` 临时目录隔离，真实 data/ 未动）：**度数三重闭环**（屏幕像素几何反推 113.87°→114°、110.3°→110°、拖动逐点 115°→120°→125°）✅；**线长 Mercator 反演 haversine 精确闭环**（21.77km↔21.8km、14.3km↔14.3km）✅；中点精确（徽标中心 = 端点像素中点）✅；**拖动实时刷新**（drag 中途三步逐步跟随、零 React 链路生效；dragend 终态无跳变）✅；结束清场 0 徽标 0 端点 ✅；手机视口 390×844 徽标完整可见（115×22px）✅；computed style 与拍板一致 + 截图目检 pill 压线、白字红箭头清晰 ✅。
  - **走查环境坑（新增两条）**：① 本轮 IAB cua 坐标点击通道整体失效（重开标签页也无效），全程改用页面内合成 MouseEvent 直派 `.leaflet-container`——注意该路径**绕过端点 icon 的 click 抑制**（点在端点经纬度上仍会放点），编排点击序列时要避开端点坐标；② 截图绘制表面异常（瓦片全黑但 SVG/marker 层正常渲染），视觉验收以 computed style + 裁剪截图双轨为准；期间地图视野被环境意外平移一次（参考线经纬度固定、跟随地图移动属正确行为）。
- **参考线徽标 v2：沿屏姿态 + 屏长自适应（2026-10-25 同日用户两拍板：①徽标沿参考线居中放置不再固定水平 ②线变短时先缩小再隐藏，策略拍板「先缩小再隐藏」）**（typecheck ✅ · 测试 155/155 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 设计原则「**姿态沿屏、数值沿地**」：姿态（旋转/翻转/缩放/隐藏）用屏幕几何——两端经 `map.latLngToContainerPoint` 取容器像素，屏幕角复用 `shared/compass.ts` 的 `compassAngleFromVector`（西半圈修复时加的现成函数）；数值不变（度数 = 大地测量 `initialBearingDeg`、线长 = haversine）——**数字是测量口径，姿态贴合看得见的线**（Leaflet 折线是投影平面直线，屏幕角才能精确贴线）。零新纯函数、零契约零 DB、仅改 `MapView.tsx`。
  - 旋转与可读性翻转：pill `transform = translate(-50%,-50%) rotate(pillAngle) scale(s)`（先居中再绕自身中心旋转，仍压线中点）；屏幕角 ∈ (90°,270°)（朝左）时自动翻转 180° 保文字永不倒立；**箭头本地反向补偿**（本地转 (屏幕角−pillAngle)+90°，翻转后 270°）世界方向仍指向 B——大地角 236° 显示为 pill 56°+箭头 270°，自洽。
  - 屏长自适应（两常量 `BADGE_MIN_SCALE=0.55` / `BADGE_FIT_SLACK_PX=16`，模块顶部可调）：`scale = clamp(linePx/(pillWidth+16), 0.55, 1)`（pillWidth 用 `offsetWidth` 布局宽度，不受 transform 影响）；隐藏条件 `linePx < 0.55×pillWidth+16`（连下限都放不下，无第三个魔数）——**用 `visibility:hidden` 而非 display:none**（后者会把 offsetWidth 测成 0，恢复时算错一帧）。隐藏时 transform 保留旧值不再更新（提前 return），恢复显示即重算。
  - **刷新时机补挂（关键）**：地图缩放不经过 React——RefLineLayer 新增 useEffect 监听 `map.on('zoomend moveend')`（带 off 清理）对全部 badges 重算；与 Leaflet marker 图标 zoomend 才重排的行为一致，缩放动画期间保持旧尺寸属 Leaflet 一贯表现。
  - 走查（3014 + 临时目录；全程合成事件 + fiber 反查 map）：三线姿态逐度精确（NE 60° 不翻转 / SE 121°→翻转 -59° / 西向 257°→翻转 77°，箭头补偿 90/270/270，中点全对）；大地闭环 `containerPointToLatLng` 反算 65.7°→66°、12.8km→12.8km；**缩放序列** z12→z7：scale 1→1→0.877→隐藏→隐藏→隐藏、放大即恢复（scale 0.877 反推 pillWidth 109px、隐藏阈值 76px 与实测 linePx 109.7/55 完全自洽）；**拖动实时**——拖短线 47px 立即隐藏、跨 90°/270° 边界翻转切换、终态 236°·28.3km 无跳变；清场干净；手机视口 390×844 西向线 pill 旋转 51°、旋转包围盒 90×104 与 115×22 pill 旋转 51° 的数学精确吻合。截图通道本轮超时（⑧ 同款），视觉以 DOM 几何双轨验收。
  - **走查环境坑（新增，重要）**：① **缩放按钮点击会冒泡成地图点击**（待打磨项已登记的 stopPropagation 缺失，参考线开启时恶化：`el.click()` clientX/Y=(0,0) → 冒泡到 container → 被参考线两两配对，实测 6 次按钮点击产出 3 条 (0,0) 处零长线）——走查缩放不能走按钮；② **React fiber 反查 map 实例**的走查技巧：`.leaflet-container` 的 `__reactFiber$` 键 → 遍历 fiber 树查 `pendingProps.value._container === div`（react-leaflet v4 Provider 的 value 就是 map）→ 挂 `window.__smMap` 后 `setZoom(z,{animate:false})`/`containerPointToLatLng` 全可用的受控走查通道；③ 合成 dblclick 不触发 Leaflet DoubleClickZoom（不能用于缩放）。
- **参考线徽标 v3.4（同日第三轮反馈收敛）：删箭头 + 水平贴线旁（最终形态）**（typecheck ✅ · 测试 155/155 ✅ · build ✅ · IAB 实机走查 ✅）：
  - 用户两轮澄清后的**最终形态**：第一轮「沿着参考线居中放置」被实现成旋转贴线、第二轮法向偏出平行贴线，用户均指出不对（「还是垂直居中」）——实际诉求 = **pill 不随线旋转、保持水平可读 + 位置沿线段水平居中 + 贴在线旁不压线**，箭头删除（纯文本「度数 · 线长」）。教训：中文「水平居中/垂直居中」在此场景指 pill 姿态与对齐方式，多轮短迭代 + 截图确认才收敛。
  - 实现：transform 回 `translate(-50%,-50%) scale(s)`（无 rotate，`compassAngleFromVector` 不再使用、import 移除）；位置 = 线段中点正上方 `containerPointToLatLng([midX, midY − (pillHeight/2)×scale − BADGE_OFFSET_GAP_PX])`——底边与线的间隙恒 6px（随 scale 缩放）、水平与线中点精确对齐；icon html 单层化（删 svg 与内层 span，直接 pill.textContent）；CSS 删 `__arrow` 规则与 gap。屏长自适应 / zoomend·moveend 监听 / 清场逻辑不变。仅改 `MapView.tsx` + `index.css`，零契约零 DB。
  - 走查：无 rotate（pillH 22 = 布局高）、**centerXDelta = 0**（水平居中精确）、**bottomGap = 6px** 精确；缩放 scale/隐藏、清场回归 ✅；截图目检 pill 水平贴线上方、线本体完整无遮挡 ✅。
- **参考线徽标 v3.5（同日第四轮，用户明确「和参考线水平」= pill 与线平行，最终形态）**（typecheck ✅ · 测试 155/155 ✅ · build ✅ · IAB 走查 ✅）：
  - **根因修复（v3.3 以来「平行」从未成立）**：CSS `rotate` 基线是「水平向右」，罗盘角基线是「正北」——`rotate(screenAngle)` 实际让 pill 与线**垂直 90°**（63° 线配 rotate(63°) pill 转向右下）。正确公式 `rotate = screenAngle − 90`，再归入 (−90,90]（轴线等价 ±180°）保文字不倒立。**v3.3 数值断言是同义反复**（同一公式自比）没抓住它，直到用户看到斜置 pill 爆发才由截图目检实锤。
  - 实现：`pillAngle = screenAngle−90` 归一；法向偏出位置、沿线居中、屏长自适应、zoomend 监听、删箭头全部保留；`compassAngleFromVector` 恢复使用。仅改 `MapView.tsx`。
  - 走查：**独立平行性断言**（pill 长轴单位向量由 rotate 角独立计算，与线单位向量 |dot| = **1.0000**，不再与实现同源自比）✅；perpDist 17px、alongOffset −0.4px ✅；截图目检 pill 沿线斜置、贴线上方、线本体无遮挡 ✅。**教训：视觉方向的断言必须独立于实现公式（向量点积/截图），「rotate 值 = 期望值」的断言会掩盖基线定义差异。**
- **机位导出·高德「地图标记」——服务端（2026-10-25，用户立项「方案 C：无服务器外出查看机位」，amap 格式先行，提交①a）**（typecheck ✅ · 测试 155/155 ✅ · 3015 隔离服务端到端实测 ✅ · 真机闭环 ✅）：
  - 立项背景：用户无多余服务器/合适网络做 Tailscale，外出查看机位改走「导出→上传高德」——出门前电脑前导出，野外手机高德 App 查看机位（描述含朝向/焦段/状态/备注）+ 一键导航，零基础设施完全离线；代价是快照不实时、无方位线/样张。
  - 可行性验证先行（临时脚本，仓库零改动）：官方批量导入入口在 **wia.amap.com「地图标记」**（PC 端操作，官方 Excel 模板 9 列：名称/*经度/*纬度/*地址/颜色/图标×2/描述/文件夹；**坐标 GCJ-02 官方导入说明明文**；有经纬度地址可空；名称≤40 字/描述≤600 字；颜色填系统色序号 1–8；文件夹 `a/b` 多级；≤5 万行/20MB；重复导入不覆盖）；**CSV 实测被拒**（带/不带 BOM 均报「不支持的文件格式」，帮助文案与实际行为不符）→ 定案**模板填数 xlsx**；GCJ-02 公开偏移算法真机验证（四叶草/黑川纪章纪念馆/大玉米三机位，高德卫星图零目视偏差，2蓝+1金正确）；手机「地图标记」小程序查看 + 导航动线用户验收通过。
  - 契约先行：`EXPORT_FORMATS=['amap']` + `ExportParams { format, ids?, folder? }` + `parseExportQuery/exportQueryToString`（format 非法→null→路由 400）；GeoJSON 格式仍留候选队列。
  - 实现（**零新依赖**）：`shared/gcj02.ts`（`wgs84ToGcj02`：境内亚米级/境外原样直通，单测锚点=三机位真机向量；**仅输出端转换，「存储全链路 WGS-84」铁律不破**）；`services/zip.ts` 自研 zip 读写（Node 内置 zlib + CRC32 查表，含中央目录签名校验；**坑：EOCD 的 cdOffset 必须写第 16 字节——曾误写 14 与 cdSize 字段重叠，产出结构损坏 zip，靠「写完回读自检」抓出**）；`services/amapExport.ts`（`assets/amap-template.xlsx` 官方模板原件入库约 1.9MB、模块级缓存；只替换「标记位置」sheet1 数据区——删示例行、机位行以 inlineStr 单元格写入 + XML 转义，其余 sheet/样式/图片字节原样保留后重新打包；**高德改版模板时到 wia.amap.com 重下替换该文件即可**）；`routes/export.ts`（ids 过滤 + 仅未删除机位 + 命中 0 个→400；响应 xlsx attachment，文件名 `shuttermap-amap-YYYYMMDD-HHmm.xlsx` ASCII）。
  - 字段映射：名称←机位名 40 字截断（空名→「未命名机位」）；经纬度←GCJ-02 6 位小数；地址←空；**颜色←拍摄状态（unvisited=1 蓝 / visited=3 青 / shot=5 金，与项目徽标语义一致）**；描述←`朝向：…；焦段：…；状态：…；标签：…；备注：…`（600 字截断、换行→「；」、定焦单值）；文件夹←folder 查询参数（缺省 `ShutterMap`，用户拍板不带日期）。
  - SW：`vite.config.ts` 的 `/api/*` NetworkFirst 改负向先行**排除 `/api/export`**（MB 级二进制下载不进 50 条上限的 api 缓存，防挤掉正常接口数据/离线回放旧文件）。
  - 测试：gcj02 +3、amapExport +6（映射/截断/换行/模板回读自检/XML 转义）、export 契约冒烟 +6（200+content-type+attachment+zip 魔数+内容、ids 过滤、folder、软删除排除、400 反例×2）——155/155；另 3015 隔离服务端到端（建点→导出→解包断言转义/文件夹/示例行清除/`format=csv`→400）。
  - 走查环境坑：后台 shell 起 `pnpm start` 漏带隔离环境变量会直接打真实 `data/`（本轮一次，端口占用立即退出未写数据，无影响）——**隔离实测务必 `set SHUTTERMAP_DATA_DIR=…&& set PORT=…&& pnpm start` 一条命令带上**。
  - 文档：DEVELOPMENT.md（§2.2/§6.1/§6.2/§7.1/§7.14 新增/§8）已同步。
- **机位导出·高德「地图标记」——前端面板（2026-10-25，提交②a）**（typecheck ✅ · 测试 155/155 ✅ · build ✅ · IAB 走查 ✅）：
  - `lib/api.ts` 增 `downloadExport`（fetch+blob，从 Content-Disposition 取文件名；非 JSON 响应也能拿到 `{error}` 文案）；新组件 `ExportPanel.tsx`（复用 Modal：范围二选一 + 文件夹输入默认 `ShutterMap` + 上传/查看/重复管理说明 + 生成下载按钮带成功/失败提示与 wia.amap.com 链接）；App 工具栏备份旁「导出机位」按钮（箭头出托盘图标）+ `exportableIds` memo（**始终基于未删除机位、随筛选联动**；回收站模式 `hasFilter` 强制 false → 默认「全部」）。
  - 走查记录（3016 隔离服务 + 4 种子机位含 1 软删除，IAB）：无筛选默认「全部 3 个」（软删除不计入）、生成下载提示带文件名与机位数 ✅；「夜间」标签筛选后重开面板默认「当前筛选命中 1 个」、下载 1 个 ✅；回收站模式强制默认「全部」且计数排除回收站 ✅；390×844 手机视口导出按钮 30×30 可见、无横向溢出、面板内容盒 366×576 完整在视口 ✅（遮罩层 0.4px 亚像素溢出属 fixed 取整伪影，非缺陷）。IAB Playwright click 超时（已知坑），全程页面内 `el.click()`。
  - 文档：DEVELOPMENT.md（§2.2 新行/§7.14 前端与走查 bullet/§8 组件清单）已同步。
- **卫星档影像源切换器（2026-10-25，用户需求「卫星图页面新增切换卫星图源」）**（typecheck ✅ · 测试 155/155 ✅ · build ✅ · IAB 双实例走查 ✅）：
  - 背景：Esri 现行卫星图部分区域云层遮挡。可行性先行实测（本机网络）：**Esri Wayback（官方历史版本库，2014-02 至今 197 版）瓦片域名 `wayback.maptiles.arcgis.com` 国内不可达**——DNS 应答轮换污染（103.246.246.144/202.160.130.52 非 AWS 段）+ TCP 超时，Clarity 已 301 并入 wayback 同域同挂，同机 `server.arcgisonline.com` 秒通对照；将来走代理可复活（架构按多源设计已留插槽）。**天地图影像 img_w 端点可达**（无 tk 返回 418 正常拒绝，与 vec_w 同 DataServer 机制）。**EOX s2cloudless 可用**（Sentinel-2 去云镶嵌、2018–2023 六年份实测全 200、2016 已 404；10m 分辨率街区级；免 Key；~1s 出图）。不接入：高德/腾讯（GCJ-02 破坏 WGS-84 铁律）、Google/Bing/Mapbox（Key/ToS）。
  - 契约先行：`AppConfigDTO` 加 `tiandituImgUrl`/`tiandituCiaUrl`（img_w/cia_w 已拼 tk 模板，null=未配置 Key）；服务端 config 路由五字段下发，config.test 断言跟随（155/155 不变）。零 DB 零新依赖。
  - 实现：MapView 卫星分支按 `satSource: 'esri'|'tdt'` 渲染两组 TileLayer（显式 key 强制重挂：esri / tdt-img+tdt-cia 双层（`tile-sat` 不套矢量压紫滤镜））；新组件 `SatSourcePicker.tsx`；App `satSource` 会话级状态 + tdt 无 Key 回落 esri clamp（与底图档 clamp 同型）。**UI 两轮用户反馈收敛**：①首版工具栏独立「影像」popover 按钮被否决——改为底图三档不动、卫星档选中时在底图控件（桌面 segmented/手机循环按钮）正下方出现**内联源条**（与主 segmented 同构小一号）；②s2cloudless 无云源（EOX，2018–2023 六年份 + 年份 chips）实机试用后用户判定 **10m 分辨率不满足需求**——整源移除（TileLayer 分支/年份状态/年份 chips/SW eox 缓存规则一并撤销），源条收敛为 Esri/天地图影像两项，未配置 Key 时整个源条不渲染（单源切换条无意义）。恢复方法留档 DEVELOPMENT.md §7.15。
  - 走查记录（3021 真 Key / 3022 无 Key 隔离服务 + 2 种子机位，IAB，三轮）：无 Key 态五字段 null、底图两档、源条不渲染（单源无意义）✅；真 Key 态天地图影像 img_w 24 + cia_w 24 双层（t0–t7 轮转真 tk）✅；**marker 双源零漂移**（像素级一致）✅；标准↔卫星往返 attribution 干净 ✅（s2 移除前：无云源 24 张 eox 瓦片、年份切 2018 精确重挂 2018×24/2023×0 ✅——移除后复验源条两项 + 双源切换全绿，marker (601,329)/(533,368) 与移除前逐像素一致）。**img_w 真出图三重旁证**（curl 浏览器 UA 200 + 页内资源计时真实传输 0.5–2.8s + 同 Key 同机制 vec_w 同浏览器实渲 44 张）；像素级渲染因 IAB 隐藏页冻结解码未能直接取证，待用户可见浏览器复核。UI 内联源条几何：桌面 segmented 正下方（top 55.5 ≥ 底边 49.5）右对齐；手机 390 视口循环按钮正下方、全入视口无溢出。
  - **顺带修复既有缺陷（走查中抓到）**：header 右簇 `shrink-0` 阻止收缩使 `flex-wrap` 永不触发——355px 视口下「切换底图」右缘 410px、影像源按钮右缘 563px 均在视口外（此前走查未覆盖该按钮故未暴露）；改 `min-w-0` 后手机三行排布全入视口、面板 fits，桌面 1280 单行无变化。**教训：`shrink-0` 与 `flex-wrap` 是互斥意图；工具栏类改动必须验证新增控件的窄视口位置。**
  - 走查环境坑（新增）：① 天地图瓦片接口按 **User-Agent 拒非浏览器请求**（curl 默认 UA → 403「Key权限类型为:浏览器端」code 301012，带浏览器 UA 即 200）——瓦片可达性验证必须带 `-A "Mozilla/…"`；② **IAB 隐藏页冻结跨域图像解码**（`.leaflet-tile-loaded`=0、naturalWidth 不就绪，但资源计时可见真实网络传输；同源 fetch 不受影响；`visibility.set(true)` 拉不起被遮挡主窗口）；③ 跨域瓦片 `encodedBodySize/transferSize` 恒 0（无 TAO 头），不能判成败；④ 手机循环按钮与桌面 segmented 同名「卫星」——页面内 `el.click()` 按 DOM 序会先命中循环按钮，必须限定 `div[class~="md:flex"]` 容器内点击。
  - 文档：DEVELOPMENT.md（§2.1/§2.2/§6.2/§7.15 新增/§8）已同步。
- **区域标记（2026-11-04，用户立项：城市机位之外标记大范围自然风光目的地）**（typecheck ✅ · 测试 160/160 ✅ · build ✅ · IAB 隔离服务实机走查 ✅）：
  - **理念与命名**：城市机位 = 精确到楼的 POI；新标记 = 大范围自然风光（景区/徒步路线/起点）的 AOI 语义。**双职责**——标记职责（收藏想去的地方）+ 规划职责（点位分布本身即信息：看散布形成地理骨架、配合参考线量两地面距/方位排动线）。名称拍板「**区域**」（GIS 的 POI/AOI 对偶）。
  - **架构决策**：复用 spots 实体加 `kind: 'spot' | 'area'`，不做独立表——样张/标签/备注/回收站/备份/搜索/导出全部免费复用；区域对机位是**减法**（无朝向/焦段/FOV，字段本可空，现有降级路径直接走）；「区域↔机位」互转 = PATCH 一个字段；独立实体会让基础设施双份且两者无法同屏。**契约**：`SPOT_KINDS` 单一来源（shared/types.ts）、`SpotCreateInput.kind` 可选（缺省 spot）、`SpotDTO.kind` 必返、`FilterQuery.kinds` → `?kinds=`（与 visitStatuses 同构：选中 OR、空/双全选不筛、与其他条件 AND）。**DB**：`kind TEXT NOT NULL DEFAULT 'spot'`（PRAGMA+ALTER 第五用，存量行天然全是机位零回填）；`normalizeSpotKind` 容错。
  - **UI 全拍板落地**：类型筛选进 FilterBar（两枚多选 chips，不做独立视图开关），**状态统计跟随类型筛选联动**（仅区域时统计即区域口径）；区域 marker **圆形保留 + 青绿双峰剪影**（`--color-area: #2dd4bf` 一处可换色相，7.16 预览页备选 B 湖青/C 苔绿）；**名称 pill 常显可开关、默认关**（工具栏「区域名称」按钮，墨黑底白字挂 marker 下方、pointer-events:none，空名/回收站不显示）；表单类型二选一 + 区域隐藏朝向/焦段（纯隐藏数据保留）；新建区域用 `/api/geocode/reverse` **预填地名**（空名静默跳过）；详情 AREA 徽标 + 「转为机位/区域」；卡片区域徽标 + 山形占位、无朝向行；**区域不参与聚合**（`SpotLayer` 按 kind 分流，区域独立逐点渲染永不进聚合输入；后路 = `clusterSpots` 输入本就是 Spot[]，将来喂进去即可）；高德导出含区域（描述「【区域】」前缀、空名兜底「未命名区域」、颜色沿用状态色）。
  - **走查记录（3031 隔离服务 + 临时数据目录，3 机位 + 3 区域种子含空名与软删除）**：API 双轨（POST kind 缺省/显式、`?kinds=area` 筛选、互转 PATCH 落库）✅；区域盘 rgb(45,212,191) 30×30 双峰 path、机位金色盘逐像素无变化、区域不进聚合 ✅；名称开关（aria-pressed + 青色激活态 + 仅具名区域出 pill + 不挡交互）✅；类型 chips「机位·3/区域·2」+ 点区域后命中 2/共 5、地图 spot 0/area 2、**状态计数当场切区域口径（未去·1/去过·0/已出片·1）** ✅；详情隐藏朝向/焦段/FOV、SUN 保留 ✅；互转开编辑表单补字段 ✅；reverse 预填（山区空名静默跳过、城市坐标返回「交通银行 · 郑州市」）✅；回收站暗红盘+X 13px、恢复青绿+徽标+撤销 ✅；手机 390×844 无溢出、新按钮入视口、pill 完整 ✅；截图目检天地图底图渲染正确 ✅。
  - **走查环境坑（本轮新增）**：① `node_repl` 的 VM 沙箱**没有全局 `fetch`**——接口断言要么用页面上下文 `tab.playwright.evaluate(fetch)`（同源可用），要么走 `node` 子进程；② 抽屉内「筛选」与 header「筛选」按钮同名——页面内 `el.click()` 按 DOM 序会命中 header 那个，要限定在 `p`（"全部 N 个机位"）容器内找；③ 筛选 chips 在 DOM 中出现两份（桌面隐藏列 `max-md:hidden` + 手机抽屉两个 `filterAndList` 实例），断言时注意去重；④ 地图合成 click 放置取点仍可用（`MouseEvent` 派发到 `.leaflet-container` 中心）。
  - 文档：DEVELOPMENT.md（§2.2/§5/§6.1/§6.2/§7.16 新增）已同步。
- **探索机位（2026-11-08，用户立项：地图探索时的待确认点位）**（typecheck ✅ · 测试 166/166 ✅ · build ✅ · API 端到端 + IAB 实机走查 ✅）：
  - **立项与拍板（2026-11-08）**：对着地图探索时仅看底图难以判断点位「有没有东西可拍、是否如预想」，需要一类可与已确认机位区分、可后续转正的点位。用户拍板：数据模型 **A 方案独立布尔 `isExplore`**（正交于 kind，不扩 `SPOT_KINDS`）；图标**紫色 + 仅改颜色不加虚线**；**仅机位可勾**（区域不提供）；加筛选；转探索时前端确认 + 服务端强制未去；标签满 20 跳过；**不做**详情快捷转正按钮（只走编辑页取消勾选）；导出加【探索】前缀。计划先落文档并单独提交（`docs: 登记探索机位实施计划与全部拍板项`）。
  - **契约先行**：`Spot.isExplore: boolean`、`FilterQuery.explore?: boolean`、`EXPLORE_TAG='探索转入'` 单一来源（shared/types.ts）；`SpotCreateInput.isExplore: z.boolean().optional()`、`SpotDTO.isExplore`、`parseSpotsQuery/spotsQueryToString` 支持 `?explore=1`（shared/api.ts）；`FilterableSpot` 加字段 + `spotMatchesQuery` AND 判断（shared/filter.ts）。
  - **DB/服务端**：`is_explore INTEGER NOT NULL DEFAULT 0`（PRAGMA+ALTER 第六用，零回填）；`mappers` 映射 `row.is_explore === 1`；POST 时 `kind='area'` 强制 false、探索态强制 `unvisited`；PATCH 三条服务端约束——目标为区域强制清除探索、目标为探索强制未去（即使显式传 visited/shot）、探索显式 1→0 且目标为机位时自动合并「探索转入」标签（去重、`MAX_TAGS=20` 跳过）；GET 支持 `?explore=1` 筛选。
  - **客户端**：SpotForm 在类型=机位时显示「探索机位」复选框（区域隐藏），已有 visited/shot 时勾选需内联二次确认（保存会重置未去），`SpotFormDraft` 透传；SpotDetail 紫色「探索」徽标 + 状态只读「未去（探索中，转正后可标记）」，**无快捷转正按钮**；SpotCard 紫色「探索」徽标；FilterBar 类型行加「探索 · N」chip——**与机位/区域同层多选 OR**（机位=正式机位不含探索，三 chip 计数互斥；2026-11-08 用户反馈修正：初版实现为叠加 AND，导致「机位+探索」只剩探索）；App `kindCounts` 排除探索、`exploreCount` 单独计数，`hasFilter`/`filterCount` 跟随，转正成功后 flash「已转为正式机位，并添加标签「探索转入」」（标签满 20 时不提示标签）。
  - **图标**：`--color-explore: #a78bfa`；`spotIcon` 追加 `is-explore` 类；CSS 圆盘底色/选中环/选中辉光用紫色，形状与方向层零改动，规则写在 `is-deleted` 之前保证回收站暗红盘优先。
  - **导出**：`amapDescription` 在【区域】之后追加【探索】（互斥，探索仅机位）；转正后「探索转入」自动进标签行。
  - **测试**：filter +1（explore AND）；spots 契约 +4（POST 缺省/显式且强制未去/区域强制 false、`?explore=1`、PATCH 强制未去+转正标签去重+满 20 跳过、转区域清除探索）；amapExport +1（【探索】前缀）；老库迁移断言 `is_explore=0`；166/166 全绿。
  - **走查记录（3042 隔离服务 + 临时数据目录；真实 data/ 未动）**：API 全链路 13 项 PASS（POST 默认/显式、区域强制 false、筛选、转正标签与去重、强制未去、满 20 跳过、转区域清除、导出 attachment+zip 魔数、DB 列值）；xlsx 解包断言描述含【探索】✅；IAB 实机——地图 marker 三种底色 `rgb(245,179,43)` 金 / `rgb(45,212,191)` 青绿 / `rgb(167,139,250)` 紫 ✅；筛选 chip「探索 · 1」→ 命中 1/共 5、地图仅 1 枚紫盘、卡片探索徽标 ✅；详情「探索」徽标 + 状态只读、无状态按钮 ✅；编辑表单复选框已勾选、区域表单不渲染 ✅；取消勾选保存 → marker 变金、`探索 · 0`、详情出现「探索转入」、flash 正确 ✅；手机 390×844 无横向溢出、抽屉内筛选 chip 可见（154–213px）✅。
  - **已知取舍**：探索机位仍参与聚合，低缩放级别会被金色数字盘覆盖颜色（v1 接受，如反馈需要再加混合簇角标）；筛选是**三类同层 OR**（机位=正式机位，不含探索），不是「探索作为子集叠加」。
  - 文档：DEVELOPMENT.md（§2.2 行改交付、§5 列、§6.1 参数、§6.2 DTO、§7.17 补走查记录）已同步。
- **筛选工作区总开关（2026-11-08，方案 B，用户拍板）**：顶部「筛选」按钮从「只管面板」改为**面板 + 结果列表的总开关**——桌面 `filterAndList(false)` 的列表条件去掉 `hasFilter`（关闭后即使筛选生效也一起收起）；手机端按钮改用 `matchMedia('(max-width: 767px)')` 分支，点筛选直接 `setDrawerOpen(true)+setFilterOpen(true)`，再点两者一起关闭。**筛选条件保留、地图继续按条件过滤**（按钮金高亮+条件数角标），回收站模式仍强制显示列表（批量操作）。仅改 `App.tsx`，零契约零 DB；走查覆盖桌面开关/地图选中、手机抽屉开关、回收站例外。见 DEVELOPMENT.md §2.1。
- **焦段范围筛选（2026-11-08，用户反馈改造）**：目标从「单值 + 对称 ±10/20/30%」改为**范围 [最广, 最长]**，容差**只放宽最长端**且为**自定义百分比**（0–100%，如 10%：28–75 → 28–82.5；0/留空=不放宽），最广端不放宽（不够广拍不到，裁切救不了）；匹配仍是**两区间有交集即命中**（用户拍板：35–75、28–200 都算命中）。契约 `FilterQuery.focal`/`focalTolerance` → `focalMin`/`focalMax`/`focalMaxTolerance`（两端都填才生效，反向录入自动交换，`focalMaxTolerance` 为 0–1 小数、缺省 0）；`focalQueryRange` 改为只放大上限（>100% 收口到 100%），`spotMatchesQuery` 走原 `rangesOverlap`；FilterBar 单输入 → 双输入 + 「最长 + [N] %」自定义输入（留空/0=不放宽，两端未填齐时禁用；旧默认 ±20% 与 20% chip 空转一并移除）；App `hasFilter`/`filterCount` 按「两端都填」计 1 条。零 DB 零新依赖。**走查（3047 隔离服务 + 临时目录，8 个种子机位）**：28–75 留空/0 → 4 命中（24–70 / 28–75 / 28–200 / 35–75），24–26 / 76–200 / 83–200 / 无焦段不命中 ✅；输入 10% → 5（76–200 进入 28–82.5），20% → 6（83–200 进入 28–90），清空 → 4 ✅；反向 75/28 同结果 ✅；单端留空 → 全部 8 个 + 提示 + 容差输入禁用 ✅；手机 390×844 双输入（25–203px）+ 容差输入（246–302px）全入视口、无溢出 ✅。
- **焦段筛选·定焦目标模式（2026-11-08 用户澄清）**：FilterBar 的「定焦」复选框是把**目标焦段收为单值**（`focalMin=focalMax`，查询区间 = 单值 + 最长端容差），**不是筛掉变焦机位**；勾选时沿用最广端数值（28–75 → 28），取消后恢复两输入（50/50 可再改最长端）。无新增契约字段。走查（3049 + 8 个变焦/不同焦段 + 3 个定焦种子）：范围 28–75 → 5；勾定焦沿用 28 → 3；改 50 → 5（**变焦 24–70 命中**，证明不是筛定焦机位）；取消 → 两输入 50/50；手机 390×844 单输入与复选框入视口无溢出 ✅。
- **UI 文案精简 + 导出说明收纳折叠（2026-11-29，用户反馈三类累赘文案，拍板：开关类提示只留「名称：开/关」、地图类直接删除、说明全部收纳）**：①工具栏悬停提示（原生 title）瘦身——聚合「聚合邻近机位：开/关」（删「缩小地图时合并标点」）、区域名称「：开/：关」（删常显名称说明）、参考线激活/未激活统一「参考线：开/：关」（原长句操作说明删除）、导出「导出机位」（与 aria-label 一致）、天地图底图档 title 属性删除（可见文本自明）、SatSourcePicker 删 `SOURCE_HINT` 与 title（Esri/天地图影像悬停不再出字）；②FilterBar 区块标题去括号说明——类型/拍摄状态/朝向/标签去尾巴，焦段标题三元改「焦段」/「焦段范围（mm）」（单边填写时已有「两端都填才生效」条件提示兜底）；chips 上的 title 与「关键词（名称 / 备注）」未点名不动；③ExportPanel——「生成并下载」按钮改全宽居中（`w-full justify-center` py-2.5），模板字段说明 + 上传/查看/重复导入三段帮助块收纳为「模板与使用说明」点击展开折叠区（`showNotes` state + `aria-expanded` + chevron 旋转，默认收起）。零契约零 DB 零新依赖。**走查（3050 隔离服务 + 临时目录，4 种子）**：title 新文案 DOM 断言（聚合双态/区域名称双态/参考线关态/导出、天地图档 title=null）✅；FilterBar 标题六处（类型/拍摄状态/关键词保留/朝向/焦段范围（mm）/标签）+ 勾定焦切「焦段」✅；导出面板默认收起 → 展开四段全可见（wia.amap.com 链接在、chevron rotate-90）→ 再点收起、按钮 460px 全宽=容器宽 ✅；手机 390×844 无横向溢出、工具栏 11 按钮全入视口、面板按钮全宽 ✅；dist 产物 grep 旧文案 11 项清零 + 新文案 6 项存在（天地图档/影像源 title 无 Key 环境不渲染，以产物字符串兜底）✅。走查坑重演：IAB 页面被自动重载清零状态一次，改用单轮 async evaluate 连续完成全部交互断言。
- **GitHub 开源仓库准备（2026-11-29，用户立项：仓库将公开用于求职展示）**：`.gitignore` 补忽略 `.zcodeignore`（会话产物）；添加 MIT LICENSE（版权 fengyuan404）；分支 `master`→`main`；**全部 67 个历史提交的作者/提交者邮箱由 QQ 邮箱重写为 GitHub noreply**（`198517451+fengyuan404@users.noreply.github.com`——QQ 邮箱前缀即 QQ 号，公开仓库会暴露），git filter-branch 重写保留全部提交日期/条数/内容（贡献绿格子关联不受影响），refs/original 删除 + reflog 过期 + `gc --prune=now` 确保旧邮箱对象本地无残留；另发现 9 月两个提交（efc7efb/aab043d）误将 `.zcode/plans/` 会话计划文档跟踪入库（内容为纯技术计划、无个人数据），filter-branch 从全历史清除 + 强推覆盖远端；上传前预检确认 data/backups/.env 全历史零入库、天地图 Key 仅存环境变量零硬编码。无功能变更，测试 168/168 ✅。
- 视觉验证方式：ZCode 内嵌浏览器（IAB）实测截图，见下"已知问题"的自动化注意点。

### 已知问题 / 技术债

- ~~photos 上传冒烟测试偶发失败~~ 已定位修复（V2-2 期间）：nanoid 字母表含 `-`/`_`，测试正则误用 `\w{8}`（约 22% 概率不匹配），并非并发争用；已改为 `[A-Za-z0-9_-]{8}`，三轮全量稳定。**经验：断言 nanoid 时必须用完整字母表。**
- **tsx watch 在 concurrently 下启动即停摆（2026-10-15 实锤并已绕开）**：`tsx watch` 4.23.13 被 concurrently 9.2.4 包住时，其受管子进程在执行任何业务代码前就静默停摆（零输出、零 socket、CPU 近零），API 半边永远起不来而 vite 正常——**真实 PowerShell 终端同样复现，旧记载「仅无 TTY 沙箱会挂、真实终端正常」已作废**。逐层对照实验锁定病灶：纯 tsx / 裸 tsx watch / `pnpm dev:server` 单独跑全部正常，唯 `pnpm dev`（concurrently 全链路）复现；lockfile 未变，触发点是工具链/环境漂移而非仓库改动。绕开：`dev:server` 已改为 `node --import tsx --watch src/server/index.ts`（Node 原生 watch + tsx loader，保留改代码自动重启），`pnpm dev` 全链路实测恢复。排障套路：隔离数据目录 + 独立端口（`SHUTTERMAP_DATA_DIR` + `PORT`）逐层起服务对照。
- IAB 自动化注意点：Playwright `click` 在该内嵌浏览器经常因可操作性检查超时（`fill`/`press` 正常、`cua.click` 坐标点击与页面内 `el.click()` 正常），自动化时优先用后者；后台标签页重新激活时可能整页重载（状态归零），属环境行为非应用缺陷。**IAB 窗口被遮挡/最小化时 `document.hidden=true`，Chromium 冻结 rAF——Leaflet 动画缩放（zoomOut/flyTo）全部停在起点且 `zoomend` 不触发，页面看起来"点不动"；判定方法：evaluate 里 rAF 探针 + `map.setZoom(z, {animate:false})`（同步 `_resetView` 路径）绕过动画验证逻辑。**页面内 `el.click()` 对 React 合成事件偶发不触发（同会话同按钮时灵时不灵），关键交互用 `cua.click` 坐标点击。**合成拖动事件必须派发到真实元素（`document.body`），绝不能派发到 `document`——Leaflet Draggable 会 `addClass(e.target)` 抛异常导致 dragend 静默不触发（2026-10-16 ⑦ 走查实锤）。****React fiber 反查 map 实例（2026-10-25 徽标 v2 走查新增，受控缩放的标准通道）**：页面没有全局 map 句柄且缩放按钮点击会冒泡污染参考线状态——用 `.leaflet-container` 的 `__reactFiber$` 键遍历 fiber 树，查 `pendingProps.value._container === div`（react-leaflet v4 的 ContextProvider value 就是 map 实例），挂 `window.__smMap` 后 `setZoom(z,{animate:false})`、`containerPointToLatLng`（数值闭环反算）全可用；合成 `dblclick` 不触发 Leaflet DoubleClickZoom，不能当缩放手段。**
- cmd shell 下 curl 传中文会 GBK 乱码——测试 JSON 接口时用纯 ASCII 数据或写临时文件；cmd 无 `$(...)` 命令替换。
- Node 25 为非 LTS，better-sqlite3/sharp 依赖预编译绑定（当前 v13.0.3 / v0.33.5 可用）；若日后升级 Node 出问题，优先怀疑原生模块 ABI。
- react-leaflet 锁 v4（React 18 兼容；v5 需 React 19，升级需连 React 一起升）。
- pnpm 11 偶发把刚 `pnpm add` 但 lockfile 未及写入的包在校验时回滚（出现过一次 vite-plugin-pwa），重跑 `pnpm add` 即可；确认 `package.json` + `pnpm-lock.yaml` 同时含该包再继续。
- 沙箱后台 shell 里 taskkill 常被拒绝（Access denied）：父会话遗留的孤儿 node 进程可能占住 3001/5173 端口且沙箱杀不掉——验证时用 `PORT=xxxx pnpm start` 换端口起服务绕开；用户在自己终端 `taskkill /pid <pid> /f` 或重启即可清掉。

---

## 4. 下一阶段开发内容（当前任务队列）

> **MVP + V2-1/2（网页备份、回收站）已全部交付。** 当前任务队列见下（2026-09-29 用户定稿顺序，对应 DEVELOPMENT.md §2.2 前四行）；其余 V2 候选按需排期。

### 当前任务队列（2026-09-29 定稿，按序逐个执行，顺序不可调换）

> 流程：每项 = 一个独立提交；开工前先向用户出实施计划（契约改动清单 / DB 迁移方式 / 涉及文件 / 测试更新点 / 实机走查步骤），标「拍板」的决策点经用户确认后才动手；实现遵守铁律 3/5/6，完成经真实浏览器走查验收后提交并同步两份文档，再进入下一项。

- [x] **① 机位多方位**：一个机位可记录多个拍摄朝向。契约 `directionDeg: number|null` → `directionsDeg: number[]`（空数组=未记录，先改 shared/api.ts）；DB 加列存 JSON + 老数据迁移（老单值 → 数组首元素，沿用 deleted_at 的 PRAGMA+ALTER 模式）；`shared/filter.ts` 朝向筛选改「任一方位命中」、`shared/sun.ts` 的 `bestLightTime` 改收数组；客户端全链路跟随（SpotForm 罗盘拨一次加一个 + chips 增删、SpotCard/SpotDetail 展示、MapView marker、FovLayer 每向一锥且焦段勾选统一生效、App）；现有断言单值 directionDeg 的测试全部跟随。**拍板项**：最佳光线=任一朝向对准太阳即算（推荐）｜marker 画全部箭头呈扇形（推荐）｜方位上限 8（推荐）。——**2026-09-29 已交付**（拍板项全按推荐落地，见 §3 明细与 DEVELOPMENT.md §7.2）。
- [x] **② FOV 锥长自定义**：锥长改为机位属性 `fovLengthM`（nullable，单位米，null=默认值），**固定不随地图缩放变化**——用户明确要求砍掉现有「随视野自适应」行为（届时改写 §7.11 锥半径规则）；详情 FovSection 加数值输入 + 快捷档。**拍板项**：默认 500m（推荐）｜每机位字段而非全局设置（推荐，不同机位有效视距天然不同）。——**2026-10-15 已交付**（拍板项全按推荐落地，见 §3 明细与 DEVELOPMENT.md §7.11）。
- [x] **③ 机位拍摄状态三态**：`visitStatus: 'unvisited' | 'visited' | 'shot'`（未去/去过未出片/已出片），解决「机位多了做拍摄计划不知选谁」；DB 列默认 unvisited 零迁移；FilterBar 三态单选组 + 详情一键切换 + 卡片徽标；**状态一律手动标记，绝不从样张数量推导**（样张可能是参考图）；地图 marker 不动（已金/红/绿三重语义，防过载）。**拍板项**：顶部统计行「未去 X · 去过未出片 Y · 已出片 Z」要不要——**2026-10-15 用户拍板：做，但只在筛选模式下显示**（不做常显）。——**2026-10-15 已交付**（统计与单选筛选合并为筛选面板顶部的计数 chips，随面板呈现满足拍板；见 §3 明细与 DEVELOPMENT.md §7.12）。**2026-10-21 迭代：筛选状态改多选（`visitStatuses[]`，选中 OR），见 §3 明细。**
- [x] **④ 地图参考线工具**：三点一线定位辅助——工具栏开关 → 地图点两点成虚线、两端点可拖微调、线中点显示罗盘方位角（可反查朝向录入对错）；**会话级不落库、零契约**；扩展项「第二条线 + 两线交点高亮 + 交点一键建机位」（两直线求交纯函数进 shared/）。**拍板项**：交点建点首版做不做——**2026-10-15 用户拍板：首版不做**（首版范围 = 单线 + 方位角 + 端点微调；两线/交点扩展整体留待后续反馈）。——**2026-10-15 已交付，同日按用户反馈 v2 迭代**：移除方位角展示、改为多条线连续绘制、端点自由拖动、红色实线（见 §3 明细与 DEVELOPMENT.md §7.13）。

### 优化迭代队列（2026-10-16 用户提出，按序执行）

> 三项均为对已交付功能的体验优化，零契约零 DB（纯前端 + shared 纯函数）；每项一个独立提交，开工前出实施计划、拍板项经确认，走查验收后同步两份文档再进下一项。

- [x] **⑤ 多方位机位标点图标优化**：现状 `MapView.spotIcon` 给每个朝向画一枚全尺寸深色箭头（SVG `rotate(d 12 12)`），多方位（上限 8）时箭头相互叠压成团难辨。方向：区分主次——**录入顺序第一个为「主箭头」保持全尺寸，其余箭头缩小（约 60–70%）+ 降不透明度，呈花瓣/扇形排布**；备选形态：圆盘角标「×N」+ hover/选中展开。仅改 `spotIcon`（+index.css），零契约零 DB。**拍板项**：图标形态（推荐：主箭头 + 次箭头缩小淡化）｜主箭头定义（推荐：录入顺序第一个）。——**2026-10-19 已交付**（拍板项全按推荐落地：第 1 朝向全尺寸、其余 scale 0.65 + opacity 0.5；见 §3 明细）。**同日 v2 反馈迭代：次朝向改为外圈方位刻度（用户反馈缩小箭头看不出多机位），见 §3 明细。**
- [x] **⑥ FOV 锥长滑块**：FovSection 在数值输入 + 快捷档之外增加**拖动滑块**改锥长提效。量程沿用契约 10–10000m，建议**对数刻度**（t∈[0,1] → round(10^(1+3t))，10m 附近精调、10km 粗调，线性滑块在低段几乎不可用）；滑块 / 数值输入 / 快捷档三向联动；拖动即时改锥长（建议 ~150ms 节流 PATCH，change/松手兜底提交）；换算纯函数（`sliderToFovLength` / `fovLengthToSlider`）进 shared 带单测。**拍板项**：刻度（推荐对数）｜提交时机（推荐节流即时 PATCH，松手兜底）。——**2026-10-19 已交付**：提交时机按推荐落地；**刻度用户拍板为线性**（未采纳对数推荐，低段精调依赖数值输入/快捷档；日后想换对数只需改两个纯函数）。
- [x] **⑦ 参考线延伸线**：在已画线段的一端沿「该端点背离另一端」的射线方向延伸出**延伸线**（建议红色虚线/降透明度区分主线），延伸线尾点可拖但**被约束在射线上**——拖动时把指针位置投影到射线并 clamp ≥0（只能改变延伸长度、不能改变方向），服务三点一线看延长线对准什么。交互建议：每条线段两端各可独立延伸（端点旁延伸手柄或双击端点切换）；主线端点拖动时延伸线起点/方向实时跟随，尾点保持延伸长度重新投影；再次操作可移除延伸线，「结束参考线」全清。投影纯函数 `projectPointOnRay`（点→射线投影 + clamp）进 shared 带单测；RefLineLayer 为 v3 命令式架构，延伸线图层并入其命令式 store（尾点 marker 拖动回调内做投影约束，零 React 参与）。**拍板项**：每线段延伸线数量（推荐两端各至多一条）｜主线端点移动后尾点行为（推荐保持延伸长度重新投影）｜延伸线样式（推荐红色虚线）。——**2026-10-19 已交付**：数量/交互/尾点行为按推荐落地（双击端点切换创建/移除），**样式用户定制为「红色虚线但不降透明度」**（仅以虚线区分主线）；见 §3 明细。

- [x] **⑧ 多方位标点图标 v3（方案 A「表盘刻度」）**：优化队列⑤ 的第三轮反馈迭代。2026-10-21 先出可视化对比（现状 / A 表盘刻度 / A+ 内箭头+外刻度 / B1 全外圈 / B2 花瓣 / C 罗盘环），确认根因是「方向信息被关在 30px 盘内 15px 画布的圆心（r 1.75–4.63px）」；用户拍板 **A**：方向层改整盘 30px（`viewBox 0 0 30 30`），主箭头保持 8.1px 原尺寸（同日反馈取消放大），次朝向刻度移到盘沿（r 8.8–12.4px、2.6px 圆头、墨黑不降透明度）；`iconSize/anchor`、选中取景环、恢复徽标、聚合盘、回收站 X、无朝向圆点全部不动。仅改 `MapView.spotIcon` + `index.css` 一条尺寸规则，零契约零 DB 零依赖。——**2026-10-21 已交付**（DOM 走查见 §3 明细；IAB 截图通道本轮超时，以预览页截图 + DOM 几何双轨验收）。

### 机位导出队列（2026-10-25 用户立项「方案 C：无服务器外出查看机位」，amap 先行）

> 背景：用户没有多余服务器与合适网络做 Tailscale 在线方案，改走「导出→上传高德」离线路线；可行性已真机验证（见 §3 明细），按「先验证后开发」执行，每项一个独立提交。

- [x] **①a 服务端导出（amap xlsx）**：契约 `GET /api/export?format=amap`（ids/folder 参数）+ `shared/gcj02.ts` 输出端坐标转换 + `services/zip.ts` 自研 zip + `amapExport.ts` 官方模板填数（`assets/amap-template.xlsx` 入库）+ 契约冒烟 + SW 排除 `/api/export`。——**2026-10-25 已交付**（见 §3 明细与 DEVELOPMENT.md §7.14）。
- [x] **②a 前端导出面板**：工具栏新增「导出」按钮 → ExportPanel Modal（范围 = 当前筛选命中 N / 全部 M 二选一、文件夹可编辑默认 `ShutterMap`（拍板不带日期）、格式 amap；下载走 fetch+blob 便于错误提示）；回收站模式下固定「全部未删除」；IAB 走查（含 390px 手机视口）后交付。——**2026-10-25 已交付**（见 §3 明细与 DEVELOPMENT.md §7.14）。

### 区域标记队列（2026-11-04 用户立项，设计与全部拍板项已定稿）

> 背景：城市机位「精确到楼」之外，需要标记**大范围自然风光目的地**（景区/徒步路线/起点）——双职责：标记职责（收藏想去的地方）+ 规划职责（看点位分布排旅行动线，配合参考线量两地面距）。架构拍板：**复用 spots 实体加 `kind` 字段**（独立实体会让样张/回收站/备份/导出全部双份，且区域与机位无法同屏）；名称拍板「区域」（对偶 GIS 的 POI/AOI）。设计全文见 DEVELOPMENT.md §7.16。

- [x] **① 区域标记 v1（全链路，单项一个提交）**：契约先行（`SPOT_KINDS`/`kind`/`kinds` 筛选，语义与 visitStatuses 同构 OR）→ DB `kind` 列（PRAGMA+ALTER 第五用，存量行自动 spot 零回填）→ 服务端 POST/PATCH/GET 筛选 + amapExport 区域分支 → 客户端（FilterBar 类型 chips 多选 + 状态统计联动、表单类型二选一 + 区域隐藏朝向/焦段/FOV + reverse geocode 预填地名、详情/卡片徽标 + 互转按钮、名称标签工具栏开关默认关）→ 地图（`spotIcon` 青绿圆盘 + 双峰剪影、名称 pill、SpotLayer 区域独立通路聚合留后路）。**已拍板项**：类型筛选进 FilterBar 不做独立视图开关｜名称标签默认关带开关｜区域复用三态状态｜v1 不聚合留后路｜半径圆不做｜高德导出包含区域（【区域】前缀）｜图标圆形+双峰（色相经预览页比选）｜reverse geocode 预填地名。——**2026-11-04 已交付**（见 §3 明细与 DEVELOPMENT.md §7.16）。

### 探索机位队列（2026-11-08 用户立项，设计与拍板项已定稿）

> 背景：对着地图探索新机位时，仅看底图难以判断点位「有没有东西可拍、是否如预想」——需要一类与已确认机位区分、可后续转正的「待确认点位」。**范围拍板：仅机位（`kind='spot'`）可勾选，区域不提供**。设计全文见 DEVELOPMENT.md §7.17。

- [x] **① 探索机位 v1（全链路，单项一个提交）**：契约先行（`Spot.isExplore` / `SpotCreateInput.isExplore` / `SpotDTO.isExplore` / `FilterQuery.explore` + `?explore=1`）→ DB `is_explore INTEGER NOT NULL DEFAULT 0`（PRAGMA+ALTER 第六用，零回填）→ 服务端（POST/PATCH 目标为探索态时强制 `unvisited`；PATCH 1→0 自动补「探索转入」标签，去重、满 20 跳过；GET 筛选）→ 客户端（表单仅机位显示复选框 + Draft 透传、详情紫色徽标 + 状态只读且**不做快捷转正按钮**、卡片紫色徽标、FilterBar「探索 · N」与机位/区域同层多选 OR）→ 地图（`--color-explore: #a78bfa` 紫色圆盘，**仅改颜色不加虚线**）→ 高德导出描述加【探索】前缀。**已拍板项**：数据模型用独立布尔字段 A 方案｜紫色仅改颜色不加虚线｜仅机位可勾｜加筛选｜转探索时前端确认 + 服务端强制未去｜标签满 20 跳过｜不做详情快捷转正按钮｜导出加【探索】前缀。测试：filter +1、spots 契约 +4、amapExport +1、老库迁移断言；走查见 DEVELOPMENT.md §7.17。——**2026-11-08 已交付**（见 §3 明细与 DEVELOPMENT.md §7.17）。**同日筛选语义修正**：机位/探索/区域改为同层多选 OR（机位=正式机位不含探索），修正「机位+探索只剩探索」。

### V2 候选队列（§2.2，按需启动）

- [x] 太阳方位/黄金时刻：suncalc，选定日期展示日出日落方位线、黄金/蓝调时刻，按"最佳光线时间"排序——**2026-09 已交付**（用 suncalc v2，见 §3 明细与 DEVELOPMENT.md §7.10）。
- [x] FOV 锥形可视化：从机位沿朝向画扇形（2·atan(36/2f)），Leaflet SVG 覆盖物——**2026-09 已交付**（选中显示 + 焦段区间两端可勾选叠加，见 §3 明细与 DEVELOPMENT.md §7.11）。
- [ ] GeoJSON 备份/迁移：`/api/export?format=geojson` + `/api/import`（导出路由已随 amap 格式落地（§7.14），geojson 格式与 import 仍待实现；与本地备份的分工见 §7.6）。
- [ ] 分享单机位：只读分享链接/二维码（Tailscale 部署下外部分享价值存疑，先缓）。
- [ ] 结构化"最佳时机"字段（季节/时段/潮汐）与筛选。
- [ ] HEIC 服务端转码评估（浏览器 canvas 或 libheif，§7.4）。
- [x] 天地图影像档（img_w+cia_w，带中文注记的卫星图）：底图注记粒度天花板（小区楼栋号任何栅格图源都没有）的补位方案，接入成本与矢量档相同；与「搜小区名→飞过去→影像核对」工作流配套。——**2026-10-25 已交付**：并入「卫星档影像源切换器」（Esri 现行/天地图影像/EOX s2cloudless 三源切换，见 §3 明细与 DEVELOPMENT.md §7.15）。

### 使用反馈驱动的待打磨项（已知但不阻塞）

- [ ] EXIF 解析目前无带 EXIF 的夹具单测（sharp 难写 ExifIFD），靠真实照片验证；发现解析问题优先补 `services/exif.ts` 的 case。
- [ ] 地图视野无"回到我的机位"总览按钮（FitBounds 只在首次数据到达时触发）。
- [ ] SpotCard/详情无"距离我多远"（可配合 Geolocation 计算）。
- [ ] 上传无逐张进度条（当前整批 loading 态），大图批量上传体验可再细化。
- [ ] 自定义缩放按钮未做 `stopPropagation`（队列② 走查发现，2026-10-15 登记）：点击「放大/缩小/定位」会冒泡为地图空白点击 → 取消当前选中（详情/FOV 锥消失）；修复方向：MapControls 容器加 `L.DomEvent.disableClickPropagation`。**2026-10-25 走查实锤恶化场景（更紧急）**：参考线工具开启时按钮 click 冒泡会被参考线拾取接管——自动化 `el.click()`（clientX/Y=(0,0)）6 次缩放按钮点击产出 3 条零长线，真实鼠标点击缩放按钮也会在按钮位置放点/画线；修复同上。

---

## 5. 开发与验证命令

| 命令 | 作用 |
| --- | --- |
| `pnpm install` | 安装依赖（Windows x64 下 better-sqlite3/sharp 有预编译包） |
| `pnpm dev` | 同时启动：Hono API `http://localhost:3001`（Node 原生 watch + tsx loader，改代码自动重启）+ Vite `http://localhost:5173`（/api、/media 自动代理） |
| `pnpm typecheck` | TypeScript 全量严格类型检查（**提交闸门**） |
| `pnpm test` | Vitest：shared 纯逻辑单测 + 接口契约冒烟测试（**提交闸门**） |
| `pnpm build` | 构建前端产物到 `dist/` |
| `pnpm start` | 生产模式单进程：3001 端口托管 API + `dist/` 静态 + `/media/` 图片 |

- 运行时数据全部在 `data/`（`shuttermap.db` + `media/`），整目录拷贝即全量备份；已在 .gitignore 中。
- 测试隔离：服务端测试通过环境变量把数据目录指到临时目录，绝不读写真实 `data/`。

---

## 6. 目录结构速览

```
D:\ShutterMap\
├─ AGENTS.md                  # 本文件（每次改动后更新）
├─ docs/DEVELOPMENT.md        # 设计唯一依据
├─ index.html                 # Vite 入口
├─ src/
│  ├─ client/                 # React SPA（App.tsx + components / hooks / lib）
│  ├─ server/                 # Hono（index.ts 入口、routes/、services/、assets/、db.ts）
│  └─ shared/                 # ★ api.ts 契约（两端唯一依赖）、types.ts、filter/compass/cluster/sun/fov/geo/gcj02.ts
├─ data/                      # 运行时数据（不入库）
└─ vite.config.ts
```

---

## 7. 关键设计决策速记（细节以 DEVELOPMENT.md 对应章节为准）

- **契约对齐机制**（§6.4）：类型集中在 `src/shared/api.ts`；Hono `app.request()` 内存冒烟测试；前端禁止手写假数据；dev 由 Vite 代理联调。
- **坐标**（§7.1）：全链路 WGS-84，无偏移转换；OSM/Esri 瓦片与 Photon/Nominatim 均为 WGS-84。天地图 CGCS2000 与 WGS-84 厘米级一致（实测 marker 零偏移），零转换接入；Key 只存服务端（`SHUTTERMAP_TIANDITU_KEY`），瓦片模板经 `GET /api/config` 下发，SW 不缓存天地图瓦片（条款约束）。
- **朝向**（§7.2）：**多方位**（队列①）——`directionsDeg: number[]` 存 JSON（空数组=未记录，去重上限 8，`shared/compass.ts` 的 `normalizeDirectionsDeg` 两端共用归一化）；八方位各 45° 扇区，筛选「任一朝向命中任一所选扇区」、最佳光线「任一朝向对准太阳即算」（见 `shared/filter.ts` 的 `angleDiff/inSector`）；marker 方向层为整盘 30px（`viewBox 0 0 30 30`）——主箭头（录入顺序第一个）保持旧版 8.1px 原尺寸（同日反馈不放大）+ **其余朝向为贴盘沿的墨黑圆头刻度**（r 8.8–12.4px、2.6px 宽、不降透明度，优化队列⑧ · 方案 A v3；旧版 15px 画布上的刻度距圆心仅 1.75–4.63px，8 向必糊），FOV 每向一锥。
- **焦段**（§7.3，2026-11-08 改造）：机位存区间 `[focalMin, focalMax]`（定焦 min=max）；查询改**目标范围 [最广, 最长]**，只把最长端放宽 `×(1+focalMaxTolerance)`（**自定义 0–100%，缺省 0=不放宽**），最广端不动；**两区间有交集即命中**（因此 35–75、28–200 对目标 28–75 都命中；24–26 因不与查询区间相交而不命中）；两端都填才生效，反向录入自动交换；快捷档广角≤35 / 标准24–70 / 长焦≥70 / 超长焦≥200 仍按交集并与范围 AND；另可勾选**「定焦」**把目标收为单值（`focalMin=focalMax`，查询区间 = 单值 + 最长端容差；不是筛掉变焦机位）。旧单值 `focal`/对称容差（含隐藏默认 20%）已移除。
- **图片管线**（§7.4）：三档 `originals/web(≤2048 WebP)/thumbs(≤480 WebP)`，按 `data/media/{档位}/{yyyyMM}/{id}.webp` 组织，库内存相对路径；EXIF 只读拍摄参数，**不读 GPS**。
- **备份**（§7.6）：手动触发（网页按钮 / `pnpm backup`），SQLite `db.backup()` 在线备份 + media 硬链接（跨卷回退拷贝），保留 20 份滚动清理；指纹无变化不重复备份；应急恢复 = 备份整时点拷回 `data/`。误删机位走回收站（V2-2），不走备份。
- **回收站**（V2-2）：机位删除 = 软删除（`deleted_at` 标记），照片记录与文件保留；恢复 = 清标记；「彻底删除」（purge）才物理清理。回收站接口：`GET /api/spots?deleted=1` + restore/purge。
- **地名搜索**（§7.8）：两级 provider——天地图视野内搜索为主（浏览器直连，Key 经 /api/config 下发；视野 0.2°→城市级 1.0° 两级外扩），服务端代理 Photon/Nominatim（bbox 软视野偏置，不加 bounded）为回退；搜索跟随地图视野，天地图失败静默降级。结果带可选 region 行政区（天地图需 show:2），选中候选飞行后放 10 秒落点图钉。
- **地图缩放聚合**（§7.9）：缩放 <14 时邻近机位按等度数网格（≈28px 屏幕，同格 ≥3 个才合并、两两相邻永不合并）合并为金色数字圆盘，点击飞近散开；≥14 逐点渲染（与 FitSpotsOnce/选中 flyTo 对齐）。纯函数在 `shared/cluster.ts`，渲染在 MapView 的 SpotLayer；选中/移动中/刚恢复的机位强制独立；工具栏开关默认开。零新依赖。
- **太阳方位/黄金时刻**（§7.10）：suncalc v2（方位角即罗盘制，与朝向同制零换算）；黄金口径 = 太阳 -4°~+6°、蓝调 = -6°~-4°（-4° 点经 addTime 注册）；最佳光线 = 日出→日落太阳方位与朝向最小夹角时刻（>45° 判无直射，排序沉底）；选定日期 App 级共享（详情光线面板 ↔ 列表排序）；地图方位虚线仅选中机位显示、随视野自适应；零接口变更。
- **FOV 锥形可视化**（§7.11）：全画幅水平视场 2·atan(36/2f)（`FULL_FRAME_SENSOR_WIDTH_MM` 常量，多画幅只改这里）；仅选中机位显示、与太阳线同显；焦段区间两端为详情内可勾选项（默认最长焦端，双选嵌套叠加：广角虚线浅填充/长焦实线深填充）；**锥长 = 机位属性 `fovLengthM`（队列②：默认 500m、契约 10m–10km，详情数值输入 + 快捷档即时 PATCH），固定不随地图缩放**；**拖动滑块改锥长（队列⑥：拍板线性刻度 10m–10km，`sliderToFovLength`/`fovLengthToSlider` 纯函数，~150ms 节流 PATCH + 松手/change 兜底，拖动期间本地值不被 refetch 拽回）**；纯函数 `shared/fov.ts` 复用 `destinationPoint`；不含遮挡/垂直视野，UI 常驻全画幅标注。
- **拍摄状态三态**（§7.12）：`visitStatus`（unvisited/visited/shot）**手动标记、绝不从样张推导**；DB 列默认 unvisited 零迁移；筛选面板顶部计数 chips（统计+**多选**合一，选中状态 OR；仅筛选模式显示——拍板）+ 详情三键切换 + 卡片徽标；marker 不动。
- **地图参考线工具**（§7.13）：工具栏开关 → 地图点击**两两配对连续成线（可任意多条）**，红色实线（`#ef4444`，醒目优先）；端点**纯 Leaflet 命令式管理（脱离 React，v3）**——拖动中 `drag` 直接刷线（零 React 参与），`dragend` 才提交，每渲染后幂等同步；端点图标创建时挂 DOM 级 click 抑制防误放点；**中点「方位角 · 线长」徽标（2026-10-25 应需求恢复并四轮迭代收敛）**——每条线一枚（拍板）、内容「度数 · 线长」（度数 = A→B 大地测量罗盘角取整；线长 haversine，<1km 取整米/≥1km 一位小数 km）、墨黑底白字（拍板，与红线同族；**删箭头，纯文本**）；**与线平行贴线旁（v3.5 最终形态，用户拍板「和参考线水平」= 平行）**：pill 旋转角 = `screenAngle−90` 归入 (−90,90]（**CSS rotate 基线「水平向右」与罗盘基线「正北」差 90°——直接 rotate(screenAngle) 会垂直于线**），位置 = 线中点沿垂直法向偏出（半高×scale + `BADGE_OFFSET_GAP_PX`=6），沿线居中、不压线本体；**屏长自适应（拍板「先缩小再隐藏」）**：`scale = clamp(linePx/(pillWidth+16), 0.55, 1)`、linePx < 0.55×pillWidth+16 整枚隐藏（`visibility`，常量 `BADGE_MIN_SCALE`/`BADGE_FIT_SLACK_PX` 可调），`zoomend/moveend` 监听重算（地图缩放不经过 React）；命令式 store 增 `badges[]`，`refreshBadge` 直接改 icon 内部节点（不 setIcon 重建 DOM），端点 drag 内实时跟随 + 幂等同步兜底，数值全由几何派生零独立状态；方位角/距离复用 `shared/geo.ts` 的 `initialBearingDeg`/`haversineDistanceM`（不重建 v1 的 bearingDeg）；会话级不落库零契约；点击优先级放置/移动 > 参考线 > 取消选中；交点建点按拍板不做。**延伸线（优化队列⑦）**：双击端点沿「背离另一端」射线延伸（默认长度=主线长；两端各至多一条；双击/拖回端点收回），尾点拖动被约束在射线上（`shared/geo.ts` 的 `projectPointOnRay` 投影 + clamp ≥0，只能改长度不能改方向）；红色虚线（`7 7`）不降透明度（用户拍板）；主线端点拖动时延伸线保持长度实时重投影；`bubblingMouseEvents:false` 抑制双击缩放。
- **区域标记**（§7.16）：`kind: 'spot'|'area'` 复用 spots 实体（第二类标记，POI/AOI 对偶）——区域=大范围自然风光目的地（景区/徒步路线），样张/回收站/备份/导出全复用，语义差异是减法（无朝向/焦段/FOV）；类型筛选进 FilterBar（多选 OR，双全选=不筛）、状态统计跟随类型联动；marker 青绿圆盘+双峰剪影（`--color-area` 一处换色）+ 名称 pill（默认关，工具栏「区域名称」开关）；**区域不进聚合输入**（SpotLayer 按 kind 分流，后路=喂给 clusterSpots 即可）；区域↔机位互转 = PATCH kind；高德导出含区域（【区域】前缀）。
- **探索机位**（§7.17）：独立布尔 `isExplore`（正交于 kind，**仅机位可勾**；区域恒 false）——地图探索时的待确认点位，确认后编辑页取消勾选转正；DB `is_explore` 默认 0 零回填；**探索态只能未去**（服务端 POST/PATCH 强制 `unvisited`，详情状态只读）；转正（isExplore 显式 1→0 且目标机位）服务端自动补标签「探索转入」（去重、标签满 20 跳过），转区域仅清标记不加标签；marker 紫罗兰 `--color-explore: #a78bfa`（仅改颜色，形状/方向层/回收站/聚合全不动，低缩放仍会被金色聚合盘覆盖属已知取舍）；FilterBar「探索 · N」与机位/区域**同层多选 OR**（机位=正式机位不含探索；不是叠加 AND）；高德导出描述加【探索】前缀。
- **筛选在前端执行**（§4）：全量拉取 + 内存过滤，`shared/filter.ts` 两端复用为 V2 留后路。
- **筛选工作区开关**（§2.1，2026-11-08 方案 B）：顶部「筛选」= 筛选面板 + 结果列表总开关——桌面关闭两者一起收起；手机点筛选直接打开底部抽屉+面板，再点一起收起；条件保留、地图继续过滤（角标提示），回收站模式例外强制显示列表。
- **机位导出·高德**（§7.14）：`GET /api/export?format=amap` 输出高德「地图标记」批量导入模板 xlsx（wia.amap.com PC 端上传、手机 App 内小程序查看导航）；**坐标在服务端输出端经 `shared/gcj02.ts` 转 GCJ-02（境内亚米级/境外直通），存储与 API 全链路仍 WGS-84**；官方模板原件入库 `assets/amap-template.xlsx`（改版重下替换），自研 zip 读写（Node 内置 zlib）零依赖——**CSV 被官方拒收，必须模板填数**；颜色映射拍摄状态（1蓝/3青/5金）、字段拼描述列（名称 40/描述 600 截断）、文件夹列缺省 `ShutterMap`；重复导入不覆盖（文件夹分批 + 手动清理）；SW 缓存排除 `/api/export`。前端：工具栏「导出机位」→ ExportPanel（范围二选一，候选始终基于未删除机位随筛选联动、回收站模式强制「全部」；文件夹可编辑；下载 fetch+blob 带错误文案与文件名提示）。
- **HEIC**：MVP 上传前端提示格式限制，不做服务端转码。
