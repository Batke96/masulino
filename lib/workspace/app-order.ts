/** Sidebar app order is a local preference. Hidden apps drop out, new ones append. */

export function appOrderStorageKey(email: string): string {
  return `masulino.app-order:${email}`;
}

export function mergeAppOrder(saved: readonly string[], visible: readonly string[]): string[] {
  const allowed = new Set(visible);
  const next: string[] = [];
  for (const id of saved) {
    if (!allowed.has(id) || next.includes(id)) continue;
    next.push(id);
  }
  for (const id of visible) {
    if (!next.includes(id)) next.push(id);
  }
  return next;
}

export function moveAppId(ids: readonly string[], fromId: string, toId: string): string[] {
  if (fromId === toId) return [...ids];
  const from = ids.indexOf(fromId);
  const to = ids.indexOf(toId);
  if (from < 0 || to < 0) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, fromId);
  return next;
}

export function moveAppToIndex(ids: readonly string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return [...ids];
  const next = [...ids];
  const [item] = next.splice(from, 1);
  if (item === undefined) return [...ids];
  next.splice(to, 0, item);
  return next;
}

export function moveAppByOffset(ids: readonly string[], id: string, offset: number): string[] {
  const from = ids.indexOf(id);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  return moveAppId(ids, id, ids[to] ?? id);
}

export function parseAppOrder(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

export function readAppOrder(email: string, visible: readonly string[], storage: Pick<Storage, "getItem"> | null): string[] {
  if (!storage) return [...visible];
  try {
    return mergeAppOrder(parseAppOrder(storage.getItem(appOrderStorageKey(email))), visible);
  } catch {
    return [...visible];
  }
}

export function writeAppOrder(email: string, ids: readonly string[], storage: Pick<Storage, "setItem"> | null): void {
  if (!storage) return;
  try {
    storage.setItem(appOrderStorageKey(email), JSON.stringify(ids));
  } catch {
    /* Private mode can refuse the write. The session still keeps the order. */
  }
}
