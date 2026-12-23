/** The CMS CTA mapper normalizes draft references to published IDs. */
export function normalizeModalId(id: unknown): string {
  return typeof id === "string" ? id.replace(/^drafts\./, "") : "";
}

/**
 * Discover authored CTA references in projected CMS data (including nested
 * CTA groups and expanded singletons). Do not inspect rendered React children.
 * Accept even inactive modal references conservatively; this may retain an
 * extra modal but cannot omit a CTA merely because its action type is missing.
 */
export function collectModalIds(sources: unknown): string[] {
  const ids = new Set<string>();
  const seen = new WeakSet<object>();
  const pending: unknown[] = [sources];

  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);

    if (Array.isArray(value)) {
      for (const item of value) pending.push(item);
      continue;
    }

    const record = value as Record<string, unknown>;
    const reference = record.modal;
    if (reference && typeof reference === "object") {
      const id = normalizeModalId((reference as { _ref?: unknown })._ref);
      if (id) ids.add(id);
    }

    for (const child of Object.values(record)) pending.push(child);
  }

  return [...ids];
}

/**
 * Preserve the original CMS order and include the transitive closure of modal
 * CTAs. Missing references are ignored; cycles terminate. An omitted scope
 * retains the historical full registry for callers with unknown content.
 */
export function selectReachableModals<
  T extends { _id: string; content?: unknown },
>(modals: readonly T[], requestedIds?: readonly string[]): T[] {
  if (requestedIds === undefined) return [...modals];

  const byId = new Map<string, T[]>();
  for (const modal of modals) {
    const id = normalizeModalId(modal._id);
    if (!id) continue;
    const matches = byId.get(id) ?? [];
    matches.push(modal);
    byId.set(id, matches);
  }

  const visited = new Set<string>();
  const reachable = new Set<string>();
  const pending = [...requestedIds];
  while (pending.length) {
    const id = normalizeModalId(pending.pop());
    if (!id || visited.has(id)) continue;
    visited.add(id);
    const matches = byId.get(id);
    if (!matches) continue;
    reachable.add(id);
    for (const modal of matches) {
      for (const target of collectModalIds(modal.content)) pending.push(target);
    }
  }

  return modals.filter((modal) => reachable.has(normalizeModalId(modal._id)));
}
