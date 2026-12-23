import type {ListBuilder, StructureBuilder, StructureResolverContext} from 'sanity/structure'

import AddIcon from '@sanity/icons/Add'
import DocumentIcon from '@sanity/icons/Document'
import TransferIcon from '@sanity/icons/Transfer'

import {map, type Observable} from 'rxjs'

import {API_VERSION} from '../lib/apiVersion'
import {cleanRequiredId as cleanId} from '../schemaTypes/utils/sanityIds'
import {structureId} from './structureId'
import {siteLocaleItems, type Site} from './siteLocaleItems'

type RedirectSummary = {
  _id: string
  _originalId?: string
  sourcePath?: string
  redirectType?: 'permanent' | 'temporary'
  enabled?: boolean
}

function localeRedirects(
  S: StructureBuilder,
  context: StructureResolverContext,
  siteId: string,
  locale: string,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const fetchQuery = `
    *[
      _type == "redirect" &&
      site._ref == $siteId &&
      locale == $locale
    ] | order(sourcePath asc){
      _id,
      _originalId,
      sourcePath,
      redirectType,
      enabled
    }
  `

  const listenQuery = `
    *[
      _type == "redirect" &&
      site._ref == $siteId &&
      locale == $locale
    ]
  `

  const redirects$ = documentStore.listenQuery(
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
  ) as Observable<RedirectSummary[]>

  return redirects$.pipe(
    map((redirects: RedirectSummary[]) => {
      const sortedRedirects = [...redirects].sort(
        (first: RedirectSummary, second: RedirectSummary) =>
          (first.sourcePath ?? '').localeCompare(second.sourcePath ?? ''),
      )

      return S.list()
        .id(`redirects-${structureId(siteId)}-${structureId(locale)}`)
        .title('Redirects')
        .initialValueTemplates([
          S.initialValueTemplateItem('redirect', {
            siteId,
            locale,
          }),
        ])
        .menuItems([
          S.menuItem()
            .title('Create Redirect')
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {
                  type: 'redirect',
                  template: 'redirect',
                },
                {
                  siteId,
                  locale,
                },
              ],
            }),
        ])
        .items(
          sortedRedirects.map((redirect: RedirectSummary) => {
            const documentId = cleanId(redirect._id)

            const status =
              redirect.enabled === false
                ? 'Disabled'
                : redirect.redirectType === 'temporary'
                  ? '307'
                  : '308'

            return S.documentListItem()
              .id(documentId)
              .title(
                redirect.sourcePath
                  ? `${redirect.sourcePath} • ${status}`
                  : `Untitled Redirect • ${status}`,
              )
              .schemaType('redirect')
              .icon(DocumentIcon)
              .child(S.document().schemaType('redirect').documentId(documentId))
          }),
        )
    }),
  )
}

export function redirectsSiteList(
  S: StructureBuilder,
  context: StructureResolverContext,
  sites: Site[],
) {
  return S.listItem()
    .id('redirects')
    .title('Redirects')
    .icon(TransferIcon)
    .child(
      S.list()
        .id('redirect-sites')
        .title('Redirects')
        .items(
          siteLocaleItems(S, sites, 'redirect', (item, siteId, locale) =>
            item.child(() => localeRedirects(S, context, siteId, locale)),
          ),
        ),
    )
}
