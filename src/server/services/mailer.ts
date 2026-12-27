/**
 * 邮件发送通道（Phase 3B）：通用 SMTP（nodemailer），连接参数全部来自环境变量。
 *
 * 选择顺序：
 * 1. SHUTTERMAP_MAIL_TRANSPORT=console → 控制台通道（仅本地开发/走查用，不连外网）；
 * 2. 配置了 SHUTTERMAP_SMTP_HOST + SHUTTERMAP_MAIL_FROM → SMTP 通道；
 * 3. 非生产环境 → 控制台通道（方便本地开发直接拿链接）；
 * 4. 生产环境未配置完整 → disabled 通道：发送时抛 MailNotConfiguredError（接口转 503）。
 *
 * 日志与错误信息绝不输出密码、令牌；控制台通道只在非生产/显式开启时打印令牌链接。
 */
import nodemailer from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type MailerKind = 'smtp' | 'console' | 'disabled';

export interface Mailer {
  kind: MailerKind;
  send(message: MailMessage): Promise<void>;
}

export class MailNotConfiguredError extends Error {
  constructor() {
    super('邮件服务未配置');
    this.name = 'MailNotConfiguredError';
  }
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  pass: string | null;
  from: string;
}

const parseBool = (raw: string | undefined, fallback: boolean): boolean => {
  const v = raw?.trim().toLowerCase();
  if (!v) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
};

const str = (raw: string | undefined): string | null => {
  const v = raw?.trim();
  return v ? v : null;
};

/** 从环境变量解析 SMTP 配置；缺少 host/from 或端口非法或账号密码不成对时返回 null */
export function resolveSmtpConfig(env: Record<string, string | undefined>): SmtpConfig | null {
  const host = str(env.SHUTTERMAP_SMTP_HOST);
  const from = str(env.SHUTTERMAP_MAIL_FROM);
  if (!host || !from) return null;

  const portRaw = str(env.SHUTTERMAP_SMTP_PORT);
  const port = portRaw ? Number(portRaw) : 587;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;

  const user = str(env.SHUTTERMAP_SMTP_USER);
  const pass = str(env.SHUTTERMAP_SMTP_PASS);
  if ((user && !pass) || (!user && pass)) return null;

  const secure = parseBool(env.SHUTTERMAP_SMTP_SECURE, port === 465);
  return { host, port, secure, user, pass, from };
}

function createSmtpMailer(config: SmtpConfig): Mailer {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.user && config.pass ? { auth: { user: config.user, pass: config.pass } } : {}),
    // 同步发信带超时：避免 SMTP 不可达时把注册/重置请求挂住
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return {
    kind: 'smtp',
    async send(message) {
      await transport.sendMail({
        from: config.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    },
  };
}

function createConsoleMailer(): Mailer {
  return {
    kind: 'console',
    async send(message) {
      // 仅开发/走查：把邮件正文（含验证/重置链接）打印到服务端控制台
      console.log(
        `\n[mail:console] To: ${message.to}\n[mail:console] Subject: ${message.subject}\n${message.text}\n[/mail:console]\n`,
      );
    },
  };
}

function createDisabledMailer(): Mailer {
  return {
    kind: 'disabled',
    async send() {
      throw new MailNotConfiguredError();
    },
  };
}

export function createMailerFromEnv(env: Record<string, string | undefined> = process.env): Mailer {
  const transport = str(env.SHUTTERMAP_MAIL_TRANSPORT)?.toLowerCase();
  if (transport === 'console') return createConsoleMailer();

  const smtp = resolveSmtpConfig(env);
  // SMTP 通道必须同时有公开访问地址（邮件里的验证/重置链接需要正确的站点根 URL）
  if (smtp && str(env.SHUTTERMAP_PUBLIC_URL)) return createSmtpMailer(smtp);

  if (env.NODE_ENV !== 'production') return createConsoleMailer();
  return createDisabledMailer();
}

/** 启动日志：只说明通道类型与缺失项，不输出任何凭据 */
export function describeMailerSetup(
  env: Record<string, string | undefined>,
  kind: MailerKind,
): string {
  if (kind === 'smtp') {
    return `邮件通道：SMTP（${str(env.SHUTTERMAP_SMTP_HOST) ?? '?'}:${str(env.SHUTTERMAP_SMTP_PORT) ?? '587'}）`;
  }
  if (kind === 'console') {
    return '邮件通道：console（仅开发/走查：邮件正文含链接会打印到本日志，禁止生产使用）';
  }
  const missing: string[] = [];
  if (!str(env.SHUTTERMAP_SMTP_HOST)) missing.push('SHUTTERMAP_SMTP_HOST');
  if (!str(env.SHUTTERMAP_MAIL_FROM)) missing.push('SHUTTERMAP_MAIL_FROM');
  if (!str(env.SHUTTERMAP_PUBLIC_URL)) missing.push('SHUTTERMAP_PUBLIC_URL');
  return `邮件通道：disabled（${missing.length ? `缺少 ${missing.join(' / ')}` : 'SMTP 配置不完整'}；注册、找回密码、修改邮箱将返回 503）`;
}

/** 未注入 mailer 时的默认通道（测试/独立脚本不会误发真实邮件，依赖邮件的接口返回 503） */
export const disabledMailer: Mailer = createDisabledMailer();
