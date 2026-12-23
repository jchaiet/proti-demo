import {cleanRequiredId} from '../schemaTypes/utils/sanityIds'
import {summarizeUsageDocuments, usageTitle, type UsageDocument} from './usageDocuments'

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

export type SingletonUsageDocument = UsageDocument & {
  _type: 'page' | 'blog'
}

export function canonicalDocumentId(id: string): string {
  return cleanRequiredId(id)
}

/** Prefer the draft when both draft and published records are returned. */
export function summarizeSingletonUsages(
  documents: readonly SingletonUsageDocument[],
  siteId: string,
  locale: string,
) {
  const {usages, outOfScope} = summarizeUsageDocuments(documents, ['page', 'blog'], siteId, locale)
  const pages = usages.filter((usage) => usage._type === 'page')
  const blogs = usages.filter((usage) => usage._type === 'blog')

  return {usages, pages, blogs, outOfScope}
}

export function singletonUsageTitle(usage: SingletonUsageDocument, outsideScope: boolean): string {
  const label = usage._type === 'blog' ? 'Blog' : 'Page'
  return usageTitle(usage, label, outsideScope)
}
