[English](README_EN.md) | 简体中文

# ShutterMap · 摄影机位标注

[![License: MIT](https://img.shields.io/badge/License-MIT-f5b32b?style=flat-square)](LICENSE)
[![CI](https://github.com/fengyuan404/ShutterMap/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/fengyuan404/ShutterMap/actions/workflows/ci.yml)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)
![PWA Workbox](https://img.shields.io/badge/PWA-Workbox-5A0FC8?style=flat-square)
![Tests 169 passing](https://img.shields.io/badge/tests-169%20passing-2E7D32?style=flat-square)
![Self-hosted](https://img.shields.io/badge/self--hosted-single%20process-0C0A09?style=flat-square)

> 在地图上沉淀你的每一个机位：位置、朝向、焦段、样张与备注，按朝向 / 焦段 / 标签 / 关键词随时检索。

**自部署的摄影机位管理系统**——全栈 TypeScript 单仓单进程（React 18 + Vite + Tailwind CSS v4 ｜ Hono + better-sqlite3 + sharp + exifr），数据完全自持，桌面与手机浏览器（PWA）均可访问。

> **在线演示**：[shuttermap.formyshot.icu](https://shuttermap.formyshot.icu) —— 公开沙盒，数据每日重置（暂不含样张）。这个演示环境用于收集真实使用反馈、持续打磨产品；正式版后续上线，欢迎试玩并提出建议。

![ShutterMap 总览：天地图底图上的机位聚合与区域标记](docs/images/overview.webp)

## 为什么做它

当你积累了大量摄影机位，或者推测机位时，在做计划时很难选择，而项目就是将所有机位标注在地图上，一目了然，可以添加拍摄所需的焦段，朝向，备注等，方便再出门前做拍摄计划，同时也支持预测机位，同机位多角度标记等。

## 功能

**地图与底图**

- 三档底图：天地图矢量（默认）/ OSM 标准 / Esri 卫星；卫星档内可切换影像源（Esri / 天地图影像）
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
- 备份：网页一键 / CLI，SQLite 在线备份 + 图片硬链接镜像（跨卷自动回退拷贝），滚动保留 20 份
- PWA：添加到主屏幕、离线瓦片与图片缓存、prompt 式更新提示

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 18 · Vite · Tailwind CSS v4 · Leaflet · TanStack Query |
| 后端 | Node.js · Hono · better-sqlite3 · sharp · exifr |
| 质量 | TypeScript 严格模式 · Vitest（169 条：纯逻辑单测 + 接口契约冒烟）· typecheck / test 双闸门 · GitHub Actions 远程复核（typecheck / test / build） |
| 交付 | PWA（Workbox）· Docker 多阶段构建（含 ARM 编译）· Windows 任务计划 / nssm |

## 工程设计

- **契约先行**：全部接口的 zod schema 与类型集中在 `src/shared/api.ts`，server 与 client 的唯一依赖源——两端任何不跟随的改动当场编译报错
- **坐标体系**：存储全链路 WGS-84；高德导出仅在输出端做 GCJ-02 偏移转换，存储铁律不破
- **克制依赖**：网格聚合、zip 读写（Node 内置 zlib + CRC32）、高德 xlsx 模板填数均为自研，全项目零新增重量级依赖
- **缓存策略**：SW 接口缓存一律 NetworkFirst——曾用 StaleWhileRevalidate 导致旧缓存吞掉变更结果，定位修复后沉淀为项目铁律
- **密钥边界**：天地图 Key 只存服务端环境变量，瓦片 / 搜索模板经 `GET /api/config` 运行时下发，不入前端构建产物
- **数据自持**：SQLite 单文件 + `data/` 目录整目录拷贝即全量备份；服务端测试全部走临时目录隔离

## 快速开始

```bash
pnpm install
pnpm dev                     # 开发：API :3001 + 前端 :5173
pnpm build && pnpm start     # 生产单进程：http://localhost:3001
pnpm typecheck && pnpm test  # 提交闸门
```

可选环境变量：`SHUTTERMAP_TIANDITU_KEY`（天地图底图与搜索）、`SHUTTERMAP_DATA_DIR`（数据目录）、`BACKUP_KEEP`（备份保留份数）

## 文档与部署

- 设计与架构：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- 部署（Windows 自启 / Tailscale / Docker）：[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

## License

[MIT](LICENSE)
