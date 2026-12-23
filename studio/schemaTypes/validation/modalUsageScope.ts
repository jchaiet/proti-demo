import type {ValidationContext} from 'sanity'

import {
  canonicalModalDocumentId,
  MODAL_USAGE_PREDICATE,
  modalUsageTitle,
  summarizeModalUsages,
  type ModalUsageDocument,
} from '../../lib/modalUsage'

import {API_VERSION} from '../../lib/apiVersion'

type ModalDocument = {
  _id?: string
  site?: {_ref?: string}
  locale?: string
}

/**
 * Warn, rather than block publishing, when changing a Modal's assignment could
 * strand existing CTA references. Historical mismatches remain editable.
 */
export async function validateModalUsageScope(
  value: unknown,
  context: ValidationContext,
): Promise<true | {message: string; path: string[]}> {
  const modal = value && typeof value === 'object' ? (value as ModalDocument) : undefined
  const modalId = canonicalModalDocumentId(typeof modal?._id === 'string' ? modal._id : '')
  const siteId = canonicalModalDocumentId(
    typeof modal?.site?._ref === 'string' ? modal.site._ref : '',
  )
  const locale = modal?.locale?.trim()
  if (!modalId || !siteId || !locale) return true

  const client = context.getClient({apiVersion: API_VERSION}).withConfig({perspective: 'drafts'})
  const documents = await client.fetch<ModalUsageDocument[]>(
    `*[${MODAL_USAGE_PREDICATE}]{_id, _originalId, _type, title, site, locale}`,
    {modalId, draftModalId: `drafts.${modalId}`},
  )

  const {outOfScope} = summarizeModalUsages(documents || [], siteId, locale)
  if (!outOfScope.length) return true

  const example = outOfScope[0]
  const count = outOfScope.length
  const siteMismatch = outOfScope.some(
    (usage) => canonicalModalDocumentId(usage.site?._ref || '') !== siteId,
  )

  return {
    message:
      `${count} referring ${count === 1 ? 'document is' : 'documents are'} assigned to ` +
      `a different Site or Locale (for example ${modalUsageTitle(example, false)}). ` +
      'Changing this Modal’s Site or Locale may break its CTA references. ' +
      'Review Used On and update or remove incompatible references first.',
    path: [siteMismatch ? 'site' : 'locale'],
  }
}
