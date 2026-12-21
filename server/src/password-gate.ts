const openPaths = new Set([
  "/api/session",
  "/api/account/password",
  "/api/account/password/forgot",
  "/api/account/password/reset",
  "/api/health",
  "/api/cron/outbox",
  "/api/cron/tagesmappe",
  "/api/invitations/preview",
  "/api/invitations/accept",
]);

export function openDuringPasswordChange(pathname: string): boolean {
  return (
    openPaths.has(pathname) ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/public/")
  );
}
