export type MailboxConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
};

export function readMailboxConfig(env: NodeJS.ProcessEnv = process.env): MailboxConfig {
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS?.trim();
  if (!user || !pass) {
    throw new Error("Das Postfach ist nicht eingerichtet.");
  }
  const port = Number(env.IMAP_PORT ?? "993");
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error("Das Postfach ist nicht eingerichtet.");
  }
  return {
    host: env.IMAP_HOST?.trim() || "imap.ionos.de",
    port,
    user,
    pass,
  };
}
