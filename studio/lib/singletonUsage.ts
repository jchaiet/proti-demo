/**
 * Editor-facing Singleton usage helpers. A reference can remain in a Page or
 * Blog after a Singleton's Site/Locale changes, so the Used On view must not
 * filter referring documents by the Singleton's current assignment.
 */
export const SINGLETON_USAGE_PREDICATE = `
  _type in ["page", "blog"] &&
  (
    references($singletonId) ||
    references($draftSingletonId)
  )
`

export type SingletonUsageDocument = {
  _id: string
  _originalId?: string
  _type: 'page' | 'blog'
  title?: string
  site?: {_ref?: string}
  locale?: string
}

export function canonicalDocumentId(id: string): string {
  return id.replace(/^drafts\./, '')
}

/** Prefer the draft when both draft and published records are returned. */
export function summarizeSingletonUsages(
  documents: readonly SingletonUsageDocument[],
  siteId: string,
  locale: string,
) {
  const byId = new Map<string, SingletonUsageDocument>()

  for (const document of documents) {
    if (document._type !== 'page' && document._type !== 'blog') continue

    const id = canonicalDocumentId(document._originalId || document._id)
    const existing = byId.get(id)
    const isDraft =
      document._id.startsWith('drafts.') || document._originalId?.startsWith('drafts.') === true
    const existingIsDraft =
      existing &&
      (existing._id.startsWith('drafts.') || existing._originalId?.startsWith('drafts.') === true)
    if (!existing || (isDraft && !existingIsDraft)) {
      byId.set(id, document)
    }
  }

  const usages = [...byId.values()].sort((a, b) =>
    a._type === b._type
      ? (a.title || '').localeCompare(b.title || '')
      : a._type === 'page'
        ? -1
        : 1,
  )
  const pages = usages.filter((usage) => usage._type === 'page')
  const blogs = usages.filter((usage) => usage._type === 'blog')
  const outOfScope = usages.filter(
    (usage) =>
      canonicalDocumentId(usage.site?._ref || '') !== canonicalDocumentId(siteId) ||
      usage.locale !== locale,
  )

  return {usages, pages, blogs, outOfScope}
}

export function singletonUsageTitle(usage: SingletonUsageDocument, outsideScope: boolean): string {
  const label = usage._type === 'blog' ? 'Blog' : 'Page'
  const title =
    typeof usage.title === 'string' && usage.title.trim() ? usage.title.trim() : `Untitled ${label}`
  return `${label}: ${title}${outsideScope ? ' · Different Site/Locale' : ''}`
}
