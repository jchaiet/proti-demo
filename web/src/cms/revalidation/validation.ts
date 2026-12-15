import {
  REVALIDATION_DOCUMENT_TYPES,
  type RevalidationDocumentSnapshot,
  type RevalidationDocumentType,
  type SanityRevalidationPayload,
} from "./types";

const OPTIONAL_STRING_FIELDS = [
  "siteId",
  "locale",
  "slug",
  "sourcePath",
  "parentId",
  "key",
  "defaultLocale",
  "authorId",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isDocumentType(value: unknown): value is RevalidationDocumentType {
  return REVALIDATION_DOCUMENT_TYPES.some((type) => type === value);
}

function parseSnapshot(value: unknown): RevalidationDocumentSnapshot | null {
  if (
    !isRecord(value) ||
    typeof value._id !== "string" ||
    !value._id.trim() ||
    value._id !== value._id.trim() ||
    value._id.startsWith("drafts.") ||
    value._id.startsWith("versions.") ||
    !isDocumentType(value._type)
  ) {
    return null;
  }

  // Drafts and release versions must never trigger public invalidation,
  // even if a signed webhook was accidentally configured to include them.
  const snapshot: RevalidationDocumentSnapshot = {
    _id: value._id,
    _type: value._type,
  };

  // GROQ projections emit null for absent fields. Normalize those to omitted
  // optional properties, but reject unexpected types before dependency reads.
  for (const field of OPTIONAL_STRING_FIELDS) {
    const part = value[field];
    if (part == null) continue;
    if (typeof part !== "string") return null;
    snapshot[field] = part;
  }

  if (value.isHomepage != null) {
    if (typeof value.isHomepage !== "boolean") return null;
    snapshot.isHomepage = value.isHomepage;
  }

  if (value.locales != null) {
    if (!Array.isArray(value.locales)) return null;
    const locales: NonNullable<RevalidationDocumentSnapshot["locales"]> = [];
    for (const locale of value.locales) {
      if (!isRecord(locale)) return null;
      if (locale.code == null) {
        locales.push({});
      } else if (typeof locale.code === "string") {
        locales.push({ code: locale.code });
      } else {
        return null;
      }
    }
    snapshot.locales = locales;
  }

  if (value.taxonomyIds != null) {
    if (!Array.isArray(value.taxonomyIds)) return null;
    const taxonomyIds: string[] = [];
    for (const id of value.taxonomyIds) {
      // A missing projected reference carries no dependency.
      if (id == null) continue;
      if (typeof id !== "string") return null;
      taxonomyIds.push(id);
    }
    snapshot.taxonomyIds = taxonomyIds;
  }

  return snapshot;
}

/** Validate the canonical before/after document webhook projection. */
export function parseRevalidationPayload(
  value: unknown,
): SanityRevalidationPayload | null {
  if (!isRecord(value)) return null;

  const before = value.before == null ? null : parseSnapshot(value.before);
  const after = value.after == null ? null : parseSnapshot(value.after);

  if (value.before != null && !before) return null;
  if (value.after != null && !after) return null;
  if (!before && !after) return null;

  // A single Sanity document webhook cannot describe two different documents.
  if (
    before &&
    after &&
    (before._id !== after._id || before._type !== after._type)
  ) {
    return null;
  }

  return { before, after };
}
