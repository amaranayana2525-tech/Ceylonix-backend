import { EmailStatus, Prisma } from '@prisma/client';
import nodemailer, { type Transporter } from 'nodemailer';
import { prisma } from '@/config/database';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { renderEmailTemplate, type EmailTemplateKey } from './notification.templates';

let smtpTransporter: Transporter | null = null;

function normalizedProvider(): string {
  return env.EMAIL_PROVIDER.trim().toLowerCase();
}

export function isEmailProviderConfigured(): boolean {
  const provider = normalizedProvider();
  if (provider === 'webhook' || provider === 'apps_script' || provider === 'gas') {
    return Boolean(env.EMAIL_WEBHOOK_URL);
  }
  if (provider === 'smtp' || provider === 'gmail') {
    return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
  }
  if (provider === 'resend') {
    return Boolean(env.EMAIL_API_KEY);
  }
  return false;
}

function getSmtpTransporter(): Transporter {
  if (!smtpTransporter) {
    smtpTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE || env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return smtpTransporter;
}

function formatFromAddress(): string {
  const raw = (env.EMAIL_FROM || env.SMTP_USER || '').trim();
  if (!raw) return 'Ceylonix Drive <noreply@ceylonixdrive.com>';
  return raw.includes('<') ? raw : `Ceylonix Drive <${raw}>`;
}

async function sendViaWebhook(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}) {
  const res = await fetch(env.EMAIL_WEBHOOK_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      secret: env.EMAIL_WEBHOOK_SECRET,
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
      senderName: 'Ceylonix Drive',
    }),
  });

  const bodyText = await res.text().catch(() => '');
  let parsed: { ok?: boolean; error?: string } | null = null;
  try {
    parsed = JSON.parse(bodyText) as { ok?: boolean; error?: string };
  } catch {
    parsed = null;
  }

  if (!res.ok || parsed?.ok === false) {
    throw new Error(
      `Webhook email error (${res.status}): ${parsed?.error || bodyText || res.statusText}`
    );
  }
}

async function sendViaResend(params: {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.EMAIL_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`Resend API error ${res.status}: ${bodyText || res.statusText}`);
  }
}

/**
 * Provider-independent notification dispatcher.
 * Never throws inside critical business workflows and never claims an email
 * was sent when no email provider is configured.
 */
export async function queueEmailNotification(params: {
  template: EmailTemplateKey;
  recipient: string;
  variables: Record<string, string | number | undefined>;
}): Promise<void> {
  const recipient = params.recipient.trim();
  if (!recipient) {
    logger.warn({ template: params.template }, 'Skipped email notification with empty recipient');
    return;
  }

  try {
    const rendered = renderEmailTemplate(params.template, params.variables);
    const providerConfigured = isEmailProviderConfigured();
    const provider = normalizedProvider() || null;

    if (!providerConfigured || env.NODE_ENV === 'test') {
      const status: EmailStatus = providerConfigured ? 'QUEUED' : 'PENDING_PROVIDER_CONFIG';
      await prisma.emailLog.create({
        data: {
          templateName: params.template,
          recipient,
          subject: rendered.subject,
          payload: {
            text: rendered.text,
            variables: params.variables,
          } as Prisma.InputJsonValue,
          status,
          provider,
          errorMessage: providerConfigured
            ? null
            : 'Email provider credentials not configured; logged as pending.',
        },
      });
      return;
    }

    const from = formatFromAddress();

    try {
      if (provider === 'webhook' || provider === 'apps_script' || provider === 'gas') {
        await sendViaWebhook({
          to: recipient,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      } else if (provider === 'smtp' || provider === 'gmail') {
        const transporter = getSmtpTransporter();
        await transporter.sendMail({
          from,
          to: recipient,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        });
      } else if (provider === 'resend') {
        await sendViaResend({
          from,
          to: recipient,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      }

      await prisma.emailLog.create({
        data: {
          templateName: params.template,
          recipient,
          subject: rendered.subject,
          payload: {
            text: rendered.text,
            variables: params.variables,
          } as Prisma.InputJsonValue,
          status: 'SENT',
          provider,
          errorMessage: null,
          sentAt: new Date(),
        },
      });

      logger.info({ template: params.template, recipient, provider }, 'Email sent successfully');
    } catch (sendErr) {
      const errorMessage = sendErr instanceof Error ? sendErr.message : String(sendErr);
      logger.warn({ err: sendErr, template: params.template, recipient }, 'Email delivery failed');

      await prisma.emailLog.create({
        data: {
          templateName: params.template,
          recipient,
          subject: rendered.subject,
          payload: {
            text: rendered.text,
            variables: params.variables,
          } as Prisma.InputJsonValue,
          status: 'FAILED',
          provider,
          errorMessage: errorMessage.slice(0, 1000),
        },
      });
    }
  } catch (err) {
    logger.warn({ err, template: params.template }, 'Failed to record notification email log');
  }
}

export async function createAdminNotification(params: {
  type: string;
  title: string;
  message: string;
  entityRef?: string;
}): Promise<void> {
  try {
    await prisma.notification.create({
      data: {
        type: params.type,
        title: params.title,
        message: params.message,
        entityRef: params.entityRef,
      },
    });
  } catch (err) {
    logger.warn({ err }, 'Failed to create in-app notification');
  }
}
