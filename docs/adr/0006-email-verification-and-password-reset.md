# ADR 0006：SMTP 邮箱验证、自助找回密码与修改邮箱（Phase 3B）

- 状态：已实施并上线（Phase 3B，`v0.4.0`，2026-12-27；追加本地免验证开关；**2026-12-28 邮箱验证改为 6 位验证码（`v0.4.3`），测试 249/249**）
- 关联：ADR 0001（账号/认证/隔离）、ADR 0002（本地备份/回收站/图片）、ADR 0004（Phase 1 契约）

## 1. 背景与拍板

Phase 1 明确把邮箱验证、SMTP 发信、自助找回密码留给后续阶段（`users.email_verified_at` 预留恒 NULL、提供管理员 CLI `user:reset-password` 兜底）。Phase 3B 决策（2026-12-27 用户拍板）：

- **发信通道**：通用 SMTP（`nodemailer`），连接参数全部走环境变量，兼容任意 SMTP 服务商；未配置时生产环境安全降级（依赖邮件的接口 503），开发/走查可用 `SHUTTERMAP_MAIL_TRANSPORT=console`。
- **邮箱验证强制（生产默认开启）+ 本地免验证开关（2026-12-27 追加）**：未验证账号不能登录；注册不再直接建立会话。存量未验证账号需重新验证，管理员 CLI `pnpm user:verify-email <email>` 作为兜底。**追加开关 `SHUTTERMAP_EMAIL_VERIFICATION_REQUIRED`**：未设置时默认 = `NODE_ENV === 'production'`（本地 `pnpm dev/start` 非生产默认关闭：注册即标记已验证并直接登录、不发验证邮件、无需 SMTP；生产默认开启）；显式 `true/false` 可覆盖。`AppConfigDTO.emailVerificationRequired` 经 `/api/config` 下发供前端适配（关闭时 AuthGate 不再拦截未验证账号、AuthScreen 注册成功直接进入应用、AccountModal 隐藏邮箱验证徽标与相关文案切换）。本地 `docker-compose.yml` 默认 `false`、`docker-compose.prod.yml` 默认 `true`。
- **修改邮箱**：登录后输入新邮箱 + 当前密码 → 向新邮箱发送确认链接 → 确认后生效并标记已验证；不发送旧邮箱通知。
- **工作区**：`docs/ShutterMap-作品展示.docx` 取消暂存、本地保留，不进入版本库。

## 2. 数据库（迁移 version 4 `email_tokens`）

```sql
email_tokens (
  token_hash TEXT PRIMARY KEY,               -- SHA-256(token)，不存原文
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL,                  -- 'verify_email' | 'reset_password' | 'change_email'
  payload    TEXT,                           -- 仅 change_email 使用：规范化后的新邮箱
  expires_at TEXT NOT NULL,
  used_at    TEXT,                           -- 一次性使用
  created_at TEXT NOT NULL
);
CREATE INDEX idx_email_tokens_user_purpose ON email_tokens(user_id, purpose);
CREATE INDEX idx_email_tokens_expires ON email_tokens(expires_at);
```

- 令牌原文：32 字节随机数 base64url（与 session 同约定），只出现在邮件链接；数据库只存 SHA-256。
- 有效期：邮箱验证 24h、重置密码 30min、修改邮箱确认 24h。
- 一次性：消费时事务内标记 `used_at`；同一用户同一用途签发新令牌时作废旧令牌；过期/已用令牌在签发与启动时清理（`deleteExpiredEmailTokens`），无需定时任务。
- 删除用户时级联清掉令牌；重置密码/改邮箱确认成功后清空该用户全部邮件令牌并吊销全部会话。

## 3. 接口契约

`UserDTO` 新增 `emailVerified: boolean`（由 `email_verified_at !== null` 派生）。未验证场景的错误响应带可选 `code: 'EMAIL_NOT_VERIFIED'`。

| 端点 | 鉴权 | 行为 |
| --- | --- | --- |
| `POST /api/auth/register` | 公开 | 201 `UserDTO`（`emailVerified:false`）；**不建会话/不下 cookie**；签发 24h 验证令牌并同步发信；发信失败则回滚刚创建的用户并返回 503（未配置 SMTP 明确提示） |
| `POST /api/auth/login` | 公开 | 密码正确但未验证 → 403 `{error, code:'EMAIL_NOT_VERIFIED'}`；错误凭据仍统一 401「邮箱或密码错误」 |
| `POST /api/auth/verify-email` | 公开 | `EmailTokenInput {token}` → 204；无效/过期/已用 400「验证链接无效或已过期」 |
| `POST /api/auth/verify-email/resend` | 公开 | `EmailOnlyInput {email}` → 始终 204（防枚举）；仅存在且未验证时作废旧令牌并发新邮件 |
| `POST /api/auth/forgot-password` | 公开 | `EmailOnlyInput {email}` → 始终 204（防枚举）；账号存在则作废旧令牌并发重置邮件 |
| `POST /api/auth/reset-password` | 公开 | `{token,newPassword}` → 204；有效则更新密码、若未验证同时标记已验证（邮件链接证明邮箱归属）、清空该用户全部邮件令牌、吊销全部会话；无效 400 统一文案 |
| `POST /api/auth/email-change` | 需登录 | `{newEmail,currentPassword}` → 204；密码错 401「当前密码错误」；同邮箱 400；已被占用 409；向新邮箱发 24h 确认链接；发信失败删令牌并 503 |
| `POST /api/auth/email-change/confirm` | 公开（凭令牌） | 无效/过期/已用 400；确认时新邮箱被占用 409；成功更新 `users.email` + `email_verified_at`、清令牌、吊销全部会话（需用新邮箱重新登录） |
| `POST /api/auth/logout` | 公开 | 幂等删会话/清 cookie（未验证存量会话也可退出） |

公开路由白名单：`GET /api/config`、`GET /api/health`、上述 auth 公开端点。未验证邮箱的存量会话在认证中间件只放行 `GET /api/auth/me` 与 `POST /api/auth/logout`，其余 `/api/*` 返回 403 `EMAIL_NOT_VERIFIED`。

邮件链接走 SPA 深链：`${SHUTTERMAP_PUBLIC_URL}/verify-email?token=…`、`/reset-password?token=…`、`/confirm-email?token=…`。服务端 `GET` 不消费令牌，避免邮件扫描器/预取提前消耗；前端页面加载后 `POST` 令牌确认，成功后 `history.replaceState` 清理 URL 中的令牌。

## 4. 安全与限流

- **防枚举**：登录失败统一 401；未验证仅在密码正确后返回 403；忘记密码/重发验证无论邮箱是否存在均返回 204。
- **限流**（复用内存固定窗口 `services/rateLimit.ts`）：注册 5/h/IP；登录 10/15min/IP+邮箱；忘记密码 5/15min/IP + 3/15min/邮箱；重发验证 5/15min/IP + 3/15min/邮箱 + 60s 冷却；验证 20/15min/IP；重置密码 10/15min/IP；修改邮箱 5/h/用户（含当前密码校验）；改邮箱确认 20/15min/IP。
- **失败处理**：注册发信失败回滚用户并 503（不留下无法激活的死号）；改邮箱发信失败撤销令牌并 503；防枚举接口的发信失败只记录日志与指标（响应保持 204）。
- **日志/指标**：日志不打印密码/token；`console` 邮件通道仅在非生产或显式 `SHUTTERMAP_MAIL_TRANSPORT=console` 使用，并打印完整邮件正文（含链接）。新增指标 `shuttermap_mail_sent_total{type,result}`（type=verify/reset/change_email；result=sent/failed/not_configured）。
- **密码/令牌比较**：令牌查询按 SHA-256 哈希主键匹配；密码仍用 `scrypt` + `timingSafeEqual`。

## 5. 配置（环境变量）

| 变量 | 说明 |
| --- | --- |
| `SHUTTERMAP_PUBLIC_URL` | 邮件链接站点根地址（如 `https://shuttermap.yourdomain.com`，去尾斜杠）；生产 SMTP 生效的前置条件 |
| `SHUTTERMAP_SMTP_HOST` / `SHUTTERMAP_SMTP_PORT`（默认 587） / `SHUTTERMAP_SMTP_SECURE`（默认端口 465 时 true，其余 false） | SMTP 连接参数 |
| `SHUTTERMAP_SMTP_USER` / `SHUTTERMAP_SMTP_PASS` | SMTP 认证（必须成对；无认证中继可都留空） |
| `SHUTTERMAP_MAIL_FROM` | 发件人（如 `ShutterMap <no-reply@yourdomain.com>`） |
| `SHUTTERMAP_MAIL_TRANSPORT` | 仅开发/走查可设 `console`（邮件正文打印到服务端日志，生产禁用） |

选择顺序：`SHUTTERMAP_MAIL_TRANSPORT=console` → console 通道；`SMTP_HOST + MAIL_FROM + PUBLIC_URL` 完整 → SMTP 通道；非生产 → console 通道；生产未配置完整 → disabled（依赖邮件的接口 503，启动日志打印缺失项，不含凭据）。

## 6. 前端

- 新增无路由深链页面（`components/EmailActionScreens.tsx`，按 `location.pathname + ?token=` 分发）：
  - `/verify-email`：加载即 `POST verify-email`；成功提示去登录；失败展示原因 + 重新发送验证邮件表单（StrictMode 用 ref 防重复消费一次性 token）；
  - `/reset-password`：新密码 + 确认表单 → 成功回登录页并提示；
  - `/confirm-email`：加载即确认 → 成功提示用新邮箱重新登录。
- `AuthGate`：优先识别深链；`user.emailVerified === false`（存量未验证会话）渲染待验证界面（重发验证 + 退出登录），不进入 `App`。
- `AuthScreen`：注册成功展示「验证邮件已发送至 xxx」+ 重发/去登录；登录 403 `EMAIL_NOT_VERIFIED` 展示专属提示 + 重发入口；新增「忘记密码？」模式（通用成功提示）；更新底部说明。
- `AccountModal`：用户卡片显示「邮箱已验证」徽标；新增可折叠「修改邮箱」区（新邮箱 + 当前密码）。
- `lib/api.ts`：`ApiRequestError` 解析可选 `code`；新增 6 个认证/邮箱方法；`AUTH_EXEMPT_PATHS` 纳入新公开端点与 `email-change`（其密码错误 401 不触发全局登出）。

## 7. CLI 与部署

- 新增 `pnpm user:verify-email <email>`（`scripts/verify-email.ts`，服务函数 `verifyUserEmailByAdmin`）：标记已验证并清理待用验证令牌；保留 `pnpm user:reset-password <email>` 作兜底。
- `.env.example`、`docker-compose.yml`、`docker-compose.prod.yml` 透传新变量；生产部署必须配置 SMTP 与 `SHUTTERMAP_PUBLIC_URL`，并建议在域名 DNS 配置 SPF/DKIM 降低进入垃圾箱概率。
- 存量未验证用户：上线后需重新验证（登录提示 + 重发验证邮件），管理员可用 CLI 标记。
- 真实 SMTP 发信验收需实际凭据（host/port/secure/账号/密码/from + `SHUTTERMAP_PUBLIC_URL`）；测试阶段以注入 fake mailer + console 通道覆盖全部流程，配置就绪后做真实收信验证。

## 8. 验收

- 本地闸门：`pnpm typecheck`、`pnpm test` **242/242**（新增 `emailAuth.test.ts` 15 条、`services/mailer.test.ts` 6 条）、`pnpm build` 全绿；现有 221 条测试全部保持通过（`registerUser` 辅助改为直接创建已验证用户 + API 登录）。
- 隔离走查（临时数据目录 + PORT 3125 + `SHUTTERMAP_MAIL_TRANSPORT=console`）：
  - 注册 → 待验证提示；未验证登录 403 提示 + 重发验证入口（UI 显示通用成功文案）；旧验证链接失效 400 页面；最新链接验证成功 → 前往登录 → 登录进入主界面；
  - 账号面板显示「邮箱已验证」；修改邮箱提交成功提示 → 新邮箱确认链接 → 成功页 → 新邮箱登录成功；
  - 退出后忘记密码 → 通用提示 → 重置密码页面设置新密码 → 旧密码登录被拒 401、新密码登录成功；
  - 服务端指标 `shuttermap_mail_sent_total` 分别记录 verify=2 / change_email=1 / reset=1；DB `schema_migrations` 为 `[1,2,3,4]`；`pnpm user:verify-email` CLI 实测可用并清掉待用令牌。
- 未部署线上、未升版本号（发布节点再确认，建议 `0.4.0`）。

## 9. 修订：邮箱验证改为 6 位数字验证码（2026-12-28，`v0.4.3`）

> 用户拍板：保留「密码登录 + 注册时一次性邮箱验证」的主流模型不动，仅把验证方式由邮件链接改为 6 位验证码，邮箱输入框旁加「获取验证码」，下方填验证码（更符合国内用户习惯）。忘记密码、修改邮箱**仍保留链接**。

- **流程**：注册页填邮箱 → 点「获取验证码」（60s 冷却）→ 邮件收到 6 位码 → 填码 + 用户名 + 密码提交注册 → **校验通过即创建已验证账号并直接登录**（不再需要「注册后去邮箱点链接再回来登录」）。
- **历史未验证账号**：用邮箱密码登录仍返回 403 `EMAIL_NOT_VERIFIED`，页面直接展示「获取验证码 + 填码 + 验证邮箱」，验证成功后回登录表单。
- **DB 迁移 version 5 `email_codes`**：`email TEXT PRIMARY KEY, code_hash, salt, attempts, expires_at, created_at`；按邮箱存储（注册前无 user_id），只存**加盐 SHA-256**，不存明文。
- **有效期与防刷**：10 分钟有效、一次性；**最多尝试 5 次**（第 5 次错误即作废）；重发 60s 冷却；发送限流 IP 10/15min + 邮箱 3/15min；校验接口 IP 20/15min；发送接口对未知邮箱也发（注册用）且始终 204 防枚举；已验证账号不再发码。
- **接口调整**：新增 `POST /api/auth/verify-email/code`（获取验证码，`EmailOnlyInput`，始终 204）；`POST /api/auth/verify-email` 改为 `EmailVerifyCodeInput {email, code}`（验证已有未验证账号）；移除 `POST /api/auth/verify-email/resend` 与前端 `/verify-email?token=` 深链页；`RegisterInput` 新增可选 `code`（强制验证模式下必填）。
- **邮件**：`buildVerificationCodeMessage`（纯文本 + 大号等宽验证码 HTML），不再含链接。
- **前端**：新增 `EmailCodeForm` 组件（邮箱输入 + 内联「获取验证码」按钮 + 冷却倒计时 + 6 位数字输入，自动过滤非数字）；注册页与未验证拦截页复用。
- **兼容**：`email_tokens` 表的 `verify_email` 用途保留但不再签发（旧链接自然过期）；本地免验证开关逻辑不变（关闭时不发码、注册直接登录）。
- **验证**：`pnpm typecheck && pnpm test && pnpm build` 全绿（249/249）；隔离生产实例走查：发码邮件含 6 位码、注册带码直接进主界面、账号面板「邮箱已验证」、历史未验证账号登录 403 → 发码 → 验证成功 → 重新登录进入。
