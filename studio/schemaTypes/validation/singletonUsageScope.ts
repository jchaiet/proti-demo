import type {ValidationContext} from 'sanity'

import {
  canonicalDocumentId,
  SINGLETON_USAGE_PREDICATE,
  summarizeSingletonUsages,
  type SingletonUsageDocument,
} from '../../lib/singletonUsage'

import {API_VERSION} from '../../lib/apiVersion'

type SingletonDocument = {
  _id?: string
  site?: {_ref?: string}
  locale?: string
}

/**
 * Warn before a Singleton assignment can strand existing Page/Blog references.
 * This is deliberately a warning: historical content is not blocked from
 * editing, and editors can repair an existing mismatch incrementally.
 */
export async function validateSingletonUsageScope(
  value: unknown,
  context: ValidationContext,
): Promise<true | {message: string; path: string[]}> {
  const document = value && typeof value === 'object' ? (value as SingletonDocument) : undefined
  const singletonId = canonicalDocumentId(typeof document?._id === 'string' ? document._id : '')
  const siteId = canonicalDocumentId(
    typeof document?.site?._ref === 'string' ? document.site._ref : '',
  )
  const locale = document?.locale
  if (!singletonId || !siteId || !locale) return true

  const client = context.getClient({apiVersion: API_VERSION}).withConfig({perspective: 'drafts'})
  const usages = await client.fetch<SingletonUsageDocument[]>(
    `*[${SINGLETON_USAGE_PREDICATE}]{_id, _originalId, _type, title, site, locale}`,
    {singletonId, draftSingletonId: `drafts.${singletonId}`},
  )

  const {outOfScope} = summarizeSingletonUsages(usages || [], siteId, locale)
  if (outOfScope.length === 0) return true

  const example = outOfScope[0]
  const label = example._type === 'blog' ? 'Blog' : 'Page'
  const exampleTitle = example.title?.trim() || `Untitled ${label}`
  const count = outOfScope.length

  const siteMismatch = outOfScope.some(
    (usage) => canonicalDocumentId(usage.site?._ref || '') !== siteId,
  )

  return {
    message:
      `${count} referring ${count === 1 ? 'document is' : 'documents are'} assigned to a ` +
      `different Site or Locale (for example ${label} “${exampleTitle}”). ` +
      'Changing this Singleton’s Site or Locale can break those placements. ' +
      'Review the referring Pages/Blogs and update or remove their Singleton references first.',
    path: [siteMismatch ? 'site' : 'locale'],
  }
}
