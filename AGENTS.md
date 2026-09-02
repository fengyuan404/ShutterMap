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

> 最后更新：2026-09-02（M0 完成）

| 里程碑 | 内容（详见 DEVELOPMENT.md §9） | 状态 |
| --- | --- | --- |
| M0 脚手架 | Vite + Hono + SQLite 跑通、契约文件、typecheck/test 闸门、dev 代理、data/ 初始化 | ✅ 已完成 |
| M1 地图核心 | 双底图、地点搜索、三步建点、朝向箭头 marker、拖拽调整、CRUD 表单 | ⏳ 当前进行中 |
| M2 样张与 EXIF | 多图上传、EXIF 参数读取、sharp 三档压缩、封面管理 | ⬜ 未开始 |
| M3 检索筛选 | 朝向扇区/焦段容差/标签/关键词筛选，地图-列表联动 | ⬜ 未开始 |
| M4 移动端与交付 | 响应式、底部抽屉、PWA、Geolocation、部署 | ⬜ 未开始 |
| M5+ 迭代 | 太阳方位/黄金时刻、FOV 锥、分享链接（DEVELOPMENT.md §2.2） | ⬜ 按需 |

### 已完成明细

- 仓库初始化：`.gitignore`（排除 `node_modules/`、`dist/`、`data/`）、设计文档移入 `docs/DEVELOPMENT.md`（提交 7330b6a）。
- 本文件（AGENTS.md）建立，固化协作铁律。
- **M0 脚手架**（全部验收通过：`pnpm typecheck` ✅ · `pnpm test` 23/23 ✅ · 生产托管冒烟 ✅）：
  - 配置：`package.json`（type: module，pnpm 11 + `pnpm-workspace.yaml` 放行原生模块构建脚本）、`tsconfig.json`（严格模式，client/server/shared 一并检查）、`vite.config.ts`（react + tailwindcss v4 插件；`/api`、`/media` 代理到 `127.0.0.1:3001`）。
  - 契约层 `src/shared/`：`api.ts`（zod schema + 全部 DTO 与查询参数编解码）、`types.ts`、`filter.ts`（朝向环形判断/焦段区间交集/八方位/快捷档）+ 单测。
  - 服务端 `src/server/`：`db.ts`（better-sqlite3 建表 + media 三档目录自建）、`app.ts`（装配 + JSON 404）、`index.ts`（3001 端口、`/media/` 手写静态服务带穿越防护与长缓存、`dist/` 托管 + SPA fallback）、spots CRUD 路由（含服务端筛选参数支持）、health。
  - 客户端 `src/client/`：React + TanStack Query 最小 SPA（设计语言已落地：暗石色 + 琥珀金 + 取景器角线 + 等宽数据窗），健康自检页验证代理链路。
  - 测试：`filter.test.ts`（筛选逻辑边界）+ `spots.test.ts`（契约冒烟：每端点正例 + 400/404 反例，临时目录隔离）。
- 视觉方向（frontend-design skill 定稿）：签名元素为"取景器 L 形角线"（选中/聚焦态），仪器数字一律等宽字体（数据窗隐喻），唯一强调色为黄金时刻琥珀 `#F5B32B`；不引外部字体（自部署/PWA 离线优先）。

### 已知问题 / 技术债

- `tsx watch` 在无 TTY 的沙箱后台 shell 中配合 concurrently 会挂起（真实终端正常）；在本会话验证 dev 时分开起 `tsx watch` 与 `vite` 两个进程即可。
- cmd shell 下 curl 传中文会 GBK 乱码——测试 JSON 接口时用纯 ASCII 数据或写临时文件。
- Node 25 为非 LTS，better-sqlite3/sharp 依赖预编译绑定（当前可用 v13.0.3 / v0.33.5）；若日后升级 Node 出问题，优先怀疑原生模块 ABI。

---

## 4. 下一阶段开发内容（当前任务队列）

### 当前任务：完成 M1 地图核心

- [ ] 服务端：`services/geocoder.ts`（Photon 为主、Nominatim 备；内存 LRU 缓存 TTL 24h；统一 UA + ≥1s 限速；fetch 可注入以便测试）+ `/api/geocode` 与 `/api/geocode/reverse` 路由 + 冒烟测试（mock fetch）。
- [ ] 引入 leaflet + react-leaflet v4（React 18 兼容），`MapView`：OSM 标准 / Esri 卫星双底图切换（保留 attribution），标准图层做暗色调压暗处理。
- [ ] `PlaceSearch`：防抖搜索、候选下拉、选中 `flyTo`；失败文案给出"地图点选"兜底路径。
- [ ] 三步建点流程：底部"添加机位" → 放置模式（横幅 + 地图点击取点）→ `SpotForm` 弹层保存。
- [ ] `SpotMarker`：朝向箭头 divIcon + rotate（未记录朝向为中性圆点），点击选中（取景器角线高亮），拖拽结束 PATCH 位置。
- [ ] `SpotForm`：名称（可空→未命名机位）、罗盘朝向控件（0–359 拨盘 + 八方位快捷 + 数值输入）、焦段区间（定焦快捷）、自由标签（建议来自已有标签）、多行备注。
- [ ] 机位详情面板（M2 前先做信息态）：字段展示 + 编辑/删除入口。
- [ ] 冒烟测试同步；`pnpm typecheck && pnpm test` 全绿；更新本文件并提交。

---

## 5. 开发与验证命令

| 命令 | 作用 |
| --- | --- |
| `pnpm install` | 安装依赖（Windows x64 下 better-sqlite3/sharp 有预编译包） |
| `pnpm dev` | 同时启动：Hono API `http://localhost:3001`（tsx watch）+ Vite `http://localhost:5173`（/api、/media 自动代理） |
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
│  ├─ client/                 # React SPA（components / hooks / lib / pages）
│  ├─ server/                 # Hono（index.ts 入口、routes/、services/、db.ts）
│  └─ shared/                 # ★ api.ts 契约（两端唯一依赖）、types.ts、filter.ts
├─ data/                      # 运行时数据（不入库）
└─ vite.config.ts
```

---

## 7. 关键设计决策速记（细节以 DEVELOPMENT.md 对应章节为准）

- **契约对齐机制**（§6.4）：类型集中在 `src/shared/api.ts`；Hono `app.request()` 内存冒烟测试；前端禁止手写假数据；dev 由 Vite 代理联调。
- **坐标**（§7.1）：全链路 WGS-84，无偏移转换；OSM/Esri 瓦片与 Photon/Nominatim 均为 WGS-84。
- **朝向**（§7.2）：存 0–359 整数，八方位各 45° 扇区，筛选用环形区间（见 `shared/filter.ts` 的 `angleDiff/inSector`）。
- **焦段**（§7.3）：机位存区间 [min,max]，查询按容差展开为区间，**两区间有交集即命中**；快捷档：广角≤35 / 标准24–70 / 长焦≥70 / 超长焦≥200。
- **图片管线**（§7.4）：三档 `originals/web(≤2048 WebP)/thumbs(≤480 WebP)`，按 `data/media/{档位}/{yyyyMM}/{id}.webp` 组织，库内存相对路径；EXIF 只读拍摄参数，**不读 GPS**。
- **地名搜索**（§7.8）：必须走服务端代理（统一 UA、≥1s 限速、LRU 缓存 24h），前端零感知 provider。
- **筛选在前端执行**（§4）：全量拉取 + 内存过滤，`shared/filter.ts` 两端复用为 V2 留后路。
- **HEIC**：MVP 上传前端提示格式限制，不做服务端转码。
