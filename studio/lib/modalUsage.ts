import {cleanRequiredId} from '../schemaTypes/utils/sanityIds'
import {summarizeUsageDocuments, usageTitle, type UsageDocument} from './usageDocuments'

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

export type ModalUsageDocument = UsageDocument & {
  _type: 'page' | 'blog' | 'singleton' | 'navigationHeader' | 'modal'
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
  return cleanRequiredId(id)
}

/** Prefer the draft when a document has both draft and published representations. */
export function summarizeModalUsages(
  documents: readonly ModalUsageDocument[],
  siteId: string,
  locale: string,
) {
  const {usages, outOfScope} = summarizeUsageDocuments(documents, ORDER, siteId, locale)

  const counts = Object.fromEntries(
    ORDER.map((type) => [type, usages.filter((usage) => usage._type === type).length]),
  ) as Record<ModalUsageType, number>

  return {usages, outOfScope, counts}
}

export function modalUsageTitle(usage: ModalUsageDocument, outsideScope: boolean): string {
  const label = LABELS[usage._type]
  return usageTitle(usage, label, outsideScope)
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
