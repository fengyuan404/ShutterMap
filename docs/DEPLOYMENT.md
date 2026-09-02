# ShutterMap 部署指南

> 目标形态：单进程 Node 服务（托管 SPA + API + 图片），数据全部落在 `data/` 目录；外网访问走 Tailscale，绝不裸暴露公网（DEVELOPMENT.md §7.7）。

## 1. 构建

```bash
pnpm install
pnpm build          # 前端产物 → dist/
pnpm start          # 生产模式：http://0.0.0.0:3001
```

- 端口：`PORT=3001`（可用环境变量覆盖）。
- 数据目录：默认 `<项目>/data`，可用 `SHUTTERMAP_DATA_DIR` 指到别处（如 D 盘数据盘）。
- 原图保留：默认开；`SHUTTERMAP_KEEP_ORIGINALS=false` 只存 web/thumb 两档。
- 验证：浏览器打开 `http://<主机>:3001`，`GET /api/health` 返回 `{ok:true,...}`。

## 2. Windows 开机自启（任务计划程序）

1. `taskschd.msc` → 创建任务。
2. 常规：勾选"不管用户是否登录都要运行"。
3. 触发器：登录时 / 系统启动时。
4. 操作：程序 `pnpm`，参数 `start`，起始于 `D:\ShutterMap`。
   - 若 pnpm 不被识别，用 `cmd /c pnpm start` 或写一个 `start.bat`（内容 `cd /d D:\ShutterMap && pnpm start`）指向它。
5. 设置：失败时重启任务。

### 用 nssm 注册为 Windows 服务（更稳）

```powershell
nssm install ShutterMap "D:\nodejs\pnpm.cmd" start
nssm set ShutterMap AppDirectory D:\ShutterMap
nssm set ShutterMap AppStdout D:\ShutterMap\data\service.log
nssm set ShutterMap AppStderr D:\ShutterMap\data\service.log
nssm start ShutterMap
```

## 3. 外网访问：Tailscale（推荐）

1. PC 与手机都安装 Tailscale 并登录同一账号（免费 100 台内）。
2. 手机浏览器/PWA 访问 `http://<PC的Tailscale IP>:3001`（`tailscale ip -4` 查询）或 MagicDNS 名（如 `http://pc:3001`）。
3. 无需端口映射、无公网暴露；WireGuard 加密。
4. PWA"添加到主屏幕"后图标/启动画面/离线瓦片缓存即生效（需要 HTTPS 的安装提示在 http 局域网/IP 直连下部分浏览器不弹——Chrome 对非 localhost 的 PWA 安装要求 HTTPS；如需完整 PWA，可给 Tailscale 域名配 `tailscale serve`，它会自动提供 HTTPS 证书）：

```bash
tailscale serve --bg --https=443 http://localhost:3001
```

## 4. NAS / Docker 部署

```bash
docker compose up -d --build
```

- `Dockerfile` 为多阶段构建：builder 阶段装依赖并 `pnpm build`（ARM NAS 上 better-sqlite3 会在容器内现场编译，需要 python3/make/g++，镜像已包含）。
- 数据持久化：`./data:/app/data`（整目录拷贝即全量备份，§7.6）。
- 升级：`git pull && docker compose up -d --build`。

## 5. 备份

- 全量备份 = 拷贝整个 `data/`（SQLite 单文件 + 图片目录）；建议任务计划/cron 每日 zip 一份到另一块盘。
- 服务运行中备份 SQLite 请优先用 `sqlite3 data/shuttermap.db ".backup backup.db"` 或停服后拷贝（WAL 模式）。

## 6. 安全清单

- [ ] 3001 端口不向公网映射（路由器/防火墙确认）；外网一律 Tailscale。
- [ ] 上传限制已内置：类型白名单（jpg/png/webp/heic/heif）、单文件 ≤50MB。
- [ ] `data/` 目录纳入备份但不入 git（已 .gitignore）。
