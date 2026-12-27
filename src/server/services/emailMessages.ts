/**
 * 事务性邮件模板（Phase 3B）：纯函数、无副作用，HTML 中的用户名/邮箱做转义。
 * 链接使用 SHUTTERMAP_PUBLIC_URL 拼 SPA 深链（服务端 GET 不消费 token，由前端页面 POST 确认）。
 */
import type { MailMessage } from './mailer';

export const EMAIL_BRAND = 'ShutterMap';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function normalizePublicUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function buildActionUrl(
  publicUrl: string,
  pathname: '/reset-password' | '/confirm-email',
  token: string,
): string {
  return `${normalizePublicUrl(publicUrl)}${pathname}?token=${encodeURIComponent(token)}`;
}

function paragraph(text: string): string {
  return `<p style="margin:0 0 12px;line-height:1.7;color:#1f2937;font-size:14px;">${text}</p>`;
}

function linkBlock(url: string, label: string): string {
  const safeUrl = escapeHtml(url);
  return (
    `<p style="margin:16px 0;"><a href="${safeUrl}" style="display:inline-block;padding:10px 18px;` +
    `border-radius:8px;background:#b8841a;color:#ffffff;text-decoration:none;font-size:14px;">${escapeHtml(label)}</a></p>` +
    `<p style="margin:0 0 12px;word-break:break-all;color:#6b7280;font-size:12px;line-height:1.6;">` +
    `如果按钮无法点击，请复制以下链接到浏览器打开：<br>${safeUrl}</p>`
  );
}

function wrapHtml(title: string, body: string): string {
  return (
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>` +
    `<body style="margin:0;padding:24px;background:#f5f3ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">` +
    `<div style="max-width:520px;margin:0 auto;padding:24px;background:#ffffff;border-radius:12px;">` +
    `<p style="margin:0 0 16px;font-family:monospace;font-size:11px;letter-spacing:0.2em;color:#b8841a;">${EMAIL_BRAND.toUpperCase()}</p>` +
    `${body}<p style="margin:20px 0 0;color:#9ca3af;font-size:12px;line-height:1.6;">— ${EMAIL_BRAND}</p>` +
    `</div></body></html>`
  );
}

export function buildVerificationCodeMessage(input: {
  to: string;
  username?: string;
  code: string;
  ttlMinutes: number;
}): MailMessage {
  const subject = `你的 ${EMAIL_BRAND} 邮箱验证码`;
  const greeting = input.username ? `${input.username}，你好：` : '你好：';
  const text =
    `${greeting}\n\n` +
    `你正在注册或验证 ${EMAIL_BRAND} 账号邮箱，验证码为：\n\n` +
    `${input.code}\n\n` +
    `验证码 ${input.ttlMinutes} 分钟内有效，请勿泄露给他人。\n` +
    `如果这不是你本人的操作，请忽略这封邮件。\n\n— ${EMAIL_BRAND}`;
  const html = wrapHtml(
    subject,
    paragraph(escapeHtml(greeting)) +
      paragraph(`你正在注册或验证 ${EMAIL_BRAND} 账号邮箱，验证码为：`) +
      `<p style="margin:16px 0;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#b8841a;">${escapeHtml(input.code)}</p>` +
      paragraph(
        `验证码 ${input.ttlMinutes} 分钟内有效，请勿泄露给他人。如果这不是你本人的操作，请忽略这封邮件。`,
      ),
  );
  return { to: input.to, subject, text, html };
}

export function buildResetPasswordMessage(input: {
  to: string;
  username: string;
  url: string;
  ttlMinutes: number;
}): MailMessage {
  const subject = `重置你的 ${EMAIL_BRAND} 密码`;
  const name = input.username || '你好';
  const text =
    `${name}，你好：\n\n` +
    `我们收到了重置你的 ${EMAIL_BRAND} 账号密码的请求。请点击下面的链接设置新密码（${input.ttlMinutes} 分钟内有效，仅可使用一次）：\n\n` +
    `${input.url}\n\n` +
    `如果这不是你本人的操作，请忽略这封邮件，你的密码不会改变。\n\n— ${EMAIL_BRAND}`;
  const html = wrapHtml(
    subject,
    paragraph(`${escapeHtml(name)}，你好：`) +
      paragraph(
        `我们收到了重置你的 ${EMAIL_BRAND} 账号密码的请求。请点击下面的按钮设置新密码（${input.ttlMinutes} 分钟内有效，仅可使用一次）：`,
      ) +
      linkBlock(input.url, '重置密码') +
      paragraph('如果这不是你本人的操作，请忽略这封邮件，你的密码不会改变。'),
  );
  return { to: input.to, subject, text, html };
}

export function buildChangeEmailMessage(input: {
  to: string;
  username: string;
  newEmail: string;
  url: string;
  ttlHours: number;
}): MailMessage {
  const subject = `确认修改 ${EMAIL_BRAND} 邮箱`;
  const name = input.username || '你好';
  const text =
    `${name}，你好：\n\n` +
    `你正在将 ${EMAIL_BRAND} 账号的登录邮箱修改为 ${input.newEmail}。请点击下面的链接确认（${input.ttlHours} 小时内有效）：\n\n` +
    `${input.url}\n\n` +
    `确认后需要使用新邮箱重新登录。如果这不是你本人的操作，请忽略这封邮件，你的邮箱不会改变。\n\n— ${EMAIL_BRAND}`;
  const html = wrapHtml(
    subject,
    paragraph(`${escapeHtml(name)}，你好：`) +
      paragraph(
        `你正在将 ${EMAIL_BRAND} 账号的登录邮箱修改为 <strong>${escapeHtml(input.newEmail)}</strong>。请点击下面的按钮确认（${input.ttlHours} 小时内有效）：`,
      ) +
      linkBlock(input.url, '确认修改邮箱') +
      paragraph('确认后需要使用新邮箱重新登录。如果这不是你本人的操作，请忽略这封邮件，你的邮箱不会改变。'),
  );
  return { to: input.to, subject, text, html };
}
