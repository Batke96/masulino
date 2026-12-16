const openPaths = new Set([
  "/api/session",
  "/api/account/password",
  "/api/account/password/forgot",
  "/api/account/password/reset",
  "/api/health",
  "/api/cron/outbox",
]);

export function openDuringPasswordChange(pathname: string): boolean {
  return (
    openPaths.has(pathname) ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/public/")
  );
}
