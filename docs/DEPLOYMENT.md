# ShutterMap 部署指南

> 目标形态：单进程 Node 服务（托管 SPA + API + 图片），数据全部落在 `data/` 目录；**个人实例**外网访问走 Tailscale，真实数据绝不裸暴露公网（DEVELOPMENT.md §7.7）；**作品集场景**可另起「公开演示实例」（无登录 + 种子数据 + 每日重置，§7）。

## 1. 构建

```bash
pnpm install
pnpm build          # 前端产物 → dist/
pnpm start          # 生产模式：http://0.0.0.0:3001
```

- 端口：`PORT=3001`（可用环境变量覆盖）。
- 数据目录：默认 `<项目>/data`，可用 `SHUTTERMAP_DATA_DIR` 指到别处（如 D 盘数据盘）。
- 原图保留：默认开；`SHUTTERMAP_KEEP_ORIGINALS=false` 只存 web/thumb 两档。
- 天地图底图与搜索（可选）：`SHUTTERMAP_TIANDITU_KEY=<你的 Key>`。配置后底图切换出现「天地图」档（矢量图 + 中文注记，小区名等显示更全），**搜索也会切到天地图视野内搜索**（中文 POI/小区覆盖远好于默认的 OSM 系）。Key 在[天地图控制台](https://console.tianditu.gov.cn/api/key)申请，**必须为「浏览器端」类型**（服务端类型 Key 无法用于浏览器直连的搜索接口），并把实际访问源（`localhost`、Tailscale IP/MagicDNS 名）加入白名单——白名单不含访问源时瓦片 403（表现为该图层空白）。不配置则该档隐藏、搜索走默认服务端代理，OSM/Esri 不受影响；Key 只存服务端，瓦片模板与搜索 base URL 经 `GET /api/config` 下发，不入前端构建产物，SW 也不持久缓存其瓦片与搜索请求（DEVELOPMENT.md §7.1/§7.8）。
- 演示实例（可选，作品集场景）：`SHUTTERMAP_DEMO=1` —— `/api/config` 下发 `demoMode=true`，前端显示「演示环境 · 数据每日重置」横幅（DEVELOPMENT.md §7.18）；个人部署不设该变量，界面与本地零差异。完整做法见 §7。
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

## 5. 备份与恢复

- **网页备份**：右上角备份图标 → 「立即备份」。自上次备份以来无数据变化时会提示，不重复备份。
- **命令备份**：项目根目录 `pnpm backup`，效果相同（适合挂定时任务，见下）。
- **产物**：`backups/shuttermap-<时间戳>/` = `shuttermap.db`（SQLite 在线备份，服务运行中执行也安全）+ `media/` 图片（NTFS 硬链接，与 `data/` 共享磁盘块，不占双倍空间）。默认保留最近 20 份（环境变量 `BACKUP_KEEP` 可调），超出自动清理最旧。
- **跨盘备份**：设 `SHUTTERMAP_BACKUP_DIR` 指到另一块盘时，图片自动回退为完整拷贝（不再共享块），建议把 `BACKUP_KEEP` 调小（如 5）。
- **恢复**：停止服务 → 用备份目录里的 `shuttermap.db` 覆盖 `data/shuttermap.db`、`media/` 覆盖 `data/media/` → 启动。注意这是整时点回滚，会丢掉备份之后的新增数据。
- **定时（可选）**：Windows 任务计划每天执行 `pnpm backup`（起始于项目目录）；NAS 用 cron 同理。
- 误删单个机位请用「回收站」恢复，不要依赖备份（滚动清理会淘汰旧备份）。

## 6. 安全清单

- [ ] 3001 端口不向公网映射（路由器/防火墙确认）；外网一律 Tailscale。
- [ ] 上传限制已内置：类型白名单（jpg/png/webp/heic/heif）、单文件 ≤50MB。
- [ ] `data/` 目录纳入备份但不入 git（已 .gitignore）。

## 7. 公开演示实例（作品集场景，可选）

目标：面试官打开链接即可操作，无需登录/账号；演示数据与个人真实数据**物理分离**（同代码、不同实例/数据目录）。

- **启动方式**：独立端口 + 独立数据目录，打开演示开关并关闭原图保留（快照体积小）：

  ```bash
  SHUTTERMAP_DEMO=1 SHUTTERMAP_DATA_DIR=/srv/shuttermap-demo/data \
  SHUTTERMAP_KEEP_ORIGINALS=false PORT=3002 pnpm start
  ```

- **专用天地图 Key**：为演示站单独申请一个浏览器端 Key，白名单只填演示域名；个人 Key 与演示 Key 互不影响，异常时只轮换演示 Key（DEVELOPMENT.md §7.18）。
- **种子数据（黄金快照）**：部署后先用真实 UI 策展机位/区域/样张 → 停服务 → 打包 `data/` 为 `demo-seed.tar.gz` 存档；以后每日重置 = 停服务 → 清空 `data/` → 解包快照 → 启动（快照库启动时自动迁移 schema）。
- **每日自动重置（宿主机 cron 示例，Docker 部署）**：

  ```bash
  0 4 * * * cd /srv/shuttermap-demo && docker compose stop demo && rm -rf data && mkdir data && tar xzf demo-seed.tar.gz -C data && docker compose start demo
  ```

  （非 Docker 部署把 `docker compose stop/start` 换成对应进程管理命令。）
- **注意**：① 先策展并冻结快照，再启用重置 cron，否则编辑中的内容会被冲掉；② 种子点位用公开景点，勿用私人常去机位的精确坐标；③ 演示站数据每日清零、流量小，上传沿用既有 50MB/张上限即可。
