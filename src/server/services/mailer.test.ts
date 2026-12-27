import { describe, expect, it } from 'vitest';
import {
  MailNotConfiguredError,
  createMailerFromEnv,
  describeMailerSetup,
  resolveSmtpConfig,
} from './mailer';
import {
  buildActionUrl,
  buildChangeEmailMessage,
  buildResetPasswordMessage,
  buildVerificationCodeMessage,
  escapeHtml,
  normalizePublicUrl,
} from './emailMessages';

const smtpEnv = {
  NODE_ENV: 'production',
  SHUTTERMAP_SMTP_HOST: 'smtp.example.com',
  SHUTTERMAP_SMTP_PORT: '587',
  SHUTTERMAP_SMTP_USER: 'mailer@example.com',
  SHUTTERMAP_SMTP_PASS: 'secret',
  SHUTTERMAP_MAIL_FROM: 'ShutterMap <no-reply@example.com>',
  SHUTTERMAP_PUBLIC_URL: 'https://shuttermap.example.com',
};

describe('mailer 配置选择（Phase 3B）', () => {
  it('resolveSmtpConfig：默认端口 587；465 默认 secure；账号密码必须成对；缺 host/from 返回 null', () => {
    expect(resolveSmtpConfig({ SHUTTERMAP_SMTP_HOST: 'h', SHUTTERMAP_MAIL_FROM: 'a@b.c' })).toEqual({
      host: 'h',
      port: 587,
      secure: false,
      user: null,
      pass: null,
      from: 'a@b.c',
    });
    expect(
      resolveSmtpConfig({
        SHUTTERMAP_SMTP_HOST: 'h',
        SHUTTERMAP_SMTP_PORT: '465',
        SHUTTERMAP_MAIL_FROM: 'a@b.c',
      })?.secure,
    ).toBe(true);
    expect(
      resolveSmtpConfig({
        SHUTTERMAP_SMTP_HOST: 'h',
        SHUTTERMAP_MAIL_FROM: 'a@b.c',
        SHUTTERMAP_SMTP_USER: 'u',
      }),
    ).toBeNull();
    expect(
      resolveSmtpConfig({
        SHUTTERMAP_SMTP_HOST: 'h',
        SHUTTERMAP_SMTP_PORT: '99999',
        SHUTTERMAP_MAIL_FROM: 'a@b.c',
      }),
    ).toBeNull();
    expect(resolveSmtpConfig({ SHUTTERMAP_SMTP_HOST: 'h' })).toBeNull();
  });

  it('createMailerFromEnv：完整 SMTP → smtp；缺 PUBLIC_URL 生产 → disabled；非生产 → console', () => {
    expect(createMailerFromEnv(smtpEnv).kind).toBe('smtp');
    expect(createMailerFromEnv({ ...smtpEnv, SHUTTERMAP_PUBLIC_URL: '' }).kind).toBe('disabled');
    expect(createMailerFromEnv({ NODE_ENV: 'development' }).kind).toBe('console');
    expect(createMailerFromEnv({ ...smtpEnv, SHUTTERMAP_MAIL_TRANSPORT: 'console' }).kind).toBe(
      'console',
    );
    expect(createMailerFromEnv({ NODE_ENV: 'production' }).kind).toBe('disabled');
  });

  it('disabled 通道发送抛 MailNotConfiguredError；describeMailerSetup 列出缺失项（不含凭据）', async () => {
    const mailer = createMailerFromEnv({ NODE_ENV: 'production' });
    expect(mailer.kind).toBe('disabled');
    await expect(
      mailer.send({ to: 'a@b.c', subject: 's', text: 't', html: '<p>h</p>' }),
    ).rejects.toBeInstanceOf(MailNotConfiguredError);

    const desc = describeMailerSetup({ NODE_ENV: 'production' }, 'disabled');
    expect(desc).toContain('SHUTTERMAP_SMTP_HOST');
    expect(desc).toContain('SHUTTERMAP_MAIL_FROM');
    expect(desc).toContain('SHUTTERMAP_PUBLIC_URL');
    const smtpDesc = describeMailerSetup(smtpEnv, 'smtp');
    expect(smtpDesc).toContain('smtp.example.com:587');
    expect(smtpDesc).not.toContain('secret');
  });
});

describe('邮件模板与链接（Phase 3B）', () => {
  it('buildActionUrl：去尾斜杠 + 正确路径 + token 编码；normalizePublicUrl', () => {
    expect(normalizePublicUrl('https://a.example///')).toBe('https://a.example');
    expect(buildActionUrl('https://a.example/', '/confirm-email', 'tok_123-ABC')).toBe(
      'https://a.example/confirm-email?token=tok_123-ABC',
    );
    expect(buildActionUrl('https://a.example', '/reset-password', 'a b')).toBe(
      'https://a.example/reset-password?token=a%20b',
    );
  });

  it('escapeHtml 转义五类字符', () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe(
      '&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;',
    );
  });

  it('三类邮件：收件人/主题/文本与 HTML 链接正确，HTML 中用户名与邮箱转义', () => {
    const verifyCode = buildVerificationCodeMessage({
      to: 'to@example.com',
      username: '<b>user</b>',
      code: '123456',
      ttlMinutes: 10,
    });
    expect(verifyCode.to).toBe('to@example.com');
    expect(verifyCode.subject).toContain('验证码');
    expect(verifyCode.text).toContain('10 分钟');
    expect(verifyCode.text).toContain('123456');
    expect(verifyCode.text).not.toContain('verify-email?token=');
    expect(verifyCode.html).toContain('&lt;b&gt;user&lt;/b&gt;');
    expect(verifyCode.html).not.toContain('<b>user</b>');
    expect(verifyCode.html).toContain('123456');

    const anonCode = buildVerificationCodeMessage({
      to: 'new@example.com',
      code: '000123',
      ttlMinutes: 10,
    });
    expect(anonCode.text).toContain('你好：');
    expect(anonCode.text).toContain('000123');

    const reset = buildResetPasswordMessage({
      to: 'to@example.com',
      username: 'user',
      url: 'https://a.example/reset-password?token=t2',
      ttlMinutes: 30,
    });
    expect(reset.subject).toContain('重置');
    expect(reset.text).toContain('30 分钟');
    expect(reset.html).toContain('https://a.example/reset-password?token=t2');

    const change = buildChangeEmailMessage({
      to: 'new@example.com',
      username: 'user',
      newEmail: 'new<@>example.com',
      url: 'https://a.example/confirm-email?token=t3',
      ttlHours: 24,
    });
    expect(change.to).toBe('new@example.com');
    expect(change.subject).toContain('确认');
    expect(change.text).toContain('new<@>example.com');
    expect(change.html).toContain('new&lt;@&gt;example.com');
    expect(change.html).toContain('https://a.example/confirm-email?token=t3');
  });
});
