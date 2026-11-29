/**
 * Find stored Modal references across the document types that can contain CTA
 * objects. A Site/Locale reassignment must not hide existing references.
 *
 * These are *stored references*, not a guarantee that a CTA is currently active
 * (a hidden CTA modal field can survive an action-type change).
 */
export const MODAL_USAGE_PREDICATE = `
  _type in ["page", "blog", "singleton", "navigationHeader", "modal"] &&
  (references($modalId) || references($draftModalId))
`

export type ModalUsageDocument = {
  _id: string
  _originalId?: string
  _type: 'page' | 'blog' | 'singleton' | 'navigationHeader' | 'modal'
  title?: string
  site?: {_ref?: string}
  locale?: string
}

type ModalUsageType = ModalUsageDocument['_type']

const LABELS: Record<ModalUsageType, string> = {
  page: 'Page',
  blog: 'Blog',
  navigationHeader: 'Header',
  singleton: 'Singleton',
  modal: 'Modal',
}

const ORDER: ModalUsageType[] = ['page', 'blog', 'navigationHeader', 'singleton', 'modal']

export function canonicalModalDocumentId(id: string): string {
  return id.replace(/^drafts\./, '')
}

/** Prefer the draft when a document has both draft and published representations. */
export function summarizeModalUsages(
  documents: readonly ModalUsageDocument[],
  siteId: string,
  locale: string,
) {
  const byId = new Map<string, ModalUsageDocument>()

  for (const document of documents) {
    if (!ORDER.includes(document._type)) continue
    const id = canonicalModalDocumentId(document._originalId || document._id)
    const existing = byId.get(id)
    const isDraft =
      document._id.startsWith('drafts.') || document._originalId?.startsWith('drafts.') === true
    const existingIsDraft =
      existing &&
      (existing._id.startsWith('drafts.') || existing._originalId?.startsWith('drafts.') === true)

    if (!existing || (isDraft && !existingIsDraft)) byId.set(id, document)
  }

  const usages = [...byId.values()].sort((a, b) => {
    const order = ORDER.indexOf(a._type) - ORDER.indexOf(b._type)
    return order || (a.title || '').localeCompare(b.title || '')
  })

  const outOfScope = usages.filter(
    (usage) =>
      canonicalModalDocumentId(usage.site?._ref || '') !== canonicalModalDocumentId(siteId) ||
      usage.locale !== locale,
  )

  const counts = Object.fromEntries(
    ORDER.map((type) => [type, usages.filter((usage) => usage._type === type).length]),
  ) as Record<ModalUsageType, number>

  return {usages, outOfScope, counts}
}

export function modalUsageTitle(usage: ModalUsageDocument, outsideScope: boolean): string {
  const label = LABELS[usage._type]
  const title =
    typeof usage.title === 'string' && usage.title.trim() ? usage.title.trim() : `Untitled ${label}`
  return `${label}: ${title}${outsideScope ? ' · Different Site/Locale' : ''}`
}

export function modalUsageBreakdown(counts: Record<ModalUsageType, number>): string {
  const details = ORDER.filter((type) => counts[type] > 0).map((type) => {
    const count = counts[type]
    return `${count} ${LABELS[type]}${count === 1 ? '' : 's'}`
  })
  return details.length ? `Used On (${details.join(' · ')})` : 'Used On (0)'
}

export function modalListTitle(modal: {title?: string; key?: string}): string {
  const title = modal.title?.trim() || 'Untitled Modal'
  return modal.key?.trim() ? `${title} · ${modal.key.trim()}` : title
}
