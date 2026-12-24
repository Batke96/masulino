import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer/index.js";

export type SmtpInline = {
  cid: string;
  filename: string;
  contentType: string;
  content: Buffer;
};

export type SmtpMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: SmtpInline[];
  inReplyTo?: string;
  references?: string[];
};

export type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  fromName: string;
  secure: boolean;
};

export function readSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig {
  const host = env.SMTP_HOST?.trim();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS?.trim();
  const from = env.SMTP_FROM?.trim() || user;
  if (!host || !user || !pass || !from) {
    throw new Error("SMTP is not configured (SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM).");
  }
  const port = Number(env.SMTP_PORT ?? "587");
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error("SMTP_PORT must be a positive integer.");
  }
  return {
    host,
    port,
    user,
    pass,
    from,
    fromName: env.SMTP_FROM_NAME?.trim() || "Masulino",
    secure: env.SMTP_SECURE === "1" || port === 465,
  };
}

export async function compileSmtpMail(
  message: SmtpMessage,
  config: SmtpConfig = readSmtpConfig(),
): Promise<Buffer> {
  const composer = new MailComposer({
    from: { name: config.fromName, address: config.from },
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    attachments: message.attachments?.map((item) => ({
      filename: item.filename,
      content: item.content,
      cid: item.cid,
      contentType: item.contentType,
      contentDisposition: "inline" as const,
    })),
    inReplyTo: message.inReplyTo,
    references: message.references,
  });
  return composer.compile().build();
}

export async function sendSmtpMail(
  message: SmtpMessage,
  config: SmtpConfig = readSmtpConfig(),
): Promise<Buffer> {
  const raw = await compileSmtpMail(message, config);
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
  });
  await transport.sendMail({
    raw,
    envelope: { from: config.from, to: message.to },
  });
  return raw;
}
