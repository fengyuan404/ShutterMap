[English](README_EN.md) | 简体中文

# ShutterMap · 摄影机位标注

[![License: MIT](https://img.shields.io/badge/License-MIT-f5b32b?style=flat-square)](LICENSE)
[![CI](https://github.com/fengyuan404/ShutterMap/workflows/CI/badge.svg)](https://github.com/fengyuan404/ShutterMap/actions/workflows/ci.yml)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![PWA Workbox](https://img.shields.io/badge/PWA-Workbox-5A0FC8?style=flat-square)
![Tests 242 passing](https://img.shields.io/badge/tests-242%20passing-2E7D32?style=flat-square)
![Multi-user](https://img.shields.io/badge/multi--user-account%20isolation-0C0A09?style=flat-square)

> 在地图上沉淀你的每一个机位：位置、朝向、焦段、样张与备注，按朝向 / 焦段 / 标签 / 关键词随时检索。

**多用户摄影机位管理工作台**——全栈 TypeScript 单仓单进程（React 18 + Vite + Tailwind CSS v4 ｜ Hono + better-sqlite3 + sharp + exifr），支持账号注册与数据隔离，桌面与手机浏览器（PWA）均可访问。

> **在线站点**：[shuttermap.formyshot.icu](https://shuttermap.formyshot.icu) —— 正式多用户版本（v0.5.0）：开放注册、每人机位数据独立隔离；支持强制邮箱验证、自助找回密码与修改邮箱；支持建组、邀请码加入、把机位分享给组（组员只读 + 各自独立拍摄状态）；登录后可管理自己的机位库，并在「账号」面板下载/导入本地备份。

![ShutterMap 总览：天地图底图上的机位聚合与区域标记](docs/images/overview.webp)

## 为什么做它

当你积累了大量摄影机位，或者推测机位时，在做计划时很难选择，而项目就是将所有机位标注在地图上，一目了然，可以添加拍摄所需的焦段，朝向，备注等，方便再出门前做拍摄计划，同时也支持预测机位，同机位多角度标记等。

## 功能

**账号与数据隔离**

- 邮箱 + 密码 + 用户名开放注册（密码 `scrypt` 哈希、`HttpOnly` 会话 cookie、Origin 校验与限流），每人机位 / 照片 / 导出互不可见
- **邮箱验证与自助账号（Phase 3B）**：接入通用 SMTP（nodemailer），注册时填邮箱点「获取验证码」并填入 6 位验证码即可完成验证并登录（强制验证，10 分钟有效、最多 5 次尝试、60 秒可重发）；支持忘记密码自助重置、登录后修改邮箱（向新邮箱发送确认链接）；邮件链接走 SPA 深链、令牌只存 SHA-256 且一次性；管理员 CLI `pnpm user:reset-password <邮箱>` / `pnpm user:verify-email <邮箱>` 保留兜底
- 受保护媒体读取：图片经归属校验的 `/api/media/*` 返回，不再公开静态托管；公开 `/media/*` 不可访问
- **组与机位共享（v0.3.0）**：三级角色（群主 / 管理员 / 成员）、邀请码加入；**每个组成员都能把自己的机位分享到所在组**；机位始终归发布者管理，组员只读查看（不提供原图，仅压缩 web/thumb），可维护**各自独立的拍摄状态**；筛选面板支持「全部 / 我的 / 共享」来源筛选
- 旧本地数据可由管理员 CLI（`pnpm legacy:claim <邮箱>`）认领到个人账号

**地图与底图**

- 底图：天地图矢量（默认）/ Esri 卫星；卫星档内可切换影像源（Esri / 天地图影像）。OSM「标准」底图由 `SHUTTERMAP_STANDARD_BASEMAP_ENABLED` 开关控制（本地开发默认显示、生产默认隐藏，仅保留天地图/卫星）
- 地名搜索：天地图视野内搜索为主（0.2°→1.0° 两级外扩），服务端 Photon / Nominatim 视野偏置代理兜底；候选带行政区辅助分辨同名，选中后落点脉冲图钉
- 低缩放网格聚合（自研、零依赖）：邻近机位合并为数字圆盘，点击飞近逐级散开

**机位与样张**

- 多朝向记录、焦段区间、多标签、备注；
- 样张上传：sharp 三档压缩（原图 / web / thumb）、EXIF 拍摄参数读取与「用样张焦段预填」
- 三类标记：机位（金色）/ **区域**（青绿，大范围自然风光目的地）/ **探索机位**（紫色，待确认点位，转正自动补标签）
- 拍摄状态三态（未去 / 去过未出片 / 已出片）+ 软删除回收站（批量恢复 / 彻底删除）

![筛选面板：类型 / 拍摄状态 / 朝向 / 焦段范围 / 标签组合筛选](docs/images/filters.webp)

**检索筛选**

- 八方位多选、焦段、标签 AND 多选、关键词、状态与类型多选
- 筛选与地图 / 列表双向联动，命中计数与条件角标

**拍摄规划**

- 太阳方位：日出日落罗盘方位线、黄金时刻 / 蓝调时段、按「最佳光线」对机位排序
- FOV 取景锥：按焦段推算全画幅水平视场角，沿朝向画扇形；锥长为机位属性
- 参考线工具：多条线连续绘制、端点自由拖动、「方位角 · 线长」徽标与射线延伸线，辅助三点一线定位

![机位详情：卫星底图 + FOV 取景锥 + 太阳光线面板](docs/images/spot-detail.webp)

![参考线工具：方位角与线长徽标、端点拖动、射线延伸](docs/images/refline.webp)

**出行与数据安全**

- 高德「地图标记」批量导出：官方模板填数 xlsx（自研 zip 读写），输出端做 WGS-84 → GCJ-02 转换，上传高德后手机端离线查看与导航
- 本地备份：账号面板一键下载/导入 ZIP（`manifest.json` + `spots.json` + `spots.geojson` + 上传原图原始字节（不二次压缩、保留 EXIF/GPS）+ web 图）；导出流式生成不占内存，导入流式落临时文件并按需逐条解析（不设整个 ZIP 大小上限、导入结束即删），服务器不保存备份文件
- 回收站：软删除后可恢复或彻底删除；每用户保留最近 20 个已删除机位，超出自动清理（含图片文件）
- PWA：添加到主屏幕、应用外壳与公共地图瓦片缓存、prompt 式更新提示；私有接口与受保护图片不进入离线缓存，退出登录/401 自动清理旧缓存

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 18 · Vite · Tailwind CSS v4 · Leaflet · TanStack Query |
| 后端 | Node.js · Hono · better-sqlite3 · sharp · exifr · nodemailer（SMTP） |
| 质量 | TypeScript 严格模式 · Vitest（242 条：纯逻辑单测 + 接口契约冒烟 + 认证/邮箱验证与找回密码/跨用户越权/组共享权限/迁移/备份导入测试）· typecheck / test 双闸门 · GitHub Actions 远程复核（typecheck / test / build） |
| 交付 | PWA（Workbox）· Docker 多阶段构建（含 ARM 编译）· Windows 任务计划 / nssm |

## 工程设计

- **契约先行**：全部接口的 zod schema 与类型集中在 `src/shared/api.ts`，server 与 client 的唯一依赖源——两端任何不跟随的改动当场编译报错
- **坐标体系**：存储全链路 WGS-84；高德导出仅在输出端做 GCJ-02 偏移转换，存储铁律不破
- **克制依赖**：网格聚合、zip 读写（Node 内置 zlib + CRC32）、高德 xlsx 模板填数均为自研，全项目零新增重量级依赖
- **安全与隔离**：密码 `scrypt` 哈希（随机盐 + 恒定时间比较）、不透明会话 token 仅存 SHA-256、`sm_session` cookie（HttpOnly / SameSite=Lax / HTTPS Secure）、Origin/Sec-Fetch-Site 校验、登录注册/邮件发送限流；邮箱验证强制（未验证不能登录），邮件令牌只存 SHA-256、一次性、带过期，忘记密码/重发验证统一响应防枚举；全部机位/照片/导出查询按 `owner_id` 过滤，无权限统一 404；受保护媒体 `Cache-Control: private, no-store`
- **缓存策略**：多用户版不缓存 `/api/*` 与受保护媒体（避免跨账号离线泄漏），仅缓存应用外壳与公共地图瓦片；曾用 StaleWhileRevalidate 导致旧缓存吞掉变更结果的教训已沉淀为项目铁律
- **密钥边界**：天地图 Key 只存服务端环境变量，瓦片 / 搜索模板经 `GET /api/config` 运行时下发，不入前端构建产物
- **数据自持**：SQLite 单文件 + `data/` 媒体目录；用户可随时导出 ZIP 备份到本地，服务器不保存备份归档；服务端测试全部走临时目录隔离

## 快速开始

```bash
pnpm install
pnpm dev                     # 开发：API :3001 + 前端 :5173
pnpm build && pnpm start     # 生产单进程：http://localhost:3001
pnpm typecheck && pnpm test  # 提交闸门
pnpm user:reset-password <邮箱>  # 管理员重置密码（吊销该用户全部会话）
pnpm user:verify-email <邮箱>    # 管理员手动标记邮箱已验证（清理待用验证令牌）
pnpm legacy:claim <邮箱>         # 将旧库未认领机位归属到指定账号
```

可选环境变量：`SHUTTERMAP_TIANDITU_KEY`（天地图底图与搜索）、`SHUTTERMAP_DATA_DIR`（数据目录）、`SHUTTERMAP_SESSION_DAYS`（会话有效期天数，默认 30）、`SHUTTERMAP_TRASH_KEEP_PER_USER`（每用户回收站保留数，默认 20）、`SHUTTERMAP_COOKIE_SECURE`（HTTPS 生产默认 true，本地 HTTP 调试可设 false）；**邮件（Phase 3B）**：`SHUTTERMAP_PUBLIC_URL`（邮件链接站点根地址）、`SHUTTERMAP_SMTP_HOST` / `SHUTTERMAP_SMTP_PORT` / `SHUTTERMAP_SMTP_SECURE` / `SHUTTERMAP_SMTP_USER` / `SHUTTERMAP_SMTP_PASS` / `SHUTTERMAP_MAIL_FROM`（通用 SMTP；本地开发可设 `SHUTTERMAP_MAIL_TRANSPORT=console` 把邮件打印到日志）、`SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`（是否强制邮箱验证；未设置时生产默认开启、本地开发默认关闭）、`SHUTTERMAP_STANDARD_BASEMAP_ENABLED`（是否显示 OSM「标准」底图；未设置时本地默认显示、生产默认隐藏）。

## 文档与部署

- 设计与架构：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- 部署（Windows 自启 / Tailscale / Docker）：[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

## License

[MIT](LICENSE)
