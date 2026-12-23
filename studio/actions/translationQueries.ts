import type {useClient} from 'sanity'

import {cleanId} from '../schemaTypes/utils/sanityIds'

export type NavigationDocumentType = 'navigationHeader' | 'navigationFooter' | 'navigationSet'

export type KeyedContentDocumentType = 'singleton' | 'modal'

type KeyedDocumentType = NavigationDocumentType | KeyedContentDocumentType

export type TranslatableType = 'page' | 'blog' | KeyedDocumentType

export type Reference = {
  _type?: 'reference'
  _ref?: string
  _weak?: boolean
  _strengthenOnPublish?: {
    type?: string
  }
}

type Slug = {
  current?: string
}

export type TranslatableDocument = Record<string, unknown> & {
  _id?: string
  _type?: string
  _rev?: string
  _createdAt?: string
  _updatedAt?: string
  _originalId?: string

  site?: Reference
  locale?: string

  parent?: Reference
  slug?: string | Slug
  isHomepage?: boolean

  key?: string

  navigation?: unknown
  taxonomy?: unknown[]
  author?: Reference

  headerMode?: 'custom' | 'none'
  footerMode?: 'custom' | 'none'

  header?: Reference
  footer?: Reference
}

export type SiteLocale = {
  code?: string
  label?: string
}

export type SiteDocument = {
  locales?: SiteLocale[]
}

export type TranslationState = 'current' | 'published' | 'draft' | 'changes' | 'missing'

export type TranslationRow = {
  locale: string
  label: string
  state: TranslationState
  documentId?: string
  targetParentId?: string
  reason?: string
}

export type StudioClient = ReturnType<typeof useClient>

export function isNavigationDocumentType(type: TranslatableType): type is NavigationDocumentType {
  return type === 'navigationHeader' || type === 'navigationFooter' || type === 'navigationSet'
}

export function isKeyedContentDocumentType(
  type: TranslatableType,
): type is KeyedContentDocumentType {
  return type === 'singleton' || type === 'modal'
}

export function isKeyedDocumentType(type: TranslatableType): type is KeyedDocumentType {
  return isNavigationDocumentType(type) || isKeyedContentDocumentType(type)
}

export function getPageSlug(document: TranslatableDocument): string | undefined {
  return typeof document.slug === 'string' ? document.slug : undefined
}

export function getBlogSlug(document: TranslatableDocument): string | undefined {
  return typeof document.slug === 'object' ? document.slug?.current : undefined
}

export async function getDocumentStatus(
  rawClient: StudioClient,
  documentId: string,
): Promise<'published' | 'draft' | 'changes'> {
  const cleanDocumentId = cleanId(documentId)
  const draftId = `drafts.${cleanDocumentId}`

  const ids = await rawClient.fetch<string[]>(
    `
      *[
        _id in [
          $documentId,
          $draftId
        ]
      ]._id
    `,
    {
      documentId: cleanDocumentId,
      draftId,
    },
  )

  const hasDraft = ids.includes(draftId)
  const hasPublished = ids.includes(cleanDocumentId)

  if (hasDraft && hasPublished) {
    return 'changes'
  }

  if (hasDraft) {
    return 'draft'
  }

  return 'published'
}

export async function getDocumentById(
  draftClient: StudioClient,
  documentId: string,
  documentType?: TranslatableType,
): Promise<TranslatableDocument | null> {
  const cleanDocumentId = cleanId(documentId)

  return draftClient.fetch<TranslatableDocument | null>(
    `
      *[
        _id == $documentId &&
        (
          !defined($documentType) ||
          _type == $documentType
        )
      ][0]
    `,
    {
      documentId: cleanDocumentId,
      documentType,
    },
  )
}

/* =========================================================
 * Pages
 * ======================================================= */

export async function getSourcePageChain(
  draftClient: StudioClient,
  source: TranslatableDocument,
): Promise<TranslatableDocument[]> {
  const chain = [source]

  if (source.isHomepage === true) {
    return chain
  }

  let parentId = cleanId(source.parent?._ref)

  const visited = new Set<string>()

  let depth = 0

  while (parentId && depth < 50) {
    if (visited.has(parentId)) {
      throw new Error('Circular Page hierarchy detected.')
    }

    visited.add(parentId)

    const parent = await getDocumentById(draftClient, parentId, 'page')

    if (!parent) {
      throw new Error('A Parent Page could not be resolved.')
    }

    chain.unshift(parent)

    parentId = cleanId(parent.parent?._ref)
    depth++
  }

  if (depth >= 50) {
    throw new Error('Page hierarchy is too deep.')
  }

  return chain
}

export async function getSourcePageSegments(
  draftClient: StudioClient,
  source: TranslatableDocument,
): Promise<string[]> {
  if (source.isHomepage === true) {
    return []
  }

  const chain = await getSourcePageChain(draftClient, source)

  return chain.map((page) => {
    const slug = getPageSlug(page)

    if (!slug) {
      throw new Error('A Page in the current hierarchy is missing its URL Segment.')
    }

    return slug
  })
}

export async function findHomepage(
  draftClient: StudioClient,
  rawClient: StudioClient,
  siteId: string,
  locale: string,
): Promise<TranslationRow | null> {
  const document = await draftClient.fetch<{_id: string} | null>(
    `
      *[
        _type == "page" &&
        site._ref == $siteId &&
        locale == $locale &&
        isHomepage == true
      ][0]{
        _id
      }
    `,
    {
      siteId,
      locale,
    },
  )

  if (!document?._id) {
    return null
  }

  const documentId = cleanId(document._id)

  return {
    locale,
    label: locale,
    state: await getDocumentStatus(rawClient, documentId),
    documentId,
  }
}

export async function findPage(
  draftClient: StudioClient,
  rawClient: StudioClient,
  {
    siteId,
    locale,
    slug,
    parentId,
  }: {
    siteId: string
    locale: string
    slug: string
    parentId: string | null
  },
): Promise<TranslationRow | null> {
  /*
   * Resolve by Site + Locale + slug first, then compare
   * normalized parent IDs in TypeScript. This safely handles
   * draft/published document pairs.
   */
  const candidates = await draftClient.fetch<
    Array<{
      _id: string
      parent?: Reference
    }>
  >(
    `
      *[
        _type == "page" &&
        site._ref == $siteId &&
        locale == $locale &&
        slug == $slug
      ]{
        _id,
        parent
      }
    `,
    {
      siteId,
      locale,
      slug,
    },
  )

  const normalizedParentId = parentId ? cleanId(parentId) : null

  const document = candidates.find((candidate) => {
    const candidateParentId = cleanId(candidate.parent?._ref)

    if (normalizedParentId === null) {
      return candidateParentId === ''
    }

    return candidateParentId === normalizedParentId
  })

  if (!document?._id) {
    return null
  }

  const documentId = cleanId(document._id)

  return {
    locale,
    label: locale,
    state: await getDocumentStatus(rawClient, documentId),
    documentId,
  }
}

export async function resolvePageTranslation(
  draftClient: StudioClient,
  rawClient: StudioClient,
  {
    siteId,
    locale,
    label,
    segments,
    isHomepage,
  }: {
    siteId: string
    locale: string
    label: string
    segments: string[]
    isHomepage: boolean
  },
): Promise<TranslationRow> {
  if (isHomepage) {
    const homepage = await findHomepage(draftClient, rawClient, siteId, locale)

    if (homepage) {
      return {
        ...homepage,
        label,
      }
    }

    return {
      locale,
      label,
      state: 'missing',
    }
  }

  let parentId: string | null = null

  for (let index = 0; index < segments.length; index++) {
    const slug = segments[index]
    const isLeaf = index === segments.length - 1

    const match = await findPage(draftClient, rawClient, {
      siteId,
      locale,
      slug,
      parentId,
    })

    if (!match && isLeaf) {
      return {
        locale,
        label,
        state: 'missing',
        targetParentId: parentId ?? undefined,
      }
    }

    if (!match) {
      const missingPath = `/${segments.slice(0, index + 1).join('/')}`

      return {
        locale,
        label,
        state: 'missing',
        reason: `Missing parent Page ${missingPath} will be created automatically.`,
      }
    }

    if (isLeaf) {
      return {
        ...match,
        label,
      }
    }

    parentId = match.documentId ?? null
  }

  return {
    locale,
    label,
    state: 'missing',
  }
}

/* =========================================================
 * Blogs
 * ======================================================= */

export async function resolveBlogTranslation(
  draftClient: StudioClient,
  rawClient: StudioClient,
  {
    siteId,
    locale,
    label,
    slug,
  }: {
    siteId: string
    locale: string
    label: string
    slug: string
  },
): Promise<TranslationRow> {
  const document = await draftClient.fetch<{_id: string} | null>(
    `
      *[
        _type == "blog" &&
        site._ref == $siteId &&
        locale == $locale &&
        slug.current == $slug
      ][0]{
        _id
      }
    `,
    {
      siteId,
      locale,
      slug,
    },
  )

  if (!document?._id) {
    return {
      locale,
      label,
      state: 'missing',
    }
  }

  const documentId = cleanId(document._id)

  return {
    locale,
    label,
    state: await getDocumentStatus(rawClient, documentId),
    documentId,
  }
}

/* =========================================================
 * Keyed documents
 * ======================================================= */

export async function resolveKeyedTranslation(
  draftClient: StudioClient,
  rawClient: StudioClient,
  {
    siteId,
    locale,
    label,
    documentType,
    key,
  }: {
    siteId: string
    locale: string
    label: string
    documentType: KeyedDocumentType
    key: string
  },
): Promise<TranslationRow> {
  const document = await draftClient.fetch<{_id: string} | null>(
    `
      *[
        _type == $documentType &&
        site._ref == $siteId &&
        locale == $locale &&
        key == $key
      ][0]{
        _id
      }
    `,
    {
      documentType,
      siteId,
      locale,
      key,
    },
  )

  if (!document?._id) {
    return {
      locale,
      label,
      state: 'missing',
    }
  }

  const documentId = cleanId(document._id)

  return {
    locale,
    label,
    state: await getDocumentStatus(rawClient, documentId),
    documentId,
  }
}
