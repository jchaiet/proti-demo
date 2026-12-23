import type {
  ListBuilder,
  StructureBuilder,
  StructureResolver,
  StructureResolverContext,
} from 'sanity/structure'

import AddIcon from '@sanity/icons/Add'
import EditIcon from '@sanity/icons/Edit'
import DocumentIcon from '@sanity/icons/Document'
import HomeIcon from '@sanity/icons/Home'

import EarthGlobeIcon from '@sanity/icons/EarthGlobe'
import TagsIcon from '@sanity/icons/Tags'

import {authorSiteList} from './authorSection'
import {blogSiteList} from './blogSection'
import {modalSiteList} from './modalSection'
import {navigationSiteList} from './navigationSection'
import {redirectsSiteList} from './redirectSection'
import {singletonSiteList} from './singletonSection'

import {map, type Observable} from 'rxjs'

import {API_VERSION} from '../lib/apiVersion'
import {cleanRequiredId as cleanId} from '../schemaTypes/utils/sanityIds'
import {structureId} from './structureId'

import type {Site, SiteLocale} from './siteLocaleItems'

type PageSummary = {
  _id: string
  _originalId?: string
  title?: string
  slug?: string
  isHomepage?: boolean
}

type TaxonomySummary = {
  _id: string
  _originalId?: string
  title?: string
  slug?: string
}

/* =========================================================
 * Pages
 * ======================================================= */

function pagePane(
  S: StructureBuilder,
  context: StructureResolverContext,
  pageId: string,
  siteId: string,
  locale: string,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const cleanPageId = cleanId(pageId)
  const draftPageId = `drafts.${cleanPageId}`

  const fetchQuery = `
    *[
      _type == "page" &&
      (
        _id == $pageId ||
        parent._ref == $pageId
      )
    ]{
      _id,
      _originalId,
      title,
      slug,
      isHomepage
    }
  `

  const listenQuery = `
    *[
      _type == "page" &&
      (
        _id in [
          $pageId,
          $draftPageId
        ] ||
        parent._ref == $pageId
      )
    ]
  `

  const pages$ = documentStore.listenQuery(
    {
      fetch: fetchQuery,
      listen: listenQuery,
    },
    {
      pageId: cleanPageId,
      draftPageId,
    },
    {
      apiVersion: API_VERSION,
      perspective: 'drafts',
    },
  ) as Observable<PageSummary[]>

  return pages$.pipe(
    map((pages: PageSummary[]) => {
      const currentPage = pages.find((page: PageSummary) => cleanId(page._id) === cleanPageId)

      const children = pages
        .filter((page: PageSummary) => cleanId(page._id) !== cleanPageId)
        .sort((a: PageSummary, b: PageSummary) => (a.title ?? '').localeCompare(b.title ?? ''))

      const pageTitle = currentPage?.title ?? 'Page'

      return S.list()
        .id(`page-${structureId(cleanPageId)}`)
        .title(pageTitle)
        .initialValueTemplates([
          S.initialValueTemplateItem('page-child', {
            siteId,
            locale,
            parentId: cleanPageId,
          }),
        ])
        .menuItems([
          S.menuItem()
            .title('Create Child Page')
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {
                  type: 'page',
                  template: 'page-child',
                },
                {
                  siteId,
                  locale,
                  parentId: cleanPageId,
                },
              ],
            }),
        ])
        .items([
          S.listItem()
            .id(`edit-${structureId(cleanPageId)}`)
            .title(`Edit ${pageTitle}`)
            .icon(EditIcon)
            .schemaType('page')
            .child(S.document().schemaType('page').documentId(cleanPageId)),

          S.divider(),

          ...children.map((child: PageSummary) => {
            const childId = cleanId(child._id)

            return S.documentListItem()
              .id(childId)
              .title(child.title ?? 'Untitled Page')
              .schemaType('page')
              .icon(DocumentIcon)
              .child(() => pagePane(S, context, childId, siteId, locale))
          }),
        ])
    }),
  )
}

function localePages(
  S: StructureBuilder,
  context: StructureResolverContext,
  siteId: string,
  locale: string,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const fetchQuery = `
    *[
      _type == "page" &&
      site._ref == $siteId &&
      locale == $locale &&
      (
        isHomepage == true ||
        !defined(parent)
      )
    ]{
      _id,
      _originalId,
      title,
      slug,
      isHomepage
    }
  `

  const listenQuery = `
    *[
      _type == "page" &&
      site._ref == $siteId &&
      locale == $locale
    ]
  `

  const pages$ = documentStore.listenQuery(
    {
      fetch: fetchQuery,
      listen: listenQuery,
    },
    {
      siteId,
      locale,
    },
    {
      apiVersion: API_VERSION,
      perspective: 'drafts',
    },
  ) as Observable<PageSummary[]>

  return pages$.pipe(
    map((pages: PageSummary[]) => {
      const sortedPages = [...pages].sort((a: PageSummary, b: PageSummary) => {
        if (a.isHomepage && !b.isHomepage) {
          return -1
        }

        if (!a.isHomepage && b.isHomepage) {
          return 1
        }

        return (a.title ?? '').localeCompare(b.title ?? '')
      })

      return S.list()
        .id(`pages-${structureId(siteId)}-${structureId(locale)}`)
        .title('Pages')
        .initialValueTemplates([
          S.initialValueTemplateItem('page-root', {
            siteId,
            locale,
          }),
        ])
        .menuItems([
          S.menuItem()
            .title('Create Page')
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {
                  type: 'page',
                  template: 'page-root',
                },
                {
                  siteId,
                  locale,
                },
              ],
            }),
        ])
        .items(
          sortedPages.map((page: PageSummary) => {
            const pageId = cleanId(page._id)

            return S.documentListItem()
              .id(pageId)
              .title(page.title ?? 'Untitled Page')
              .schemaType('page')
              .icon(page.isHomepage ? HomeIcon : DocumentIcon)
              .child(() => pagePane(S, context, pageId, siteId, locale))
          }),
        )
    }),
  )
}

/* =========================================================
 * Taxonomy
 * ======================================================= */

function taxonomyPane(
  S: StructureBuilder,
  context: StructureResolverContext,
  taxonomyId: string,
  siteId: string,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const cleanTaxonomyId = cleanId(taxonomyId)
  const draftTaxonomyId = `drafts.${cleanTaxonomyId}`

  const fetchQuery = `
    *[
      _type == "taxonomy" &&
      site._ref == $siteId &&
      (
        _id == $taxonomyId ||
        parent._ref == $taxonomyId
      )
    ]{
      _id,
      _originalId,
      title,
      "slug": slug.current
    }
  `

  const listenQuery = `
    *[
      _type == "taxonomy" &&
      site._ref == $siteId &&
      (
        _id in [
          $taxonomyId,
          $draftTaxonomyId
        ] ||
        parent._ref == $taxonomyId
      )
    ]
  `

  const taxonomy$ = documentStore.listenQuery(
    {
      fetch: fetchQuery,
      listen: listenQuery,
    },
    {
      siteId,
      taxonomyId: cleanTaxonomyId,
      draftTaxonomyId,
    },
    {
      apiVersion: API_VERSION,
      perspective: 'drafts',
    },
  ) as Observable<TaxonomySummary[]>

  return taxonomy$.pipe(
    map((documents: TaxonomySummary[]) => {
      const currentDocument = documents.find(
        (document: TaxonomySummary) => cleanId(document._id) === cleanTaxonomyId,
      )

      const children = documents
        .filter((document: TaxonomySummary) => cleanId(document._id) !== cleanTaxonomyId)
        .sort((a: TaxonomySummary, b: TaxonomySummary) =>
          (a.title ?? '').localeCompare(b.title ?? ''),
        )

      const documentTitle = currentDocument?.title ?? 'Taxonomy Term'

      return S.list()
        .id(`taxonomy-${structureId(cleanTaxonomyId)}`)
        .title(documentTitle)
        .initialValueTemplates([
          S.initialValueTemplateItem('taxonomy-child', {
            siteId,
            parentId: cleanTaxonomyId,
          }),
        ])
        .menuItems([
          S.menuItem()
            .title('Create Child Taxonomy Term')
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {
                  type: 'taxonomy',
                  template: 'taxonomy-child',
                },
                {
                  siteId,
                  parentId: cleanTaxonomyId,
                },
              ],
            }),
        ])
        .items([
          S.listItem()
            .id(`edit-taxonomy-${structureId(cleanTaxonomyId)}`)
            .title(`Edit ${documentTitle}`)
            .icon(EditIcon)
            .schemaType('taxonomy')
            .child(S.document().schemaType('taxonomy').documentId(cleanTaxonomyId)),

          S.divider(),

          ...children.map((child: TaxonomySummary) => {
            const childId = cleanId(child._id)

            return S.documentListItem()
              .id(childId)
              .title(child.title ?? 'Untitled Taxonomy Term')
              .schemaType('taxonomy')
              .icon(DocumentIcon)
              .child(() => taxonomyPane(S, context, childId, siteId))
          }),
        ])
    }),
  )
}

function siteTaxonomy(
  S: StructureBuilder,
  context: StructureResolverContext,
  siteId: string,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const fetchQuery = `
    *[
      _type == "taxonomy" &&
      site._ref == $siteId &&
      !defined(parent)
    ]{
      _id,
      _originalId,
      title,
      "slug": slug.current
    }
  `

  const listenQuery = `
    *[
      _type == "taxonomy" &&
      site._ref == $siteId
    ]
  `

  const taxonomy$ = documentStore.listenQuery(
    {
      fetch: fetchQuery,
      listen: listenQuery,
    },
    {
      siteId,
    },
    {
      apiVersion: API_VERSION,
      perspective: 'drafts',
    },
  ) as Observable<TaxonomySummary[]>

  return taxonomy$.pipe(
    map((documents: TaxonomySummary[]) => {
      const sortedDocuments = [...documents].sort((a: TaxonomySummary, b: TaxonomySummary) =>
        (a.title ?? '').localeCompare(b.title ?? ''),
      )

      return S.list()
        .id(`taxonomy-${structureId(siteId)}`)
        .title('Taxonomy')
        .initialValueTemplates([
          S.initialValueTemplateItem('taxonomy-root', {
            siteId,
          }),
        ])
        .menuItems([
          S.menuItem()
            .title('Create Taxonomy Term')
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {
                  type: 'taxonomy',
                  template: 'taxonomy-root',
                },
                {
                  siteId,
                },
              ],
            }),
        ])
        .items(
          sortedDocuments.map((document: TaxonomySummary) => {
            const documentId = cleanId(document._id)

            return S.documentListItem()
              .id(documentId)
              .title(document.title ?? 'Untitled Taxonomy Term')
              .schemaType('taxonomy')
              .icon(DocumentIcon)
              .child(() => taxonomyPane(S, context, documentId, siteId))
          }),
        )
    }),
  )
}

function taxonomySiteList(S: StructureBuilder, context: StructureResolverContext, sites: Site[]) {
  return S.listItem()
    .id('taxonomy')
    .title('Taxonomy')
    .icon(TagsIcon)
    .child(
      S.list()
        .id('taxonomy-sites')
        .title('Taxonomy')
        .items(
          sites.map((site: Site) => {
            const siteId = cleanId(site._id)

            return S.listItem()
              .id(`taxonomy-site-${structureId(siteId)}`)
              .title(site.name ?? 'Unnamed Site')
              .child(() => siteTaxonomy(S, context, siteId))
          }),
        ),
    )
}

/* =========================================================
 * Root Structure
 * ======================================================= */

export const structure: StructureResolver = async (S, context) => {
  const client = context
    .getClient({
      apiVersion: API_VERSION,
    })
    .withConfig({
      perspective: 'drafts',
    })

  const sites = await client.fetch<Site[]>(
    `
      *[
        _type == "site"
      ] | order(name asc){
        _id,
        name,
        locales[]{
          code,
          label
        }
      }
    `,
  )

  return S.list()
    .title('Website')
    .items([
      /*
       * Pages
       */
      S.listItem()
        .title('Pages')
        .icon(DocumentIcon)
        .child(
          S.list()
            .title('Sites')
            .items(
              sites.map((site: Site) => {
                const siteId = cleanId(site._id)

                const locales = (site.locales ?? []).filter(
                  (
                    locale,
                  ): locale is SiteLocale & {
                    code: string
                  } => Boolean(locale.code),
                )

                return S.listItem()
                  .id(`site-${structureId(siteId)}`)
                  .title(site.name ?? 'Unnamed Site')
                  .child(
                    S.list()
                      .title(site.name ?? 'Unnamed Site')
                      .items(
                        locales.map(
                          (
                            locale: SiteLocale & {
                              code: string
                            },
                          ) =>
                            S.listItem()
                              .id(`locale-${structureId(locale.code)}`)
                              .title(
                                locale.label ? `${locale.label} (${locale.code})` : locale.code,
                              )
                              .child(() => localePages(S, context, siteId, locale.code)),
                        ),
                      ),
                  )
              }),
            ),
        ),

      S.divider(),

      blogSiteList(S, sites),

      authorSiteList(S, sites),

      singletonSiteList(S, context, sites),

      modalSiteList(S, context, sites),

      navigationSiteList(S, context, sites),

      redirectsSiteList(S, context, sites),

      /*
       * Unified Taxonomy
       */
      taxonomySiteList(S, context, sites),

      S.divider(),

      /*
       * Sites
       */
      S.documentTypeListItem('site').title('Sites').icon(EarthGlobeIcon),
    ])
}
