# ShutterMap 开发文档

> 摄影机位工作台 —— 在地图上沉淀你的每一个机位：位置、朝向、焦段、样张与备注，并可按条件随时检索。

- 仓库/包名：`shutter-map`（版本随 package.json；版本只在发布节点升级，见 §11.10 / ADR 0003）
- 状态：MVP M0–M4 ✅、V2-1 网页备份 ✅、V2-2 回收站 ✅，及天地图底图/搜索、缩放聚合、太阳方位、FOV 锥、区域标记、探索机位、焦段范围筛选、可观测性（Prometheus 指标 + Grafana 监控栈，§7.20）等迭代均已交付；**2026-12-27 多用户改造 Phase 1 ✅ 已上线（v0.2.0）；Phase 2 ✅ 已上线（v0.3.0：组/共享/每人独立状态/备份导入/来源筛选）；Phase 3B（SMTP 邮箱验证、自助找回密码、修改邮箱确认）✅ 已上线（v0.4.0 → v0.4.1：本地邮箱免验证开关 + 生产隐藏「标准」底图，Resend SMTP，测试 249/249）**，当前线上版本 `v0.4.2`，详见 §11、§11.14、§11.15 与 ADR 0005/0006。
- 文档状态：设计定稿并随代码同步维护；多用户改造以 §11 与 `docs/adr/0001–0006` 为准，旧单用户/演示描述保留作历史背景并已标注替代关系。

---

## 1. 项目概述

### 1.1 一句话定位

一个以地图为核心的摄影机位管理系统：管理和检索机位库（城市风光 + 户外风光），支持录入样张、朝向、焦段、标签与备注，桌面与手机浏览器均可访问。

> **2026-12-27 方向调整**：项目已从「单人自部署工具」转为「公开注册的多用户 Web 工具」；Phase 1（账号/隔离/本地备份，`v0.2.0`）、Phase 2（组/共享/备份导入，`v0.3.0`）与 Phase 3B（邮箱验证/找回密码/修改邮箱，`v0.4.0`/`v0.4.1`）均已上线，当前线上为 `v0.4.2`。目标架构与阶段计划见 §11。

### 1.2 目标用户与使用场景

- 用户（多用户改造目标）：公开注册的摄影爱好者；每人数据独立隔离；Phase 2 起支持组内共享（见 §11.11）。历史单人/演示形态见 §7.18 / §11。
- 场景 A（电脑端整理）：拍摄归来，在电脑上整理机位，上传样张、补全朝向/焦段/备注。
- 场景 B（手机端检索）：周末出门前，筛一下"朝西、70mm 左右、日落机位"，决定去哪儿拍；或在野外现场查看某机位的备注与样张。
- 场景 C（现场采集）：站在一个好的拍摄点，用手机一键"标记我所在位置"为机位。
- 场景 D（快速选点）：想在某地标附近建机位，搜索"莲花石"让地图飞过去，再点选具体位置。

### 1.3 非目标（明确不做）

- 不做评论/聊天等社交体系（多用户账号与 Phase 2 组共享见 §11；旧「不做多用户」条目于 2026-12-27 废止）。
- 不做照片后期管理（Lightroom 类），只存"样张级"照片。
- **不做照片 GPS 定位导入**：应用不解析照片 GPS 入库，机位位置通过地图点选 / 地点搜索 / 手机定位确定；但**本地备份的原图文件原样保留内嵌 EXIF/GPS**（§11.4 / ADR 0002）。
- 第一版不做原生 App，以响应式 Web + PWA 覆盖移动端。

---

## 2. 功能范围

### 2.1 MVP（M1–M4，第一期交付）

**地图核心**
- 底图图层切换：OpenStreetMap 标准图 / Esri World Imagery 卫星影像（均免费、无需 API Key）；**默认档天地图矢量图 + 中文注记**（服务端配置 `SHUTTERMAP_TIANDITU_KEY` 后出现并作为打开站点时的默认底图，无 Key 自动回落标准；2026-12-02；中文小区/楼栋注记更全；CGCS2000 与 WGS-84 厘米级一致、零纠偏，Key 管理见 §7.1）。天地图层配色 = 压暗基调 + SVG 定向滤镜（`tdt-calm`，只降高速紫色带饱和度，路网退后不抢机位标记，配方见 `SvgFilters.tsx`）；所有 TileLayer 均以显式 key 强制重挂——同位置复用 + setUrl 属性更新会引发 attribution 残留与瓦片淡入竞态。**卫星档内可切换影像源**（Esri 现行 / 天地图影像，见 §7.15），解决现行卫星图部分区域云层遮挡。**标准底图（OSM）开关（2026-12-27 追加）**：`SHUTTERMAP_STANDARD_BASEMAP_ENABLED` 未设置时默认 = `NODE_ENV !== 'production'`（本地 `pnpm dev/start` 显示标准底图；生产默认隐藏，仅保留天地图/卫星）；显式 `true/false` 覆盖；`AppConfigDTO.standardBasemapEnabled` 经 `/api/config` 下发，前端 `layerOptions` 按开关过滤（无 Key 时默认/回落依次 天地图 → 标准（若开启）→ 卫星）；本地 compose 默认 `true`、prod compose 默认 `false`；启动日志打印 `标准底图：显示/隐藏（仅天地图/卫星）`。
- **地点搜索**：地图上的搜索框，输入地名/POI（支持中文，优先当前视野范围，§7.8），下拉候选（带行政区辅助分辨同名），选中后地图飞行定位并放置 10 秒落点图钉；定位后可直接在目标处点选建机位。
- **建机位主流程（三步）**：点击"添加机位"进入放置模式 → 在地图上点选位置（或搜索定位后点选，或手机端用"标记我所在位置"）→ 弹出表单填写保存，添加成功。表单仅名称必填度最低（可为空，默认"未命名机位"），保证 10 秒内完成一个机位的录入；其余字段（朝向/焦段/标签/备注）随时可补。
- 机位标记：标记点带朝向箭头（按朝向角度旋转）；点击查看详情；**位置不可直接拖动**——调整位置须在编辑表单点「更改位置」进入移动模式（拖动标记或点击地图取点，底部横幅实时显示草稿坐标），「确定」才落库、「取消」保持原位；防止手误拖动导致机位坐标永久偏移。

**机位数据（Spot）**
- 字段：名称、经纬度、朝向（**可记多个**，每项 0–359°，罗盘控件 + 八方位快捷 + chips 增删）、焦段范围（min–max，定焦则填同一值）、标签（自由多标签）、备注（支持多行）、封面样张。
- 机位的增删改查。

**样张（Photo）**
- 多图上传；上传时自动读取 **EXIF 拍摄参数**（拍摄时间、相机/镜头、焦段、光圈快门 ISO）展示并可用于预填机位焦段——**但不读取照片 GPS**（见 §1.3）。
- 服务端自动压缩三档：`originals`（原图，可选保留）/ `web`（≤2048px WebP）/ `thumb`（≤480px WebP）。
- 设置封面样张；样张说明文字。

**检索/筛选**
- 朝向筛选：八方位多选（北/东北/东/…，每个为 45° 扇区）。
- 焦段筛选：输入目标范围 **最广 – 最长**（如 28–75），机位焦段区间与查询区间**有交集即命中**；容差只作用于最长端，为**自定义百分比**（0–100%，如 10%：28–75 → 28–82.5；0/留空=不放宽），最广端不放宽（不够广拍不到）；两端都填才生效，反向录入自动交换。另可勾选 **「定焦」** 把目标收为**单个焦段**（查询区间 = 该焦段 + 最长端容差，不是筛掉变焦机位）。快捷档位：广角（≤35）/ 标准（24–70）/ 长焦（≥70）/ 超长焦（≥200）。
- 标签多选、关键词搜索（名称/备注）。
- 筛选结果与地图联动：地图上只显示命中机位并高亮；侧边以卡片列表呈现，点击卡片定位到机位。
- **筛选工作区总开关（2026-11-08 方案 B）**：顶部「筛选」同时控制筛选面板与结果列表——桌面关闭时两者一起收起；手机点「筛选」直接打开底部抽屉+筛选面板，再点一起收起。**筛选条件不清空、地图继续按条件过滤**（按钮金色高亮 + 条件数角标提示生效中），下次打开面板条件仍在；回收站模式例外，仍强制显示列表（批量勾选/恢复需要）。

**移动端与部署**
- 响应式布局（手机端列表收纳为底部抽屉）。
- PWA：可"添加到主屏幕"，应用图标/启动画面，静态资源与瓦片运行时缓存。
- "标记我所在位置"：手机浏览器 Geolocation 一键落点建机位。
- 部署：单进程 Node 服务（托管 SPA + API + 图片），Windows 下开机自启或 Docker（NAS）；外网访问走 Tailscale。

### 2.2 迭代规划（V2，按需排期）

> **多用户改造变更（2026-12-27）**：网页/服务端备份与公开演示模式将在 Phase 1 下线；备份改为用户本地导出（原图不二次压缩、保留 EXIF/GPS），回收站保留最近 20 条；Phase 1 范围见 §11。下表保留已交付功能的历史记录。

| 功能 | 说明 | 依赖库 |
| --- | --- | --- |
| **太阳方位/黄金时刻（2026-09 已交付，见 §7.10）** | 选定日期展示日出日落方位线、黄金时刻/蓝调时刻，机位按"最佳光线时间"排序提示 | suncalc（已用 v2） |
| **视场角（FOV）锥形可视化（2026-09 已交付，见 §7.11）** | 从机位沿朝向画出视野扇形，张角由焦段推算（全画幅水平视场 ≈ 2·atan(36/2f)，24mm≈74°、70mm≈29°、200mm≈10°），直观看出"这个机位能框到什么"；焦段区间两端在详情内可勾选叠加 | Leaflet SVG 覆盖物（react-leaflet Polygon，零新依赖） |
| **机位多方位（2026-09 已交付，见 §7.2）** | 一个机位记录多个拍摄朝向：契约 `directionDeg` → `directionsDeg: number[]`（空数组=未记录）+ DB 迁移；朝向筛选改「任一方位命中」、最佳光线按任一朝向计算；marker 扇形多箭头、FOV 锥每向一锥 | — |
| **FOV 锥长自定义（2026-09 已交付，见 §7.11）** | 锥长改机位属性 `fovLengthM`（米，null=默认 500m），**固定不随地图缩放变化**，取代原「随视野自适应」规则；详情内数值输入 + 快捷档（100m/200m/500m/1km/2km）+ 拖动滑块（2026-10，队列⑥） | — |
| **机位拍摄状态三态（2026-10 已交付，见 §7.12）** | `visitStatus`：未去/去过未出片/已出片，**手动标记、不从样张推导**；筛选面板状态统计+多选 chips（仅筛选模式下显示，2026-10-15 拍板；2026-10-21 由单选改多选，选中状态 OR）+ 详情一键切换 + 卡片徽标，供拍摄计划筛「没去过的」 | — |
| **地图参考线工具（2026-10 已交付，见 §7.13）** | 工具栏开关后地图点击**两两配对连续成线（可多条）**，红色实线醒目（用户定稿），两端点自由拖动微调，每条线一枚「方位角 · 线长」徽标（2026-10-25 恢复并迭代收敛：**与线平行贴线旁（沿线居中）+ 线变短先缩小再隐藏**）；会话级不落库、零契约；两线交点建点按拍板不做 | — |
| **多方位标点图标优化（2026-10 已交付，优化队列⑤；v2 反馈迭代）** | 多方位机位 marker：主朝向（录入第一个，拍板）全尺寸实心箭头，其余朝向为**外圈方位刻度**（同色细圆头短线、不降透明度，罗盘表盘风；v2——早前「次箭头缩小淡化」在 30px 圆盘上不可辨），8 方位呈罗盘星芒、一眼可数且互不叠压；单朝向/无朝向/删除态/聚合盘不变；仅改 `MapView.spotIcon`，零契约零 DB | — |
| **多方位标点图标 v3 · 方案 A「表盘刻度」（2026-10-21 已交付）** | 可视化对比后用户选定 A：**方向层改用整盘 30px（viewBox 30）**——主箭头保持旧版 8.1px 原尺寸（同日反馈：放大后的整体感觉不喜欢，取消放大），次朝向刻度移到盘沿（r 8.8–12.4px、2.6px 圆头、墨黑不降透明度），8 向在 r≈10.6 处弧距约 8.1px 可数；`iconSize/anchor`、选中环、恢复徽标、聚合盘、回收站 X、无朝向圆点全部不动；仅改 `spotIcon` + 一条 CSS，零契约零 DB（详见 §7.2） | — |
| **FOV 锥长滑块（2026-10 已交付，优化队列⑥）** | FovSection 在数值输入/快捷档之外增加拖动滑块改锥长，三向联动；量程 10–10000m——**刻度用户拍板为线性**（队列曾建议对数，不采纳；低段精调依赖数值输入/快捷档，日后换对数只改两个纯函数）；~150ms 节流即时 PATCH + 松手/change 兜底；换算纯函数 `sliderToFovLength`/`fovLengthToSlider` 进 shared 带单测 | — |
| **参考线延伸线（2026-10 已交付，优化队列⑦）** | 在已画线段一端沿「背离另一端」射线延伸：**双击端点切换创建/移除**（默认长度=主线长度，两端各至多一条可并存；拖回端点 <10m 也视为收回）；尾点可拖但**约束在射线上**（`projectPointOnRay` 投影 + clamp ≥0，只能改长度不能改方向）；主线端点移动时延伸线实时跟随且保持长度重投影；**样式拍板：红色虚线但不降透明度**（仅以虚线区分主线）；`shared/geo.ts` 纯函数带单测；RefLineLayer v3 命令式 store 扩展 | — |
| **机位导出·高德「地图标记」（2026-10 已交付，见 §7.14）** | `GET /api/export?format=amap`：工具栏「导出」→ 面板选范围（当前筛选命中 / 全部未删除）与文件夹（默认 `ShutterMap`）→ 生成官方模板填数 xlsx（GCJ-02 输出端转换、状态映射颜色、字段进描述列）；PC 上传 wia.amap.com、手机高德 App 内「地图标记」小程序查看导航，零基础设施完全离线 | — |
| GeoJSON 备份/迁移（**未实现**） | `/api/export?format=geojson` + `/api/import`——导出路由已随 amap 格式落地（§7.14），geojson 格式与 import 仍待实现；`data/` 目录整目录拷贝即全量备份 | — |
| 卫星档影像源切换器（2026-10-25 已交付，见 §7.15） | 卫星档内单选影像源：**Esri 现行（默认）/ 天地图影像 img_w+cia_w**（V2 候选「天地图影像档」并入本条交付），解决现行卫星图部分区域云层遮挡；含 Esri Wayback 国内不可达的实测记录（走代理环境可复活，架构已预留插槽） | — |
| **区域标记（2026-11 已交付，见 §7.16）** | 第二类标记「区域」（`kind: 'spot' \| 'area'`，复用 spots 实体）：面向**自然风光大范围目的地**（景区/徒步路线/起点）——城市机位精确到楼，区域只锚定"这一片值得去"；标记职责（收藏目的地）+ 规划职责（看点位分布形成地理骨架排旅行动线）。类型筛选进 FilterBar（多选 OR，同屏/仅机位/仅区域）；区域 marker 青绿圆盘 + 双峰剪影 + 可开关的常显名称标签；区域完整复用拍摄状态三态（想去/去过/出片即旅行规划语义）；表单隐藏朝向/焦段/FOV 区块；不参与聚合（渲染走独立通路留后路）；高德导出包含区域（描述加【区域】前缀）；reverse geocode 预填地名 | — |
| **探索机位（2026-11-08 已交付，见 §7.17）** | 地图探索场景的「待确认点位」：建点时勾选「探索机位」，marker 紫色区分；拍摄状态强制未去；确认后编辑页取消勾选转回正式机位，服务端自动补标签「探索转入」。独立布尔字段 `isExplore`（正交于 kind，仅机位可勾），FilterBar 中与机位/区域**同层多选 OR**（机位=正式机位不含探索），高德导出描述加【探索】前缀 | — |
| **可观测性 · Prometheus 指标端点（2026-12 已交付，见 §7.20）** | 服务端在**独立端口**暴露 `/metrics`：API 请求量（按路由模板 × 状态码）与耗时分布、机位/照片/样张占用等业务指标、Node 进程指标；供 Prometheus 抓取；Prometheus + Grafana + node-exporter 监控编排为可选叠加层。不进 `/api`、不属于客户端契约 | @prometheus-io/client（Prometheus 官方 Node 客户端） |
| 分享单机位 | 生成只读分享链接/二维码（适合约拍时发给朋友；Tailscale 部署下外部分享价值存疑，先缓） | — |
| 结构化“最佳时机”字段 | 最佳季节/时段/潮汐等结构化字段与筛选 | — |
| HEIC 服务端转码评估 | 浏览器 canvas 或 libheif（§7.4）；相机直出 HEIC 才有实际需求 | — |

### 2.3 明确预留的设计

- 底图图层已扩展为三档：天地图矢量+中文注记（默认，无 Key 回落标准）/ OSM 标准图 / Esri 卫星影像（接入决策见 §7.1）；tile provider 配置化使日后加高德/百度图层成为可能（届时必须做 GCJ-02/BD-09 ↔ WGS-84 转换，存储仍是 WGS-84）。
- 地理编码服务做抽象（geocoder provider 配置化），搜索质量不满意时可换天地图等国内服务（见 §7.8）。

---

## 3. 技术栈

**原则：全栈 TypeScript、依赖极少、单进程部署、数据完全自持。**

| 层 | 选型 | 理由 |
| --- | --- | --- |
| 语言 | TypeScript（严格模式） | 前后端共享类型与筛选逻辑 |
| 前端框架 | React 18 + Vite | 生态成熟、HMR 快、构建产物即静态文件 |
| 地图 | Leaflet + react-leaflet | 轻量稳定、移动端手势好、瓦片图层切换简单；无需矢量瓦片服务 |
| 样式/UI | Tailwind CSS | 快速出响应式布局；组件不多，不引重型 UI 库 |
| 数据请求 | TanStack Query | 缓存/失效管理，筛选联动简洁 |
| PWA | vite-plugin-pwa（Workbox）+ workbox-window | app shell 预缓存 + 瓦片/图片运行时缓存；`'prompt'` 更新提示条的运行时依赖（§7.5） |
| 后端 | Node.js ≥ 20 + Hono | 极轻、TS 原生、内置 multipart/静态托管能力与内存内测试请求 |
| 数据库 | SQLite（better-sqlite3） | 单文件零运维，`data/` 目录拷贝即备份；单人场景并发无压力 |
| 图片处理 | sharp | 生成 WebP 三档缩放，Windows/NAS 安装无烦恼 |
| EXIF 解析 | exifr | 仅读取拍摄参数（焦段/镜头/光圈快门 ISO/拍摄时间），不做 GPS 导入 |
| 太阳计算 | suncalc v2 | 罗盘制方位角与朝向存储同制零换算、自带 TS 类型（§7.10） |
| 参数校验 | zod | **接口契约的一部分**（见 §6.2），与 TS 类型联动 |
| 邮件发送 | nodemailer（Phase 3B） | 通用 SMTP 发信（验证邮箱 / 找回密码 / 修改邮箱确认），连接参数全走 `.env`；未配置时生产安全降级，开发可用 console 通道（§11.15 / ADR 0006） |
| 地名搜索 | 天地图（浏览器直连，主）+ Photon / Nominatim（后端代理，备） | 中文 POI 覆盖远好于 OSM 系；代理层保留统一 UA/限速/缓存/可替换（见 §7.8） |
| 指标 | @prometheus-io/client | Prometheus 官方 Node 客户端（原 `prom-client`，2026-08 随仓库转入 Prometheus 官方组织而改名，旧包已标记弃用）；独立注册表 + 进程默认指标，**只在服务端引用**、不进前端产物（见 §7.20） |
| 测试 | Vitest | 重点覆盖筛选匹配逻辑与**接口契约冒烟测试**（见 §6.4） |
| 进程守护 | Windows 任务计划/nssm；NAS 用 Docker Compose | 单进程，挂了自动拉起 |

> 如果日后想换更现代的地图渲染（3D 倾斜、bearing 旋转），可平滑迁移到 MapLibre GL；MVP 用 Leaflet 足够。

---

## 4. 系统架构

> **多用户改造（Phase 1 已实施，见 §11）**：在现有单进程架构上增加认证中间件/会话（`services/auth.ts`）、集中授权（owner_id 过滤）、受保护媒体端点（`routes/media.ts`）与本地备份导出（`routes/me.ts`）；移除公开 `/media/*`、服务端备份与演示模式。下图保留多用户改造前的单人/演示部署形态作基线。

```
┌────────────────────────────── 单进程 Node 服务 (Hono) ─────────────────────────────┐
│                                                                                    │
│  静态托管 dist/ (React SPA + PWA)      /media/{originals,web,thumbs}/  静态图片      │
│                                                                                    │
│  /api/spots  /api/photos  /api/geocode  /api/config  /api/backups  /api/health     │
│        │                                                                           │
│  services: exif.ts (exifr) ── images.ts (sharp 三档压缩) ── geocoder.ts ── backup.ts │
│  metrics.ts (@prometheus-io/client) ──► 独立端口 :9101/metrics（仅内网，§7.20）           │
│        │                                                                           │
│  db.ts (better-sqlite3) ──► data/shuttermap.db          ◄── 单文件数据库            │
└────────────────────────────────────────────────────────────────────────────────────┘
            ▲                                        ▲
            │ http://pc:5173 (局域网)                 │ Tailscale（外网，手机直连）
     桌面浏览器                                 手机浏览器 / PWA

外部服务（瓦片与天地图搜索浏览器直连；Photon/Nominatim 搜索经服务端代理）：
  OSM 标准瓦片 / Esri World Imagery 卫星瓦片（免费，无需 Key）
  天地图矢量+注记瓦片（可选；Key 服务端持有，模板经 /api/config 下发）
  天地图地名搜索 V2.0（浏览器直连，Key 经 /api/config 下发，主源，§7.8）
  Photon / Nominatim 地名搜索（免费，无需 Key，服务端代理并缓存，回退源）

监控栈（可选叠加层 docker-compose.monitoring.yml，仅 compose 内网互通，§7.20）：
  Prometheus ──每 30s 抓取──► shuttermap:9101/metrics（应用）/ node-exporter:9100（主机）
  Grafana ──PromQL 查询──► prometheus:9090（Grafana 与 Prometheus 只发布到宿主机回环，经 SSH 隧道访问）
```

数据流要点：
- 筛选在**前端**执行（机位量级为个人几百个，一次全量拉取 + 内存过滤最简单且即时联动）；服务端保留相同筛选参数能力（`shared/filter.ts` 两端复用），为 V2 数据量增长留后路。
- 图片由浏览器直连本服务 `/media/` 读取；瓦片与天地图搜索由浏览器直连；**Photon/Nominatim 搜索经服务端代理**（遵守上游使用政策 + 缓存，见 §7.8）。
- **指标端点与业务端口分离（§7.20）**：`/metrics` 监听独立端口（默认 `127.0.0.1:9101`），不经 Caddy、不公开；只有监控栈（Prometheus 容器）经 compose 内网抓取。

---

## 5. 数据模型

> **多用户迁移（见 §11 / ADR 0004/0005/0006）**：version 2 新增 `users` / `sessions` 与 `spots.owner_id`；version 3 新增组/共享/每人独立状态表；**version 4 `email_tokens`**（Phase 3B：邮箱验证/重置密码/改邮箱确认一次性令牌，只存 SHA-256）：`token_hash PK, user_id -> users ON DELETE CASCADE, purpose ('verify_email'|'reset_password'|'change_email'), payload（仅 change_email 存新邮箱）, expires_at, used_at, created_at` + 索引 `(user_id, purpose)` / `(expires_at)`。以下 SQL 为多用户改造前的基线 schema（单人形态），实际库在启动时自动迁移到 version 4。

```sql
-- 机位
CREATE TABLE spots (
  id            TEXT PRIMARY KEY,              -- nanoid
  name          TEXT NOT NULL,                 -- 允许空串，展示为"未命名机位"
  lat           REAL NOT NULL,                 -- WGS-84
  lng           REAL NOT NULL,                 -- WGS-84
  directions_deg TEXT NOT NULL DEFAULT '[]',   -- 朝向数组 JSON（多方位，空数组=未记录）；遗留列 direction_deg 保留不再读写
  fov_length_m  INTEGER,                       -- FOV 锥长（米，队列②）；NULL=默认 DEFAULT_FOV_LENGTH_M
  visit_status  TEXT NOT NULL DEFAULT 'unvisited', -- 拍摄状态三态（队列③）；ALTER 带默认值自动覆盖存量行，零回填
  kind          TEXT NOT NULL DEFAULT 'spot',     -- 标记类型（区域标记，§7.16）：'spot'=机位（精确点位）/ 'area'=区域（大范围目的地）；存量行自动为机位，零回填
  is_explore    INTEGER NOT NULL DEFAULT 0,    -- 探索机位（§7.17）：1=待确认点位（仅 kind='spot' 可勾）；存量行自动为 0，零回填
  focal_min     INTEGER,                       -- mm；定焦则 min=max
  focal_max     INTEGER,
  tags          TEXT NOT NULL DEFAULT '[]',    -- JSON string[]
  notes         TEXT NOT NULL DEFAULT '',
  cover_photo_id TEXT,
  deleted_at    TEXT,                          -- 软删除标记（回收站）；NULL=未删除
  created_at    TEXT NOT NULL,                 -- ISO 8601
  updated_at    TEXT NOT NULL
);

-- 样张
CREATE TABLE photos (
  id            TEXT PRIMARY KEY,
  spot_id       TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  caption       TEXT NOT NULL DEFAULT '',
  file_original TEXT,                          -- 可选保留
  file_web      TEXT NOT NULL,
  file_thumb    TEXT NOT NULL,
  width         INTEGER,
  height        INTEGER,
  taken_at      TEXT,                          -- EXIF 拍摄时间
  exif          TEXT NOT NULL DEFAULT '{}',    -- {camera, lens, focal, aperture, shutter, iso}
  created_at    TEXT NOT NULL
);
CREATE INDEX idx_photos_spot ON photos(spot_id);
```

TS 共享类型（`src/shared/types.ts`）：

```ts
interface Spot {
  id: string; name: string; lat: number; lng: number;
  kind: 'spot' | 'area';   // 标记类型（§7.16）：机位=精确点位 / 区域=大范围自然风光目的地
  directionsDeg: number[];   // 拍摄朝向数组（多方位）；空数组=未记录
  fovLengthM: number | null; // FOV 锥长（米，队列②）；null=默认（DEFAULT_FOV_LENGTH_M），固定不随缩放
  visitStatus: VisitStatus;  // 拍摄状态（队列③）：'unvisited'|'visited'|'shot'，手动标记；区域复用（想去/去过/出片）
  focalMin: number | null; focalMax: number | null;
  tags: string[]; notes: string;
  coverPhotoId: string | null;
  deletedAt: string | null;   // 回收站（软删除）
  createdAt: string; updatedAt: string;
}

interface FilterQuery {
  kinds?: ('spot' | 'area')[];  // 标记类型多选（§7.16）：命中任一即显示（OR）；缺省/空数组/双全选=不筛
  directionSectors?: Array<'N'|'NE'|'E'|'SE'|'S'|'SW'|'W'|'NW'>;
  focalMin?: number;       // 目标焦段范围最广端（mm）；与 focalMax 同时填写才生效
  focalMax?: number;       // 目标焦段范围最长端（mm）
  focalMaxTolerance?: number; // 只放宽最长端；自定义 0–1（0.1=10%，28–75 → 28–82.5）；缺省 0
  focalBand?: 'wide'|'standard'|'tele'|'supertele'; // 快捷档
  visitStatuses?: ('unvisited'|'visited'|'shot')[]; // 拍摄状态多选（队列③；缺省/空数组不筛，选中状态 OR）
  tags?: string[];         // AND 语义
  q?: string;              // 名称/备注关键词
}
```

---

## 6. API 设计与前后端契约

> 本章是前后端联调的**唯一依据**。所有请求/响应类型集中在 `src/shared/api.ts`，server 与 client 都从这里 import——接口变更必须先改这里，`pnpm typecheck` 会让任何一端不跟随的改动直接编译失败。

### 6.1 端点总览

> **Phase 1 已实施（2026-12-27，见 §11 / ADR 0004）**：除 `GET /api/config`、`GET /api/health`、`POST /api/auth/register|login` 外全部接口需要登录并限定当前用户；已新增 `/api/auth/register|login|logout|me|password`、`GET /api/me/export`、受保护媒体 `GET /api/media/:photoId/:variant`；已移除 `GET/POST /api/backups`；`AppConfigDTO` 移除 `demoMode`；`HealthResponse` 移除全局 `spotCount`（仅 `{ ok, version }`）。下表为多用户改造前基线端点，最新实现以 §11.9 与代码为准。
>
> **Phase 3B 已实施（2026-12-27，见 §11.15 / ADR 0006）**：认证公开端点新增 `POST /api/auth/verify-email`、`POST /api/auth/verify-email/resend`、`POST /api/auth/forgot-password`、`POST /api/auth/reset-password`、`POST /api/auth/email-change/confirm`，`POST /api/auth/logout` 改为公开；需登录新增 `POST /api/auth/email-change`；`POST /api/auth/register` 改为不建会话（强制邮箱验证）；`POST /api/auth/login` 未验证返回 403 `code: EMAIL_NOT_VERIFIED`；`UserDTO` 增加 `emailVerified`。

| Method | Path | 请求 | 响应 |
| --- | --- | --- | --- |
| GET | `/api/spots` | query: `bbox,dirSectors,focalMin,focalMax,focalMaxTolerance,tags,q,visitStatuses,kinds,explore,deleted`（均可省略；`deleted=1` 返回回收站集合；`kinds=spot,area` 类型筛选，§7.16；`explore=1` 仅看探索机位，§7.17；焦段范围两端都填才生效，定焦目标即 focalMin=focalMax，§7.3） | `SpotDTO[]`（含封面缩略图 URL、照片计数） |
| POST | `/api/spots` | body: `SpotCreateInput` | `SpotDTO`（201） |
| PATCH | `/api/spots/:id` | body: `SpotUpdateInput`（部分字段） | `SpotDTO` |
| DELETE | `/api/spots/:id` | — | 204（**软删除**：打 deleted_at 进回收站，照片记录与文件保留） |
| POST | `/api/spots/:id/restore` | — | `SpotDTO`（从回收站恢复；不在回收站 → 404） |
| POST | `/api/spots/:id/purge` | — | 204（彻底删除：级联删照片记录与三档文件，不可恢复） |
| POST | `/api/spots/:id/photos` | multipart: `files[]`（多文件）+ 可选 `captions[]` | `PhotoDTO[]`（服务端完成 EXIF 解析 + 压缩） |
| PATCH | `/api/photos/:id` | body: `{ caption?: string; isCover?: boolean }` | `PhotoDTO` |
| DELETE | `/api/photos/:id` | — | 204（删除记录与三档文件） |
| GET | `/api/geocode?q=&limit=&bbox=` | query: 地名关键词 + 可选视野 `bbox`（软偏置不限定，§7.8） | `GeocodeResult[]`（含可选 `region` 行政区，展示用） |
| GET | `/api/geocode/reverse?lat=&lng=` | query: 坐标 | `{ name: string }`（建点表单预填名称建议） |
| GET | `/api/spots/:id/photos` | — | `PhotoDTO[]`（契约补充：原表只有上传端点，无列表端点则刷新后无法展示样张） |
| GET | `/api/backups` | — | `BackupInfo[]`（名称/时间/大小/机位数，新→旧） |
| POST | `/api/backups` | — | `BackupResult`（数据无变化时 `{changed:false}` 不重复备份） |
| GET | `/api/config` | — | `AppConfigDTO`（契约补充：天地图瓦片模板 + 搜索 base URL 下发，Key 只在服务端；未配置时字段为 null；`demoMode` 标记演示实例，§7.18） |
| GET | `/media/{originals,web,thumbs}/...` | — | 静态图片 |
| GET | `/api/export?format=amap&ids=&folder=` | query：format 必填（当前仅 amap）；ids=逗号分隔机位 id（缺省=全部未删除）；folder=高德「文件夹」列（缺省 `ShutterMap`，支持 a/b 多级） | xlsx 附件（高德「地图标记」批量导入模板，坐标 GCJ-02 输出端转换 §7.14；geojson 格式未实现） |
| POST | `/api/import` | body: GeoJSON | `{ imported: number }` |
| GET | `/api/health` | — | `{ ok: true; version: string; spotCount: number }` |
| GET | `/metrics`（**独立端口，默认 9101，不在 `/api` 下**） | — | Prometheus 文本格式指标（§7.20）。**运维端点而非客户端契约**：不在 `shared/api.ts`，不公开——裸机默认只监听 127.0.0.1，Docker 内仅 compose 内网可达 |

### 6.2 请求/响应类型（`src/shared/api.ts` 摘录）

```ts
import { z } from 'zod';

// —— zod schema 即运行时校验，z.infer 即编译期类型，一份定义两用 ——

export const SpotCreateInput = z.object({
  name: z.string().max(120).default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  // 多方位（队列①）：空数组=未记录；归一化去重后最多 8 个（MAX_DIRECTIONS，shared/compass.ts 两端共用）
  directionsDeg: z.array(z.number().int().min(0).max(359)).max(8).optional(),
  // FOV 锥长（队列②，拍板：默认 500m + 每机位字段，固定不随地图缩放）；null=显式重置为默认
  fovLengthM: z.number().int().min(MIN_FOV_LENGTH_M).max(MAX_FOV_LENGTH_M).nullable().optional(),
  // 拍摄状态（队列③）：手动标记；缺省由服务端落 'unvisited'
  visitStatus: z.enum(VISIT_STATUSES).optional(),
  // 标记类型（区域标记，§7.16）：'spot'=机位（精确点位，默认）/ 'area'=区域（大范围自然风光目的地）
  kind: z.enum(SPOT_KINDS).optional(),
  // 探索机位（§7.17）：仅机位可勾；true 时服务端强制拍摄状态为 unvisited（缺省 false）
  isExplore: z.boolean().optional(),
  focalMin: z.number().int().min(1).max(2000).nullable().optional(),
  focalMax: z.number().int().min(1).max(2000).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  notes: z.string().max(5000).optional(),
});
export type SpotCreateInput = z.infer<typeof SpotCreateInput>;

export type SpotUpdateInput = Partial<SpotCreateInput> & { coverPhotoId?: string | null };

export interface PhotoExif {
  camera?: string; lens?: string; focal?: number;
  aperture?: number; shutter?: string; iso?: number;
}

export interface PhotoDTO {
  id: string; spotId: string; caption: string;
  fileWeb: string; fileThumb: string; fileOriginal: string | null;  // 完整 URL
  width: number | null; height: number | null;
  takenAt: string | null; exif: PhotoExif;
  isCover: boolean; createdAt: string;
}

export interface SpotDTO extends Omit<SpotCreateInput, never> {
  id: string; name: string;
  kind: 'spot' | 'area';    // 标记类型（§7.16）：机位=精确点位 / 区域=大范围目的地
  isExplore: boolean;       // 探索机位（§7.17）：待确认点位，仅机位可勾；恒为布尔（DB 0/1 映射）
  tags: string[]; notes: string;
  coverPhotoId: string | null;
  coverThumbUrl: string | null;
  photoCount: number;
  deletedAt: string | null;   // 软删除标记（回收站）；null=未删除
  createdAt: string; updatedAt: string;
}

export interface GeocodeResult { name: string; lat: number; lng: number; region?: string; }

// —— 账号认证（Phase 3B 更新；完整定义见 src/shared/api.ts / ADR 0006）——
export interface UserDTO {
  id: string; email: string; username: string;
  emailVerified: boolean;   // 由 users.email_verified_at 派生；未验证不能登录
  createdAt: string; updatedAt: string;
}
export const EmailOnlyInput = z.object({ email: z.string().trim().email().max(254) });
export const EmailTokenInput = z.object({ token: z.string().trim().min(1).max(200) });
export const ResetPasswordInput = z.object({ token: z.string(), newPassword: z.string().min(8).max(200) });
export const EmailChangeInput = z.object({ newEmail: z.string().email(), currentPassword: z.string() });
export const EMAIL_NOT_VERIFIED_CODE = 'EMAIL_NOT_VERIFIED' as const; // 错误响应可选 code

// 运行时配置（§6.1 GET /api/config）：天地图 Key 只存服务端，模板/搜索 base URL 已拼好 tk 下发
export interface AppConfigDTO {
  tiandituVecUrl: string | null;    // 矢量底图瓦片模板（T=vec_w）
  tiandituCvaUrl: string | null;    // 中文注记瓦片模板（T=cva_w）
  tiandituImgUrl: string | null;    // 卫星影像瓦片模板（T=img_w，§7.15 卫星档影像源）
  tiandituCiaUrl: string | null;    // 影像注记瓦片模板（T=cia_w，叠加在影像上）
  tiandituSearchUrl: string | null; // 搜索接口 base URL（浏览器直连，§7.8）
  demoMode: boolean;                // 演示实例（SHUTTERMAP_DEMO=1，§7.18）：前端渲染重置横幅；个人部署恒 false
}

// 备份（§6.1 GET/POST /api/backups）
export interface BackupInfo { name: string; createdAt: string; sizeBytes: number; spotCount: number; }
export interface BackupResult { changed: boolean; name?: string; createdAt?: string; sizeBytes?: number; spotCount?: number; }

// 导出（§6.1 GET /api/export，§7.14）：amap = 高德「地图标记」批量导入模板 xlsx
export const EXPORT_FORMATS = ['amap'] as const;
export interface ExportParams { format: ExportFormat; ids?: string[]; folder?: string; }
export function parseExportQuery(q): ExportParams | null;  // format 缺失/非法 → null → 400
export function exportQueryToString(p): string;             // 客户端拼下载 URL
```

示例——`POST /api/spots`：

```jsonc
// 请求体
{ "name": "国贸桥东南角天桥", "lat": 39.9087, "lng": 116.4612,
  "directionsDeg": [265], "focalMin": 70, "focalMax": 200,
  "tags": ["城市", "日落", "机位·天桥"], "notes": "蓝调时刻车流最佳，需早到占位" }

// 201 响应
{ "id": "V1StGXR8", "name": "国贸桥东南角天桥", "lat": 39.9087, "lng": 116.4612,
  "directionsDeg": [265], "focalMin": 70, "focalMax": 200,
  "tags": ["城市", "日落", "机位·天桥"], "notes": "蓝调时刻车流最佳，需早到占位",
  "coverPhotoId": null, "coverThumbUrl": null, "photoCount": 0,
  "createdAt": "2026-09-02T12:00:00.000Z", "updatedAt": "2026-09-02T12:00:00.000Z" }
```

示例——`GET /api/geocode?q=莲花石&limit=5`：

```jsonc
[ { "name": "莲花石 · 河北 承德", "lat": 40.7312, "lng": 117.9421 },
  { "name": "莲花石公园 · 广东 阳江", "lat": 21.8531, "lng": 111.9718 } ]
```

### 6.3 通用约定

- 成功响应直接返回数据本体（个人项目，不做 envelope 包装）；HTTP 状态码即结果：200/201/204。
- 错误响应统一格式：非 2xx 返回 `{ "error": string }`（Phase 3B 起未验证邮箱场景附带可选 `code: "EMAIL_NOT_VERIFIED"`）；400 入参校验失败（附 zod 首条错误信息）、404 资源不存在、413 文件过大、429 触发限流、500 服务端异常。
- 所有坐标均为 WGS-84；所有时间为 ISO 8601 UTC 字符串，前端本地化展示。
- 图片字段返回**完整相对 URL**（如 `/media/thumbs/202609/abc.webp`），前端不自行拼路径。

### 6.4 前后端如何保证联通（对齐机制）

1. **单一事实来源**：请求/响应类型与 zod schema 全部定义在 `src/shared/api.ts`。server 路由用它校验入参、返回值显式标注为契约类型；client 的 fetch 封装 `api.get/post/patch/delete<T>` 泛型绑定同一类型。谁改了契约而另一端没跟上，`pnpm typecheck` 立即编译报错——**类型不匹配活不过 CI**。
2. **契约冒烟测试**：Hono 支持内存内发请求（`app.request()`，无需起服务器）。Vitest 为每个端点写至少一条正例（断言响应结构与 §6.2 类型一致）+ 一条 400 反例（断言错误格式 `{ error }`）。改接口必须同步改测试。
3. **禁止旁路类型**：前端不手写接口假数据/假类型；开发期后端未就绪时用同一 zod schema 造 fixture。图片/静态资源 URL 统一由后端下发，前端不拼。
4. **联调环境**：dev 模式 Vite 代理 `/api` 与 `/media` 到 Hono（`:3001`），前后端可独立热更，但契约文件同仓同改，杜绝"各自想象"。

---

## 7. 关键技术设计

### 7.1 坐标体系（重要）

- 全链路统一 **WGS-84**：OSM/Esri/天地图底图、地名搜索结果、手机 Geolocation 均为 WGS-84（天地图用 CGCS2000，与 WGS-84 同为地心坐标系、实现差异厘米级，机位米级精度下视为一致），**无任何偏移转换**。
- **GCJ-02 输出端转换（导出专用，2026-10，§7.14）**：导出到高德「地图标记」时坐标在服务端经 `shared/gcj02.ts` 的 `wgs84ToGcj02` 换算（公开偏移多项式，境内亚米级、境外原样直通；三个郑州机位真机验证零目视偏差）——**仅输出端换算，存储与 API 全链路仍 WGS-84**；日后接高德底图时的显示转换可复用该模块。
- **天地图矢量+注记已接入**（2026-09，`_w` 系列球面墨卡托切片，与 Leaflet 默认 CRS 一致，零投影改造）；接入高德/百度则必须做 GCJ-02/BD-09 ↔ WGS-84 转换（底图显示转换、存储仍是 WGS-84），图层结构已按 provider 预留。
- **天地图 Key 安全提醒**：Key 分「浏览器端/服务端」权限类型且接口强校验（2026-09 实测：浏览器端 Key 调搜索接口时，服务端发起的请求一律 403「权限类型错误」——早前"一个 Key 通用、不分端"的记载已过时，以实测为准）。约定：① Key 一律经环境变量注入（`SHUTTERMAP_TIANDITU_KEY`，空串视为未配置），不硬编码、不提交进 git；② 一切模板经 `GET /api/config` 下发：瓦片模板由服务端拼好；搜索接口因强制浏览器访问，下发的是 base URL（含 tk）由浏览器直连（§7.8）；③ Key 必然出现在前端网络请求中，属浏览器端 Key 的正常形态，靠白名单 + 配额控制——**Key 需为「浏览器端」类型并把实际访问源（localhost、Tailscale 主机名/IP）加入白名单，否则瓦片 403**；④ 其瓦片与搜索条款禁止持久缓存/批量下载——Workbox 运行时缓存对 tianditu 域名族保持关闭（vite.config.ts 的 `map-tiles` 正则刻意不含，勿加）。

### 7.2 朝向（多方位）的存储与筛选

- **多方位存储（队列①）**：一个机位可记录多个拍摄朝向——契约 `directionsDeg: number[]`（每项 0–359°整数，空数组=未记录，去重后最多 `MAX_DIRECTIONS = 8` 个、保录入顺序）；DB 加列 `directions_deg TEXT NOT NULL DEFAULT '[]'` 存 JSON（`direction_deg` 遗留列保留不再读写；迁移沿用 deleted_at 的 PRAGMA+ALTER 模式：`direction_deg IS NOT NULL AND directions_deg='[]'` → `json_array(direction_deg)` 幂等回填，老单值=数组唯一元素）。marker 图标经历过四轮迭代（优化队列⑤）：v1 每个朝向一枚全尺寸箭头（多向叠压成团）→ v2「主箭头全尺寸 + 次箭头 scale 0.65 / opacity 0.5」（30px 圆盘上不可辨，用户否决）→ v2.1 次朝向改盘内细刻度（`M12 4.6V9.2`、stroke-width 2；**刻度距圆心仅 1.75–4.63px，8 向仍连成一点**，用户仍不满意）→ **v3 · 方案 A「表盘刻度」（2026-10-21 用户拍板，已交付）**：根因是「方向信息被关在 30px 盘内 15px 画布的圆心」，A 把方向层改为**整盘 30px（`viewBox="0 0 30 30"`，1 单位 = 1px）**——主箭头（录入顺序第一个）保持旧版 8.1px 原尺寸、不放大（同日用户反馈：放大后的整体感觉不喜欢；`M0 -4.7 L3.5 3.44 L0 1.31 L-3.5 3.44 Z`，与旧 24 viewBox 箭头像素级等同），其余朝向为贴盘沿的墨黑圆头刻度（`M0 -12.4 V-8.8`、stroke-width 2.6、不降透明度），8 向在 r≈10.6 处弧距约 8.1px、可数；`iconSize/iconAnchor` 保持 30 与 `[15,15]`（点击热区/Leaflet 定位零变化），无朝向圆点与回收站 X 仍用 15px/13px 内层，选中取景环 / 恢复徽标 / 聚合圆盘 / 拖拽逻辑全部不动；仅改 `MapView.spotIcon` + `index.css` 一条尺寸规则，**零契约零 DB 零依赖**。方向层 CSS 用 `position:absolute; left/top:50%; transform:translate(-50%,-50%)` 居中——30px 画布大于圆盘内容盒（30 − 2×border），`place-items:center` 对溢出项实测偏右下 1.6px（箭头跟着偏，用户实机发现）；也不能按固定 2px 边框反推 left/top（缩放环境边框会渲染成 1.6px），50% + translate 与边框宽度/DPR 无关。可视化对比中「次朝向出盘」（A+/B）更醒目，但 A 包络不变、改动面最小，按用户 2026-10-21 拍板实施 A；若日后仍嫌 8 向偏挤，升级 A+ 只需把次朝向刻度移出盘外（仍零契约）。
- **输入端归一化（2026-09 踩坑，多方位沿用）**：罗盘拨盘的「屏幕向量 → 罗盘角」换算抽在 `shared/compass.ts`（`compassAngleFromVector` / `normalizeBearing`，多方位批量入口 `normalizeDirectionsDeg`：逐个归一化 + 去重 + 保序截断到 8）。`Math.atan2` 返回 (-180, 180] 且 JS `%` 保留被除数符号（`-102 % 360 === -102`），西半圈（180°–360°）拖拽必得负角——必须「先 +360 再取模」归一化到 0–359 再入库，否则原样进 POST 被契约 `min(0)` 拒绝，表现为保存报「入参校验失败」。marker 的 CSS `rotate()` 对负角视觉等价，拖拽时界面看不出异常，问题只在保存时暴露。
- 八方位扇区：N = [337.5°, 22.5°)，NE = [22.5°, 67.5°)……筛选时做**环形区间**判断，多方位机位为「**任一朝向命中任一所选扇区**」（空数组不命中）：

```ts
// shared/filter.ts
const angleDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const inSector = (dir: number, center: number) => angleDiff(dir, center) <= 22.5;
```

### 7.3 焦段范围匹配（2026-11-08 用户拍板改造）

- 机位存区间 `[focalMin, focalMax]`（定焦 min=max，缺一端视为定焦，两端皆缺=未记录）。
- 查询输入**目标范围 [最广, 最长]**（如 28–75，两端都填才生效；反向录入自动交换）。
- 查询区间 = `[最广, 最长 × (1 + focalMaxTolerance)]`：**只放宽最长端**（自定义百分比 0–100%，如 10%：28–75 → 28–82.5；0/留空=不放宽），最广端不放宽（不够广拍不到，裁切也救不了）。
- 匹配仍是**两区间有交集即命中**（用户拍板保留原语义）：因此目标 28–75 时，35–75（拍不到 28）和 28–200（超长焦）都算命中；24–26 因不与查询区间相交而不命中。
- 旧实现为「单值目标 + 对称 ±10/20/30%」且缺省容差 20%（不选 chip 也按 ±20% 算，20% chip 取消后仍是 20%）；本次一并移除，容差改为**自定义百分比输入**（0–100，留空=0，两端未填齐时禁用）。
- 快捷档：广角 ≤35 / 标准 24–70 / 长焦 ≥70 / 超长焦 ≥200，仍按区间交集实现，与目标范围 AND。
- **定焦目标（2026-11-08 用户澄清）**：FilterBar 增加「定焦」复选框——勾选后目标从范围收为**单值**（`focalMin=focalMax`），查询区间 = 单值 + 最长端容差；**不是筛掉变焦机位**。勾选时沿用最广端数值（如已有 28–75 → 28），取消勾选恢复两输入（当前值成为等值区间，可再改最长端）。单值输入为 `焦段 [50] mm`；契约无新字段（复用 focalMin=focalMax）。
- **走查记录（2026-11-08，3049 隔离服务 + 临时数据目录）**：种子 8 个变焦/不同焦段机位 + 3 个定焦（50 / 100 / 单端 80）。范围 28–75 → 5 命中；勾「定焦」→ 单输入沿用 28、命中 3（24–70 / 28–75 / 28–200）；改成 50 → 命中 5（**变焦 24–70 也在内**，证明不是筛定焦机位）；加 10% 容差仍 5；取消定焦 → 两输入 50/50；手机 390×844 单输入（25–121px）与定焦复选框（25–355px）入视口、无横向溢出 ✅。

### 7.4 图片处理管线

```
上传(multipart) → exifr 解析拍摄参数(无 GPS) → sharp 处理：
  ├─ originals/  原样保存（默认保留，可在设置中关闭）
  ├─ web/        长边 ≤2048px, WebP q80   （详情页大图）
  └─ thumbs/     长边 ≤480px,  WebP q75   （列表/地图弹窗）
```

- 照片文件按 `data/media/{档位}/{yyyyMM}/{id}.webp` 组织，数据库只存相对路径。
- EXIF 仅读取拍摄参数用于展示与预填机位焦段；**不读取、不存储照片 GPS**。
- iPhone HEIC：exifr 可读其 EXIF；sharp 官方构建不含 HEVC 解码时转码会失败——MVP 前端上传前做格式提示（建议 JPG/WebP），V2 再评估服务端转码或浏览器侧 canvas 转码。

### 7.5 PWA 与缓存

- `vite-plugin-pwa`：app shell（HTML/JS/CSS）precache；OSM/Esri 瓦片与 `/media/` 图片用 Workbox `CacheFirst` 运行时缓存（设容量上限，如 300 条/50MB，LRU 淘汰）——常用区域的地图和看过的样张在野外弱网下也能打开。**天地图瓦片按其条款不参与运行时缓存**（§7.1）。
- **数据接口用 `NetworkFirst`（网络优先，超时 3s 回退缓存）**：增删改后的 invalidate-refetch 必须拿到最新数据，禁止 `StaleWhileRevalidate`（旧数据先返回会吞掉 refetch，表现为操作后必须手动刷新才生效——2026-09 踩坑记录）；离线时读缓存可看；离线新建机位（V3）可做 IndexedDB 队列，暂不做。
- SW 更新策略 `registerType: 'prompt'`：检测到新版本不自动重载页面，由页面内提示条（UpdatePrompt 组件）请用户确认刷新，避免操作中组件状态归零。
- **更新提示条的定位（2026-10 修复）**：提示条是 `fixed` 浮层，但 `.viewfinder` 的 `position: relative` 原先是**未分层**规则——Tailwind v4 的 `fixed` 在 `utilities` 层，未分层规则优先级更高，会把提示条压回 `relative` 并排到 100% 高地图之后，只剩 `bottom-5` 上移的 20px 露在屏幕边缘（看不见、点不到）。现 `.viewfinder` 的 position 已移入 `@layer components`；提示条位置改 `bottom-20 md:bottom-24`（避开底部「添加机位」），并用 `w-max max-w-[calc(100vw-1.5rem)] flex-wrap` 取宽（`left-1/2` + 自动宽度会被限制在 50vw，390px 屏上会压成 195px 两行）。**教训：自定义类与 Tailwind 工具类同元素叠加时，自定义声明必须放进对应 layer，否则会静默压过工具类。**
- **更新按钮的激活链路（2026-10 修复）**：`registerType: 'prompt'` 生成的 SW 默认**没有 `clientsClaim`**（插件只在 `autoUpdate` 时强制开启）——用户点击后 workbox 向 waiting 发 `SKIP_WAITING`，新 SW 激活但**不接管旧页面**，页面收不到 `controllerchange`，workbox-window 的 `controlling` 回调（唯一的自动 reload 路径）永不执行，表现为「点立即刷新没反应」；再次点击时 `registration.waiting` 已清空，消息变成空发。现 `workbox.clientsClaim = true`（`skipWaiting` 仍为 false，新 SW 仍等用户确认后才激活），并且 UpdatePrompt 在发完消息后自己等 `controllerchange`（最多 1.5s）再 `location.reload()`，不依赖库的 `controlling/isUpdate` 判定，等待已消失时也能兜底刷新；**最后一道兜底**：1.5s 后若 waiting 仍在（个别环境消息/激活会被卡住），先 `registration.unregister()` 再刷新——否则旧 SW 会持续把旧 bundle 发回来，形成「旧版本修不了更新按钮」的死循环；页面加载后会重新注册 SW。

### 7.6 备份与迁移

> **已被 Phase 1 决策替代（2026-12-27）**：多用户改造后**服务器不保存备份数据**，移除网页备份面板、`/api/backups` 与 `backups/` 目录；改为账号内「备份我的数据」→ 本地 ZIP 下载（原图原样、不二次压缩、保留 EXIF/GPS），回收站保留最近 20 条。新的设计见 §11.4 / ADR 0002。以下为历史实现记录。

- **手动备份**（网页「立即备份」或 `pnpm backup`）→ `backups/shuttermap-<时间戳>/`：SQLite `db.backup()` 在线备份（服务运行中执行安全）+ `media/` 硬链接镜像（图片内容不可变，多份备份共享磁盘块；跨卷回退完整拷贝）。默认保留 20 份滚动清理（`BACKUP_KEEP` 可调）。
- **网页备份面板（BackupManager）**：范围、历史列表与空状态常显；「立即备份」为全宽主按钮（2026-12-19 用户反馈文案冗长后调整）；备份内容说明（backups/ 目录、硬链接）与自动清理/恢复方式说明收纳进「备份与恢复说明」点击展开折叠区（默认收起，与 ExportPanel 的「模板与使用说明」同构）。
- 备份写入 `meta.json` 数据指纹（spots MAX(updated_at) + photos MAX(created_at)）：再次点备份时无变化则跳过，不产生冗余份。
- **应急恢复** = 停服后把某份备份的 `shuttermap.db` 与 `media/` 拷回 `data/`（整时点回滚，会丢备份之后的新增）。
- **误删单个机位**走「回收站」（软删除恢复），不依赖备份——滚动清理会淘汰旧份。
- GeoJSON 导出/迁移仍在 V2 队列（§2.2），未实现。

### 7.7 安全

> **2026-12-27 起调整为多用户公网服务**：不再依赖「个人实例不公开 / Tailscale」的假设；所有用户数据接口、媒体文件与管理接口必须服务端鉴权与授权（Phase 1 基线见 §11.6 / ADR 0001），安全贯穿每个阶段。以下历史条目仅保留上传校验背景。

- 服务默认监听 `0.0.0.0`；历史个人实例通过 Tailscale 访问，当前公网实例走 Docker Compose + Caddy HTTPS（§7.19）；Phase 1 起以账号认证 + 授权为第一道边界，Tailscale 不再是安全前提。
- 上传校验：类型白名单（jpg/jpeg/png/webp/heic/heif）、单文件 ≤ 50MB、总量不设限但提供统计（Phase 1 起媒体受保护读取，不再公开静态托管）。
- **Phase 3B 邮箱认证安全**：邮箱验证强制且不可关闭；邮件令牌 32 字节随机数仅存 SHA-256、一次性、带过期（验证/改邮箱 24h、重置 30min）；验证/重置链接走 SPA 深链，服务端 GET 不消费令牌；忘记密码/重发验证统一 204 防账号枚举；登录未验证仅在密码正确后 403 并带 `EMAIL_NOT_VERIFIED`；新增加密发信限流（IP + 邮箱 + 60s 冷却）与 `shuttermap_mail_sent_total` 指标；生产未配置 SMTP 时相关接口 503；控制台邮件通道仅限开发/走查。详见 §11.15 / ADR 0006。

### 7.8 地点搜索（两级 provider）

- **主源：天地图「视野内搜索」**（官方地名搜索 V2.0，`queryType=2`）：前端 `lib/search.ts` 把当前地图视野（外扩到最小 0.2° 跨度防漏）作为 `mapBound`、当前层级作为 `level`，**浏览器直连** `api.tianditu.gov.cn/v2/search`（base URL 含 tk 由 `GET /api/config` 下发，客户端只追加 postStr）。中文 POI/小区覆盖远好于 OSM 系；返回 CGCS2000 坐标与底图零转换。实测（2026-09，郑州视野）：搜「人民公园」77 条全在本地（旧链路第一条是广州）；「万科城」旧链路 0 条、新链路可检出。
- **回退：服务端代理 Photon（主）→ Nominatim（备）**（`/api/geocode`，保留）：① 未配置天地图 Key；② 天地图零结果（如海外地名）；③ 天地图请求失败。代理存在的原因：遵守上游使用政策（统一 UA、限速 ≥1.1s）、内存 LRU 缓存 24h、上游可替换时前端零感知。
- **视野偏置（软性）**：前端把地图视野随 `/api/geocode?bbox=` 传给服务端，Photon 加 `lat/lon`（视野中心）、Nominatim 加 `viewbox`（不带 `bounded=1`）——只影响排序、不限定范围，保留"故意搜外地同名"的能力；bbox 计入服务端缓存 key。
- 天地图失败（网络/配额/Key 异常）**静默回退**，用户无感；全链失败才显示"搜索服务暂时不可用"。兜底路径仍是地图直接点选，不阻塞建点。
- **region 行政区字段**：天地图侧需请求 `show: 2`（详细 POI 档）才返回 province/city/county（基本档实测为空），region 取「市 · 区」；Photon/Nominatim 侧从行政区划属性拆出（name 保持纯名称，不再拼进行内）。候选行展示「坐标 · region」，辅助分辨同名地点。
- **落点高亮图钉**：选中候选后地图飞行至目标并放置金色脉冲图钉（`searchPin`，样式区别于机位圆盘避免误认），10 秒自动消失；`interactive=false` 不挡交互，`zIndexOffset` 压过机位与聚合圆盘。

### 7.9 地图缩放聚合（低缩放级别防标点拥挤）

- **问题**：marker 为 30px 固定像素 divIcon，不随缩放变化；机位多时缩小地图，同城机位在屏幕上挤成一团。
- **方案**：自研网格聚合，**零新依赖**（评估过 supercluster / leaflet.markercluster，个人量级数据用不上其性能与蜘蛛展开）。缩放 < `UNCLUSTER_ZOOM`（14）时把邻近机位按等度数网格合并为「金色数字圆盘」，点击圆盘 `flyToBounds`（padding 60、maxZoom 18）飞近逐级散开；缩放 ≥ 14 原样逐点渲染，与无聚合时一致。
- **触发边界（用户反馈调参：合并不要太早）**，三个参数都在 `shared/cluster.ts` 顶部：
  - `UNCLUSTER_ZOOM = 14`：放大到街区级永远独立（对齐列表点选/搜索定位的 flyTo 15）；
  - `clusterCellSize` ≈ 39.375/2^zoom 度（约 **28 屏幕像素**，2026-09 由 40px 收紧）——28px 内（约半个圆盘直径的呼吸距离）之外不算"邻近"；
  - `MIN_CLUSTER_SIZE = 3`：同格至少 3 个机位才合并，**两两相邻永不合并**。
  - 实测（6 机位分布 ~15km）：zoom 10–13 全部独立，zoom 8 才聚成两个「3」圆盘。
- **纯逻辑与渲染分层**：网格分组是纯函数 `shared/cluster.ts`（`clusterSpots`，Vitest 覆盖）——**经度按 cos(lat) 放宽**修正高纬收缩；质心取簇内平均；仅覆盖中国及周边经度范围，不处理跨 180° 经线。渲染在 `MapView` 内的 `SpotLayer` 子组件（持 `useMap`）：`zoomend` 维护 zoom state，`useMemo` 分组，簇渲染 `clusterIcon`（34px 金盘 + 等宽数字，>99 显示 99+）。
- **回收站双显的表达**：簇内全是未删除 → 金盘；全是已删除 → 暗红盘（同 `.is-deleted` marker）；混合 → 金盘 + 右上红角标（已删除数，`.is-mixed`）。红/金构成由 `deletedCount` 推导。
- **强制独立（不参与聚合）**：`selectedId`（选中可见）、`movingId`（拖拽草稿）、`restoredIds`（恢复高亮不被吞）先抽出为独立 marker，其余进分组——`soloIds` 集合过滤。
- **开关**：顶部工具栏「聚合邻近机位」图标按钮（`clusterOn`，默认开，激活态金色）——遵循「全局开关放顶部工具栏」教训；关闭后任何缩放级别都逐点渲染。
- 已知取舍：同一坐标完全重叠的机位（同一拍摄点多机位）在最大缩放下仍会叠置，本次不做 spiderfy / 弹列表兜底，留待实际反馈。

### 7.10 太阳方位与黄金时刻（2026-09 交付）

- **依赖**：`suncalc` **v2**（BSD-2、零传递依赖、gzip ~2KB、自带 TS 类型，无需 @types）。选 v2 而非经典 1.9 的实测依据：v2 的 `getPosition` 直接输出**罗盘制方位角（0=北、顺时针、度）**，与机位朝向存储约定（0–359）同制、零换算（1.9 是"自南向西"的弧度，需自行转换）；极昼极夜返回 `null` + `alwaysUp/alwaysDown` 标志而非 Invalid Date；精度更高（Meeus 修正，均差约 0.28min）。
- **纯逻辑 `shared/sun.ts`**（Vitest 覆盖，断言用 UTC 时刻锚点不依赖运行机器时区）：
  - **口径**：黄金时刻 = 太阳高度 **-4°~+6°**（PhotoPills 口径，比 suncalc 内置"+6°→日落"多出日落后最出片的一段）；蓝调时刻 = **-6°~-4°**（蓝调 -4° 横穿点经 `addTime(-4, 'blueHourEnd', 'blueHourStart')` 注册，实测重复注册幂等）。
  - `getSunInfo(lat, lng, date)`：日出/日落时刻与罗盘方位角（0–359 整数）、黄金/蓝调四段窗口、极昼极夜标记。日期一律以**当地时间正午**构造（v2 的 getTimes 与传入时刻无关，正午构造避免日界歧义）。
  - `bestLightTime`：机位"最佳光线时间" = 日出→日落间太阳方位与机位朝向**夹角最小**的时刻——10 分钟步进粗扫 + 最优点邻域 1 分钟细化（约百次纯计算/机位，个人量级无压力）；未记录朝向或极昼极夜返回 null。`DIRECT_LIGHT_MAX_DIFF = 45`：最小夹角超过视为"无正面直射"（如冬季朝北机位）。
  - `sortByBestLight(spots, bestById)`：按最佳光线时刻升序（早→晚即一天的拍摄路线），无直射/无朝向沉底且保持原相对顺序（稳定排序）；计算结果以 `Map<id, BestLight>` 传入，排序与卡片徽标共用同一份。
  - `destinationPoint`：球面正解终点（地图方位线用）。
- **UI 与联动**：
  - 详情面板「SUN · 光线」区块（SpotDetail）：日期选择器 + 日出/日落（时刻 · 方位八方位）+ 黄金/蓝调四段 + 最佳光线（时刻 · 偏角，或"无正面直射（最近偏 N°）"）；已删除机位不显示（回收站语义是清理不是拍摄计划）。日期状态在 App（`sunDateKey`），与列表排序共享。
  - 地图日出/日落方位虚线（MapView `SunLayer` 子组件）：选中机位时从 marker 沿日出/日落方位画虚线，**日出 `#f5b32b` / 日落 `#b07d14`**（与详情行内虚线色标互为图例），线长 = 视野对角线 30%（下限 1km）随 moveend/zoomend 自适应；`interactive=false` 不挡点击，overlayPane 天然在 marker 之下；详情关闭 / 移动中 / 已删除机位不画。
  - 列表「按最佳光线排序」开关（列表头计数行，非回收站模式显示）：开启后卡片显示金色时刻徽标或「无直射」，开关标签带基准日期（今天 / MM-DD）；回收站模式隐藏且排序自动失效（`bestLightById` 置 null 回退原序）。
- **零接口变更**：数据全部来自已有 SpotDTO，`shared/api.ts` 与服务端未动，契约冒烟测试无新增义务。
- **已知取舍**：海外机位的时刻按浏览器本地时区显示（单人国内场景无影响）；极昼极夜不算最佳光线；多日期对比 / 太阳高度弧线图未做，留待反馈。
- 走查记录（IAB，2026-09，郑州机位）：今日日出 06:00 · 81°东 / 冬至 07:27 · 118°东南即时联动；朝向 180° 机位最佳光线 12:22（偏 0.1°）；方位线两色清晰、关闭详情即消失；排序升序 + 无直射沉底 + 徽标正确；手机抽屉内开关可用；回收站无回归。

### 7.11 视场角（FOV）锥形可视化（2026-09 交付）

- **作用与口径**：从机位沿朝向画全画幅水平视场扇形，直观看出"这个机位能框到什么"。张角 = **2·atan(36/2f)**（`FULL_FRAME_SENSOR_WIDTH_MM = 36` 常量，日后支持 APS-C 等多画幅只改这里）；24mm≈74°、70mm≈29°、200mm≈10°。**不含遮挡、垂直视野与竖拍差异**——是选点参考不是取景预览；UI 在区块标题右侧常驻「全画幅 36mm」标注，选项 hover 提示「全画幅水平视场 ≈ N°」。
- **纯逻辑 `shared/fov.ts`**（Vitest 覆盖）：`horizontalFovDeg`（公式锚点 24/70/200mm）；`fovFocalOptions`（复用 filter.ts 的 `spotFocalRange` 归一化——定焦/只录一端视为单值、大小端录反归序，返回去重升序 1-2 个焦段，未记录 → []）；`fovConePoints`（圆心 + 16 段弧的 Polygon 点列，复用 sun.ts 的 `destinationPoint` 球面正解，朝向跨 0° 天然可用，单测含大圆路径向正东纬度微降与 350° 跨北扫掠的断言）。
- **交互（用户定稿）**：仅选中机位显示，与太阳方位线同显（锥 + 两条线 + marker = 完整"拍摄方案"）；详情「FOV · 取景范围」区块列出焦段区间两端的**可勾选选项**（checkbox 语义，单选只画该焦段、同选双锥叠加），**默认勾选最长焦端**（最窄、最能代表机位特色视角），切换选中机位自动重置；朝向未记录（空数组）或焦段未记录不显示区块。滑动焦段改锥留待后续反馈。
- **双锥区分**：同机位同朝向的两锥必然同心嵌套（同圆心、该朝向为共同角平分线；多方位机位每个朝向各一组嵌套锥）——广角端**虚线描边 + fillOpacity 0.10**、长焦端**实线 + 0.20**（重叠区自然加深形成层次），定焦/单值 0.16；颜色统一金色 `#f5b32b` 不引入新色相；详情选项自带小扇形图例（虚线弧/实线弧）与地图描边一一对应。
- **渲染**：MapView `FovLayer` 子组件（react-leaflet `Polygon`，`interactive=false` 不挡点击，overlayPane 天然在 marker 之下）；**锥长 = 机位属性 `fovLengthM`（队列②，拍板：默认 500m、契约 10m–10km、每机位字段而非全局设置），固定不随地图缩放**——`shared/fov.ts` 的 `resolveFovLengthM` 归一（null/脏值→默认，越界 clamp），FovLayer 无任何地图依赖状态（取代原「视野对角线 30% 自适应」规则；太阳方位线仍随视野自适应）；详情 FovSection 提供数值输入（失焦/回车提交，越界回退）+ 快捷档（100m/200m/500m/1km/2km）+ **拖动滑块（队列⑥）**，三者联动、直改即时 PATCH。**滑块为线性刻度（用户拍板，队列曾建议对数）**：`sliderToFovLength(t) = round(10 + t·9990)`（t 越界 clamp、非有限值回退默认 500m）、`fovLengthToSlider(m) = (resolveFovLengthM(m) − 10)/9990`；拖动中约 150ms 节流 PATCH、松手/change 兜底 flush，拖动期间以本地值为准（`draggingRef` 门控，防 PATCH 往返的 refetch 把滑块拽回旧值）；gating 与 `sunLines` 完全一致（详情关闭/移动中/已删除机位不画）。
- **零新增依赖**（数据全部来自已有 SpotDTO 的 focalMin/focalMax/directionsDeg/fovLengthM；多方位机位每个朝向各画一组锥，焦段勾选与锥长对各朝向统一生效）。
- 走查记录（IAB，郑州机位）：45°东北 24–70 默认 70mm 窄锥（29°）、180°南机位正南锥，方向与张角均正确；勾 24mm 双锥嵌套虚实与深浅层次清晰（SVG fill 计数随勾选 2→1→0）；无焦段机位不显示区块；切机位勾选重置默认；关闭详情锥消失；手机底板内 chips 布局正常。
- 锥长走查记录（队列②，IAB + API 双轨）：默认态 input=500、5 档齐全、双方位 2 锥；点 200m 档 → input 200 + PATCH 落库 + 锥 bbox 8px→3px（精确比例 0.4）；刷新后仍 200（持久化）；数值输入 800 blur 提交 → API 800；点 500m 档恢复 → API 500。**固定不随缩放的双层数值证据**：200m 锥在 zoom 13 实测 bbox 3px（理论 3.2）、zoom 14 实测 6px（理论 6.4，逐级翻倍）——旧自适应规则（视野对角线 30%、下限 1km）在这两级都会是数百像素，实测推翻。**走查环境坑**：IAB 窗口被遮挡时 `document.hidden=true` 冻结 rAF，Leaflet 动画缩放停摆（滚轮缩放超时、按钮放大无效）——固定长度断言改用两档静态实测完成。**既有缺陷（非本次引入，登记待打磨）**：自定义缩放按钮未做 `stopPropagation`，点击会冒泡为地图空白点击 → 取消当前选中（详情/锥消失）；本次以「放大后重新选中」绕行。

### 7.12 机位拍摄状态三态（2026-10 交付）

- **作用与原则**：`visitStatus: 'unvisited' | 'visited' | 'shot'`（未去/去过未出片/已出片），解决「机位多了做拍摄计划不知选谁」。**状态一律手动标记，绝不从样张数量推导**（样张可能是参考图，出片与否只有用户自己知道）。
- **契约与存储**：`SpotCreateInput.visitStatus: z.enum(VISIT_STATUSES).optional()`（`shared/types.ts` 的 `VISIT_STATUSES` 单一来源），缺省服务端落 `unvisited`；DB 加列 `visit_status TEXT NOT NULL DEFAULT 'unvisited'`——ALTER 带默认值自动覆盖存量行，**零回填零数据迁移**；`mappers.normalizeVisitStatus` 容错（脏值降级 unvisited）。**筛选契约 2026-10-21 由单选改多选**：`FilterQuery.visitStatus` → `visitStatuses?: VisitStatus[]`，`GET /api/spots?visitStatus=` → `?visitStatuses=a,b`（逗号拆分 + 枚举过滤）；服务端筛选与前端内存筛选同一语义（`shared/filter.ts`：**选中状态之间 OR、命中任一即显示**；缺省/空数组不筛；与其他条件 AND）。
- **UI（用户拍板：统计行只在筛选模式下显示，不做常显）**：FilterBar 顶部「拍摄状态」行（2026-11-29 文案精简，括号说明删除）——三枚 chip 带库内计数（`未去 X · 去过未出片 Y · 已出片 Z`），**统计与多选筛选合一**（点一次选中、再点取消；同时选中多个取 OR；三种全选等价于状态不筛；计数按当前列表数据源统计、随 FilterBar 呈现故天然只在筛选模式下出现，桌面左列与手机抽屉一致）；SpotDetail 字段区「状态」行三键一键切换（即时 PATCH，当前态金色高亮，回收站已删除机位只读展示）；SpotCard 右簇徽标——`shot` 金色「已出片」、`visited` 灰色「去过」、`unvisited` 无徽标（默认态不加噪）；**地图 marker 不动**（金/红/绿三重语义已满载，防过载）。
- **零新增依赖**；契约冒烟 +3（POST 缺省/显式/400、PATCH 改写、`?visitStatuses=` 服务端筛选含多选 `visited,shot`）。
- 走查记录（IAB + API 双轨，2026-10-15）：老库重启增量迁移 → 既有行自动 `unvisited` ✅；筛选面板 chips「未去 · 1 / 去过未出片 · 1 / 已出片 · 1」计数正确、点「已出片」→ 命中 1/共 3 + 卡片金徽标、再点取消 ✅；详情切「已出片 → 去过未出片」→ API 落库 `visited`（后复原）✅；marker 无任何新增视觉 ✅。走查注意：SW `registerType:'prompt'` 下新构建需点一次「立即刷新」提示条才生效（本机 3006 源预缓存了旧 bundle，首测未生效即此因）。

### 7.13 地图参考线工具（2026-10 交付，队列④首版；同日按用户反馈 v2/v3 迭代）

- **作用**：三点一线定位辅助——工具栏开关开启后，**地图点击两两配对连续成线（可画任意多条，互不干扰）**，线为**红色实线**（`#ef4444`，用户定稿：醒目优先；天青虚线初版被反馈不显眼）；每条线两端点均可**自由拖动微调**（22px 大热区）。**会话级不落库、零契约**（关闭开关/刷新页面即全部清除）；两线交点建点按拍板不做。
- **纯逻辑**：v1 曾加 `bearingDeg`（两点间大圆航向）+4 测，v2 随方位角徽标移除一并删除（无消费者不留死代码）；2026-10-25 恢复角度展示时**未重建该函数**——直接复用优化队列⑦ 的 `shared/geo.ts` 同款数学 `initialBearingDeg`（与 `destinationPoint` 互逆），度数取整归一复用 `shared/compass.ts` 的 `normalizeBearing`，线长用同文件 `haversineDistanceM`，零新纯函数。
- **交互**：顶部工具栏开关（开启后按钮变红色「结束参考线 · N 条」文本态，再点全部清除）；地图点击优先级 = 建点放置/移动模式 > 参考线放点 > 取消选中；工具开启期间点击两两配对成线，连续绘制；待配对点（单点态）本身也可拖动。
- **渲染**：MapView `RefLineLayer`（红色实线 + 可拖端点 + 待配对点 + 中点徽标；端点外层 22px 透明热区 + 内层 14px 实心点）。
- **中点徽标（v3.2，2026-10-25 应需求恢复 v1 角度展示并升级）**：**每条线一枚**（用户拍板），位于两端算术中点，内容 = 「度数 · 线长」（如 `258° · 1.2km`；度数 = A→B 罗盘方位角取整归一，箭头 SVG 随方位角旋转指示方向；线长 <1km 取整米、≥1km 一位小数公里）+ **红色小箭头、墨黑底白字**（用户拍板，与红色实线同族、不抢机位金色）。命令式实现与端点同架构：store 增 `badges[]`（非交互 `interactive:false`、zIndexOffset 1400 < 端点 1500），DivIcon 结构固定、类名锚定——`refreshBadge` 直接改 icon 内部节点的 `transform`/`textContent`（**不 setIcon 重建 DOM，零闪烁**），端点 drag 处理器内实时调用（零 React 参与）+ 每渲染幂等同步兜底；全部数值由线几何派生、零独立状态，「结束参考线」随 store 一并回收。
- **中点徽标 v3.3（同日用户两拍板：沿参考线居中放置 + 线变短先缩小再隐藏）**——设计原则「**姿态沿屏、数值沿地**」：
  - **姿态**：pill `transform = translate(-50%,-50%) rotate(pillAngle) scale(s)`（先居中再绕自身中心旋转，位置仍压线中点）。屏幕角经 `map.latLngToContainerPoint` 取两端容器像素后**复用 `shared/compass.ts` 的 `compassAngleFromVector`**（Leaflet 折线是投影平面直线，用屏幕角才精确贴线；大地测量数值不变——数字是测量口径、姿态贴合视觉）。屏幕角 ∈ (90°,270°)（朝左）时 `pillAngle = 屏幕角 − 180` 保文字永不倒立；箭头本地旋转 = (屏幕角 − pillAngle) + 90°——翻转后世界方向仍指向 B（如大地角 236° 显示为 pill 56° + 箭头本地 270°）。
  - **屏长自适应**：`scale = clamp(linePx / (pillWidth + BADGE_FIT_SLACK_PX), BADGE_MIN_SCALE, 1)`，隐藏条件 `linePx < BADGE_MIN_SCALE×pillWidth + BADGE_FIT_SLACK_PX`（连下限都放不下；两常量 0.55 / 16 模块顶部可调，无第三个魔数）。pillWidth 用 `offsetWidth` 布局宽度（不受 transform 影响）；隐藏用 **`visibility:hidden` 而非 display:none**（后者 offsetWidth 测 0，恢复时算错一帧），隐藏时 transform 保留旧值不再更新，恢复即重算。拖动端点时实时生效（refreshBadge 本就在 drag 链路里）。
  - **刷新时机**：地图缩放不经过 React——RefLineLayer 新增 useEffect 监听 `map.on('zoomend moveend')`（带 off 清理）对全部 badges 重算；与 Leaflet marker 图标 zoomend 才重排的行为一致（缩放动画期间保持旧尺寸属 Leaflet 一贯表现）。零新纯函数、零契约零 DB、仅改 `MapView.tsx`。
- **中点徽标 v3.4（同日第三轮反馈收敛：删箭头 + 水平贴线旁，最终形态）**：v3.3 的旋转贴线与法向偏出均被用户否掉（「还是垂直居中」）——实际诉求 = **pill 不随线旋转、保持水平可读 + 位置沿线段水平居中 + 贴在线旁不压线**，箭头删除（纯文本「度数 · 线长」）。实现：transform 回 `translate(-50%,-50%) scale(s)`（无 rotate）；位置 = `containerPointToLatLng([线中点X, 线中点Y − (pillHeight/2)×scale − BADGE_OFFSET_GAP_PX(6)])`——底边与线间隙恒定、水平与线中点精确对齐；icon html 单层化、CSS 删 `__arrow` 规则。屏长自适应 / zoomend 监听 / 清场不变。仅改 `MapView.tsx` + `index.css`。
- **中点徽标 v3.5（同日第四轮，用户明确「和参考线水平」= pill 与线平行，最终形态）**：**根因修复——v3.3 以来「平行」从未成立**：CSS `rotate` 基线是「水平向右」，罗盘角基线是「正北」，`rotate(screenAngle)` 实际让 pill 与线**垂直 90°**（v3.3 的数值断言是同一公式自比的同义反复，没抓住它）。正确公式 `rotate = screenAngle − 90` 归入 (−90,90]（轴线等价 ±180° 保文字不倒立）；法向偏出、沿线居中、屏长自适应、删箭头全保留，`compassAngleFromVector` 恢复使用。仅改 `MapView.tsx`。走查用**独立平行性断言**（pill 长轴向量由 rotate 角独立计算、与线单位向量 |dot| = 1.0000）+ 截图目检双确认。教训：视觉方向断言必须独立于实现公式，「rotate 值 = 期望值」的自比断言会掩盖基线定义差异。
- **拖动架构（v2→v3 两轮迭代，彻底修复「调整受限/不跟手」）**：v1 在 `drag` 事件实时回写 App + 受控 `position`——React 与 Leaflet 争抢图标，拖动发死；v2 改「拖动期间 Leaflet 原生接管 + `dragend` 才提交」但端点仍由 react-leaflet `<Marker>` 渲染——**每次 drag 触发的重渲染都会让位置 prop 数组身份变化 → react-leaflet `updateMarker` 调 `setLatLng(旧值)` 把图标往回拽，「非常不跟手」的真正根因（用户真实鼠标实测确认）**；**v3 端点彻底脱离 React，改纯 Leaflet 命令式管理**——`RefLineLayer` 内部用 `useRef` 持有命令式 `L.Polyline`/`L.Marker`，每次渲染后幂等同步（数量对齐 + **线与端点坐标全量刷新**——首个 v3 版本漏刷新建 polyline 的坐标导致「线消失」，命令式图层的同步必须覆盖全部几何），拖动中 `drag` 处理器**直接 `polyline.setLatLngs` 跟手（零 React 参与）**，`dragend` 才提交 App（提交后的同步 `setLatLng`/`setLatLngs` 与拖动终态一致，无视觉跳变），卸载时全量 remove；端点 DivIcon 模块级单例。
- **拖拽释放误放点修复**：marker 拖拽松手（mousedown+mouseup=click）后 Leaflet 对 map click 的抑制不覆盖此路径，会在落点多出一条 pending——端点图标创建时即挂 DOM 级 `click` stopPropagation（`addTo` 后 `_icon` 同步存在；v2 曾用 ref 回调时机挂，但 `_icon` 未建而失效）+ App 侧 300ms 拖后放点防护双保险。
- **重要发现（react-leaflet v4）**：`MapContainer` 的 props 挂载后不可变（官方明示），`className` 模板里的动态类（placing/moving/refline）**永远不会生效**——新增 `ContainerCursorClass` 内联组件用 `classList.toggle` 按状态直改容器 class，顺带修复了此前 placing/moving crosshair 光标同样不生效的隐性缺陷。
- **延伸线（优化队列⑦，2026-10 交付）**：双击端点沿「该端背离另一端」的射线延伸（也可双击尾点收回；默认长度 = 主线长度；**两端各至多一条、可并存**），拖回端点 <10m（`MIN_EXT_LENGTH_M`）同样视为收回。尾点拖动**被约束在射线上**：指针位置经 `projectPointOnRay`（大圆沿轨分量、clamp ≥0）投影后尾点吸附（只能改变延伸长度、不能改变方向）；主线端点被拖动时延伸线起点/方向实时跟随（端点 drag 处理器内 `refreshExtGeometry`，零 React）、**尾点保持长度重新投影**（拍板）。样式：主线同色 `#ef4444` 虚线（dashArray `7 7`）**不降透明度**（用户拍板，仅以虚线区分）；尾点为空心红环小点（22px 热区、zIndexOffset 1400 < 端点 1500）。纯逻辑 `shared/geo.ts`（`haversineDistanceM` / `initialBearingDeg` / `projectPointOnRay`，Vitest 覆盖）；状态仅存长度（`RefLineState.pairs[].exts = {a,b}`，尾点坐标渲染期由几何派生），RefLineLayer v3 命令式 store 增 extLines/extTails、每渲染幂等同步全量几何（v3 教训）；端点/尾点 marker `bubblingMouseEvents: false` 抑制双击时的地图缩放；「结束参考线」/关闭开关全清（含尾点，无泄漏）。零契约零 DB。
- **走查记录（IAB，2026-10-15，v3 合成事件双程验证）**：多线连续绘制（2 点成 1 线、按钮「结束参考线 · 1 条」）✅；红色实线（无 dash）✅；中点徽标已移除 ✅；**端点拖动位移与拖动位移精确一致且可重复**（(500,650)→(740,470) = +240,-180；再拖 →(590,670) = -150,+200）——v1/v2 中该断言恒为 (0,0)，v3 转绿 ✅；拖拽释放无误加 pending（端点数守恒）✅；结束清场复位 ✅。走查环境坑（诚实记录）：IAB 的 cua 坐标点击在个别标签页会整体失效（连 React 按钮都无效果，重开标签页恢复）；页面会被 IAB 自动重载清零状态（断言前先确认工具态）；SW 预缓存换版需注销 SW+清缓存；`document.hidden=true` 冻结 rAF 时 MarkerDrag 的图标更新停摆但 `_latlng` 与状态仍正常。
- **走查记录（IAB，2026-10-25，中点徽标）**：画线即出徽标、每线一枚、中点 = 两端算术中点（截图目检 pill 压线）✅；**度数三重闭环**——屏幕像素几何反推（atan2 保形投影）113.87°→114°、110.3°→110°、拖动逐点 115°→120°→125° ✅；**线长 Mercator 反演 haversine 精确闭环**（反演 21.77km ↔ 徽标 21.8km；14.3km ↔ 14.3km）✅；**拖动实时刷新**（drag 中途三步徽标逐步跟随、零 React 链路生效），dragend 提交后终态无跳变 ✅；结束清场 0 徽标 0 端点 ✅；手机视口 390×844 徽标完整可见（115×22px）、中点精确 ✅；computed style 与拍板一致（墨黑底 rgba(12,10,9,.88) / 白字 / 红箭头 #ef4444 rotate(方位角) / 等宽 11px 700）✅。环境坑（延续）：本轮 IAB cua 通道整体失效（全程用页面内合成 MouseEvent 替代——直接派发到 `.leaflet-container`，注意这会绕过端点 icon 的 click 抑制、点在端点经纬度上仍会放点）；截图绘制表面异常（瓦片黑屏但 SVG/marker 层可见），视觉以 DOM computed style + 裁剪截图双轨为准；地图视野曾被环境意外平移一次（参考线经纬度固定、跟随地图移动属正确行为）。
- **走查记录（IAB，2026-10-25，徽标 v3.3 沿屏姿态 + 屏长自适应）**：三线姿态**逐度精确**——NE 向 60° 不翻转 pill rotate(60°)+箭头本地 90°、SE 向 121° 自动翻转 pill rotate(−59°)+箭头 270°、西向 257° 翻转 pill rotate(77°)+箭头 270°，中点全对 ✅；大地闭环 `containerPointToLatLng` 反算 65.7°→徽标 66°、12.8km→12.8km ✅；**缩放序列（fiber 反查 map + setZoom animate:false）** z12→z7：scale 1→1→**0.877**→隐藏→隐藏→隐藏、放大立即恢复（scale 0.877 反推 pillWidth 109px、隐藏阈值 76px 与实测 linePx 109.7/55 完全自洽）✅；**拖动实时**——B 端拖短线 47px 立即隐藏、跨 90°/270° 边界翻转切换（66°→55/56°，取整抖动 ±1° 内）、终态 236°·28.3km 无跳变 ✅；清场干净、手机视口西向线 pill 旋转 51°（旋转包围盒 90×104 与 115×22 pill 旋转 51° 的数学精确吻合）✅。截图通道本轮超时（⑧ 同款），视觉以 DOM 几何双轨验收。走查环境坑（新增）：① **缩放按钮点击冒泡成地图点击**（stopPropagation 缺失待打磨项的恶化场景：参考线开启时 `el.click()` 的 clientX/Y=(0,0) 会经参考线两两配对产出零长线，实测 6 次按钮点击 = 3 条零长线）；② **React fiber 反查 map 实例**为受控缩放标准通道（`.leaflet-container` 的 `__reactFiber$` → 遍历查 `pendingProps.value._container === div` → 挂 `window.__smMap`）；③ 合成 dblclick 不触发 Leaflet DoubleClickZoom；④ 并行会话在同一仓库交付（走查中高德导出功能入库、测试 140→155、文档被同步更新）——**提交前必须重查 `git status`，文档编辑需基于最新文件**。
- **走查记录（IAB，2026-10-25，徽标 v3.4 水平贴线最终形态）**：无 rotate（transform 仅 `translate(-50%,-50%) scale(1)`、pillH 22 = 布局高）、**centerXDelta = 0**（pill 中心 X 与线中点 X 精确对齐）、**bottomGap = 6px**（pill 底边与线在中点 X 处的间隙 = BADGE_OFFSET_GAP_PX 精确）✅；无箭头（无 `__arrow` 节点、pill 单层文本）✅；缩放 scale / 隐藏恢复、清场 0 徽标 0 端点回归 ✅；截图目检 pill 水平贴线上方、线本体完整无遮挡 ✅。
- **走查记录（IAB，2026-10-25，徽标 v3.5 平行贴线最终形态）**：**独立平行性断言**——pill 长轴单位向量由 rotate 角独立计算（cos/sin），与线单位向量 |dot| = **1.0000**（不再与实现同源自比）✅；rotate(−27°)（屏幕角 63°−90，线向右上 pill 沿右上倾斜）✅；perpDist 17px（半高 11 + gap 6）✅；alongOffset −0.4px（沿线居中）✅；无箭头、大地数值 63°·26.2km ✅；截图目检 pill 沿线斜置贴线上方、线本体完整无遮挡 ✅；清场干净 ✅。

### 7.14 机位导出·高德「地图标记」（2026-10 交付）

- **场景**：电脑不在身边的外出拍摄——出门前把选定的机位导出、上传高德，野外直接用手机高德 App 查看机位（描述含朝向/焦段/状态/备注）并一键导航。与 PWA（需服务可达）互补：高德方案**零基础设施、完全离线可用**，代价是快照不实时（野外不能新建机位）、无方位线/样张照片。
- **官方导入规格（wia.amap.com「地图标记」批量导入，PC 端操作；2026-10 实测）**：必须用官方 Excel 模板（「标记位置」9 列：名称/*经度/*纬度/*地址/颜色/图标(外轮廓)/图标(填充物)/描述/文件夹）；**坐标 GCJ-02（官方导入说明明文）**；有经纬度时地址可空（系统优先按坐标匹配）；名称 ≤40 字、描述 ≤600 字；颜色填系统色序号 1–8（1 蓝 #7E97FF / 3 青 #4CC7FF / 5 金 #FFBF00，不填默认蓝）；文件夹支持 `a/b` 多级自动创建；单次 ≤5 万行 / ≤20MB；重复导入不覆盖（"位置编码"仅存在于官方批量导出的数据，自编该列是否触发替换待验证——首版不做幂等更新，用文件夹分批 + 旧标记手动清理）。**CSV 实测被拒**（带 BOM 与不带 BOM 均报"不支持的文件格式"，帮助文案与实际行为不符）——故导出格式定为模板填数 xlsx。
- **契约**：`GET /api/export?format=amap&ids=&folder=`（`ExportParams`/`parseExportQuery` 见 §6.2，format 必填）；响应 xlsx 附件（`attachment; filename="shuttermap-amap-YYYYMMDD-HHmm.xlsx"`，ASCII 文件名规避编码问题）；只导出未删除机位（回收站条目永不出现在导出）；命中 0 个机位 → 400「没有可导出的机位」。GeoJSON 格式仍在候选队列。
- **实现（零新依赖）**：`services/zip.ts` 自研 zip 读写（Node 内置 `zlib.deflateRawSync` + CRC32 查表；**EOCD 字段偏移是硬规范**——曾把 cdOffset 写到 14 与 cdSize 重叠，产出结构损坏的 zip，回读自检抓出）；`services/amapExport.ts` 读取 `assets/amap-template.xlsx`（官方模板原件入库约 1.9MB，模块级缓存；**高德改版模板时到 wia.amap.com 批量导入页重新下载替换该文件即可**），仅替换 sheet1 数据区——示例行删除、机位行以 inlineStr 单元格写入（与模板示例同构，XML 转义 `& < > "`），其余 sheet/样式/图片字节原样保留后重新打包。**SW 运行时缓存对 `/api/export` 保持关闭**（vite.config.ts 负向先行排除）：导出是 MB 级二进制下载，进 50 条上限的 api 缓存会挤掉正常接口数据、离线时还会回放旧文件。
- **字段映射**：名称←机位名（40 字截断，空名→「未命名机位」）；经纬度←`wgs84ToGcj02` 输出 6 位小数（输出端转换，存储仍 WGS-84 §7.1）；地址←空；**颜色←拍摄状态**（unvisited=1 蓝 / visited=3 青 / shot=5 金，与项目徽标语义一致）；描述←`朝向：东90°/西265°；焦段：28-75mm；状态：已出片；标签：…；备注：…`（600 字截断、换行→「；」、定焦显示单值）；文件夹←查询参数 folder（缺省 `ShutterMap`）。
- **前端（ExportPanel）**：工具栏「导出机位」按钮（备份旁，箭头出托盘图标）→ Modal 面板：范围二选一（当前筛选命中 N / 全部 M；候选 `exportableIds` 始终基于未删除机位、随筛选联动，回收站模式强制默认「全部」）、文件夹输入（默认 `ShutterMap`，支持 `a/b` 多级、留空不分组）、「生成并下载」全宽主按钮 + 「模板与使用说明」折叠区（2026-11-29 收纳：模板字段 + 上传/查看/重复管理三段点击展开、默认收起，释放按钮空间）；下载走 `lib/api.ts` 的 `downloadExport`（fetch+blob + 从 Content-Disposition 取文件名，非 JSON 错误也能拿到 `{error}` 文案），成功提示带文件名与机位数。
- **验证（2026-10-25）**：typecheck + 测试 155/155（gcj02 真机锚点向量、模板填数 zip 回读自检：条目数一致/行数/示例行清除/XML 转义、契约冒烟 6 条）；隔离服务端到端（建点→导出→解包断言 + 400 反例）。**真机闭环（用户验收）**：三个郑州机位上传后位置零目视偏差（GCJ-02 精度实战合格）、颜色 2 蓝 + 1 金正确、描述完整、手机高德 App 内「地图标记」小程序查看 + 导航动线顺畅。
- **走查记录（IAB，2026-10-25，3016 隔离服务 + 4 种子机位含 1 软删除）**：无筛选默认「全部 3 个」（软删除不计入），生成下载提示 `shuttermap-amap-*.xlsx（3 个机位）`✅；设「夜间」标签筛选后重开面板默认「当前筛选命中 1 个」、下载 1 个机位 ✅；回收站模式强制默认「全部」且计数排除回收站条目 ✅；390×844 手机视口导出按钮 30×30 可见、无横向溢出，面板内容盒 366×576 完整在视口内（遮罩层 0.4px 亚像素溢出属 fixed 取整伪影，非缺陷）✅。IAB Playwright click 超时（已知环境坑），全程页面内 `el.click()`。

### 7.15 卫星档影像源切换器（2026-10 交付）

- **背景**：Esri 现行卫星图部分区域有云层遮挡，希望切到无云影像参考（用户需求：在卫星图页面新增切换卫星图源的功能，天地图矢量档不动）。
- **可行性实测（2026-10-25，本机网络）**：
  - 「当前源的历史版本」= Esri World Imagery Wayback：官方产品，2014-02-20 起共 197 个版本快照（最新 2026-09-24），配置 JSON 在 `s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json`（该 S3 可达），瓦片模板 `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{release}/{z}/{y}/{x}`，与 Leaflet 直接兼容、免 Key。**但瓦片域名 `wayback.maptiles.arcgis.com` 在国内网络不可达**：DNS 应答轮换污染（先后解析到 103.246.246.144 / 202.160.130.52，均非 AWS CloudFront 正常段；223.5.5.5/119.29.29.29/8.8.8.8 UDP 查询被劫持返回空，DoH 亦超时），IPv4/双栈 TCP 连接 10s 超时；Esri Clarity（`clarity.maptiles.arcgis.com`）已 301 并入 wayback 同域同挂；同机 `server.arcgisonline.com` 秒通可对照，判定为针对性阻断而非本机网络问题。**将来部署环境若走代理（如 NAS + Tailscale 出口）可复活**——架构按多源切换器设计，再注册一个源即可。
  - 「增加替代卫星源」可行：**天地图影像 img_w**（复用现有浏览器 Key；无 tk 请求实测返回 418，与 vec_w 同一 DataServer 鉴权机制，域名白名单同域生效）+ **EOX s2cloudless**（Sentinel-2 逐像素去云镶嵌，全图保证无云；**2018–2023 六个年份版本全部实测可用**（2016 已 404 下架）；10m 分辨率仅街区级（z14 可辨主干道/操场、无单体楼栋轮廓），定位是「有云时保底看清地面」+「不同年份地物变化参考」；免 Key，attribution CC BY 4.0；实测 ~1s 出图）。
  - **不接入的源**：高德/腾讯卫星（GCJ-02 坐标系，破坏「坐标全链路 WGS-84」铁律且条款风险）、Google/Bing/Mapbox（Key/ToS 门槛，违背不新增重量级依赖约束）。
- **契约**：`AppConfigDTO` 新增 `tiandituImgUrl` / `tiandituCiaUrl`（img_w/cia_w 已拼 tk 模板；null=未配置 Key）。零 DB、零新依赖。
- **渲染（MapView 卫星分支按 `satSource: 'esri' | 'tdt'` 渲染，沿用显式 key 强制重挂铁律）**：
  - `esri`（默认）：现行 World_Imagery，逐像素不变；
  - `tdt`：img_w 底图 + cia_w 影像注记双层（subdomains t0–t7、maxNativeZoom 18）；**不套 `tile-tdt` 定向滤镜**（那是矢量路网的压紫配方，影像不动滤镜不压暗）；
  - ~~s2cloudless~~：曾接入 `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-{year}_3857/default/g/{z}/{y}/{x}.jpg`（2018–2023 六年份、免 Key、attribution CC BY 4.0），**2026-10-25 用户实机试用后移除——10m 分辨率（10m/px，街区级、看不清楼栋）不满足看细节的需求**。若日后想恢复：MapView 加回一个 TileLayer 分支 + `SatSource` 联合类型加 `'s2'` + SW 缓存规则加回 `tiles.maps.eox.at` 即可，可行性数据见上（实测 ~1s 出图、六年份全可用）。
- **UI（SatSourcePicker，2026-10-25 用户两次反馈定稿）**：①首版工具栏独立「影像」popover 按钮被否决——改为**内联子控件**：底图三档保持原样不动（2026-12-02 起展示顺序为 天地图/标准/卫星、默认天地图，见 §2.1），选到卫星时在底图控件（桌面 segmented / 手机循环按钮）正下方出现源条（与主 segmented 同构小一号示从属）；②s2 移除后源条为 **Esri / 天地图影像** 两项，**未配置天地图 Key 时整个源条不渲染**（仅剩一个源时切换条无意义，App 侧 gating `layer==='satellite' && tianditu`）；`satSource='tdt'` 时 Key 消失（配置移除）自动回落 esri（与底图档 clamp 同型）。
- **SW 缓存**：瓦片 CacheFirst 规则维持 OSM/Esri 两域（LRU 300 条/14 天）；天地图域名排除（条款禁持久缓存）；EOX 域名曾随 s2 源加入、随其移除同步撤销。
- **走查记录（IAB，2026-10-25，3021 真 Key / 3022 无 Key 隔离服务 + 2 种子机位）**：无 Key 态——`/api/config` 五字段全 null、底图档仅「标准/卫星」、影像源面板仅两项（Esri/无云）天地图影像隐藏 ✅；真 Key 态——面板三项齐全（Esri 默认选中）；切无云镶嵌 → 24 张瓦片全部 `tiles.maps.eox.at`、attribution「Sentinel-2 cloudless © EOX IT Services（含修改的 Copernicus Sentinel 数据）」、年份 chips 2018–2023 出现，切 2018 → 24 张 `s2cloudless-2018` / 0 张 2023 残留（key 含年份强制重挂生效）✅；切天地图影像 → img_w 24 张 + cia_w 24 张双层（t0–t7 轮转、URL 带真实 tk）、attribution「© 天地图」✅；**marker 三源零漂移**（(659,326)/(591,365) 逐像素一致）✅；标准↔卫星档往返 picker 随层出现/消失、attribution 干净无残留 ✅；`dist/sw.js` 实含 `tiles\.maps\.eox\.at` CacheFirst（map-tiles）规则且不含 tianditu 域名 ✅；**img_w 真 Key 出图三重旁证**——curl（浏览器 UA+Referer）200 image/jpg、页面内资源计时真实传输 0.5–2.8s、同 Key 同机制 vec_w 在同一浏览器实渲 44 张（IAB 隐藏页冻结图像解码导致 naturalWidth 不就绪，像素级渲染未能在本环境直接取证，待用户可见浏览器复核）。**s2 移除后复验（同日第三次走查）**：源条两项（Esri/天地图影像）位于卫星档正下方、天地图影像 img_w 24 + cia_w 24、marker 零漂移（(601,329)/(533,368) 与移除前逐像素一致）。
- **顺带修复既有布局缺陷（手机视口工具栏溢出，走查中抓到）**：header 右簇原 `shrink-0` 阻止收缩，flex-wrap 永不触发——355px 视口（390 物理宽）下「切换底图」右缘 410px、影像源按钮右缘 563px 均在视口外不可见不可点（影像源切换器之前的所有走查均未覆盖此按钮故未暴露）。改 `min-w-0` 后手机端三行排布（y 12/50/91）全部入视口、面板 fits（87→343）；桌面 1280 回归单行无变化。**教训：走查工具栏类改动必须验证新增控件在窄视口下的位置，`shrink-0` 与 `flex-wrap` 是互斥意图。**
- **走查环境坑（新增）**：① 天地图瓦片接口按 **User-Agent 拒非浏览器请求**（curl 默认 UA → 403「Key权限类型为:浏览器端，请使用浏览器访问」code 301012；带浏览器 UA 即 200）——验证瓦片可达性时 curl 必须带 `-A "Mozilla/…"`；② **IAB 隐藏页（document.hidden=true）会冻结跨域图像的解码/呈现**：Leaflet 瓦片 <img> 的 onload/naturalWidth 不就绪（`.leaflet-tile-loaded` 为 0）但网络层照常请求（PerformanceResourceTiming 可见真实传输时长）；`visibility.set(true)` 拉不起被遮挡的主窗口；同源 fetch 不受影响；判定方法=同源探针 + 资源计时对照；③ 跨域瓦片的 `encodedBodySize/transferSize` 恒为 0（无 Timing-Allow-Origin 头的隐私行为），不能用来判成败。

### 7.16 区域标记（2026-11 交付）

- **背景与定位**：城市机位「精确到楼」的 POI 语义之外，存在**大范围自然风光目的地**（景区/徒步路线/某条线上的自然风光）——没有一个必须站上去的精确点位，标记价值在"这一片值得去 + 它在哪"。区域标记承担两职：**标记职责**（收藏想去的地方）与**规划职责**（点位分布本身就是信息——看散布形成地理骨架、排旅行动线；配合参考线工具可量两地面距/方位即动线里程）。GIS 对偶：机位 = POI（点），区域 = AOI（面语义、点锚定，v1 不做范围圈——用户拍板不做半径圆）。
- **架构决策（复用机位实体）**：区域不是新表新路由，而是 `spots.kind: 'spot' | 'area'` 字段——样张/标签/备注/回收站/备份/搜索/导出全部免费复用；语义差异全部是**减法**（区域无朝向/焦段/FOV，这些字段本就可空，现有降级路径直接走）；「区域 ↔ 机位」互转（踩点后发现精确点位）就是 PATCH 一个字段。独立实体会让每项基础设施双份，且区域与机位永远无法同屏。
- **契约**：`shared/types.ts` 单一来源 `SPOT_KINDS = ['spot','area']`；`SpotCreateInput.kind: z.enum(SPOT_KINDS).optional()`（缺省服务端落 `'spot'`）、`SpotDTO.kind` 必返；筛选 `FilterQuery.kinds?: SpotKind[]` → `GET /api/spots?kinds=spot,area`（逗号拆分 + 枚举过滤，`parseSpotsQuery`/`spotsQueryToString` 跟随）；语义与 visitStatuses 同构：**选中 OR、缺省/空数组/双全选不筛、与其他条件 AND**。
- **DB**：`kind TEXT NOT NULL DEFAULT 'spot'`——PRAGMA+ALTER 模式第五用，ALTER 带默认值自动覆盖存量行（**存量数据天然全是机位**，零回填）；`mappers.normalizeSpotKind` 容错（脏值降级 spot）。
- **筛选 UI（用户拍板：不做独立工具栏视图开关，进 FilterBar）**：筛选面板顶部「类型」行两枚多选 chips（机位 / 区域，OR 语义与 visitStatuses 一致：不选=全部同屏、只选一个=单独显示）；拍摄状态统计行的计数**跟随当前类型筛选联动**（仅区域时统计的就是区域的未去/去过/出片，避免"筛了区域但计数含机位"的心智错位）；`hasFilter`/`filterCount` 计入 kinds。
- **地图图标（用户拍板：圆形保留 + 双峰剪影）**：区域 marker 与机位同构的 30px 圆盘（`iconSize/anchor` 不变、点击热区/Leaflet 定位不变），**色相换青绿**（与机位金色、参考线红、恢复辉光绿拉开距离），内部符号为**双峰剪影**（自然语义；区域无朝向不需要方向层，图标比机位简洁）。配套：选中取景环青绿、回收站态沿用暗红盘 + X（`.is-deleted` 逻辑复用，kind 不改回收站视觉）、恢复辉光复用。色相经预览页比选后定稿（实现前不碰仓库的会话内对比页）。
- **名称标签（用户拍板：做，但默认关 + 工具栏开关）**：区域 marker 常显名称 pill（规划职责刚需——全国视野下认得出哪个点是哪；机位不常显名，密集会碰撞）；工具栏图标开关「区域名称」（默认**关**，与聚合/回收站开关同款交互）；pill 墨黑底白字（复用参考线徽标视觉语言），挂在 marker 正下方；空名/回收站态不显示。
- **表单（SpotForm）**：顶部「类型」二选一（机位 / 区域），编辑可互转（朝向/焦段数据保留仅不再展示，转回机位数据还在）；选区域后**隐藏**朝向罗盘、焦段、FOV 锥长区块（纯隐藏不置灰）；新建区域时用已有 `/api/geocode/reverse` **预填地名**作默认名（景区/山名直接可读，比「未命名机位」体验好）。
- **详情/卡片**：SpotDetail kind 徽标（区域款青绿）；区域隐藏朝向/FOV 区块；「状态」三键照常（核心字段：想去/去过/出片 = 旅行规划语义）；日出日落光线面板保留（对规划住宿/赶路有用），最佳光线因无朝向自然显示"无朝向"沉底零改动；底部「转为机位/转为区域」一键按钮（PATCH kind + 打开编辑表单补字段）。SpotCard 类型徽标 + 区域款封面占位（山形图标）。
- **聚合后路（用户拍板：v1 不参与聚合，但留后路）**：`SpotLayer` 内把数据分两路——机位走现有 `clusterSpots` + marker 路径**一字不动**；区域走独立 marker 列表（任何缩放级别逐点渲染、永不进聚合输入）。后路 = `clusterSpots` 输入本就是 `Spot[]`，将来把区域数组喂进去即可（函数零改造 + 单独画簇）。
- **导出**：高德导出**包含区域**（用户拍板）：描述列加「【区域】」前缀、颜色沿用状态色（外出时区域也有导航价值）；`amapDescription`/`amapRows` 加 kind 分支，零契约变更。
- **测试**：filter +4（kinds 空=不筛/单选/双全选=不筛/与 visitStatuses AND）；spots 契约冒烟 +6（POST kind 缺省与显式、400 反例 `kind=park`、PATCH 互转、`?kinds=area` 服务端筛选、老库迁移专项存量行 kind='spot'）；amapExport +1（区域描述前缀）；cluster 测试零改动。
- **走查记录（IAB，2026-11-04，3031 隔离服务 + 临时数据目录；种子 = 3 机位 + 3 区域，含空名区域与 1 软删除区域）**：
  - **API 双轨**：POST kind 缺省 spot / 显式 area 落库 ✅；软删除后 `?deleted=1` 可见 ✅；`?kinds=area` 服务端筛选只返回区域（2 条，`every kind==='area'`）✅；老库迁移由契约冒烟单测覆盖（手工老 schema 库 → openDatabase → 存量行 `kind='spot'`）✅。
  - **图标与标记**：地图 5 个 marker = 3 机位 + 2 区域；区域盘 `rgb(45,212,191)`（#2dd4bf）30×30、viewBox 30、双峰 path 正确、无方向层；机位盘金色 `rgb(245,179,43)` 带 dirs 层逐像素无变化；区域不进聚合输入（机位聚合路径零回归）✅。
  - **名称标签**：默认无 pill；点工具栏「区域名称」→ `aria-pressed=true` + 按钮青色激活态 + 仅具名区域出 1 枚 pill（空名区域不显示）；pill 墨黑底白字 10px、`pointer-events:none` 不挡交互；手机 390×844 完整可见 ✅。
  - **类型筛选与统计联动**：FilterBar 类型 chips「机位 · 3 / 区域 · 2」；点「区域」→ 命中 2/共 5、地图 spot marker 0 / area 2、列表卡片区域徽标 ×2；**状态统计当场切换到区域口径**（未去·1 / 去过·0 / 已出片·1）✅。
  - **详情/卡片**：区域详情 eyebrow `AREA · id` + 区域徽标，dl 仅 状态/坐标/更新（**朝向/焦段行隐藏**）、FOV 区块不渲染、SUN 面板保留（无朝向故无最佳光线行）；卡片区域款显示山形占位 + 区域徽标 + 无朝向行 ✅。
  - **互转动线**：详情「转为机位 →」→ PATCH 落库 `kind='spot'`（API 复核）+ 编辑表单打开且类型选中「机位」（金色激活）、朝向/焦段区块恢复可补；表单内切「区域」→ 两区块当场隐藏 ✅（种子已还原）。
  - **表单与预填**：新建放置 → 类型默认机位；切区域后区块隐藏、占位文案「未命名区域（会尝试按位置自动填入地名）」、按钮「保存区域」；秦岭山区坐标 `/api/geocode/reverse` 返回空名 → **预填按设计静默跳过**（降级正确），城市坐标（郑州 34.7466,113.6254）返回「交通银行 · 郑州市 · 河南省」证明链路完好 ✅。
  - **回收站/恢复**：软删除区域 = 暗红盘 rgb(127,29,29) + X（13px）、无双峰、无名称 pill；恢复后青绿盘 + 「已恢复」徽标 + 名称 pill + 撤销 toast；撤销后回回收站 ✅。
  - **手机视口 390×844**：无横向溢出，工具栏含新增「区域名称」按钮全部入视口（右缘 264px），名称 pill 完整（右缘 28px）；抽屉内筛选面板类型/状态 chips 正常（chips 双份 = 桌面隐藏列 + 手机抽屉两个实例的既有结构，非缺陷）✅。
  - **截图目检**（天地图底图）：青绿双峰盘、名称 pill、机位金色盘、类型 chips、卡片徽标渲染正确、无回归 ✅。
  - **观察**：区域色 #2dd4bf 在浅色底图（天地图/标准）上依赖墨黑描边保证可辨；预览页已备选 B 湖青/ C 苔绿，换色相只改 `index.css` 的 `--color-area` 一处。

### 7.17 探索机位（2026-11-08 交付）

- **背景**：对着地图探索新机位时，仅看底图很难判断某个点「有没有东西可拍、是不是自己预想的那样」。这类点位需要与已确认机位区分：地图上先标记、后续现场/影像核实后再转正。**范围定稿：仅机位（`kind='spot'`）可勾选**，区域不提供该开关（数据模型正交，将来放开零迁移）。
- **数据模型（用户拍板 A 方案）**：独立布尔字段 `isExplore`，与 `kind` 正交，不扩 `SPOT_KINDS`——探索是「确认程度」维度而非标记类型；DB 列 `is_explore INTEGER NOT NULL DEFAULT 0`（PRAGMA+ALTER 模式第六用，存量行自动为正式机位，零回填）。
- **契约**：`shared/types.ts` 的 `Spot.isExplore: boolean`、`FilterQuery.explore?: boolean`（仅看探索）；`shared/api.ts` 的 `SpotCreateInput.isExplore: z.boolean().optional()`、`SpotDTO.isExplore: boolean`，`parseSpotsQuery`/`spotsQueryToString` 支持 `?explore=1`；`shared/filter.ts` 的 `FilterableSpot` 加字段，`spotMatchesQuery` 加一条 AND 判断。标签常量 `EXPLORE_TAG = '探索转入'` 进 shared 单一来源。
- **状态约束（服务端兜底 + 前端只读）**：探索态只能「未去」——POST/PATCH 时若目标状态为 `isExplore=true`，服务端**强制落 `visit_status='unvisited'`**（即使请求显式传 `visited`/`shot`）；详情页状态行在探索态只读显示「未去（探索中）」。已有 `visited`/`shot` 的机位在编辑表单勾选探索时，前端确认「会重置拍摄状态为未去」。转正不自动改状态（保持未去，符合"刚确认、还没去拍"）。
- **自动标签「探索转入」（用户拍板：做，按推荐实现）**：转场钩子放**服务端 PATCH**——`is_explore` 由 1→0 时，取 `patch.tags ?? 现有 tags`，不含「探索转入」则追加；已存在不重复；标签已满 20 个则跳过（不挤掉用户标签）。原子、对任意 API 调用者生效；标签是普通标签，可删可筛可导出。
- **图标（用户拍板：只改颜色，不加虚线）**：新增 `--color-explore: #a78bfa`（紫罗兰），`spotIcon` 按 `isExplore` 追加 `is-explore` 类，圆盘底色与选中取景环用该色；形状、方向层、选中缩放、聚合盘、回收站 X、恢复徽标全部不动（删除态仍暗红、恢复态仍绿色）。
- **表单/详情/卡片**：SpotForm 在「类型=机位」时显示「探索机位」复选框（区域隐藏），`SpotFormDraft` 透传；SpotDetail 标题旁紫色「探索」徽标 + 状态只读（**不做**快捷转正按钮，转正只走编辑页取消勾选）；SpotCard 紫色「探索」徽标。
- **筛选（2026-11-08 修正）**：FilterBar 类型行把「探索 · N」作为与机位/区域**同层的第三类**，多选 **OR**（命中任一即显示）；**「机位」= 正式机位（不含探索）**，三个 chip 计数互斥不重叠。最初实现为「探索 = 叠加在类型上的 AND 仅看开关」，导致「机位」单独勾选含探索、「机位 + 探索」反而只剩探索（用户反馈），已按同层多选修正。拍摄状态统计跟随类型选择（含探索）口径联动；`hasFilter`/`filterCount` 计入。
- **导出**：高德 amap 描述列加「【探索】」前缀（与「【区域】」同机制）；转正后「探索转入」标签自动进入标签行。
- **测试更新点**：filter +1（机位/探索/区域同层 OR，机位不含探索）；spots 契约 +5（POST 缺省 false / 显式 true 且强制 unvisited、PATCH true 强制 unvisited、true→false 自动标签与去重、标签满 20 跳过、`?explore=` 与 `?kinds=` 的 OR 筛选）；amapExport +1（【探索】前缀）；老库迁移断言 `is_explore=0`；既有 `Spot`/`SpotDTO` 夹具跟随新字段。
- **实时走查步骤（隔离数据目录 + 独立端口）**：① 建探索点 → marker 紫盘、详情紫色徽标 + 状态只读；② 筛选「探索 · N」与取消筛选；③ 编辑取消勾选 → marker 变金 + 自动出现「探索转入」标签 + toast；④ API 复核 PATCH 强制未去与标签去重；⑤ 导出 xlsx 解包断言描述以【探索】开头；⑥ 手机视口复选框与筛选 chip 正常。
- **已知取舍**：探索机位仍参与聚合，低缩放级别会被金色数字盘覆盖颜色（与区域不同，v1 接受；如反馈需要再加混合簇角标）。
- **交付走查（2026-11-08，3042 隔离服务 + 临时数据目录；真实 data/ 未动）**：API 13 项全 PASS——POST 缺省 false / 显式 true 且强制 unvisited（即使传 shot）/ 区域强制 false、`?explore=1` 仅返回探索点、PATCH 强制未去、转正自动补「探索转入」且重复转正不重复、满 20 标签跳过、转区域清标记不加标签、导出 attachment + zip 魔数；xlsx 解包描述含【探索】✅。IAB 实机——marker 底色金 `rgb(245,179,43)` / 青绿 `rgb(45,212,191)` / 紫 `rgb(167,139,250)` 三态分明 ✅；筛选「探索 · 1」→ 命中 1/共 5、地图仅 1 枚紫盘、卡片探索徽标 ✅；详情紫色「探索」徽标 + 状态只读、无状态按钮 ✅；编辑表单复选框已勾选、区域表单不渲染 ✅；取消勾选保存 → marker 变金、计数归 0、标签「探索转入」出现、flash「已转为正式机位，并添加标签『探索转入』」✅；手机 390×844 无横向溢出、抽屉内筛选 chip 可见（154–213px）✅。

### 7.18 演示实例（demo mode，2026-11-30 交付）

> **状态变更（2026-12-27）**：Phase 1 完成后多用户正式版将直接替换线上演示站；演示模式（`SHUTTERMAP_DEMO` / `DemoBanner` / `demoMode` / 每日重置 cron）与演示种子数据不再保留，切换步骤见 §11.8。以下为历史实现记录。

- **背景（作品集场景）**：项目从「单人自部署工具」转向「简历作品集 + 朋友试用」——面试官打开链接就应能直接操作，登录/演示账号都是摩擦。取舍定稿：**不做账号系统、不做登录**，改为「公开演示实例（无登录 + 种子数据 + 每日重置）」+「个人工作台继续本地/Tailscale、真实数据不上公网」，两套实例、同一份代码。
- **运行时门控（核心：本地/个人站零差异）**：`SHUTTERMAP_DEMO=1`（或 `true`）由 `src/server/index.ts` 读取 → `AppDeps.demoMode` → `GET /api/config` 下发 `AppConfigDTO.demoMode: boolean`（缺省 false）。个人部署不设该变量：横幅不渲染、无任何行为分叉——与本地 `pnpm dev` 界面逐像素一致。代码改动仅「DTO 字段 + config 路由透传 + 客户端 DemoBanner」（种子/重置全部是运维动作，代码零参与）。
- **横幅**：App 左列（**搜索框下方**，2026-12-01 用户要求由上方下移）条件渲染 `DemoBanner`——墨黑底 + 金色描边/圆点，文案「**倡导文明拍摄，保护机位**」（2026-12-08 用户要求替换；演示数据每日重置说明保留在 README 与 DEPLOYMENT §7，不再放在横幅内）；`pointer-events-none` 不挡搜索/工具栏；手机 390px 下自动换行（左列 175px 宽），无横向溢出。
- **种子数据 = 黄金快照（不写种子脚本、不改代码）**：上线后由用户在演示站（或本地 `SHUTTERMAP_DEMO=1` 实例）用真实 UI 策展机位/区域/样张 → 停服务 → 将 `data/` 整目录打包为快照（如 `demo-seed.tar.gz`）→ 每日重置 = 停服务 → 清空 `data/` → 解包快照 → 启动。好处：策展即使用、照片/封面/EXIF 原样保留、无需维护 JSON；**快照库随启动自动迁移**（PRAGMA+ALTER 机制，老快照升级到新 schema）。
- **种子策展工具（2026-11-30）**：新增 `scripts/push-demo.mjs`（`pnpm push-demo`）——从本地 `data/shuttermap.db` 按标签（默认 `demo`）筛选未删除机位/区域，经公开 API 推送全部样张（优先原图、服务端重新压缩）、封面与说明，导入时去掉筛选标签；目标 `/api/config` 必须 `demoMode=true`（安全闸，`--force` 可覆盖）；一次性执行，随后冻结快照（重复运行会重复创建，时间戳=导入时刻）。
- **部署侧注意（详见 DEPLOYMENT.md §7）**：演示实例用**独立天地图 Key**（白名单只填 demo 域名，被刷/泄露只轮换它）；`SHUTTERMAP_KEEP_ORIGINALS=false` 控制快照与磁盘；重置 cron 必须在快照冻结之后再启用；种子坐标用公开景点，不用私人常去机位的精确坐标。
- **边界（刻意不做）**：不做注册/多用户/数据隔离（账号系统需 users 表 + 全查询隔离 + 找回密码邮件，2–4 周且挤占核心体验打磨）；不做登录页（个人实例不公开即无需要；将来真要把个人数据放公网再加单密码/Basic 门禁）。演示实例上的增删改每日重置即可，无备份义务、无真实数据风险。
- **测试**：`config.test.ts` +1（未设 `SHUTTERMAP_DEMO` → false；true → true，且与天地图 Key 相互独立），既有 `createApiApp` 构造点补 `demoMode: false`；169/169。
- **走查（2026-12-01 位置调整后；3100 干净源 + 临时数据目录）**：demo 态——`/api/config` `demoMode:true`，横幅 `role=note` 文案正确；**横幅位于搜索框下方**：桌面搜索框底 44.8 → 横幅顶 61.6（340×28.7 单行）、手机 390 搜索底 40.8 → 横幅顶 57.6（175×43.9 两行），均无重叠、无横向滚动、完全入视口 ✅。**首测 3099 仍显示旧位置**——该源上旧 PWA SW 缓存了旧 shell，换干净端口才正确（本地 UI 验证注意 SW 缓存）。个人态（同端口重启、不设 `SHUTTERMAP_DEMO`）——`demoMode:false`、`role=note` 计数 0、页面无「演示环境」字样、搜索正常 ✅。

### 7.19 公网部署配置（Caddy 自动 HTTPS，2026-11-30）

> **2026-12-27 变更**：当前线上实例将在 Phase 1 完成后由多用户正式版替换（仍使用同一台服务器与 Caddy/HTTPS）；演示重置 cron 停用、服务端备份不再保留，切换步骤见 §11.8。

- **形态拆分**：同一镜像两份 compose——`docker-compose.yml`（局域网/NAS，应用映射 3001）+ `docker-compose.prod.yml`（公网：Caddy 映射 80/443，应用仅 `expose` 到 compose 内网）。理由：NAS 用户不需要/无法签公网证书；公网必须 HTTPS（PWA 安装与 Geolocation 的 secure context 前提）。两份文件容器名/数据目录相同，**二选一运行**。
- **域名注入**：`Caddyfile` 用 Caddy 环境占位 `{$SHUTTERMAP_DOMAIN:default}`，域名只写在 `.env`（`SHUTTERMAP_DOMAIN`），换域名不动 Caddyfile；证书由 Caddy 自动申请/续期。
- **备份目录修正**：compose 显式设 `SHUTTERMAP_BACKUP_DIR=/app/data/backups`——默认 `<data>/../backups` 落在容器层（`/app/backups`），`up --build` 重建即丢；卷内才能持久化且硬链接不占额外空间（局域网/NAS 同样受益）。
- **健康检查用 node 而非 curl**：运行镜像是 `node:22-bookworm-slim`，没有 curl/wget；`node -e "fetch(...)"` 是内置可用探针。Caddy `depends_on: condition: service_healthy` 等应用就绪后再启动，避免首启 502。
- **环境变量边界**：`.env.example` 入库（`.gitignore` 需 `!.env.example` 例外，`.env.*` 通配会吞掉模板），真实 Key/域名只写 `.env`；Compose 自动读取同目录 `.env`，裸机 `pnpm start` 不读。
- **安全边界**：公网形态不发布 3001；**Docker 发布的端口会绕过 UFW**，"不映射"才是防线。
- **已知部署坑（详见 DEPLOYMENT.md §4.3）**：DNS 未生效/Cloudflare 橙云时 Caddy 反复签发会触发 Let's Encrypt 频率限制；天地图白名单要精确匹配域名；SW 缓存导致「更新后旧界面」；Windows 编辑 `.env` 的 BOM/CRLF 会污染域名/Key。本机无 Docker，compose 仅做 YAML 静态校验（PyYAML safe_load），实际 `docker compose config` / Caddy 启动校验放入服务器首次部署的验收清单。
- **HTTP/3 关闭（2026-11-30 实机发现）**：Caddy 默认通告 `Alt-Svc: h3`，云安全组只放行 TCP 443 时，浏览器对 UDP 443 的 QUIC 连接被静默丢弃，首屏模块脚本请求 stall 30s+（现象：HTML 能到、`#root` 为空、白屏）。Caddyfile 全局 `servers { protocols h1 h2 }` + compose 去掉 443/udp；h2 对个人应用足够，将来放行 UDP 443 可恢复 h3。
- **实机部署（2026-11-30，香港腾讯云）**：Ubuntu 24.04 / 2C/1.9G（自带 1.9G swap）/ Docker 29.10；`git archive` 上传（本地提交未 push）、`/opt/shuttermap` + `.env` 600；`docker compose config` 通过、应用 healthy、Caddy **HTTP-01 证书签发成功**（说明 80 入站已通）；**外网 443 仍被腾讯云安全组挡住**（Caddy 已在 0.0.0.0:443 监听、UFW inactive）；容器内无 `pnpm`，备份 CLI 改用 `./node_modules/.bin/tsx src/server/services/backup.ts`；每日 3:00 root cron 已装并保留腾讯云预置任务。其余 9 条实战问题见 AGENTS.md §8.3。

### 7.20 可观测性：Prometheus 指标端点（2026-12 交付）

- **目标与定位**：给服务端补上可观测性的第一根支柱——指标（metrics）。Prometheus 定时抓取 `/metrics` 并按时间存储，Grafana 用 PromQL 查询后画图。它回答三类此前没有数据的问题：接口的请求量/错误率/耗时（RED）、Node 进程健康状况（内存、事件循环）、业务规模（机位数、照片数、样张占用）。单用户小站并非运维刚需，定位是排障时多一双眼睛 + 工程环节的完整；日志、链路追踪不在本期范围。
- **数据流（Pull 模型）**：`应用进程 ──(每 30s 被抓取)──► Prometheus（时序数据库）──(PromQL 查询)──► Grafana（画图）`。应用只负责「记账 + 输出文本」，不知道监控系统的存在；Grafana 不碰 `/metrics`，只向 Prometheus 发查询。
- **端点与安全边界（独立端口）**：`/metrics` 监听独立端口，默认 `127.0.0.1:9101`（`SHUTTERMAP_METRICS_PORT` / `SHUTTERMAP_METRICS_HOST` 可改）。不放在业务端口 3001 上——3001 经 Caddy 对公网转发，而指标属内部信息。Docker 内设 `SHUTTERMAP_METRICS_HOST=0.0.0.0` 并在 compose 里只 `expose` 不映射：同网络的 Prometheus 容器经 compose 内网抓取，Caddy 不认识该端口，公网不可达。安全靠「结构」（没映射就不通）而非「记得写拦截规则」；在业务端口上访问 `/metrics` 得到的是 SPA 首页（未知路径兜底），不是指标。
- **契约归属**：`/metrics` 是给 Prometheus 的运维端点，不是前端消费的 JSON 接口——不进 `/api` 命名空间、不进 `shared/api.ts`、不受 PWA Service Worker 缓存影响（零契约变更）。
- **客户端库**：`@prometheus-io/client`（Prometheus 官方 Node 客户端）。选型实测：旧包名 `prom-client` 于 2026-08 随仓库转入 Prometheus 官方组织（`prometheus/client_js`）而改名，npm 上已标记弃用（`prom-client has been replaced by @prometheus-io/client`），新依赖一律用新包名。实现上用**独立 `Registry`**（不用库的全局默认注册表）并**固定为 Prometheus 文本格式**（`text/plain; version=0.0.4`）：即使抓取方声明优先 OpenMetrics，输出格式与指标名也不随请求方变化；多个实例互不串扰（测试每个用例各建一个）。计数器名字按约定自带 `_total`（库只在 OpenMetrics 格式下才自动补）、gauge 不带、时间单位统一秒。纯 JS、Apache-2.0、两个小依赖，只在服务端引用（`pnpm build` 前端产物中无痕迹）。声明引擎 `^22 || ^24 || >=26`：Docker 与 CI 为 Node 22；本机 Node 25 实测可用。
- **指标清单**：

  | 指标 | 类型 | 标签 | 含义 |
  | --- | --- | --- | --- |
  | `http_requests_total` | counter | method、route、status | `/api/*` 请求累计数 |
  | `http_request_duration_seconds` | histogram | method、route | `/api/*` 请求耗时分布（桶 5ms–10s，另导出 `_sum`/`_count`） |
  | `shuttermap_spots` | gauge | kind | 未删除的条目数（spot=机位 / area=区域；两种 kind 恒有序列） |
  | `shuttermap_photos` | gauge | — | 照片记录数（回收站机位的照片文件仍在，一并计入） |
  | `shuttermap_media_bytes` | gauge | — | 样张三档图片占用的磁盘字节数 |
  | 进程默认指标（库采集） | — | — | `process_resident_memory_bytes`、`nodejs_heap_size_used_bytes`、`nodejs_eventloop_lag_seconds`、`process_start_time_seconds`、GC 等 |

- **标签设计（防基数爆炸）**：`route` 取**路由模板**（`/api/spots/:id`）而不是真实 URL——真实 URL 里的机位 id 每个都是新值，指标序列会随数据量无限膨胀。实现用 Hono 的 `routePath(c)`（`hono/route` 辅助函数，非已弃用的同名 getter），取「当前执行到的路由」，必须在 `await next()` **之后**调用；不能取「最后一个匹配项」——JSON 404 兜底处理器同样匹配所有 `/api` 路径（未匹配路径最终记为 `route="/api/*"`）。
- **业务 gauge 的采集时机**：在 Prometheus **抓取时现算**（查库计数 + 递归扫样张目录求和），不在每次写操作后维护——对业务路由零侵入；代价是每次抓取多两条 SQL 和一次目录遍历（个人量级毫秒级）。
- **中间件实现要点**：`app.use('/api/*', …)` 注册在 `onError` 之后、业务路由之前；`process.hrtime.bigint()` 单调时钟计时；处理器抛出的 `Error` 由 Hono 的 `onError` 兜成 500（`next()` 正常返回，按响应状态码记账），非 `Error` 的异常会穿透——中间件先按 500 记账再原样抛回，保证最该被看见的失败请求不会漏记。`AppDeps.metrics` 为**可选**依赖：未注入时不挂中间件（既有测试与独立脚本零改动、请求路径零开销）。
- **容错**：指标端口起不来（如被占用）只打印 `[metrics] 指标端点启动失败 …` 告警、不拖垮主服务——表现为 Prometheus 侧该目标 DOWN，可见可查。
- **测试**：`metrics.test.ts` 6 条（每个用例独立的临时数据库与指标实例）——空库格式与类型声明、请求后 counter/histogram 记账、route 标签是模板且不含真实 id、404 落到 `/api/*`、业务 gauge 随数据变化（回收站条目不计、照片与磁盘字节保留）、异常两条路径都记 500。
- **走查记录（2026-12-21，隔离数据目录 + PORT=3107，真实 data/ 未动）**：`netstat` 实测指标端口只监听 `127.0.0.1:9101`、业务端口仍 `0.0.0.0`；`Content-Type: text/plain; version=0.0.4; charset=utf-8`；共 34 个指标（5 个自定义 + 29 个进程默认）；发 3 次 POST / 1 次 PATCH / 1 次 404 后，计数为 `POST /api/spots 201 → 3`、`PATCH /api/spots/:id 200 → 1`、`GET /api/* 404 → 1`，真实 id 在全部输出中出现 0 次，业务 gauge 为 `spot=2 / area=1`；抓取方带 OpenMetrics 的 Accept 头时输出格式不变；`promtool check metrics` 对自定义指标零提示（报的 5 条均针对库自带默认指标的命名，如 gauge 名带 `_total` 后缀，不影响抓取）；占用 9101 后启动，主服务 200、日志有 EADDRINUSE 告警、进程未退出。
- **监控栈（Prometheus + Grafana + node-exporter，2026-12 交付）**：`docker-compose.monitoring.yml` 是**可选叠加层**——`docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d`，不改两份基础 compose 的运行方式（NAS/个人部署不需要监控就不带这个文件）。三个容器加入同一 compose 网络、按服务名寻址：
  - **Prometheus**（`prom/prometheus:v3.17.0`）：抓取三个目标（自己 / `node-exporter:9100` / `shuttermap:9101`，配置在 `monitoring/prometheus.yml`），间隔 30s；时序数据保留 7 天、另设 512MB 硬上限；数据在命名卷 `prometheus_data`。
  - **node-exporter**（`prom/node-exporter:v1.13.1`）：主机指标（CPU/内存/磁盘/负载）。`pid: host` + 只读挂载宿主机 `/proc`、`/sys`——读到的是主机的指标而不是容器自己的；不映射端口。
  - **Grafana**（`grafana/grafana:13.4.0`）：数据源与仪表盘**文件化预置**（`monitoring/grafana/provisioning/`、`monitoring/grafana/dashboards/`）——换台机器或删卷重建都能原样恢复，不在界面里手点；数据在命名卷 `grafana_data`。管理员密码经 `.env` 的 `GRAFANA_ADMIN_PASSWORD` 注入，`:?` 语法保证未设置或为空时拒绝启动，不会带默认密码运行。预置只挂载 `datasources`、`dashboards` 两个子目录，不覆盖整个 provisioning 目录（覆盖会让镜像自带的 `plugins`、`alerting` 子目录消失，启动时报读取失败）。
  - **安全边界**：Grafana 3000 与 Prometheus 9090 只发布到宿主机回环地址（`127.0.0.1:…`），公网不可达、安全组无需开新端口；访问 Grafana 走 SSH 隧道（DEPLOYMENT.md §4.4）。管理入口不对公网，与 `/metrics` 独立端口是同一条原则。
  - **资源（线上实测后调整）**：`mem_limit` 封顶 Prometheus 256M / Grafana 512M / node-exporter 64M——只封顶不占用；另给两个 Go 程序设 `GOMEMLIMIT`（192MiB / 384MiB）作软目标，逼近时更积极回收，避免撞到硬上限被杀。**线上实测**：Grafana 常驻约 370MB（真实堆约 170MB + 可回收的插件文件缓存约 180MB）、Prometheus 约 110MB（真实堆约 36MB）、node-exporter 约 7MB——监控栈合计约 500MB，高于事前 250–350MB 的估计；上线后主机可用内存约 1.0G。首版 Grafana 上限 384M 让缓存一直顶在上限（`docker stats` 显示 99%），故上调。**教训：`docker stats` 的数字包含可回收缓存，判断是否真的紧张要拆 cgroup 的 `anon` / `file`。**
  - **数据与每日重置**：监控数据放命名卷，**不放 `./data`**——演示站每日 04:00 的重置脚本会 `rm -rf data`。重置会重启应用容器，造成约半分钟的抓取空档（面板上每天有一处小缺口）与应用进程指标归零（counter 重置，`rate()` 自动处理），属预期行为。
  - **仪表盘**（两块，每个面板标题旁的 ⓘ 图标有中文说明，解释该面板的 PromQL 在算什么）：`ShutterMap · 应用`（uid `shuttermap-app`）= 业务规模 stat 行（机位/区域、照片、样张占用、运行时长）+ RED（按接口请求速率、5xx 比例、p50/p95 分位数、状态码分布）+ 进程健康（RSS/堆内存、事件循环延迟）；`ShutterMap · 主机`（uid `shuttermap-host`）= 抓取目标存活 stat + CPU / 可用内存 / 内存已用比例 / swap 已用 / 根分区 / 负载。
  - **静态校验（本机无 Docker，沿用 §7.19 先例）**：6 个 YAML 经 `PyYAML safe_load` 解析通过；抓取目标与数据源地址的主机名逐一匹配 compose 服务名；两块仪表盘 JSON 结构合法（面板 id 唯一、无重叠、数据源 uid 与互相链接一致）；23 条面板查询去重后 20 条 PromQL 经 `promtool check rules` 语法校验通过。服务器首次启动作为集成验证，实录见 AGENTS.md。**线上验收结果**：三个目标全部 UP；23 条面板查询 22 条有数据，唯一无数据的是「5xx 错误比例」（该时段没有任何 5xx，分子为空导致除法无结果）——查询已改为 `(sum(rate(…{status=~"5.."}[5m])) or vector(0)) / sum(rate(http_requests_total[5m]))`，没有 5xx 时显示 0，完全没有流量时仍无数据。
  - **取舍（拍板）**：最小三件套，不做 cAdvisor（容器级指标）、blackbox-exporter（外拨测/证书到期）、Alertmanager（告警）。同机监控有盲区——整机宕机时监控一起失联，真正的宕机告警需要外部拨测，不在本期范围。

---

## 8. 目录结构


```
shutter-map/
├─ docs/
│  ├─ DEVELOPMENT.md          # 本文档（设计唯一依据）
│  ├─ DEPLOYMENT.md           # 部署与运维指南
│  └─ adr/                    # 架构决策记录（0001–0006：多用户/契约/流程/组共享/邮箱认证）
├─ CHANGELOG.md               # 发布记录与版本号说明（版本只在发布节点升级）
├─ src/
│  ├─ client/                 # React SPA
│  │  ├─ App.tsx              # 应用外壳：布局/筛选状态/地图-列表联动编排
│  │  ├─ components/          # MapView（marker/聚合/太阳线/FOV 渲染均内联为其子层）/ SpotForm / SpotDetail /
│  │  │                       #   SpotCard / FilterBar / PlaceSearch / CompassControl / PhotoViewer /
│  │  │                       #   AuthGate / AuthScreen / EmailActionScreens（Phase 3B 邮件深链）/ AccountModal /
│  │  │                       #   GroupPanel / ShareSpotModal / ExportPanel（§7.14）/ SatSourcePicker（§7.15）/ Modal / SvgFilters / UpdatePrompt
│  │  ├─ hooks/               # useSpots / usePhotos / useConfig
│  │  ├─ lib/api.ts           # api.get/post/... 泛型封装，绑定 shared/api.ts 契约
│  │  ├─ lib/search.ts        # 搜索编排：天地图视野内搜索（直连）→ 服务端代理回退（§7.8）
│  │  └─ main.tsx
│  ├─ server/
│  │  ├─ index.ts             # Hono 入口：/api + 静态 dist + /media
│  │  ├─ routes/              # auth.ts / spots.ts / photos.ts / media.ts / me.ts / groups.ts / shares.ts / geocode.ts /
│  │  │                       #   config.ts / health.ts / export.ts（§7.14）/ metrics.ts（GET /metrics，§7.20）
│  │  ├─ services/            # auth.ts / session.ts / users.ts / password.ts / rateLimit.ts / security.ts /
│  │  │                       #   emailTokens.ts / emailAuth.ts / mailer.ts / emailMessages.ts（Phase 3B，ADR 0006）/
│  │  │                       #   access.ts / groups.ts / userBackup.ts / userImport.ts / spotCleanup.ts /
│  │  │                       #   images.ts / exif.ts / geocoder.ts / zip.ts / zipFile.ts / zipStream.ts /
│  │  │                       #   amapExport.ts（§7.14）/ metrics.ts（§7.20）
│  │  ├─ assets/              # amap-template.xlsx：高德「地图标记」批量导入官方模板原件（§7.14，改版时重下替换）
│  │  └─ db.ts                # better-sqlite3 初始化 + 版本化迁移（schema_migrations，当前 version 4；测试见 db.test.ts）
│  ├─ scripts/                # CLI：reset-password / verify-email（Phase 3B）/ claim-legacy / gen-icons
│  ├─ shared/
│  │  ├─ api.ts               # ★ 接口契约：zod schema + 请求/响应类型（两端唯一依赖）
│  │  ├─ types.ts             # Spot / Photo / FilterQuery 领域类型
│  │  ├─ filter.ts            # 朝向环形 / 焦段重叠 / 标签匹配（两端复用，Vitest 覆盖）
│  │  ├─ compass.ts           # 罗盘角归一化 / 屏幕向量→罗盘角 / 多方位批量归一化（§7.2，Vitest 覆盖）
│  │  ├─ geo.ts               # 球面几何纯逻辑：两点距离 / 初始航向 / 点向射线投影（§7.13 延伸线，Vitest 覆盖）
│  │  ├─ gcj02.ts             # WGS-84 → GCJ-02 输出端转换（§7.14，Vitest 覆盖，真机锚点向量）
│  │  ├─ cluster.ts           # 地图缩放网格聚合分组（§7.9，Vitest 覆盖）
│  │  ├─ sun.ts               # 太阳方位/黄金时刻纯逻辑（§7.10，Vitest 覆盖）
│  │  └─ fov.ts               # FOV 取景锥纯逻辑（§7.11，Vitest 覆盖）
│  └─ ...
├─ data/                      # 运行时数据（.gitignore）：shuttermap.db + media/
├─ index.html
├─ vite.config.ts
├─ package.json
├─ tsconfig.json
├─ Dockerfile                 # 多阶段构建（原生模块容器内编译）
├─ docker-compose.yml         # 局域网/NAS：应用映射 3001（§7.19）
├─ docker-compose.prod.yml    # 公网：Caddy 自动 HTTPS + 应用仅内网（§7.19）
├─ Caddyfile                  # 站点配置（域名经 .env 注入）
├─ .env.example               # 环境变量模板（Key/域名只写 .env，已 .gitignore）
├─ docker-compose.monitoring.yml  # 可选叠加层：Prometheus + Grafana + node-exporter（§7.20）
├─ monitoring/                    # 监控配置：prometheus.yml + grafana/（数据源与仪表盘的文件化预置，§7.20）
```

---

## 9. 里程碑

| 阶段 | 内容 | 预估 |
| --- | --- | --- |
| M0 脚手架 | Vite + Hono + SQLite 跑通，`shared/api.ts` 契约文件与 typecheck/test 闸门就位，dev 代理与产物托管验证，`data/` 初始化 | 0.5 天 |
| M1 地图核心 | 双底图切换、**地点搜索定位**（搜索框 + `/api/geocode` 代理 + 反向地名预填）、放置式建点三步流程、机位 marker（朝向箭头）、拖拽调整（后改为编辑表单内显式「更改位置」确认，见 §2.1）、CRUD 表单（罗盘朝向控件、焦段区间输入、标签） | 1.5–2 天 |
| M2 样张与 EXIF | 多图上传、焦段预填、sharp 三档压缩、封面管理 | 1–2 天 |
| M3 检索筛选 | 朝向扇区/焦段容差/标签/关键词筛选，地图-列表联动 | 1 天 |
| M4 移动端与交付 | 响应式 + 底部抽屉、PWA、Geolocation 一键建点、Tailscale 接入文档 | 1 天 |
| M5+ 迭代 | 太阳方位/黄金时刻 ✅、FOV 锥 ✅（§7.10/§7.11）、区域标记 ✅（§7.16）、探索机位 ✅（§7.17）、可观测性 ✅（§7.20）；分享链接等按需（见 §2.2） | 按需 |
| **Phase 0 多用户地基（2026-12-27）** | 多用户改造 ADR 与开发规范、版本号规则、版本化数据库迁移框架（`schema_migrations` + 基线迁移 + 迁移测试） | ✅ 已完成 |
| **Phase 1 多用户账号与数据隔离** | 邮箱+密码+用户名开放注册、会话与安全基线、全接口/媒体按用户隔离、本地备份导出（不二次压缩、保留 EXIF/GPS）、回收站保留最近 20 条、移除服务端备份/演示模式；见 §11 | ✅ 已上线（v0.2.0，2026-12-27，208/208） |
| **Phase 2 组、共享与备份导入** | 本地备份 ZIP 导入恢复（流式、无整体大小上限）；组/三级角色/邀请码/组成员分享自己的机位；每人独立拍摄状态；共享成员只读（原图 403，web/thumb 保留 EXIF/GPS）；筛选「全部/我的/共享」来源；见 §11.14 | ✅ 已上线（v0.3.0，2026-12-27，220/220） |

每个里程碑的验收里都包含：`pnpm typecheck` 通过 + 接口冒烟测试通过（§6.4），保证前后端始终联通。

---

## 10. 风险与注意点

| 风险 | 应对 |
| --- | --- |
| 地名搜索对冷门小地名覆盖不足 | 地图直接点选是永远可用的兜底路径；必要时按 §7.8 切换国内地理编码服务 |
| 部分样张无 EXIF（微信传输/截图会抹掉参数） | 参数展示为"未知"不阻塞；机位焦段以手填为准 |
| HEIC 转码依赖 | MVP 限定常见格式 + 提示转换；V2 评估服务端支持 |
| OSM/Esri/天地图 瓦片与 Photon/Nominatim 使用政策 | 个人量级完全没问题；必须保留 attribution；天地图瓦片不参与 SW 持久缓存（§7.1）；搜索走服务端代理并缓存限速（§7.8） |
| better-sqlite3 原生模块在 NAS(ARM) 编译 | Docker 镜像内构建解决；Windows x64 有预编译包 |
| 手机端地图手势与页面滚动冲突 | Leaflet 触摸参数调优 + 全屏地图布局（不做页内滚动地图） |
| 多用户越权/媒体泄露（Phase 1 最高风险） | 服务端集中授权（owner_id 过滤 + 无权限 404）、媒体受保护读取、跨用户越权测试矩阵、PWA 私有缓存清理（§11.6 / ADR 0001） |
| 数据丢失 | Phase 1 起服务器**不保存备份数据**，用户需自行通过「备份我的数据」导出本地 ZIP（§11.4）；部署/迁移前运维侧仍应先做临时快照 |
| 开放注册滥用 / 磁盘被写满 | 登录/注册/上传限流；Phase 1 不设配额但保留上传限制并监控磁盘；后续人多再引入配额与自动压缩 |
| PWA 缓存跨用户泄漏 | Phase 1 禁用 `/api` 与受保护媒体运行时缓存，退出/401/换版本清缓存（§11.7） |
| 旧库/旧数据迁移 | 版本化迁移（`schema_migrations`）+ 老库未认领数据 `owner_id=NULL` 仅 CLI 认领；上线前本地/隔离数据演练（§11.5） |

---

## 11. 多用户改造（Phase 0 设计定稿，2026-12-27）

> 本节是多用户改造的执行基准，详细决策与完整契约见 `docs/adr/0001`–`0006`。Phase 1（`v0.2.0`）、Phase 2（`v0.3.0`）与 Phase 3B（`v0.4.0`）均已实现并上线，当前线上版本 `v0.4.0`。

### 11.1 阶段拆分与当前状态

- **Phase 0 ✅ 已完成**：多用户 ADR 与开发规范；版本号规则与 `CHANGELOG.md`；版本化数据库迁移框架（`schema_migrations` + 基线迁移 version 1 + 迁移测试）。
- **Phase 1 ✅ 已实现并上线（v0.2.0，2026-12-27）**：邮箱+密码+用户名开放注册、会话与安全基线、所有用户数据与媒体按账号隔离、本地备份导出（原图原样、不二次压缩、保留 EXIF/GPS）、回收站保留最近 20 条、移除服务端备份与演示模式。已合入 `main` 并打 tag `v0.2.0`、推送 GitHub；香港 VPS 已替换为多用户版（旧演示 cron 停用、旧演示数据清空、监控保留、验收通过，记录见 DEPLOYMENT.md §8.4）；README/README_EN 已在上线后更新。
- **Phase 1 完成前不部署、不替换线上演示站**；完成后经用户确认再按 §11.8 切换上线（服务器暂不更换）。
- **Phase 2 ✅ 已实现并上线（v0.3.0，2026-12-27）**：本地备份导入恢复（`POST /api/me/import`，Phase 1 ZIP round-trip，不设整体 ZIP 上限）；组与共享（三级角色 owner/admin/member、随机邀请码、每个组成员可分享自己的机位到所在组）；共享机位只读（`access='shared'`、`ownerUsername`、`sharedGroups`），原图仅所有者（共享成员 original 403），web/thumb 保留 EXIF/GPS；每人独立拍摄状态（`spot_user_status`，`PATCH /api/spots/:id/status`）；前端 GroupPanel / ShareSpotModal / 共享只读详情与个人状态 / 账号导入备份 / 来源筛选；DB 迁移 version 3；测试 220/220。已合入 `main`、打 tag `v0.3.0` 并推送 GitHub；香港 VPS 已部署切换（保留 `.env`/`data`、启动自动迁移 version 3、监控栈保持、验收通过，执行记录见 DEPLOYMENT.md §8.5）；README/README_EN 已更新。详见 ADR 0005 与 §11.14。
- **Phase 3B ✅ 已实现并上线（v0.4.0，2026-12-27）**：SMTP 邮箱验证（强制且不可关闭）、自助找回密码、修改邮箱确认链接、邮件发送限流/失败处理/指标、新增管理员 CLI `pnpm user:verify-email <email>`；DB 迁移 version 4 `email_tokens`；测试 242/242。已合并 `main`、发布 tag `v0.4.0` 并推送 GitHub；香港 VPS 已部署切换（Resend SMTP，`smtp.resend.com:465`，启动自动迁移 version 4，监控栈保持，真实发信验收通过，执行记录见 DEPLOYMENT.md §8.7）；README/README_EN 已更新。详见 ADR 0006 与 §11.15。
- **Phase 3A（暂缓，方向性规划，开工前再细化拍板）**：账号与安全运营完善其余项——会话管理与登出其他设备、账号注销、可选 2FA、admin 与审计、防滥用/注册开关、安全加固（CSP 等）、按用户隔离离线缓存（可选）、Phase 2 共享反馈迭代。
- **Phase 4（暂缓，方向性规划，开工前再细化拍板）**：公开上线与规模化准备——服务器替换/迁移、存储配额/对象存储/自动压缩策略、性能与容量、CI/CD 与发布自动化、监控告警、公测/隐私条款/文档与发布演练。
- **Phase 1 明确不做**：组/共享、邮箱验证与邮件发送/邮箱自助找回（管理员 CLI 重置）、本地备份导入（Phase 2 前补）、每用户配额、服务器升级/迁移、README 更新（Phase 1 上线后再更新）、演示站保留。

### 11.2 注册与账号（ADR 0001）

- 注册必填：**邮箱 + 密码 + 用户名**；登录标识为邮箱；用户名用于展示及后续组内识别。
- **开放注册**（谁都可以注册）；~~邮箱验证保留但 Phase 1 不做（`users.email_verified_at` 预留恒 NULL）；不接 SMTP；忘记密码由管理员 CLI 重置~~ → **Phase 3B 起已被替代**：接入通用 SMTP，邮箱验证**强制且不可关闭**（注册不建会话、未验证不能登录、存量未验证账号需重新验证或管理员 CLI 标记），支持自助找回密码与修改邮箱确认；管理员 CLI `user:reset-password` / `user:verify-email` 保留兜底（见 §11.15 / ADR 0006）。
- 密码用 Node 内置 `crypto.scrypt` 异步哈希 + 随机盐 + `timingSafeEqual`（不新增依赖）；密码 8–200；用户名 2–30（唯一、大小写不敏感）；邮箱小写归一唯一。

### 11.3 会话与认证安全

- 登录生成 256-bit 随机 token → cookie `sm_session`（`HttpOnly`、`SameSite=Lax`、`Path=/`，HTTPS 生产加 `Secure`）；数据库只存 SHA-256；默认 30 天过期、活跃滚动续期、登出删除、改密码吊销全部会话。
- 非 GET 请求校验 `Origin`/`Sec-Fetch-Site`；登录/注册基础限流与失败退避；登录失败统一文案；不使用 localStorage 存 JWT。
- 仅 `GET /api/config`、`GET /api/health`、公开认证端点（Phase 1：`POST /api/auth/register|login`；Phase 3B 起新增 logout / verify-email / verify-email/resend / forgot-password / reset-password / email-change/confirm）、静态资源公开；其余 `/api/*` 全部需登录。Phase 3B 起未验证邮箱的存量会话只放行 `GET /api/auth/me` 与 `POST /api/auth/logout`，其余 403 `EMAIL_NOT_VERIFIED`。

### 11.4 数据隔离、媒体与旧数据

- DB：新增 `users`/`sessions`；`spots` 加 `owner_id TEXT REFERENCES users(id)` 与 `(owner_id, deleted_at)` 索引；照片归属经 `spot_id`。
- 所有 spot/照片/回收站/导出接口按当前用户过滤；无权限或不存在统一 404（不暴露他人资源存在性）；地理编码改为登录后可用。
- **媒体不再公开**：移除公开 `/media/*`，改为受保护端点 `GET /api/media/:photoId/:variant`（需登录 + 归属校验；`Cache-Control: private, no-store`）；DTO URL 由服务端下发。
- 旧数据：`owner_id NULL` 表示未认领的老数据（对普通用户不可见）；提供 CLI 认领到指定账号；演示种子不迁移。**本地真实数据归属**：用户 Phase 1 后自行注册个人账号，再用认领/迁移方式归入。

### 11.5 本地备份、回收站与图片（ADR 0002）

- 服务器保留样张（Phase 1 **保留原图**，不设每用户配额；保留现有上传限制与磁盘监控）。
- **服务器不保存备份数据**：移除网页备份面板、`/api/backups`、`backups/` 目录、`SHUTTERMAP_BACKUP_DIR`、`BACKUP_KEEP` 与备份 cron。
- 新增「备份我的数据」→ `GET /api/me/export` 流式 ZIP 下载到本地（服务端不保存归档；`zipStream` 使用 stored + data descriptor 逐块写出，避免整包进内存，已用 Python 标准 `zipfile` `testzip()` 校验通过）：
  - `manifest.json`（`format: shuttermap-backup`、`schemaVersion: 1`、导出时间、`appVersion`、数量、`photos` 元数据、缺失文件 `warnings`）、`spots.json`（全部机位元数据含经纬度/GPS 坐标）、`spots.geojson`；
  - 图片：**上传什么样的图片就备份什么样的图片——不二次压缩、不去除 EXIF/GPS**；Phase 1 含 `originals` 原始字节与 `web` 档（已用上传字节与 ZIP 内原图逐字节比对验证一致）；
  - 导出当前用户未删除机位；**导入恢复放到 Phase 2 开始前补**。
- 回收站：软删除/恢复/purge 语义不变；每用户保留最近 **20** 个已删除机位（`TRASH_KEEP_PER_USER=20` 可配置），超出按删除时间自动彻底删除（含三档图片文件）；Service 层 `services/spotCleanup.ts` 统一文件清理路径（originals/web/thumbs）。同一用户软删除时间戳经 `nextDeletedAt` 保证严格递增（同毫秒连续删除顺延 1ms），避免 `deleted_at` 相同导致清理顺序不确定；同毫秒连续删除回归测试覆盖。

### 11.6 安全基线（所有阶段持续）

- 认证/授权服务端强制；每个写接口有跨用户越权反例测试；无未鉴权的数据/媒体/管理接口。
- 密码哈希、会话 cookie 属性、CSRF/Origin、登录/注册限流；上传类型/大小/解码保护与并发控制；安全响应头（HSTS、`X-Content-Type-Options`、`Referrer-Policy`、`frame-ancestors` 等；CSP 可先 Report-Only）。
- 秘密只放 `.env`（不入库不提交，权限 600）；日志不打印密码/token/cookie；错误响应不泄露内部细节。
- 数据保护边界：Phase 1 无服务端备份副本（用户本地备份承担）；上线前文档明确提示。

### 11.7 前端与 PWA

- 新增登录/注册页面（邮箱、密码、用户名）与 AuthGate；`/api/auth/me` 判定登录态；`lib/api.ts` 401 统一清理登录态回登录页。
- 账号菜单：用户名/邮箱、退出登录、修改密码、备份我的数据；移除 `DemoBanner`、`demoMode` 分支、`BackupManager`。
- PWA（`vite.config.ts`）：Phase 1 **禁用 `/api/*` 与受保护图片的运行时缓存**，仅保留 app shell 与地图公共瓦片；退出/401/升级时清理旧缓存（防跨账号离线泄漏）。代价：失去离线查看机位/照片，后续可做按用户隔离缓存。

### 11.8 演示站替换与部署切换（Phase 1 完成后执行，需用户确认）

1. 停用现有每日 4:00 演示重置 cron（避免 `rm -rf data` 误删正式数据）；演示数据不需要保留。
2. 清空/更换演示 `data/`（全新数据库）——旧种子不迁移。
3. 部署 Phase 1 发布版本（tag `v0.2.0`），启动自动迁移至 schema version 2。
4. `.env` 移除 `SHUTTERMAP_DEMO` 与备份相关变量，保留域名/天地图 Key；`SHUTTERMAP_KEEP_ORIGINALS` 默认开启。
5. 验证：注册/登录、两账号数据隔离、上传与受保护媒体、本地备份下载、回收站 20 条、PWA 更新与旧缓存清理、监控正常。
6. 之后由用户创建个人账号并按需认领/迁移本地数据；README 在上线完成后更新。

### 11.9 Phase 1 契约与迁移（详见 ADR 0004）

- 迁移：version 2 新增 `users`/`sessions`/`spots.owner_id` + 索引（`idx_users_email COLLATE NOCASE`、`idx_users_username COLLATE NOCASE`、`idx_sessions_user/expires`、`idx_spots_owner_deleted`）；迁移条目只追加不改基线。
- 新增认证端点（已实现）：`POST /api/auth/register`（201 即登录并 Set-Cookie）、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`、`PATCH /api/auth/password`；新增 `GET /api/me/export`、`GET /api/media/:photoId/:variant`（`private, no-store`）。
- 公开端点仅 `GET /api/config`、`GET /api/health`、`POST /api/auth/register`、`POST /api/auth/login`；其余 `/api/*` 需登录；无权限/不存在统一 404。
- 移除：`GET/POST /api/backups`；`AppConfigDTO.demoMode`；`HealthResponse.spotCount`（改为 `{ ok, version }`）；公开 `/media/*`（显式返回 404）。
- 错误语义：400 校验、401 未登录/凭证错误、403 禁止/来源校验失败、404 不存在/无权限、409 注册冲突、413 过大、429 限流、500。
- 新增 CLI：`pnpm user:reset-password <email>`、`pnpm legacy:claim <email>`（仅本地/服务器终端，不暴露 HTTP）；已实测可用。
- 环境变量：`SHUTTERMAP_SESSION_DAYS`（默认 30）、`SHUTTERMAP_TRASH_KEEP_PER_USER`（默认 20）、`SHUTTERMAP_COOKIE_SECURE`（生产默认 true，本地/局域网 HTTP 可 false）；移除 `SHUTTERMAP_DEMO`、`SHUTTERMAP_BACKUP_DIR`、`BACKUP_KEEP`。

### 11.10 版本号与开发流程（详见 ADR 0003）

- SemVer 发布节点制：不是每次 git 提交都升版本；`0.2.0` = Phase 1 完成上线，小修累积为 `0.2.x`，`0.3.0` = Phase 2；`package.json` + `CHANGELOG.md` + annotated tag 同步。
- 分支：`main` 始终可部署；阶段/功能分支开发（`docs/phase0-foundation`、`feat/phase1-multi-user`），PR/CI（typecheck + test + build）+ 本地闸门；不把半成品混入 main。
- 提交中文 Conventional Commits；接口契约先行；迁移只追加；安全/越权测试随接口提交；AGENTS.md 本地持续维护（全局规则 §2、阶段任务 §4）；真实解决的求职素材记入 AGENTS.md §8。

### 11.11 Phase 2 预留决策（不做于 Phase 1）

- 组与共享：组员可查看分享到组内的机位；**只有发布者能修改位置和参数**；组员可改自己的拍摄状态（出片情况），**每人独立存储**（不能一人修改全组同步）——届时新增 per-user 状态表；其他权限待定。
- 组内图片：不保留原图，展示/保留压缩图，但 GPS/EXIF 信息保留（防原图盗用；实现时注意 sharp 元数据保留）。
- 本地备份导入恢复在 Phase 2 前补齐。
- Phase 1 的 `SpotDTO` 暂不提前暴露组/权限字段，避免无消费方的契约负担。

### 11.12 Phase 1 测试与验收摘要

- 认证（注册/登录/登出/过期/改密吊销/Cookie/CSRF/限流）；
- 隔离（A/B 互不可见不可改不可删不可导出、未登录/他人媒体 401/404、`/media/*` 公开失效）；
- 导出（ZIP 结构/manifest/原图字节与 EXIF/GPS 保留/服务端无备份残留）；
- 回收站 20 条自动清理 + 归属校验；迁移（version 1 → 2、未认领不可见、CLI、幂等/失败回滚/防降级）；
- 演示清理（config 无 demoMode、health 无 spotCount、备份接口移除）；两账号真实浏览器走查 + 手机视口 + PWA 缓存清理。

**Phase 2 实现验收记录（2026-12-27）**：`pnpm typecheck && pnpm test && pnpm build` 全绿，测试 **220/220**（新增 backupImport 5 条、groupsSharing 7 条）；隔离服务（临时数据目录 + PORT 3111）API 走查：注册 A/B → A 建组 → 邀请码 B 加入 → A 上传带 EXIF/GPS 图片 → 分享到组 → B 列表看到 `access=shared`/`ownerUsername`/`sharedGroups`、B 改自己状态 `shot` 而 A 状态 `visited` 互不影响、B 取 web 200 且保留 EXIF、B 取 original 403、A 取 original 200；IAB 浏览器走查：A 登录→账号→我的组→Phase2 小组详情（成员/角色/邀请码/删除）；B 登录→筛选→共享卡片（共享徽标/来自 PhaseA/已出片）→只读详情（无编辑/上传/删除入口、状态可改、来源组显示、样张可见）。（以上为 Phase 2 实现阶段走查，当时线上 v0.2.0 未触碰；随后已发布并上线 `v0.3.0`，见 DEPLOYMENT.md §8.5。）

**Phase 1 实现验收记录（2026-12-27）**：`pnpm typecheck && pnpm test && pnpm build` 全绿，测试 **208/208**（新增 auth/isolation/trash/backupExport/password/rateLimit 测试并改造既有服务端契约测试为登录态）；隔离服务（临时数据目录 + PORT 3110）API 端到端验证：注册（邮箱小写归一）/登录/未登录 401/旧 `/media/*` 404/跨用户媒体 404/隔离列表/备份导出；导出 ZIP 用 Python 标准 `zipfile` 校验 `testzip() === null`，原图字节与上传字节 SHA-256 一致，manifest `schemaVersion:1`、spots.json 坐标与 geojson 坐标正确；IAB 浏览器走查登录页渲染、登录进入主界面（账号按钮在工具栏）、账号面板显示用户名/邮箱/备份/改密/退出；CLI `user:reset-password` 与 `legacy:claim` 隔离数据实测可用；线上演示站未触碰。

### 11.13 后续阶段规划（Phase 3 / Phase 4，2026-12-27 补充）

> Phase 3/4 是方向性规划而非锁定任务清单；进入对应阶段前需基于当时用户量、实际反馈与服务器情况重新细化并拍板。Phase 1/2 的具体规则仍以 §11.2–§11.11 为准。

#### Phase 3：账号与安全运营完善（朋友小范围使用 → 公开前）

> **2026-12-27 用户拍板先做 Phase 3B（邮箱能力），已实现并上线 `v0.4.0`（见 §11.15 / ADR 0006 / DEPLOYMENT.md §8.7）；其余项（3A）暂缓。** 下方为原始方向性列表。

- **邮箱能力**：接入 SMTP/邮件服务；启用 `email_verified_at` 与邮箱验证流程；自助找回密码、修改邮箱验证；注册是否强制邮箱验证可配置（Phase 1 的管理员 CLI 重置保留作兜底）；邮件发送限流与失败处理。
- **账号与隐私**：修改用户名/邮箱；登录会话列表与登出其他设备；账号注销（确认、提醒先导出备份、清理个人媒体/分享/回收站）；可选 2FA（TOTP/恢复码）；登录失败/敏感操作审计与告警。
- **管理与防滥用**：`admin` 角色最小化管理能力（用户列表、禁用/启用、重置密码、存储用量；默认不展示用户机位内容）、操作日志；可配置注册开关/邀请码/人机验证与更细限流；依赖审计与安全扫描。
- **安全加固与体验**：CSP 收紧、安全响应头与上传安全强化；PWA 按用户隔离的离线缓存（可选，替代 Phase 1 禁用私有缓存的简化方案）；Phase 2 共享/组权限的反馈迭代（如评论、只读分享链接等按需）。
- **合规与文档**：隐私说明/用户协议（公开前准备）、数据导出与删除流程、备份责任提醒。

#### Phase 4：公开上线与规模化准备

- **服务器替换与迁移**：用户/数据量增长后替换或升级香港 VPS（当前 2C/1.9G/40G 为已知瓶颈）；新环境数据迁移演练、DNS/HTTPS/监控核对与回滚预案；发布自动化（CI/CD、staging、tag 部署、自动回滚）完善。
- **存储与资源策略**：每用户存储配额、上传自动压缩/原图策略（评估关闭原图或剥离元数据）、对象存储对接（媒体与 SQLite 分离）、清理任务与容量预测；评估 SQLite → PostgreSQL 的规模阈值与迁移成本（未到阈值不迁）。
- **性能与容量**：图片处理队列/并发限制、索引与查询优化、压测；可观测性增强（多用户业务指标、磁盘/内存/5xx/登录异常告警）。
- **公开发布准备**：README/文档更新、隐私政策/条款、用户反馈入口、移动端 E2E/可访问性与浏览器兼容回归、上线检查清单与回滚演练。
- **按需候选（不承诺）**：分享单机位只读链接/二维码、结构化最佳时机字段、HEIC 服务端转码等 V2 未做项。

### 11.14 Phase 2：组、机位共享与每人独立状态（2026-12-27 已上线 `v0.3.0`）

> 详细决策与验收见 `docs/adr/0005-groups-and-sharing.md`。Phase 2 已随 `v0.3.0` 上线（发布提交 `1f1fc23`，tag `v0.3.0` 已推送 GitHub；线上部署记录见 DEPLOYMENT.md §8.5）。

- **发布模型**：每个注册用户都可以创建/管理自己的机位；**每个组成员都可以把自己名下的机位分享到所在的组**（不是只有建组者能发布；组不拥有机位；机位只读共享给组员，仍归发布者管理）。
- **组角色**：`owner`（群主：删组/改角色/移除 admin/member/发邀请）、`admin`（发邀请、移除 member、从本组移除分享）、`member`（查看本组共享机位、改自己状态、退组）；owner 不可退组需删组（暂不支持转让）。
- **邀请码**：`POST /api/groups/:id/invites`（默认 7 天、可不限次数，可设 maxUses/expiresInDays）；`POST /api/invites/redeem` 加入为 member；重复加入 409、过期/用完 400。
- **DB 迁移 version 3 `groups_and_sharing`**：`spot_groups`、`group_members`、`group_invites`、`spot_shares`、`spot_user_status` 及索引（表名用 `spot_groups` 避开 SQL 关键字）。`spots.visit_status` 仍是所有者状态（老数据零迁移）；共享成员状态在 `spot_user_status`；服务端列表/状态接口返回当前用户视角。
- **权限**（详见 ADR 0005 矩阵）：共享成员只读（不能改参数/照片/删除/恢复/purge/分享/上传），可 `PATCH /api/spots/:id/status` 改自己的状态；所有者专属操作对共享成员返回 403，无关用户 404；组相关非成员 404。
- **接口**：`GET/POST /api/groups`、`GET/PATCH/DELETE /api/groups/:id`、`DELETE/PATCH /api/groups/:id/members/:userId`、`POST /api/groups/:id/leave`、`POST /api/groups/:id/invites`、`POST /api/invites/redeem`、`GET/POST /api/spots/:id/shares`、`DELETE /api/spots/:id/shares/:groupId`、`PATCH /api/spots/:id/status`、`POST /api/me/import`。
- **`SpotDTO`**：新增 `ownerId`、`ownerUsername`、`access: 'owner'|'shared'`、`sharedGroups: {id,name}[]`；`visitStatus` 为当前用户视角。`GET /api/spots` active 返回自己的 + 共享可见并集（去重，附元数据）；`?deleted=1` 仅自己的回收站。
- **媒体/图片**：共享成员可读 web/thumb，请求 original 返回 403；所有者软删除后共享成员不可见/404；web/thumb 生成改为 sharp `.withMetadata()` 保留 EXIF/GPS（已验证 WebP metadata.exif 非空）。原图仍仅所有者可读。
- **本地备份导入（Phase 2 前置）**：`POST /api/me/import`（请求体为 ZIP 二进制流，前端直接 `body: file`）；服务端流式写入系统临时文件，再以 `services/zipFile.ts` 文件版 ZIP 读取器按需逐条读取/解压，**不设整个 ZIP 大小上限**、不整包进内存，导入结束立即删除临时文件；仅保留格式安全限制：条目数 ≤20000、单条目解压 ≤100MB、拒绝加密/路径穿越/重复条目/非法 schema；恢复为当前账号的新机位/照片（新 ID、不覆盖已有、不导入回收站/组分享），原图原始字节落盘（保留 EXIF/GPS），web/thumb 重生成，封面/说明/时间戳/EXIF 恢复；缺失媒体给 warning。账号面板「导入备份（选择 ZIP）」。
- **前端**：账号面板「我的组」→ `GroupPanel`（建组/邀请码加入/邀请码生成复制/成员角色与移除/退组/删组）；机位详情「分享」→ `ShareSpotModal`（只对所有者未删除机位显示，勾选/取消组分享）；共享卡片「共享」徽标 + 来自 XXX，详情只读（`access='shared'` 隐藏编辑/移动/删除/上传/改封面/互转/分享，保留状态三键与本地 FOV 焦段勾选、隐藏锥长编辑）；`PhotoViewer` 只读模式；导出仅自己的机位；**筛选面板新增「来源」筛选（全部 / 我的 / 共享 + 计数）**：纯前端过滤（按 `access`），联动列表/地图与类型/状态/标签选项计数（回收站模式不显示来源行），清除筛选同时重置来源。
- **明确未做（用户拍板）**：组成员补备注、成员上传图片（均留待后续阶段）。
- **验证**：全量 **220/220** 测试通过、typecheck/build 通过；隔离服务 API 走查（两账号、组、邀请码、分享、独立状态、共享图 EXIF、原图 403）与 IAB 浏览器走查（GroupPanel、共享卡片、只读详情、来源组、个人状态）；随后按用户授权发布 `v0.3.0` 并上线（见 DEPLOYMENT.md §8.5）。

### 11.15 Phase 3B：SMTP 邮箱验证、自助找回密码与修改邮箱（2026-12-27 已上线 `v0.4.0`）

> 详细决策、契约、安全与验收见 `docs/adr/0006-email-verification-and-password-reset.md`。2026-12-27 已发布 `v0.4.0` 并上线香港 VPS（Resend SMTP，发信域名 `shuttermap.formyshot.icu`），上线记录见 DEPLOYMENT.md §8.7。

- **用户拍板**：通用 SMTP（nodemailer）；邮箱验证**强制且不可关闭**（2026-12-27 追加本地免验证开关，见下条）；修改邮箱采用新邮箱确认链接；`docs/ShutterMap-作品展示.docx` 取消暂存本地保留。
- **本地免验证开关（2026-12-27 追加）**：`SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED` —— 未设置时默认 `NODE_ENV === 'production'`（本地 `pnpm dev/start` 非生产默认关闭：注册即标记 `email_verified_at` 并直接建立会话、不发验证邮件、不要求 SMTP；生产默认开启）；显式 `true/false` 覆盖；`docker-compose.yml` 默认 `false`、`docker-compose.prod.yml` 默认 `true`。`/api/config` 新增 `emailVerificationRequired` 契约字段，前端 AuthGate/AuthScreen/AccountModal 按开关适配（关闭时跳过待验证拦截、注册成功直接登录、隐藏验证徽标并切换文案）。
- **DB 迁移 version 4 `email_tokens`**：`token_hash PK`（SHA-256）、`user_id`（FK ON DELETE CASCADE）、`purpose`（verify_email/reset_password/change_email）、`payload`（仅 change_email 存新邮箱）、`expires_at`、`used_at`、`created_at` + 索引；TTL 验证 24h / 重置 30min / 改邮箱 24h；一次性、同用途签发作废旧令牌、过期/已用令牌签发与启动时清理。
- **契约**：`UserDTO.emailVerified`；`EmailOnlyInput` / `EmailTokenInput` / `ResetPasswordInput` / `EmailChangeInput` / `EMAIL_NOT_VERIFIED_CODE`；错误响应可选 `code`。
- **接口**：注册 201 但**不建会话**并同步发验证邮件（发信失败回滚用户 + 503）；登录未验证 403 `EMAIL_NOT_VERIFIED`；`POST /api/auth/verify-email`（204/400）、`POST /api/auth/verify-email/resend`（始终 204 防枚举）、`POST /api/auth/forgot-password`（始终 204）、`POST /api/auth/reset-password`（改密 + 若未验证则同时验证 + 清令牌 + 吊销全部会话）、`POST /api/auth/email-change`（需登录 + 当前密码；同邮箱 400 / 占用 409 / 发信失败撤销令牌 + 503）、`POST /api/auth/email-change/confirm`（确认后更新邮箱 + 已验证 + 吊销全部会话）、`POST /api/auth/logout` 改为公开。
- **认证中间件**：`UNVERIFIED_ALLOWED_ROUTES = GET /api/auth/me + POST /api/auth/logout`，其余受保护接口对未验证存量会话返回 403 `EMAIL_NOT_VERIFIED`。
- **邮件基础设施**：`services/mailer.ts`（SMTP / console / disabled 三通道 + 启动日志）、`services/emailMessages.ts`（三类中文纯文本 + HTML 模板、HTML 转义、`SHUTTERMAP_PUBLIC_URL` 深链）、`services/emailTokens.ts`、`services/emailAuth.ts`；新增 `nodemailer` 依赖；指标 `shuttermap_mail_sent_total{type,result}`（sent/failed/not_configured）。
- **限流**：忘记密码 5/15min/IP + 3/15min/邮箱；重发验证 5/15min/IP + 3/15min/邮箱 + 60s 冷却；验证 20/15min/IP；重置密码 10/15min/IP；修改邮箱 5/h/用户（含当前密码校验）；改邮箱确认 20/15min/IP；注册/登录沿用既有规则。
- **环境变量**：`SHUTTERMAP_PUBLIC_URL`、`SHUTTERMAP_SMTP_HOST`、`SHUTTERMAP_SMTP_PORT`（默认 587）、`SHUTTERMAP_SMTP_SECURE`、`SHUTTERMAP_SMTP_USER`、`SHUTTERMAP_SMTP_PASS`、`SHUTTERMAP_MAIL_FROM`、`SHUTTERMAP_MAIL_TRANSPORT`（`console` 仅开发/走查）、`SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`（未设置按 `NODE_ENV === 'production'`；本地非生产默认关闭、生产默认开启）；`.env.example` 与两份 compose 已透传。生产未配置 SMTP + PUBLIC_URL 时邮件相关接口 503（既有已验证用户仍可登录使用）。
- **前端**：`EmailActionScreens.tsx`（`/verify-email`、`/reset-password`、`/confirm-email` 深链页面；成功/失败/重发/重试；`history.replaceState` 清除 URL token；StrictMode ref 防重复消费）、`AuthGate` 深链优先 + 未验证存量会话待验证页、`AuthScreen` 注册待验证提示/未验证登录重发入口/忘记密码模式、`AccountModal` 邮箱已验证徽标 + 修改邮箱折叠区、`lib/api.ts` 错误 `code` 与新方法 + `AUTH_EXEMPT_PATHS`。
- **账号面板文案精简（2026-12-28 用户反馈）**：`AccountModal` 备份按钮下的「备份 ZIP 包含…服务器不保存备份文件」、导入按钮下的「导入会恢复为当前账号…请保持页面打开」、修改邮箱表单内的「点击提交后会向新邮箱发送确认链接…」三处说明**直接删除**（不保留折叠）；「我的组（创建 / 邀请成员 / 分享管理）」→「我的组」；「确认修改密码（所有设备将重新登录）」括号保留（后果型警告）；备份点击提示压缩为「已开始下载备份 ZIP，请在浏览器下载栏查看进度」。提交成功后的 message 与导入中按钮进度态保留，流程信息不丢。纯前端零契约零 DB。
- **CLI**：新增 `pnpm user:verify-email <email>`（标记已验证 + 清理验证令牌）；既有 `user:reset-password` 保留。
- **验证**：`pnpm typecheck && pnpm test && pnpm build` 全绿，测试 **242/242**（新增 `emailAuth.test.ts` 15 条、`services/mailer.test.ts` 6 条；`testHelpers.registerUser` 改为创建已验证用户 + 登录，11 个测试文件调用跟随）；隔离走查（临时数据目录 + PORT 3125 + console 邮件通道）：注册待验证 → 未验证登录 403 提示 + 重发 → 旧验证链接 400 页面 → 新链接验证成功 → 登录 → 账号面板邮箱已验证 → 修改邮箱 + 确认链接 → 新邮箱登录 → 忘记密码 → 重置密码 → 旧密码 401 / 新密码登录成功；指标 verify=2 / change_email=1 / reset=1；`schema_migrations` `[1,2,3,4]`；`user:verify-email` CLI 实测。
- **上线（2026-12-27 已完成）**：合并 `feat/phase3b-email` → `main`（`5e78eb9`），发布提交 `ddc1e51`（`package.json` `0.4.0` + `CHANGELOG.md` + README/README_EN 在线版本说明），annotated tag `v0.4.0` 已推送 GitHub；服务器备份 `pre-phase3b-src/data/env` 与旧镜像 `shuttermap-shuttermap:pre-phase3b`；上传 `git archive v0.4.0`（sha256 `045fa8cc...` 两端一致，保留 `.env` 与 `data/`）重建应用；启动日志 `邮件通道：SMTP（smtp.resend.com:465）`，`/api/health` 返回 `{ok:true,version:"0.4.0"}`，`schema_migrations` `[1,2,3,4]`，Prometheus 三个 target `up`；真实发信验收：对现有未验证账号调用 `verify-email/resend` → 204，指标 `shuttermap_mail_sent_total{type="verify",result="sent"} 1`，`email_tokens` 新增 1 条验证令牌，容器日志无 `[mail]` 报错。存量 1 个未验证账号需重新完成邮箱验证（重发入口或 `pnpm user:verify-email <email>`）。详见 DEPLOYMENT.md §8.7。
- **v0.4.1 上线（2026-12-28）**：追加两个本地/生产开关（`SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`、`SHUTTERMAP_STANDARD_BASEMAP_ENABLED`），发布提交 `3449dc8`、annotated tag `v0.4.1` 并部署；线上 `/api/config` → `emailVerificationRequired:true`、`standardBasemapEnabled:false`，启动日志 `邮箱验证：开启（强制验证）`、`标准底图：隐藏（仅天地图/卫星）`，`/api/health` 返回 `0.4.1`，`schema_migrations` `[1,2,3,4]`，Prometheus 三目标 `up`，用户 1（已验证）/机位 72 原样保留；本地生产模式浏览器复核底图切换器仅「天地图」「卫星」。详见 DEPLOYMENT.md §8.8。

- **v0.4.2 上线（2026-12-28）**：本地免验证关闭时 login/me 对外返回 `emailVerified:true`（兼容旧缓存前端，DB 不变）；备份下载改浏览器原生直链（不整包进 JS 内存、下载栏可看进度），导入文案补充大备份耗时提示；发布 `5a69a7f`/tag `v0.4.2` 并部署，`/api/health` 0.4.2，线上配置仍强制验证 + 隐藏标准底图；性能诊断确认服务端导出/导入快（214MB 导出 3-5s、上传 1.5s），慢在用户本地到 HK 的下载链路（实测约 92KB/s）；恢复导入导致数据翻倍（72→144 机位，data 213MB→425MB）需用户确认清理重复。详见 DEPLOYMENT.md §8.9。

- **v0.4.3 修订（2026-12-28）：邮箱验证改为 6 位验证码** —— 用户拍板仅替换验证方式、保留「密码登录 + 注册一次性验证」模型。注册页/未验证拦截页改为「邮箱 + 内联获取验证码 + 6 位码输入」（`components/EmailCodeForm.tsx`）；`POST /api/auth/verify-email/code` 获取验证码（始终 204 防枚举、60s 冷却、IP 10/15min + 邮箱 3/15min），`POST /api/auth/verify-email` 改为 `{email, code}`；`RegisterInput` 新增可选 `code`，强制验证模式下带码注册即创建已验证账号并直接登录（不再需要点链接后回来登录）；DB 迁移 **version 5 `email_codes`**（按邮箱存储、加盐 SHA-256、10 分钟有效、最多 5 次尝试）；移除 `verify-email/resend` 与前端 `/verify-email?token=` 深链页；忘记密码与修改邮箱**仍用链接**；本地免验证开关不变。测试 249/249；隔离生产实例走查（发码 → 带码注册直接登录 → 账号面板已验证 → 历史未验证账号 403 → 发码验证 → 重新登录）。详见 ADR 0006 §9。
