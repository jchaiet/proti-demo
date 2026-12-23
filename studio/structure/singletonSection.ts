import type {ListBuilder, StructureBuilder, StructureResolverContext} from 'sanity/structure'

import AddIcon from '@sanity/icons/Add'
import EditIcon from '@sanity/icons/Edit'
import DocumentIcon from '@sanity/icons/Document'
import RobotIcon from '@sanity/icons/Robot'

import {singletonListTitle} from '../lib/blockPreview'
import {
  canonicalDocumentId,
  SINGLETON_USAGE_PREDICATE,
  singletonUsageTitle,
  summarizeSingletonUsages,
  type SingletonUsageDocument,
} from '../lib/singletonUsage'

import {map, type Observable} from 'rxjs'

import {API_VERSION} from '../lib/apiVersion'
import {cleanRequiredId as cleanId} from '../schemaTypes/utils/sanityIds'
import {structureId} from './structureId'
import {siteLocaleItems, type Site} from './siteLocaleItems'

type SingletonSummary = {
  _id: string
  _originalId?: string
  _type?: 'singleton'
  title?: string
  key?: string
  componentType?: string
}

function singletonPane(
  S: StructureBuilder,
  context: StructureResolverContext,
  singletonId: string,
  siteId: string,
  locale: string,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const cleanSingletonId = cleanId(singletonId)
  const draftSingletonId = `drafts.${cleanSingletonId}`

  const fetchQuery = `
    *[
      (
        _type == "singleton" &&
        _id == $singletonId
      ) ||
      (
        ${SINGLETON_USAGE_PREDICATE}
      )
    ]{
      _id,
      _originalId,
      _type,
      title,
      key,
      site,
      locale,
      "componentType": component[0]._type
    }
  `

  const listenQuery = `
    *[
      (
        _type == "singleton" &&
        _id in [$singletonId, $draftSingletonId]
      ) ||
      (
        ${SINGLETON_USAGE_PREDICATE}
      )
    ]
  `

  const documents$ = documentStore.listenQuery(
    {
      fetch: fetchQuery,
      listen: listenQuery,
    },
    {
      singletonId: cleanSingletonId,
      draftSingletonId,
    },
    {
      apiVersion: API_VERSION,
      perspective: 'drafts',
    },
  ) as Observable<Array<SingletonSummary | SingletonUsageDocument>>

  return documents$.pipe(
    map((documents: Array<SingletonSummary | SingletonUsageDocument>) => {
      const singleton = documents.find(
        (document): document is SingletonSummary => document._type === 'singleton',
      )

      const {usages, pages, blogs, outOfScope} = summarizeSingletonUsages(
        documents.filter(
          (document): document is SingletonUsageDocument =>
            document._type === 'page' || document._type === 'blog',
        ),
        siteId,
        locale,
      )
      const outsideIds = new Set(outOfScope.map((usage) => canonicalDocumentId(usage._id)))

      const singletonTitle = singleton?.title ?? 'Singleton'

      const usageItems = usages.map((usage) => {
        const usageId = canonicalDocumentId(usage._id)

        // documentListItem IDs must match the actual Sanity document ID.
        // A prefixed UI ID makes the document-status preview show "Missing document ID".
        return S.documentListItem()
          .id(usageId)
          .title(singletonUsageTitle(usage, outsideIds.has(usageId)))
          .schemaType(usage._type)
          .icon(DocumentIcon)
          .child(S.document().schemaType(usage._type).documentId(usageId))
      })

      return S.list()
        .id(`singleton-${structureId(cleanSingletonId)}`)
        .title(singletonTitle)
        .items([
          S.listItem()
            .id(`edit-singleton-${structureId(cleanSingletonId)}`)
            .title(`Edit ${singletonTitle}`)
            .icon(EditIcon)
            .schemaType('singleton')
            .child(S.document().schemaType('singleton').documentId(cleanSingletonId)),

          S.divider(),

          S.listItem()
            .id(`singleton-used-on-${structureId(cleanSingletonId)}`)
            .title(`Used On (${usages.length})`)
            .icon(DocumentIcon)
            .child(
              S.list()
                .id(`singleton-usage-list-${structureId(cleanSingletonId)}`)
                .title(
                  outOfScope.length
                    ? `Used On (${usages.length}; ${outOfScope.length} outside Site/Locale)`
                    : `Used On (${pages.length} Pages · ${blogs.length} Blogs)`,
                )
                .items(usageItems),
            ),
        ])
    }),
  )
}

function localeSingletons(
  S: StructureBuilder,
  context: StructureResolverContext,
  siteId: string,
  locale: string,
): Observable<ListBuilder> {
  const documentStore = context.documentStore

  const fetchQuery = `
    *[
      _type == "singleton" &&
      site._ref == $siteId &&
      locale == $locale
    ] | order(title asc){
      _id,
      _originalId,
      _type,
      title,
      key,
      "componentType": component[0]._type
    }
  `

  const listenQuery = `
    *[
      _type == "singleton" &&
      site._ref == $siteId &&
      locale == $locale
    ]
  `

  const singletons$ = documentStore.listenQuery(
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
  ) as Observable<SingletonSummary[]>

  return singletons$.pipe(
    map((singletons: SingletonSummary[]) => {
      const byId = new Map<string, SingletonSummary>()

      for (const singleton of singletons) {
        byId.set(cleanId(singleton._id), singleton)
      }

      const sortedSingletons = [...byId.values()].sort((first, second) =>
        (first.title ?? '').localeCompare(second.title ?? ''),
      )

      return S.list()
        .id(`singletons-${structureId(siteId)}-${structureId(locale)}`)
        .title('Singletons')
        .initialValueTemplates([
          S.initialValueTemplateItem('singleton-scoped', {
            siteId,
            locale,
          }),
        ])
        .menuItems([
          S.menuItem()
            .title('Create Singleton')
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {
                  type: 'singleton',
                  template: 'singleton-scoped',
                },
                {
                  siteId,
                  locale,
                },
              ],
            }),
        ])
        .items(
          sortedSingletons.map((singleton) => {
            const singletonId = cleanId(singleton._id)
            // This item opens a management list (Edit / Used On), not a document.
            // S.documentListItem() would try to load a document preview here and
            // can show "Missing document ID" even when the child pane works.
            return S.listItem()
              .id(`singleton-${structureId(singletonId)}`)
              .title(singletonListTitle(singleton))
              .icon(DocumentIcon)
              .child(() => singletonPane(S, context, singletonId, siteId, locale))
          }),
        )
    }),
  )
}

export function singletonSiteList(
  S: StructureBuilder,
  context: StructureResolverContext,
  sites: Site[],
) {
  return S.listItem()
    .id('singletons')
    .title('Singletons')
    .icon(RobotIcon)
    .child(
      S.list()
        .id('singleton-sites')
        .title('Singletons')
        .items(
          siteLocaleItems(S, sites, 'singleton', (item, siteId, locale) =>
            item.child(() => localeSingletons(S, context, siteId, locale)),
          ),
        ),
    )
}
