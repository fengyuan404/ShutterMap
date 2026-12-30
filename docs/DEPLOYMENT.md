# ShutterMap 部署指南

> 目标形态：单进程 Node 服务（托管 SPA + API + 图片），数据全部落在 `data/` 目录。
>
> **多用户改造进展（2026-12-27/28）**：Phase 1（账号 + 数据隔离 + 本地备份导出，`v0.2.0`）、Phase 2（组与共享 + 本地备份导入恢复 + 每人独立拍摄状态 + 来源筛选，`v0.3.0`）与 Phase 3B（SMTP 邮箱验证、自助找回密码、修改邮箱确认，`v0.4.0`）均已上线，当前线上为 `v0.4.2`（2026-12-28：本地免验证开关 + 生产隐藏「标准」底图 + 大备份原生下载与本地验证视图修复；见 §8.8、§8.9）。继续使用现有香港服务器与 Caddy/HTTPS；演示模式与每日重置已下线；服务器不保存备份数据（用户本地导出/导入）；回收站每用户保留最近 20 条；共享成员仅可读 web/thumb（原图 403，web/thumb 保留 EXIF/GPS）。Phase 1 切换记录见 §8.4，Phase 2 上线记录见 §8.5，Phase 3B 上线记录见 §8.7。
>
> **Phase 3B（邮箱能力，2026-12-27 已上线 `v0.4.0`，2026-12-28 `v0.4.1` 追加本地开关）**：强制邮箱验证（生产默认开启，本地开发默认关闭，开关 `SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`）、自助找回密码、修改邮箱确认链接，接入通用 SMTP（nodemailer，线上使用 Resend `smtp.resend.com:465`，发信域名 `shuttermap.formyshot.icu`）；新增 `SHUTTERMAP_PUBLIC_URL` 与 `SHUTTERMAP_SMTP_*`/`SHUTTERMAP_MAIL_FROM` 环境变量（见 `.env.example`）；新增 `pnpm user:verify-email <email>`。**公网部署必须配齐 SMTP 与 `SHUTTERMAP_PUBLIC_URL`**，否则注册/找回密码/修改邮箱将返回 503。上线准备清单见 §8.6，执行记录见 §8.7；`v0.4.1` 本地开关与标准底图隐藏见 §8.8。

## 1. 构建

> **Phase 1/2 配置（已上线）**：账号认证环境变量见 `.env.example`（`SHUTTERMAP_SESSION_DAYS`、`SHUTTERMAP_TRASH_KEEP_PER_USER`、`SHUTTERMAP_COOKIE_SECURE`）；已移除 `SHUTTERMAP_DEMO`、`SHUTTERMAP_BACKUP_DIR`、`BACKUP_KEEP` 与备份脚本/接口。本地/测试请用隔离数据目录与临时端口验证（`SHUTTERMAP_DATA_DIR=... PORT=... pnpm start`），不要直接触碰线上 `data/`。

```bash
pnpm install
pnpm build          # 前端产物 → dist/
pnpm start          # 生产模式：http://0.0.0.0:3001
```

- 端口：`PORT=3001`（可用环境变量覆盖）。
- 数据目录：默认 `<项目>/data`，可用 `SHUTTERMAP_DATA_DIR` 指到别处（如 D 盘数据盘）。
- 环境变量文件：Docker 部署由 Compose 自动读取同目录 `.env`（模板 `.env.example`，`cp .env.example .env` 后填写；Key/域名只写 `.env`，已 .gitignore）；裸机 `pnpm start` **不会**自动读 `.env`，需用 shell 环境变量（上例）。
- 原图保留：默认开；`SHUTTERMAP_KEEP_ORIGINALS=false` 只存 web/thumb 两档（Phase 1 默认保留原图）。
- 账号与会话（Phase 1）：`SHUTTERMAP_SESSION_DAYS`（默认 30）、`SHUTTERMAP_TRASH_KEEP_PER_USER`（每用户回收站保留数，默认 20）、`SHUTTERMAP_COOKIE_SECURE`（生产 HTTPS 默认 true；局域网 HTTP 部署设 false；裸机 `pnpm start` 在 `NODE_ENV=production` 下默认 true，本地 http 调试需显式 false）。
- **邮件（Phase 3B）**：`SHUTTERMAP_PUBLIC_URL`（拼邮件链接的公开站点根地址，如 `https://shuttermap.yourdomain.com`）、`SHUTTERMAP_SMTP_HOST`、`SHUTTERMAP_SMTP_PORT`（默认 587；465 配 `SHUTTERMAP_SMTP_SECURE=true`）、`SHUTTERMAP_SMTP_USER`、`SHUTTERMAP_SMTP_PASS`、`SHUTTERMAP_MAIL_FROM`；仅本地开发/走查可设 `SHUTTERMAP_MAIL_TRANSPORT=console`（把邮件正文含链接打印到服务端日志，**禁止生产使用**）。**邮箱验证开关 `SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`**：未设置时默认 = `NODE_ENV === 'production'`（本地 `pnpm dev/start` 非生产默认关闭 → 注册即登录、不发验证邮件、无需 SMTP；生产默认开启），显式 `true/false` 覆盖；`docker-compose.yml` 默认 `false`、`docker-compose.prod.yml` 默认 `true`。生产环境（`NODE_ENV=production`）且在强制验证开启时必须配齐 SMTP + PUBLIC_URL 才能注册/找回密码/改邮箱，未配齐时相关接口返回 503（已有已验证用户仍可正常登录使用），启动日志会打印 `邮箱验证：开启/关闭`、`邮件通道：…` 与缺失项（不含凭据）。发信域名建议配置 SPF/DKIM 降低进入垃圾箱概率。
- **标准底图开关（2026-12-27 追加）**：`SHUTTERMAP_STANDARD_BASEMAP_ENABLED` —— 未设置时默认 = `NODE_ENV !== 'production'`（本地 `pnpm dev/start` 显示 OSM「标准」底图；生产默认隐藏，仅保留天地图/卫星），显式 `true/false` 覆盖；`docker-compose.yml` 默认 `true`、`docker-compose.prod.yml` 默认 `false`；`/api/config` 下发 `standardBasemapEnabled` 供前端过滤底图选项；启动日志打印 `标准底图：显示/隐藏（仅天地图/卫星）`。
- 管理 CLI：`pnpm user:reset-password <email>`（重置密码并吊销该用户全部会话）、`pnpm user:verify-email <email>`（Phase 3B：手动标记邮箱已验证并清理待用验证令牌）、`pnpm legacy:claim <email>`（把 `owner_id IS NULL` 的老机位认领给指定账号）；均只在本机/服务器终端执行，数据目录遵循 `SHUTTERMAP_DATA_DIR`。
- 指标端点（DEVELOPMENT.md §7.20）：服务启动时另起一个端口提供 Prometheus 文本格式的 `/metrics`，默认只监听本机 `127.0.0.1:9101`（`SHUTTERMAP_METRICS_PORT` / `SHUTTERMAP_METRICS_HOST` 可改）。本机查看：`curl http://127.0.0.1:9101/metrics`。该端口起不来不影响主服务（只打印 `[metrics]` 告警）。
- 天地图底图与搜索（可选）：`SHUTTERMAP_TIANDITU_KEY=<你的 Key>`。配置后底图切换出现「天地图」档（矢量图 + 中文注记，小区名等显示更全），**搜索也会切到天地图视野内搜索**（中文 POI/小区覆盖远好于默认的 OSM 系）。Key 在[天地图控制台](https://console.tianditu.gov.cn/api/key)申请，**必须为「浏览器端」类型**（服务端类型 Key 无法用于浏览器直连的搜索接口），并把实际访问源（`localhost`、Tailscale IP/MagicDNS 名）加入白名单——白名单不含访问源时瓦片 403（表现为该图层空白）。不配置则该档隐藏、搜索走默认服务端代理，OSM/Esri 不受影响；Key 只存服务端，瓦片模板与搜索 base URL 经 `GET /api/config` 下发，不入前端构建产物，SW 也不持久缓存其瓦片与搜索请求（DEVELOPMENT.md §7.1/§7.8）。
- 演示实例（`SHUTTERMAP_DEMO`）：**Phase 1 已移除**（见 §7）；不再有 `demoMode` 字段与演示横幅。
- 验证：浏览器打开 `http://<主机>:3001`，`GET /api/health` 返回 `{ ok: true, version }`；页面首先显示登录/注册页。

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

## 4. Docker 部署

两种形态**二选一**（容器名与数据目录相同，不能同时运行）：

| 形态 | 文件 | 端口 | 适用 |
| --- | --- | --- | --- |
| 局域网 / NAS | `docker-compose.yml` | 应用直接映射 `3001` | 内网直连、Tailscale |
| 公网（香港 VPS 等） | `docker-compose.prod.yml` | Caddy 映射 80/443，应用仅 compose 内网 | 域名 + 自动 HTTPS |

两份 compose 共用同一镜像与 `./data` 卷；环境变量统一从同目录 `.env` 读取。

监控栈（Prometheus + Grafana + node-exporter）是**可选叠加层** `docker-compose.monitoring.yml`，与上面任一形态组合启动，见 §4.4；不需要监控的部署可以完全忽略它。

### 4.1 局域网 / NAS

```bash
cp .env.example .env    # 可选：填天地图 Key 等
docker compose up -d --build
```

- 访问 `http://<主机>:3001`；PWA/定位需要 HTTPS 时见 §3（Tailscale `tailscale serve`）。
- `Dockerfile` 多阶段构建：builder 装依赖并 `pnpm build`（ARM NAS 上 better-sqlite3/sharp 在容器内编译，镜像已含工具链）。
- 数据持久化：`./data:/app/data`（整目录拷贝即全量备份，DEVELOPMENT.md §7.6）。
- **备份目录已固定为 `/app/data/backups`**：默认 `<data>/../backups` 会落在容器层（`/app/backups`），`up --build` 重建容器即全部丢失；落到 data 卷内才能持久化，且硬链接不额外占空间。
- 升级：`git pull && docker compose up -d --build`。

### 4.2 公网服务器（香港 VPS，Caddy 自动 HTTPS）

0. **准备**：域名（香港/境外服务器无需 ICP 备案）+ VPS（Ubuntu 24.04 LTS，建议 2 vCPU / 2GB 内存 / 40GB SSD；内存 <1GB 构建原生模块可能 OOM）。
1. **DNS**：域名 A 记录指向 VPS 公网 IP。若用 Cloudflare，先切「仅 DNS」（灰云）——橙云会挡住 HTTP-01 证书验证。
2. **服务器初始化**：

   ```bash
   ssh root@<VPS_IP>
   apt update && apt upgrade -y
   curl -fsSL https://get.docker.com | sh
   ufw allow OpenSSH && ufw allow 80,443/tcp && ufw --force enable
   ```

3. **拉代码**：

   ```bash
   mkdir -p /opt && cd /opt
   git clone <你的仓库地址> shuttermap && cd shuttermap
   ```

4. **配置 `.env`**：`cp .env.example .env && nano .env`
   - 必填 `SHUTTERMAP_DOMAIN=shuttermap.你的域名`（不带 `https://`、不带端口、不带路径）；
   - 填 `SHUTTERMAP_TIANDITU_KEY`（天地图浏览器端 Key）；
   - 邮件（Phase 3B 起公网必填）：`SHUTTERMAP_PUBLIC_URL=https://shuttermap.你的域名` 与 SMTP 参数（`SHUTTERMAP_SMTP_HOST/PORT/SECURE/USER/PASS`、`SHUTTERMAP_MAIL_FROM`）；
   - 监控栈需 `GRAFANA_ADMIN_PASSWORD`（§4.4）；演示模式变量已移除（§7）。
5. **启动**：

   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.prod.yml logs -f
   ```

   首次构建数分钟（装依赖 + 编译 better-sqlite3/sharp）；Caddy 等应用健康检查通过后启动并自动签发证书。
6. **天地图控制台**：Key 白名单加入 `shuttermap.你的域名`（**精确匹配**：不带协议、端口、路径）。
7. **验收清单**：
   - [ ] `https://域名` 打开，证书有效（浏览器无警告）；
   - [ ] 建点 → 上传样张 → 大图查看；
   - [ ] 天地图底图出图（F12 中瓦片 200，非 403）；
   - [ ] 手机安装 PWA（HTTPS 才可安装）→ 独立窗口打开 → 定位建点；
   - [ ] `docker compose -f docker-compose.prod.yml restart` 后数据仍在；
   - [ ] `docker compose -f docker-compose.prod.yml exec -T shuttermap ./node_modules/.bin/tsx src/server/services/backup.ts` → `data/backups/` 出现产物；
   - [ ] 演示站：横幅出现、每日重置生效（§7）。
8. **日常运维**：
   - 更新：`cd /opt/shuttermap && git pull && docker compose -f docker-compose.prod.yml up -d --build`（已启用监控栈时改为 `docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d --build`，否则更新会提示监控容器为 orphan——仅警告，不影响运行）；
   - 每日备份（`crontab -e`，按服务器时区）：`0 3 * * * cd /opt/shuttermap && docker compose -f docker-compose.prod.yml exec -T shuttermap ./node_modules/.bin/tsx src/server/services/backup.ts`；
   - 证书自动续期，无需人工。

### 4.3 常见问题排查（部署实录）

| 现象 | 原因 | 解决 |
| --- | --- | --- |
| 域名 502 / 无法连接 | 应用未起、健康检查失败 | `docker compose -f docker-compose.prod.yml ps` + `logs shuttermap`；多为构建失败或数据目录权限 |
| 页面 HTML 能打开但白屏 / JS 一直转圈 | Caddy 通告 `Alt-Svc: h3`，但安全组未放行 UDP 443，浏览器 QUIC 连接被静默丢弃、模块脚本 stall 30s+ | 本仓库 Caddyfile 已关闭 HTTP/3（`servers { protocols h1 h2 }`）且 compose 不再映射 443/udp；若要 h3，安全组需额外放行 UDP 443 |
| HTTPS 证书一直签发失败 | DNS 未生效；Cloudflare 橙云；80/443 未放行；域名拼错 | 切灰云、`dig 域名` 确认解析、`ufw status`；**DNS 未就绪时不要反复重建 Caddy**——Let's Encrypt 有失败频率限制 |
| 天地图底图空白 / 瓦片 403 | Key 白名单不含访问域名（精确匹配）；Key 不是「浏览器端」类型 | 控制台白名单加域名；换浏览器端 Key（§1） |
| 重建后备份列表清空 | 旧版本备份目录在容器层 | 本仓库 compose 已设 `SHUTTERMAP_BACKUP_DIR=/app/data/backups`；确认没有被自建 compose 覆盖 |
| `exec ... pnpm backup` 报 `pnpm: executable file not found` | 运行镜像只含 node 与 `node_modules/.bin`，无全局 pnpm | 改用 `./node_modules/.bin/tsx src/server/services/backup.ts`（§5 已同步） |
| 更新后仍是旧界面 | PWA Service Worker 缓存 | 点「有新版本」提示条的「立即刷新」；不同域名/端口是不同源，各自迁移一次 |
| 手机装不了 PWA / 定位不可用 | 非 HTTPS（secure context） | 走本节 Caddy HTTPS；Tailscale 场景用 `tailscale serve`（§3） |
| Docker 拉镜像 / 构建极慢 | Docker Hub 网络 | 配置 registry mirror 或换网络；构建层已尽量少 |
| 监控栈起不来，报 `GRAFANA_ADMIN_PASSWORD` 相关错误 | `.env` 未设置或为空（刻意设计：不带默认密码启动） | 按 §4.4 在 `.env` 追加密码后重新 `up -d` |
| Grafana 登录报 `Invalid username or password`，但 `.env` 里的密码看着没错 | 两种原因叠加：① `GF_SECURITY_ADMIN_PASSWORD` 只在数据库首次初始化时生效，之后改 `.env` 不会改库里的密码；② 反复失败后触发暴力破解保护，正确密码也会被拒（日志里是 `too many consecutive incorrect login attempts`） | 按 §4.4 第 5 步用 CLI 重置密码为 `.env` 的值，并清空 `login_attempt` 表；之后只试一次 |
| SSH 隧道打不开 Grafana（`127.0.0.1:13000` 拒绝连接） | 隧道窗口没开 / 监控栈没起 / 本地 13000 被占用 | 确认 `ssh -N -L …` 窗口在运行；`docker compose -f … ps` 看 grafana 是否 Up；或换一个本地端口 |
| 面板显示 No data | 抓取失败、服务刚启动还没攒够数据，或时间范围内确实没有流量 | 经隧道看 Prometheus `/targets` 是否全部 UP；刚部署先等 5 分钟（`rate(…[5m])` 需要窗口内至少两个采样点）；完全没有流量时无数据属正常（「5xx 错误比例」在没有 5xx 时显示 0） |
| 上传解包更新代码后，顶层文件换了、`src/` 等子目录里的没换（或报 `Permission denied` / `Cannot open: File exists`） | 部署目录各层属主不一致：首次部署用 `sudo` 解包，子目录及文件属主是 root，普通用户改不动 | 一次性修正：`sudo chown -R ubuntu:ubuntu src docs public scripts .github monitoring`（**不含 `data`**）；此后以普通用户解包即可。解包脚本用 `set -e` 出错即停，避免半更新后继续部署 |
| `docker stats` 里 Grafana 内存接近上限 | 该数字包含可回收的文件缓存，不等于真实占用 | 看真实占用：`docker exec shuttermap-grafana grep -E '^(anon\|file) ' /sys/fs/cgroup/memory.stat`，`anon` 才是不可回收的部分。上限已按实测设为 512M；若 `anon` 持续逼近上限再上调 |
| Grafana 启动日志报 `Failed to read plugin provisioning files` / `can't read alerting provisioning files` | 把整个 `/etc/grafana/provisioning` 目录挂载覆盖，镜像自带的 `plugins`、`alerting` 子目录消失 | 只挂载 `datasources`、`dashboards` 两个子目录（本仓库 compose 已如此） |
| 用局域网 compose 暴露到公网 | `docker-compose.yml` 映射了 3001 | 公网务必用 `docker-compose.prod.yml`；**Docker 发布的端口会绕过 UFW 规则，安全靠不映射而不是防火墙** |

### 4.4 监控栈（可选：Prometheus + Grafana + node-exporter）

设计见 DEVELOPMENT.md §7.20。**可选叠加层**：不改两份基础 compose，与其中任一形态组合启动。

1. **设置密码**（只需一次）：

   ```bash
   cd /opt/shuttermap
   echo "GRAFANA_ADMIN_PASSWORD=$(openssl rand -hex 16)" | tee -a .env >/dev/null && chmod 600 .env
   ```

   未设置或为空时 compose 直接报错，不会带着默认密码启动。查看密码：`grep GRAFANA_ADMIN_PASSWORD .env`。

   > **重要：`GRAFANA_ADMIN_PASSWORD` 只在 Grafana 数据库首次初始化时生效。** 之后改 `.env` 里的值、甚至重建容器，都不会改变已有密码——库里仍是第一次初始化时的那个。改了要让它生效，必须用 CLI 显式重置（见第 5 步的"忘记密码"）。
2. **启动**（公网形态）：

   ```bash
   docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d
   ```

   首次会拉取三个镜像（Grafana 约 518MB）。局域网 / NAS 形态把第一个 `-f` 换成 `docker-compose.yml`。
3. **访问 Grafana**——Grafana 与 Prometheus 只发布到服务器的回环地址，公网不可达，安全组不用开端口。在自己电脑上开一条 SSH 隧道并保持窗口开着：

   ```bash
   ssh -N -L 13000:127.0.0.1:3000 shuttermap-hk
   ```

   浏览器打开 `http://127.0.0.1:13000`，用户名 `admin`。仪表盘在左侧 **Dashboards → ShutterMap** 文件夹（应用 / 主机两块）。同理可转发 Prometheus 排障页：`ssh -N -L 19090:127.0.0.1:9090 shuttermap-hk` → `http://127.0.0.1:19090/targets`。
4. **验证**：`docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml ps` 三个容器 Up；Prometheus `/targets` 三个目标均为 UP；两块仪表盘出图。
5. **日常运维**（以下 `…` 指 `-f docker-compose.prod.yml -f docker-compose.monitoring.yml`）：
   - 改 `monitoring/prometheus.yml` → `docker compose … restart prometheus`；
   - 改仪表盘 JSON → 约 30 秒内自动生效，不需要重启；
   - 更新带监控栈的应用 → `docker compose … up -d --build`；
   - 只停监控栈 → `docker compose … stop`；**不要加 `-v`**（会删掉监控数据卷）。
   - **忘记密码 / 密码对不上**（`.env` 改过但登录仍失败）：`.env` 里的密码只在首次初始化时写入库，之后必须用 CLI 重置，并清掉失败记录（否则会被暴力破解保护拦住，即使密码正确也报 `Invalid username or password`）：

     ```bash
     cd /opt/shuttermap
     PW=$(grep '^GRAFANA_ADMIN_PASSWORD=' .env | cut -d= -f2- | tr -d '\r')
     docker exec shuttermap-grafana grafana cli --homepath /usr/share/grafana admin reset-admin-password "$PW"
     # 清空失败次数（login_attempt 只是一张计数表，清掉无副作用）
     docker run --rm -v shuttermap_grafana_data:/data python:3-slim python -c "
     import sqlite3; con=sqlite3.connect('/data/grafana.db', timeout=15)
     con.execute('delete from login_attempt'); con.commit()"
     # 只试一次，别连续试（连续失败会立刻再次锁定）
     printf 'user = "admin:%s"\n' "$PW" | curl -s -o /dev/null -w '%{http_code}\n' -K - http://127.0.0.1:3000/api/user
     ```

     **注意**：`admin reset-admin-password --password-from-stdin` 在 13.4 实测会弹交互提示而不读管道，用位置参数形式。
6. **数据**：命名卷 `shuttermap_prometheus_data`（时序数据，保留 7 天）与 `shuttermap_grafana_data`（用户与偏好）。两者都**不在 `./data` 下**，应用容器重建或数据清理不会影响它们；两者都无需备份（配置与仪表盘在仓库文件里，可随时重建）。
7. **已知行为**：Phase 1 起演示模式与每日 04:00 重置已移除；应用容器重建/重启时监控抓取会短暂中断约几秒，属预期。
8. **回滚**：`docker compose … down`（不加 `-v` 则保留数据卷）；应用与 Caddy 不受影响。

## 5. 本地备份与恢复（Phase 1 导出 / Phase 2 导入）

> **服务器不保存备份数据**（ADR 0002）：原有网页备份、`/api/backups`、`services/backup.ts`、`pnpm backup`、`backups/` 目录与 `SHUTTERMAP_BACKUP_DIR` / `BACKUP_KEEP` 环境变量均已移除。

- **用户备份导出**：登录后打开右上角「账号」→「备份我的数据（下载到本地）」。服务器实时流式生成 ZIP（不落盘保存），浏览器保存到本机：
  - `manifest.json`（`format: shuttermap-backup`、`schemaVersion: 1`、导出时间、应用版本、数量、照片文件映射、缺失文件 warnings）
  - `spots.json`（全部未删除机位/区域元数据，含经纬度坐标）与 `spots.geojson`
  - `media/originals/...`：**原图原始字节，不二次压缩、不移除 EXIF/GPS**
  - `media/web/...`：网页压缩图
- **导入恢复（Phase 2 已实现）**：账号面板「导入备份（选择 ZIP）」→ `POST /api/me/import`（直接上传 ZIP 二进制流）。服务端把请求体流式写入系统临时文件后按需逐条读取，**不设整个 ZIP 大小上限**（仅保留条目数 ≤20000、单条目解压 ≤100MB、拒绝路径穿越/重复/加密/非法 schema 等格式安全限制），导入结束立即删除临时文件；恢复为当前账号的新机位/照片（新 ID、不覆盖已有、不导入回收站/组分享），原图原始字节落盘保留 EXIF/GPS，web/thumb 重生成，封面/说明/时间戳/EXIF 恢复。
- **范围**：当前用户的未删除机位；回收站条目为临时恢复区，不进入备份。
- **回收站**：每用户保留最近 20 个已删除机位（`SHUTTERMAP_TRASH_KEEP_PER_USER` 可调），超出按删除时间自动彻底删除最旧条目（含三档图片文件）。
- **运维边界**：产品内无服务端备份/恢复功能；部署或数据库迁移前，运维仍应在服务器上自行做一次性临时快照（不属于产品功能，也不应长期存放）。

## 6. 安全清单

- [ ] 3001 端口不向公网映射（局域网形态由路由器/内网负责；公网形态用 `docker-compose.prod.yml`，应用仅 compose 内网）；**Docker 发布端口会绕过 UFW，勿把防火墙当唯一防线**。
- [ ] 上传限制已内置：类型白名单（jpg/png/webp/heic/heif）、单文件 ≤50MB。
- [ ] `data/` 目录不入 git（已 .gitignore）；Phase 1 起服务器不保存备份归档，部署/迁移前运维侧先做临时快照。
- [ ] 指标端口 9101 不对公网映射：裸机默认只监听 127.0.0.1；两份 compose 里只有 `expose`（仅 compose 内网，供监控栈抓取），不要改成 `ports`。
- [ ] **多用户安全（Phase 1/2 已上线）**：除 `GET /api/config`、`GET /api/health` 与公开认证端点（`POST /api/auth/register|login|logout|verify-email|verify-email/resend|forgot-password|reset-password|email-change/confirm`，Phase 3B 后）外全部接口需登录；媒体经 `/api/media/:photoId/:variant` 鉴权（`private, no-store`）；cookie `sm_session`（`HttpOnly + SameSite=Lax + Path=/`，HTTPS 生产 `Secure`）；非 GET 请求 Origin/Sec-Fetch-Site 校验；登录/注册限流；`/media/*` 公开静态路由已移除（404）；PWA 不缓存私有接口/图片并在启动/退出/401 清旧 cache；生产 `.env` 权限 600、日志不输出密码/token；安全响应头已加（`X-Content-Type-Options` / `X-Frame-Options` / `Referrer-Policy` / `Permissions-Policy`，HTTPS 下加 HSTS）。
- [ ] **Phase 2 组/共享权限**：组、成员、邀请码、分享、状态接口均在服务端校验角色与归属（非成员/无关用户 404、越权 403）；共享成员只读且仅可读 web/thumb（original 403）；共享压缩图保留 EXIF/GPS；组成员与分享记录随删组级联清理；跨用户越权反例测试保持全绿。
- [x] **Phase 3B 邮箱认证（2026-12-27 已上线 `v0.4.0`，记录见 §8.7）**：生产 `.env` 已配齐 `SHUTTERMAP_PUBLIC_URL` 与 SMTP 凭据（`docker compose … logs` 启动日志显示 `邮件通道：SMTP（…）`，不是 `disabled`/`console`）；真实邮箱可完成注册 → 验证链接 → 登录；邮件令牌只存 SHA-256、一次性、带过期；忘记密码/重发验证统一 204（防枚举）；未验证账号不能登录（403）；限流生效；日志不打印令牌/密码；`SHUTTERMAP_MAIL_TRANSPORT=console` 未在线上启用。

### 6.1 SSH 密钥登录与关闭密码（推荐；本项目 HK 实例已启用）

本地生成专用密钥并安装（一次）：
```bash
ssh-keygen -t ed25519 -f ~/.ssh/shuttermap_hk -N '' -C 'shuttermap-deploy'
ssh-copy-id -i ~/.ssh/shuttermap_hk.pub ubuntu@<IP>     # 或密码登录后手动追加到 ~/.ssh/authorized_keys
ssh -i ~/.ssh/shuttermap_hk ubuntu@<IP> 'echo KEY_OK'   # 必须先验证密钥能登录
```
确认密钥可用后再关闭密码登录（Ubuntu 24.04）：
```bash
sudo tee /etc/ssh/sshd_config.d/00-shuttermap-hardening.conf >/dev/null <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
EOF
sudo sshd -t && sudo systemctl reload ssh
sudo sshd -T | grep -i passwordauthentication   # 期望输出 no
```
**两个关键点**：
1. **顺序铁律**：先生成/安装/验证密钥登录 → 再关密码 → 关完立刻用密钥再登录一次；保留云控制台 VNC/网页终端作为兜底（密钥丢失时用它恢复）。
2. **文件名必须排在云厂商配置之前**（用 `00-` 前缀）：OpenSSH 配置是**先读到优先**，Ubuntu 镜像的 `50-cloud-init.conf` 会覆盖 `99-` 前缀里的 `PasswordAuthentication no`，导致改了不生效；以 `sudo sshd -T` 的最终值为准，不要只看文件内容。

本项目本机已在 `~/.ssh/config` 配好别名，日常登录：`ssh shuttermap-hk`。

## 7. 公开演示实例（已移除）

> **已移除（Phase 1，2026-12-27）**：演示模式（`SHUTTERMAP_DEMO` / `demoMode` / `DemoBanner`）、`scripts/push-demo.mjs`、每日重置 cron 与演示种子数据方案不再存在。上线切换后将由多用户正式版直接提供服务（见 §8）；原演示数据不迁移。旧文档中关于演示实例的操作全部作废。

---

## 8. 多用户上线切换（Phase 1 `v0.2.0` / Phase 2 `v0.3.0` / Phase 3B `v0.4.0`，2026-12-27）

> 设计见 DEVELOPMENT.md §11、§11.14 与 `docs/adr/0001–0005`。**Phase 1 已于 2026-12-27 经用户授权执行并完成**：现有香港 VPS 与 Caddy/HTTPS 保持不变，版本 `v0.2.0`；旧演示重置 cron 已停用、旧演示数据已清空（演示种子不迁移）。**Phase 2 已随后上线**：发布 `v0.3.0`、推送 GitHub、保留线上 `.env` 与 `data` 并自动迁移 version 3，执行记录见 §8.5。下方 §8.1–§8.3 保留为流程与回滚参考。

### 8.1 上线前准备

- 代码在 `feat/phase1-multi-user` 完成、本地 `pnpm typecheck && pnpm test && pnpm build` 全绿、走查通过并经用户审核确认；发布版本打 tag `v0.2.0`。
- 确认旧演示数据无需保留（演示种子不迁移）；部署前对 `data/` 做一次性临时备份到服务器家目录（运维兜底，不属于产品内备份功能）。
- 准备正式环境的 `.env`：保留 `SHUTTERMAP_DOMAIN`、`SHUTTERMAP_TIANDITU_KEY`；移除 `SHUTTERMAP_DEMO`、`SHUTTERMAP_BACKUP_DIR`、`BACKUP_KEEP`；确认 `SHUTTERMAP_KEEP_ORIGINALS=true`；可配置 `SHUTTERMAP_SESSION_DAYS`（默认 30）、`SHUTTERMAP_TRASH_KEEP_PER_USER`（默认 20）、`SHUTTERMAP_COOKIE_SECURE`（公网 HTTPS 默认 true）。

### 8.2 切换步骤

1. **停演示重置 cron**：`crontab -l` 找到每日 4:00 的 demo 重置任务并移除（保留云厂商预置任务），防止切换后 `rm -rf data` 误删正式数据。
2. 停应用容器 → 清空演示数据（`data/` 下数据库与 media 重置为全新状态；可先保留一次性备份）。
3. 更新代码到发布 tag（`git archive` 上传解包，注意目录属主为 `ubuntu`；不要 chmod `data/`）→ `docker compose -f docker-compose.prod.yml up -d --build`。
4. 应用启动自动执行数据库迁移（`schema_migrations` 到 version 2）；检查日志与 `/api/health` 返回 `{ ok: true, version: "0.2.0" }`。
5. 验证页面注册（邮箱 + 密码 + 用户名）、登录、退出、两个账号数据隔离（互不可见/不可访问媒体 URL）、上传样张、受保护媒体显示、回收站保留 20 条、备份我的数据 ZIP 下载解压检查元数据与原图、PWA 更新与退出清缓存、监控（Prometheus 三个目标、Grafana 仪表盘）正常。
6. 创建用户个人账号（如需把本地旧数据迁入：在对应环境先用 `pnpm legacy:claim <email>` 认领 `owner_id IS NULL` 的机位，见 ADR 0004）。
7. 上线完成后再更新 `README.md`、`README_EN.md` 等对外说明；密码重置用 `pnpm user:reset-password <email>`（容器内用 `./node_modules/.bin/tsx scripts/reset-password.ts <email>`）。

### 8.3 回滚要点

- 保留切换前的应用镜像标签与一次性 `data/` 临时备份；若上线出现阻断问题，停新容器 → 恢复旧镜像与旧 `data/` → 恢复旧 cron 配置。
- 注意：Phase 1 的 schema version 2 迁移是向前迁移；回滚到旧版本程序时需一并恢复旧数据库备份（旧程序无法识别高版本 schema 会拒绝启动，见 `db.ts` 版本保护）。
- 演示重置 cron 已停用，回滚演示站时如需继续演示再恢复。

### 8.4 Phase 1 执行记录（2026-12-27 上线）

- **备份/回滚点（`~/shuttermap-backups/`）**：`pre-phase1-src-20261227-192157.tgz`、`pre-phase1-data-20261227-192157.tgz`、`env-pre-phase1-20261227-192157.bak`（600）、`root-crontab-pre-phase1-20261227-192157.txt`、`demo-seed-pre-phase1-20261227-192157.tar.gz`；旧应用镜像已打标签 `shuttermap-shuttermap:pre-phase1`。
- **停用重置 cron**：root crontab 移除 `shuttermap-demo-reset` 行，仅保留腾讯云 `stargate` 预置任务；ubuntu crontab 为空。
- **数据切换**：停旧应用容器 → 清空 `/opt/shuttermap/data`（重建空目录）→ 旧演示种子移至备份目录；新库启动自动迁移到 `schema_migrations` version 1 + 2。
- **代码与配置**：上传 `git archive v0.2.0`（sha256 `e045d975...`）解包到 `/opt/shuttermap`（属主 ubuntu）；保留 `.env` 中 `SHUTTERMAP_DOMAIN`/`SHUTTERMAP_TIANDITU_KEY`/`GRAFANA_ADMIN_PASSWORD`，移除 `SHUTTERMAP_DEMO`/`SHUTTERMAP_KEEP_ORIGINALS`/`BACKUP_KEEP`，写入 `SHUTTERMAP_KEEP_ORIGINALS=true`、`SHUTTERMAP_SESSION_DAYS=30`、`SHUTTERMAP_TRASH_KEEP_PER_USER=20`、`SHUTTERMAP_COOKIE_SECURE=true`；`docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d --build` 重建应用，Caddy/Prometheus/Grafana/node-exporter 保持运行未重建。
- **验收**：应用 healthy；HTTPS `/api/health` → `{ok:true,version:"0.2.0"}`；`/api/config` 无 `demoMode`；未登录 `/api/spots`、`/api/me/export`、`/api/geocode` → 401；旧 `/media/web/...` → 404；非法注册 → 400；真实 HTTPS 冒烟注册/me 成功（Set-Cookie 含 `HttpOnly; Secure; SameSite=Lax`）并清理了临时账号（users/sessions/spots 回 0）；`schema_migrations` 为 `[1,2]`；`dist/sw.js` 无 api/media 缓存规则且保留 `map-tiles`；Prometheus 三个 target 均 up；root cron 无 demo reset。
- **说明**：本次上线未改 README 构建产物（README 为仓库文档，上线后追加提交）；监控命名卷与 Grafana 仪表盘/数据源原样保留。

### 8.5 Phase 2 执行记录（2026-12-27 上线 `v0.3.0`）

- **发布**：`main` 合并 Phase 2（`0ad7a5a`），发布提交 `1f1fc23`（`package.json` `0.3.0` + `CHANGELOG.md`），annotated tag `v0.3.0` 已推送 GitHub（`main` + tag 同步）；README/README_EN 已更新为 v0.3.0。
- **部署前预检与备份**：线上 v0.2.0 health 正常；DB 计数 users=0 / sessions=0 / spots=0 / photos=0、`schema_migrations` `[1,2]`；备份写入 `~/shuttermap-backups/`：`pre-phase2-src-20261227-212412.tgz`、`pre-phase2-data-20261227-212425.tgz`、`env-pre-phase2-20261227-212425.bak`（600）；旧应用镜像标签 `shuttermap-shuttermap:pre-phase2`。
- **代码与配置**：上传 `git archive v0.3.0` 打包（`/home/ubuntu/shuttermap-v0.3.0.tar.gz`，sha256 `3efadee1d661436702578291a2dcb80ce9931d97130a64a2eb37f79a379d78d1` 两端一致）；清理 `/opt/shuttermap` 内旧跟踪顶层文件/目录，**保留 `.env` 与 `data/`**，解包新版本（属主 ubuntu）；Phase 2 无新增环境变量，`.env` 未改动；`docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d --build` 重建应用，Caddy / Prometheus / Grafana / node-exporter 保持运行。
- **启动与验收**：应用启动自动执行 DB 迁移 version 3（`schema_migrations` 追加 `groups_and_sharing`；迁移失败会阻止启动，容器最终 Healthy）；HTTPS `/api/health` → `{ok:true,version:"0.3.0"}`；首页 200；`/api/config` 200；未登录 `/api/auth/me`、`/api/spots`、`/api/groups`、`/api/me/export` → 401；旧 `/media/web/x.webp` → 404；POST `/api/auth/login` 错误凭据返回统一 401「邮箱或密码错误」（Origin 校验通过、数据库可读）；`/sw.js` 仅保留 `map-tiles` 规则、无 `/api/` 或 `/media/` 缓存。
- **数据保留**：未清空 `data/`，Phase 1 数据原样保留；监控命名卷、仪表盘与数据源未触碰。
- **回滚要点**：如阻断，保留数据目录快照前提下回退旧镜像 `shuttermap-shuttermap:pre-phase2` 并恢复 `pre-phase2-data-*.tgz`（旧程序无法启动高版本 schema）；`v0.3.0` 无新增环境变量，`.env` 无需回退。

### 8.6 Phase 3B 上线准备清单（2026-12-27 已执行，执行记录见 §8.7）

> 设计见 DEVELOPMENT.md §11.15 与 `docs/adr/0006-email-verification-and-password-reset.md`。**尚未执行**；发布版本号建议 `0.4.0`（发布节点由用户确认），部署前需用户授权。

- **发布前**：确认分支/工作区干净；`pnpm typecheck && pnpm test && pnpm build` 全绿（242/242）；更新 `CHANGELOG.md` 与 `package.json` 版本号、`README`/`README_EN`；打 annotated tag 并推送 GitHub。
- **SMTP 准备（上线前必须完成）**：
  1. 准备可用的 SMTP 账号（host / port / secure / user / pass / 发件人地址）；发信域名建议配置 SPF/DKIM（部分服务商要求发件人域名已验证）。
  2. 线上 `.env` 增加：`SHUTTERMAP_PUBLIC_URL=https://shuttermap.formyshot.icu`（与 Caddy 域名一致，不带尾斜杠）、`SHUTTERMAP_SMTP_HOST`、`SHUTTERMAP_SMTP_PORT`、`SHUTTERMAP_SMTP_SECURE`、`SHUTTERMAP_SMTP_USER`、`SHUTTERMAP_SMTP_PASS`、`SHUTTERMAP_MAIL_FROM`。`docker-compose.prod.yml` 已透传这些变量。不要设置 `SHUTTERMAP_MAIL_TRANSPORT=console`。
  3. 先用真实邮箱做一次收发验证（可用隔离实例或上线后立即验证）：注册 → 收到验证邮件 → 点击链接验证成功 → 登录。
- **部署前预检与备份**：备份 `~/shuttermap-backups/`（源码 tgz、`data/` tgz、`.env` 600 副本）；旧应用镜像打标签（如 `shuttermap-shuttermap:pre-phase3b`）；检查线上数据库当前 `schema_migrations`（应为 `[1,2,3]`）与用户数、其中 `email_verified_at IS NULL` 的存量用户数。
- **存量账号处理（强制邮箱验证）**：上线后所有 `email_verified_at IS NULL` 的存量账号（包括已有会话）会被要求完成邮箱验证——登录时会提示未验证并提供重发验证邮件入口，点击邮件链接后即可正常登录；管理员可对指定账号执行 `pnpm user:verify-email <email>`（容器内 `./node_modules/.bin/tsx scripts/verify-email.ts <email>`）直接标记已验证。**上线前建议通知现有用户**，或提前对可信存量账号执行该 CLI。
- **切换步骤**：停/更新前备份 → `git archive vX.Y.Z` 上传并解包到 `/opt/shuttermap`（**保留 `.env` 与 `data/`**，属主 ubuntu）→ `docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d --build` → 启动自动执行迁移 version 4 `email_tokens`（失败会阻止启动）→ 验证 `schema_migrations` 为 `[1,2,3,4]`、`/api/health` 返回新版本、启动日志显示 `邮件通道：SMTP（…）`。
- **验收清单**：
  - [ ] 首页 200；未登录 `/api/spots` 401；旧 `/media/*` 404；`/api/auth/me` 401。
  - [ ] 真实注册 → 收到验证邮件（检查垃圾箱/SPF/DKIM）→ 未验证登录 403 提示 → 点击深链验证成功 → 登录成功。
  - [ ] 忘记密码 → 收到重置邮件 → 设置新密码 → 旧密码失效、新密码登录成功。
  - [ ] 账号面板显示「邮箱已验证」；修改邮箱 → 新邮箱收到确认邮件 → 确认后新邮箱登录成功。
  - [ ] 指标 `shuttermap_mail_sent_total` 在 `/metrics` 中可见（type/result 标签）；Grafana/Prometheus 目标保持 UP。
  - [ ] 存量用户（若有）完成重新验证或被 CLI 标记；监控/数据原样保留。
- **回滚要点**：保留 `pre-phase3b` 旧镜像与 `data/` 快照；回退旧版本程序时必须同时恢复旧数据库快照（旧程序无法启动 schema version 4 的库，见 db.ts 版本保护）；`.env` 中新增邮件变量可保留（旧程序不读取，无害）。

### 8.7 Phase 3B 执行记录（2026-12-27 上线 `v0.4.0`）

- **发布**：`feat/phase3b-email` 合并 `main`（`5e78eb9`），发布提交 `ddc1e51`（`package.json` `0.4.0` + `CHANGELOG.md` + README/README_EN 在线版本说明），annotated tag `v0.4.0` 已推送 GitHub（`main` + tag 同步）。
- **邮件通道**：Resend（发信域名 `shuttermap.formyshot.icu` 已验证，地区东京 ap-northeast-1）；服务器 `/opt/shuttermap/.env` 新增 `SHUTTERMAP_PUBLIC_URL=https://shuttermap.formyshot.icu`、`SHUTTERMAP_SMTP_HOST=smtp.resend.com`、`SHUTTERMAP_SMTP_PORT=465`、`SHUTTERMAP_SMTP_SECURE=true`、`SHUTTERMAP_SMTP_USER=resend`、`SHUTTERMAP_SMTP_PASS`（Sending access API Key，不记录内容）、`SHUTTERMAP_MAIL_FROM="ShutterMap <no-reply@shuttermap.formyshot.icu>"`，权限保持 600。部署前从服务器实测：`smtp.resend.com:465` TLS 握手正常；Resend API 以该 key 向测试地址 `delivered@resend.dev` 发送返回 200。
- **备份/回滚点（`~/shuttermap-backups/`）**：`pre-phase3b-src-20261227-234203.tgz`、`pre-phase3b-data-20261227-234203.tgz`、`env-pre-phase3b-20261227-234203.bak`（600）；旧应用镜像标签 `shuttermap-shuttermap:pre-phase3b`。
- **代码与配置**：上传 `git archive v0.4.0`（`/home/ubuntu/shuttermap-v0.4.0.tar.gz`，sha256 `045fa8cc63b72f4de8e83b6007f6658b8e235e471386b44890bbd87cbc479ec8` 两端一致）；清理 `/opt/shuttermap` 旧文件并**保留 `.env` 与 `data/`**，解包新版本（属主 ubuntu）；`docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d --build` 重建应用，Caddy / Prometheus / Grafana / node-exporter 保持运行。
- **启动与验收**：应用 Healthy；启动日志显示 `ShutterMap v0.4.0 已启动`、`邮件通道：SMTP（smtp.resend.com:465）`；HTTPS `/api/health` → `{ok:true,version:"0.4.0"}`；数据库自动迁移 version 4 `email_tokens`（`schema_migrations` 为 `[1,2,3,4]`）；未登录 `/api/auth/me`、`/api/spots`、`/api/media/...` → 401，旧公开 `/media/web/x.webp` → 404；SPA 深链 `/verify-email`、`/reset-password`、`/confirm-email` 均返回 200 `index.html`；`/sw.js` 仅保留 `map-tiles` 规则；Prometheus 三个 target 均 `up`。
- **真实发信验收**：对线上现有未验证账号（1 个，`email_verified_at IS NULL`）调用 `POST /api/auth/verify-email/resend` → 204；容器日志无 `[mail]` 失败记录；容器内抓取 `/metrics` 出现 `shuttermap_mail_sent_total{type="verify",result="sent"} 1`，数据库 `email_tokens` 新增 1 条 `verify_email` 令牌。该账号上线后需先完成邮箱验证（登录页会提示并可重发验证邮件；管理员也可用 `pnpm user:verify-email <email>` 标记）。
- **回滚要点**：保留旧镜像 `shuttermap-shuttermap:pre-phase3b` 与 `pre-phase3b-data-*.tgz`；回退旧程序时必须同时恢复旧数据库快照（旧程序无法启动 schema version 4 的库）；`.env` 中新增邮件变量可保留（旧程序不读取）。

### 8.8 v0.4.1 上线记录（2026-12-28：本地邮箱免验证开关与生产隐藏「标准」底图）

- **发布**：合并 `feat/email-verification-switch`（`f027e3e`）与 `feat/standard-basemap-switch`（`9ef5b9c`），发布提交 `3449dc8`（`package.json` `0.4.1` + `CHANGELOG.md` + README/README_EN 在线版本说明），annotated tag `v0.4.1` 已推送 GitHub（`main` + tag 同步）。
- **变更**：`SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`（未设置默认 = `NODE_ENV === 'production'`：本地关闭免验证、生产开启强制验证）与 `SHUTTERMAP_STANDARD_BASEMAP_ENABLED`（未设置默认 = `NODE_ENV !== 'production'`：本地显示 OSM「标准」底图、生产隐藏仅保留天地图/卫星）；`/api/config` 新增 `emailVerificationRequired`、`standardBasemapEnabled` 字段；本地 compose 默认 邮箱验证 false / 标准底图 true，prod compose 默认 true / false。
- **备份/回滚点（`~/shuttermap-backups/`）**：`pre-v041-src-20261227-235900.tgz`、`pre-v041-data-20261227-235900.tgz`（约 213MB）、`env-pre-v041-20261227-235900.bak`（600）；旧应用镜像标签 `shuttermap-shuttermap:pre-v041`。
- **部署**：上传 `git archive v0.4.1`（`/home/ubuntu/shuttermap-v0.4.1.tar.gz`，sha256 `bbad8cd44bac02901eda26858876f390f5776f765c5553d9ceead7245c93bbaf` 两端一致）；清理旧文件并保留 `.env` 与 `data/`，解包新版本；`docker compose -f docker-compose.prod.yml -f docker-compose.monitoring.yml up -d --build` 重建应用，Caddy / Prometheus / Grafana / node-exporter 保持运行（`.env` 无需新增变量，prod compose 默认值生效）。
- **验收**：应用 Healthy；启动日志 `ShutterMap v0.4.1 已启动`、`邮箱验证：开启（强制验证）`、`标准底图：隐藏（仅天地图/卫星）`、`邮件通道：SMTP（smtp.resend.com:465）`；HTTPS `/api/health` → `{ok:true,version:"0.4.1"}`；`/api/config` → `emailVerificationRequired:true`、`standardBasemapEnabled:false`（天地图模板正常下发）；`schema_migrations` 保持 `[1,2,3,4]`；用户 1（已验证）、未删除机位 72 原样保留；Prometheus 三个 target 均 `up`；本地生产模式浏览器复核：登录后底图切换器仅「天地图」「卫星」两项、无「标准」。
- **回滚要点**：保留旧镜像 `shuttermap-shuttermap:pre-v041` 与 `pre-v041-data-*.tgz`；数据库 schema 仍为 version 4，回退 `v0.4.0` 程序无需回滚数据；`.env` 未改动。

### 8.9 v0.4.2 上线记录（2026-12-28：本地免验证视图修复 + 大备份原生下载）

- **发布**：合并 `fix/local-verify-and-backup-download`（`e940c8b`），发布提交 `5a69a7f`（`package.json` `0.4.2` + `CHANGELOG.md` + README/README_EN），annotated tag `v0.4.2` 推送 GitHub。
- **内容**：本地免验证开关关闭时 `/api/auth/login` 与 `/api/auth/me` 对外统一返回 `emailVerified:true`（兼容旧缓存 PWA/旧前端，DB 状态不变）；账号面板备份改为浏览器原生直链下载（`/api/me/export`，不整包进 JS 内存、下载栏显示进度），导入文案补充大备份耗时提示。
- **备份/回滚点（`~/shuttermap-backups/`）**：`pre-v042-src-20261228-001210.tgz`、`pre-v042-data-20261228-001210.tgz`（约 425MB，含用户恢复导入后翻倍的数据）、`env-pre-v042-20261228-001210.bak`（600）；旧镜像 `shuttermap-shuttermap:pre-v042`。
- **部署与验收**：上传 `git archive v0.4.2`（sha256 `4ad8920a...` 一致）保留 `.env`/`data` 重建；Healthy；`/api/health` → `0.4.2`；`/api/config` 仍 `emailVerificationRequired:true`、`standardBasemapEnabled:false`；启动日志 v0.4.2 / 邮箱验证开启 / 标准底图隐藏 / SMTP；Prometheus 三目标 `up`；DB 现状 users=1（已验证）、未删除 spots=144、photos=52（用户把自己的备份导入同一账号，按「新建不覆盖」语义翻倍：原 72→144，数据 213MB→425MB）。
- **性能诊断记录**：服务端导出 214MB 经 Caddy 实测 3.4–5.1s、zip 完整（55 条目）；服务端 214MB 上传 1.5s；服务器出网 5MB 测试 ~58MB/s；用户本地→服务器 5MB 上传 ~1.37MB/s，服务器→用户本地下载实测 ~92KB/s（150s 仅收 13.8MB）→ 慢在用户到香港 VPS 的下载链路带宽，且恢复导入后数据翻倍放大耗时；Caddy 历史报错 `POST /api/me/import client disconnected`（23:50–23:52）为客户端长上传中断，非服务端逻辑故障。
- **回滚要点**：旧镜像 `shuttermap-shuttermap:pre-v042` 与 `pre-v042-data-*.tgz` 可回退；schema 仍为 v4。恢复导入的重复数据清理需用户确认（保留原始 72 条或保留导入 72 条）。
- **重复数据恢复（2026-12-28，按用户要求「帮我恢复」）**：以 `pre-v041-data-20261227-235900.tgz`（导入前 72 机位/26 照片）为基准比对当前库（144/52）：原始 72 个 spot ID 全部保留，额外 72 个 spot 均为 `updated_at='2026-12-27T16:06:02.090Z'` 的导入副本，对应额外 26 张照片、78 个媒体文件，无组分享/用户状态引用、无文件冲突/缺失。事务删除额外 72 spot + 26 photo 记录并删除 78 个媒体文件；恢复后 `spots=72`、`photos=26`、`badCovers=0`、`missingFiles=0`，`data` 目录 425MB→217MB；立即做线上导出复核：ZIP 224,292,530 字节（214MB）、55 条目、`zipfile.testzip()=None`（与导入前大小一致）。回滚点保留 `pre-v042-data-*.tgz`（恢复前 144/52 副本）。

### 8.10 v0.4.3 上线记录（2026-12-28：邮箱验证改为 6 位验证码）

- **变更**：注册/未验证账号验证由邮件链接改为 6 位数字验证码（邮箱旁「获取验证码」+ 下方验证码输入）；带码注册即创建已验证账号并直接登录；新增 `POST /api/auth/verify-email/code`，`POST /api/auth/verify-email` 改为 `{email, code}`，移除 `verify-email/resend` 与前端 `/verify-email?token=` 深链页；DB 迁移 **version 5 `email_codes`**（按邮箱、加盐 SHA-256、10 分钟、最多 5 次尝试）；忘记密码/修改邮箱仍用链接；不新增环境变量。
- **部署注意**：启动自动迁移 version 5（失败会阻止启动）；存量未验证账号不受影响（登录时页面直接给「获取验证码 + 验证」）；旧邮件里的验证链接已不可用（自然过期）。
- **验收**：`/api/health` 版本号；`schema_migrations` 含 `email_codes`；真实邮箱获取验证码 → 收到 6 位码 → 带码注册或验证 → 登录成功；同一邮箱 60 秒内重复点「获取验证码」返回 429；`/metrics` 的 `shuttermap_mail_sent_total{type="verify"}` 正常增长。

### 8.11 v0.4.3 执行记录（2026-12-28 上线：邮箱验证改为 6 位验证码）

- **发布**：合并 `feat/email-verification-code` → `main`（`c65e7c8`），发布提交 `0c0f853`（`package.json` `0.4.3` + `CHANGELOG.md` + README/README_EN），annotated tag `v0.4.3` 已推送 GitHub。
- **备份/回滚点（`~/shuttermap-backups/`）**：`pre-v043-src-20261228-004609.tgz`、`pre-v043-data-20261228-004609.tgz`（213MB）、`env-pre-v043-20261228-004609.bak`（600）；旧镜像 `shuttermap-shuttermap:pre-v043`。
- **部署与验收**：`git archive v0.4.3`（sha256 `6f72490b...` 两端一致，保留 `.env`/`data`）重建容器 Healthy；`/api/health` → `0.4.3`；启动自动迁移 **version 5 `email_codes`**（`schema_migrations` `[1,2,3,4,5]`）；users=1、未删除机位=72 原样保留；启动日志 `邮箱验证：开启（强制验证）`、`标准底图：隐藏（仅天地图/卫星）`、`邮件通道：SMTP（smtp.resend.com:465）`。
- **真实发信冒烟**：`POST /api/auth/verify-email/code` 两次 —— 对 `example.com` 返回 204 但 Resend 拒绝（`550 Invalid to field ... use our testing email address`，属服务商防滥用，接口仍 204 防枚举，指标记 `failed`）；对 `delivered@resend.dev` 返回 204 且指标 `shuttermap_mail_sent_total{type="verify",result="sent"} 1`，验证码记录正确写入（10 分钟过期），冒烟后已清理该记录。
- **注意**：旧邮件里的 `/verify-email?token=` 链接已失效（该深链页与 `verify-email/resend` 已移除），历史未验证账号改为登录后在页面直接「获取验证码 → 填写 → 验证」。
- **回滚要点**：旧镜像 `shuttermap-shuttermap:pre-v043` + `pre-v043-data-*.tgz`；schema 回退到 v4 需同时恢复旧数据快照（旧程序无法启动 v5 库）。