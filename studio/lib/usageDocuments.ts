import {cleanRequiredId, isDraftId} from '../schemaTypes/utils/sanityIds'

export type UsageDocument = {
  _id: string
  _originalId?: string
  _type: string
  title?: string
  site?: {_ref?: string}
  locale?: string
}

function isDraft(document: UsageDocument): boolean {
  return isDraftId(document._id) || isDraftId(document._originalId)
}

/** Deduplicate draft/published representations without hiding cross-scope references. */
export function summarizeUsageDocuments<T extends UsageDocument>(
  documents: readonly T[],
  order: readonly string[],
  siteId: string,
  locale: string,
) {
  const byId = new Map<string, T>()

  for (const document of documents) {
    if (!order.includes(document._type)) continue

    const id = cleanRequiredId(document._originalId || document._id)
    const existing = byId.get(id)
    if (!existing || (isDraft(document) && !isDraft(existing))) byId.set(id, document)
  }

  const usages = [...byId.values()].sort((a, b) => {
    const typeOrder = order.indexOf(a._type) - order.indexOf(b._type)
    return typeOrder || (a.title || '').localeCompare(b.title || '')
  })
  const outOfScope = usages.filter(
    (usage) =>
      cleanRequiredId(usage.site?._ref || '') !== cleanRequiredId(siteId) ||
      usage.locale !== locale,
  )

  return {usages, outOfScope}
}

export function usageTitle(usage: UsageDocument, label: string, outsideScope: boolean): string {
  const title =
    typeof usage.title === 'string' && usage.title.trim() ? usage.title.trim() : `Untitled ${label}`
  return `${label}: ${title}${outsideScope ? ' · Different Site/Locale' : ''}`
}
