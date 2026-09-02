# ShutterMap · 摄影机位工作台

> 在地图上沉淀你的每一个机位：位置、朝向、焦段、样张与备注，按条件随时检索。

自部署的单人摄影机位管理系统：地图为核心，支持地名搜索定位、三步建点、朝向箭头标记、样张多档压缩与 EXIF 读取、朝向/焦段/标签/关键词筛选；桌面与手机浏览器（PWA）均可访问。

## 快速开始

```bash
pnpm install
pnpm dev        # 开发：API :3001 + 前端 :5173
pnpm build      # 构建前端
pnpm start      # 生产单进程：http://localhost:3001
pnpm typecheck && pnpm test   # 提交闸门
```

- 设计与架构：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- 部署（Windows 自启 / Tailscale / Docker）：[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- AI 协作交接：[AGENTS.md](AGENTS.md)（提交用中文、每次改动同步更新）

## 技术栈

React 18 + Vite + Tailwind CSS v4 · Leaflet · TanStack Query ｜ Hono + better-sqlite3 + sharp + exifr ｜ 全栈 TypeScript，契约集中在 `src/shared/api.ts`。

数据全部自持于 `data/`（SQLite + 图片三档），整目录拷贝即备份。
