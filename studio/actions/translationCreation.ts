import {cleanId} from '../schemaTypes/utils/sanityIds'
import {
  findHomepage,
  findPage,
  getDocumentById,
  getDocumentStatus,
  getPageSlug,
  getSourcePageChain,
  getSourcePageSegments,
  resolveBlogTranslation,
  resolveKeyedTranslation,
  resolvePageTranslation,
  type KeyedContentDocumentType,
  type NavigationDocumentType,
  type Reference,
  type StudioClient,
  type TranslatableDocument,
  type TranslatableType,
  type TranslationRow,
} from './translationQueries'

function buildReference(
  documentId: string,
  documentType: string,
  state: 'published' | 'draft' | 'changes',
): Reference {
  const reference: Reference = {
    _type: 'reference',
    _ref: cleanId(documentId),
  }

  /*
   * A draft-only target does not have a published document
   * for a normal strong reference yet.
   */
  if (state === 'draft') {
    reference._weak = true
    reference._strengthenOnPublish = {
      type: documentType,
    }
  }

  return reference
}

async function remapInternalPageLinks(
  value: unknown,
  draftClient: StudioClient,
  rawClient: StudioClient,
  siteId: string,
  targetLocale: string,
): Promise<unknown> {
  if (Array.isArray(value)) {
    return Promise.all(
      value.map((item) =>
        remapInternalPageLinks(item, draftClient, rawClient, siteId, targetLocale),
      ),
    )
  }

  if (!value || typeof value !== 'object') {
    return value
  }

  const objectValue = value as Record<string, unknown>

  /*
   * All Header / Footer internal destinations use the shared
   * Link object:
   *
   * {
   *   type: "internal",
   *   internalPage: {_type: "reference", _ref: "..."}
   * }
   */
  if (objectValue.type === 'internal') {
    const internalPage = objectValue.internalPage as Reference | undefined
    const sourcePageId = cleanId(internalPage?._ref)

    if (sourcePageId) {
      const sourcePage = await getDocumentById(draftClient, sourcePageId, 'page')

      if (sourcePage) {
        const segments = await getSourcePageSegments(draftClient, sourcePage)

        const targetPage = await resolvePageTranslation(draftClient, rawClient, {
          siteId,
          locale: targetLocale,
          label: targetLocale,
          segments,
          isHomepage: sourcePage.isHomepage === true,
        })

        if (targetPage.documentId) {
          return {
            ...objectValue,

            internalPage: buildReference(
              targetPage.documentId,
              'page',
              targetPage.state as 'published' | 'draft' | 'changes',
            ),
          }
        }

        /*
         * Do not silently keep an English Page reference in a
         * translated Header / Footer. Leave the copied item in
         * place, but make its destination explicitly "No Link".
         */
        const noLinkValue: Record<string, unknown> = {
          ...objectValue,
          type: 'none',
        }

        delete noLinkValue.internalPage

        return noLinkValue
      }
    }
  }

  const entries = await Promise.all(
    Object.entries(objectValue).map(async ([key, childValue]) => [
      key,
      await remapInternalPageLinks(childValue, draftClient, rawClient, siteId, targetLocale),
    ]),
  )

  return Object.fromEntries(entries)
}

async function remapModalReferences(
  value: unknown,
  draftClient: StudioClient,
  rawClient: StudioClient,
  siteId: string,
  targetLocale: string,
): Promise<unknown> {
  if (Array.isArray(value)) {
    return Promise.all(
      value.map((item) => remapModalReferences(item, draftClient, rawClient, siteId, targetLocale)),
    )
  }

  if (!value || typeof value !== 'object') {
    return value
  }

  const objectValue = value as Record<string, unknown>

  if (objectValue.actionType === 'modal') {
    const modalReference = objectValue.modal as Reference | undefined
    const sourceModalId = cleanId(modalReference?._ref)

    if (sourceModalId) {
      const sourceModal = await getDocumentById(draftClient, sourceModalId, 'modal')
      const modalKey = sourceModal?.key

      if (modalKey) {
        const targetModal = await resolveKeyedTranslation(draftClient, rawClient, {
          siteId,
          locale: targetLocale,
          label: targetLocale,
          documentType: 'modal',
          key: modalKey,
        })

        if (targetModal.documentId) {
          return {
            ...objectValue,
            modal: buildReference(
              targetModal.documentId,
              'modal',
              targetModal.state as 'published' | 'draft' | 'changes',
            ),
          }
        }
      }
    }
  }

  const entries = await Promise.all(
    Object.entries(objectValue).map(async ([key, childValue]) => [
      key,
      await remapModalReferences(childValue, draftClient, rawClient, siteId, targetLocale),
    ]),
  )

  return Object.fromEntries(entries)
}

export async function createKeyedContentTranslation(
  client: StudioClient,
  draftClient: StudioClient,
  rawClient: StudioClient,
  source: TranslatableDocument,
  siteId: string,
  targetLocale: string,
  documentType: KeyedContentDocumentType,
): Promise<string> {
  const key = source.key

  if (!key) {
    throw new Error(`The ${documentType === 'modal' ? 'Modal' : 'Singleton'} is missing its Key.`)
  }

  const existing = await resolveKeyedTranslation(draftClient, rawClient, {
    siteId,
    locale: targetLocale,
    label: targetLocale,
    documentType,
    key,
  })

  if (existing.documentId) {
    return existing.documentId
  }

  let value = buildTranslationDocument(source, documentType, targetLocale)

  value = (await remapInternalPageLinks(
    value,
    draftClient,
    rawClient,
    siteId,
    targetLocale,
  )) as Record<string, unknown> & {
    _id: string
    _type: TranslatableType
  }

  value = (await remapModalReferences(
    value,
    draftClient,
    rawClient,
    siteId,
    targetLocale,
  )) as Record<string, unknown> & {
    _id: string
    _type: TranslatableType
  }

  const created = await client.create(value)

  return cleanId(created._id)
}

export async function createNavigationTranslation(
  client: StudioClient,
  draftClient: StudioClient,
  rawClient: StudioClient,
  source: TranslatableDocument,
  siteId: string,
  targetLocale: string,
  documentType: NavigationDocumentType,
): Promise<string> {
  const key = source.key

  if (!key) {
    throw new Error('The Navigation document is missing its Key.')
  }

  const existing = await resolveKeyedTranslation(draftClient, rawClient, {
    siteId,
    locale: targetLocale,
    label: targetLocale,
    documentType,
    key,
  })

  if (existing.documentId) {
    return existing.documentId
  }

  if (documentType === 'navigationSet') {
    const value = buildTranslationDocument(source, documentType, targetLocale)

    delete value.header
    delete value.footer

    if (source.headerMode !== 'none' && source.header?._ref) {
      const sourceHeader = await getDocumentById(
        draftClient,
        cleanId(source.header._ref),
        'navigationHeader',
      )

      if (!sourceHeader) {
        throw new Error('The source Header Navigation could not be resolved.')
      }

      const targetHeaderId = await createNavigationTranslation(
        client,
        draftClient,
        rawClient,
        sourceHeader,
        siteId,
        targetLocale,
        'navigationHeader',
      )

      const targetHeaderState = await getDocumentStatus(rawClient, targetHeaderId)

      value.header = buildReference(targetHeaderId, 'navigationHeader', targetHeaderState)
    }

    if (source.footerMode !== 'none' && source.footer?._ref) {
      const sourceFooter = await getDocumentById(
        draftClient,
        cleanId(source.footer._ref),
        'navigationFooter',
      )

      if (!sourceFooter) {
        throw new Error('The source Footer Navigation could not be resolved.')
      }

      const targetFooterId = await createNavigationTranslation(
        client,
        draftClient,
        rawClient,
        sourceFooter,
        siteId,
        targetLocale,
        'navigationFooter',
      )

      const targetFooterState = await getDocumentStatus(rawClient, targetFooterId)

      value.footer = buildReference(targetFooterId, 'navigationFooter', targetFooterState)
    }

    const created = await client.create(value)

    return cleanId(created._id)
  }

  let value = buildTranslationDocument(source, documentType, targetLocale)

  value = (await remapInternalPageLinks(
    value,
    draftClient,
    rawClient,
    siteId,
    targetLocale,
  )) as Record<string, unknown> & {
    _id: string
    _type: TranslatableType
  }

  const created = await client.create(value)

  return cleanId(created._id)
}

function createDraftId(): string {
  return `drafts.${crypto.randomUUID()}`
}

function buildTranslationDocument(
  source: TranslatableDocument,
  documentType: TranslatableType,
  targetLocale: string,
  targetParentId?: string,
  targetParentIsDraftOnly = false,
): Record<string, unknown> & {
  _id: string
  _type: TranslatableType
} {
  const value = {
    ...source,
  } as Record<string, unknown>

  delete value._id
  delete value._rev
  delete value._createdAt
  delete value._updatedAt
  delete value._originalId

  value._id = createDraftId()
  value._type = documentType

  value.site = {
    _type: 'reference',
    _ref: cleanId(source.site?._ref),
  }

  value.locale = targetLocale

  if (documentType === 'page') {
    /*
     * Navigation is locale-specific.
     * Let the translated Page inherit the target locale's
     * default Navigation Set rather than copying an override.
     */
    delete value.navigation

    /*
     * Never copy the source locale's parent reference.
     * The target Parent Page is resolved from the same
     * relative route in the target locale.
     */
    delete value.parent

    if (source.isHomepage !== true && targetParentId) {
      value.parent = buildReference(
        targetParentId,
        'page',
        targetParentIsDraftOnly ? 'draft' : 'published',
      )
    }
  }

  /*
   * Blog Taxonomy and Author references are intentionally retained.
   *
   * Both are now locale-neutral at the document level:
   *
   * - Taxonomy represents one shared concept per Site.
   * - Author represents one shared person per Site.
   *
   * Locale-specific display fields are embedded inside those
   * referenced documents, so a translated Blog should keep the
   * exact same taxonomy and author references.
   */

  return value as Record<string, unknown> & {
    _id: string
    _type: TranslatableType
  }
}

export async function createPageTranslationWithAncestors(
  client: StudioClient,
  draftClient: StudioClient,
  rawClient: StudioClient,
  source: TranslatableDocument,
  siteId: string,
  targetLocale: string,
): Promise<string> {
  if (source.isHomepage === true) {
    const existingHomepage = await findHomepage(draftClient, rawClient, siteId, targetLocale)

    if (existingHomepage?.documentId) {
      return existingHomepage.documentId
    }

    const createdHomepage = await client.create(
      buildTranslationDocument(source, 'page', targetLocale),
    )

    return cleanId(createdHomepage._id)
  }

  const sourceChain = await getSourcePageChain(draftClient, source)

  let targetParentId: string | null = null
  let targetParentIsDraftOnly = false

  for (const sourcePage of sourceChain) {
    const slug = getPageSlug(sourcePage)

    if (!slug) {
      throw new Error('A Page in the current hierarchy is missing its URL Segment.')
    }

    const existingTargetPage = await findPage(draftClient, rawClient, {
      siteId,
      locale: targetLocale,
      slug,
      parentId: targetParentId,
    })

    if (existingTargetPage?.documentId) {
      targetParentId = existingTargetPage.documentId
      targetParentIsDraftOnly = existingTargetPage.state === 'draft'
      continue
    }

    const createdTargetPage = await client.create(
      buildTranslationDocument(
        sourcePage,
        'page',
        targetLocale,
        targetParentId ?? undefined,
        targetParentIsDraftOnly,
      ),
    )

    targetParentId = cleanId(createdTargetPage._id)
    targetParentIsDraftOnly = true
  }

  if (!targetParentId) {
    throw new Error('Unable to create the translated Page hierarchy.')
  }

  return targetParentId
}

export async function createBlogTranslation(
  client: StudioClient,
  draftClient: StudioClient,
  rawClient: StudioClient,
  source: TranslatableDocument,
  siteId: string,
  row: TranslationRow,
  slug: string,
): Promise<string> {
  const latestRow = await resolveBlogTranslation(draftClient, rawClient, {
    siteId,
    locale: row.locale,
    label: row.label,
    slug,
  })

  if (latestRow.documentId) {
    return latestRow.documentId
  }

  const created = await client.create(buildTranslationDocument(source, 'blog', row.locale))
  return cleanId(created._id)
}
