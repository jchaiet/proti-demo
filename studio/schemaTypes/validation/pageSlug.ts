import type {ValidationContext} from 'sanity'

import {cleanId, draftId} from '../utils/sanityIds'

import {API_VERSION} from '../../lib/apiVersion'

const PAGE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

type PageReference = {
  _ref?: string
}

type PageSlugDocument = {
  _id?: string
  site?: PageReference
  locale?: string
  parent?: PageReference
  isHomepage?: boolean
}

export async function validatePageSlug(
  slug: string | undefined,
  context: ValidationContext,
): Promise<true | string> {
  const document = context.document as PageSlugDocument | undefined

  if (document?.isHomepage === true) {
    return true
  }

  if (!slug) {
    return 'URL Segment is required.'
  }

  if (!PAGE_SLUG_PATTERN.test(slug)) {
    return 'URL Segment may only contain lowercase letters, numbers, and hyphens.'
  }

  const siteId = cleanId(document?.site?._ref)
  const locale = document?.locale

  if (!siteId || !locale) {
    return true
  }

  const parentId = cleanId(document?.parent?._ref) || null
  const documentId = cleanId(document?._id)

  const client = context
    .getClient({
      apiVersion: API_VERSION,
    })
    .withConfig({
      perspective: 'raw',
    })

  const duplicateCount = await client.fetch<number>(
    `count(
      *[
        _type == "page" &&
        site._ref == $siteId &&
        locale == $locale &&
        slug == $slug &&
        (
          (
            $parentId == null &&
            !defined(parent)
          ) ||
          parent._ref == $parentId
        ) &&
        !(_id in [$documentId, $draftId])
      ]
    )`,
    {
      siteId,
      locale,
      slug,
      parentId,
      documentId,
      draftId: draftId(documentId),
    },
  )

  if (duplicateCount !== 0) {
    return 'Another Page with this URL Segment already exists beneath the same Parent.'
  }

  if (!parentId) {
    const routing = await context
      .getClient({apiVersion: API_VERSION})
      .withConfig({perspective: 'drafts'})
      .fetch<{defaultLocale?: string; locales?: Array<{code?: string}>} | null>(
        '*[_type == "site" && _id == $siteId][0]{defaultLocale, locales[]{code}}',
        {siteId},
      )

    if (
      routing?.defaultLocale === locale &&
      (slug === locale || routing.locales?.some(({code}) => code === slug))
    ) {
      return 'A default-Locale root Page URL Segment cannot match a configured Site Locale.'
    }

    // Renaming a root Page with children to a reserved listing would hide
    // the children behind application-owned routes, even if the root is valid.
    if (documentId && (slug === 'blog' || slug === 'authors')) {
      const childCount = await client.fetch<number>(
        `count(*[
          _type == "page" &&
          site._ref == $siteId &&
          locale == $locale &&
          parent._ref in [$documentId, $draftId] &&
          isHomepage != true
        ])`,
        {siteId, locale, documentId, draftId: draftId(documentId)},
      )

      if (childCount > 0) {
        return 'This root URL Segment would place child Pages on reserved Blog or Author routes. Move the children first.'
      }
    }
  }

  return true
}
