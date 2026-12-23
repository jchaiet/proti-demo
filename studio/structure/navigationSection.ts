import type {ListBuilder, StructureBuilder, StructureResolverContext} from 'sanity/structure'

import AddIcon from '@sanity/icons/Add'
import DocumentIcon from '@sanity/icons/Document'
import MenuIcon from '@sanity/icons/Menu'

import {map, type Observable} from 'rxjs'

import {API_VERSION} from '../lib/apiVersion'
import {cleanRequiredId as cleanId} from '../schemaTypes/utils/sanityIds'
import {structureId} from './structureId'
import {siteLocaleItems, type Site} from './siteLocaleItems'

type NavigationSummary = {
  _id: string
  _originalId?: string
  title?: string
  key?: string
}

type NavigationDocumentType = 'navigationSet' | 'navigationHeader' | 'navigationFooter'

type NavigationListConfig = {
  type: NavigationDocumentType
  title: string
  templateId: string
  createTitle: string
}

const NAVIGATION_LISTS: NavigationListConfig[] = [
  {
    type: 'navigationSet',
    title: 'Navigation Sets',
    templateId: 'navigation-set',
    createTitle: 'Create Navigation Set',
  },
  {
    type: 'navigationHeader',
    title: 'Headers',
    templateId: 'navigation-header',
    createTitle: 'Create Header',
  },
  {
    type: 'navigationFooter',
    title: 'Footers',
    templateId: 'navigation-footer',
    createTitle: 'Create Footer',
  },
]

function localeNavigationDocuments(
  S: StructureBuilder,
  context: StructureResolverContext,
  siteId: string,
  locale: string,
  config: NavigationListConfig,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const fetchQuery = `
    *[
      _type == $type &&
      site._ref == $siteId &&
      locale == $locale
    ] | order(
      title asc
    ){
      _id,
      _originalId,
      title,
      key
    }
  `

  const listenQuery = `
    *[
      _type == $type &&
      site._ref == $siteId &&
      locale == $locale
    ]
  `

  const documents$ = documentStore.listenQuery(
    {
      fetch: fetchQuery,
      listen: listenQuery,
    },
    {
      type: config.type,
      siteId,
      locale,
    },
    {
      apiVersion: API_VERSION,
      perspective: 'drafts',
    },
  ) as Observable<NavigationSummary[]>

  return documents$.pipe(
    map((documents: NavigationSummary[]) => {
      const sortedDocuments = [...documents].sort(
        (first: NavigationSummary, second: NavigationSummary) =>
          (first.title ?? '').localeCompare(second.title ?? ''),
      )

      return S.list()
        .id(`${structureId(config.type)}-${structureId(siteId)}-${structureId(locale)}`)
        .title(config.title)
        .initialValueTemplates([
          S.initialValueTemplateItem(config.templateId, {
            siteId,
            locale,
          }),
        ])
        .menuItems([
          S.menuItem()
            .title(config.createTitle)
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {
                  type: config.type,
                  template: config.templateId,
                },
                {
                  siteId,
                  locale,
                },
              ],
            }),
        ])
        .items(
          sortedDocuments.map((document: NavigationSummary) => {
            const documentId = cleanId(document._id)

            const title = document.title ?? `Untitled ${config.title.replace(/s$/, '')}`

            return S.documentListItem()
              .id(documentId)
              .title(title)
              .schemaType(config.type)
              .icon(DocumentIcon)
              .child(S.document().schemaType(config.type).documentId(documentId))
          }),
        )
    }),
  )
}

function localeNavigation(
  S: StructureBuilder,
  context: StructureResolverContext,
  siteId: string,
  locale: string,
) {
  return S.list()
    .id(`navigation-${structureId(siteId)}-${structureId(locale)}`)
    .title('Navigation')
    .items(
      NAVIGATION_LISTS.map((config: NavigationListConfig) =>
        S.listItem()
          .id(
            `navigation-${structureId(config.type)}-${structureId(siteId)}-${structureId(locale)}`,
          )
          .title(config.title)
          .icon(DocumentIcon)
          .child(() => localeNavigationDocuments(S, context, siteId, locale, config)),
      ),
    )
}

export function navigationSiteList(
  S: StructureBuilder,
  context: StructureResolverContext,
  sites: Site[],
) {
  return S.listItem()
    .id('navigation')
    .title('Navigation')
    .icon(MenuIcon)
    .child(
      S.list()
        .id('navigation-sites')
        .title('Navigation')
        .items(
          siteLocaleItems(S, sites, 'navigation', (item, siteId, locale) =>
            item.child(() => localeNavigation(S, context, siteId, locale)),
          ),
        ),
    )
}
