import AddIcon from '@sanity/icons/Add'
import DocumentIcon from '@sanity/icons/Document'
import EditIcon from '@sanity/icons/Edit'
import RocketIcon from '@sanity/icons/Rocket'
import type {Observable} from 'rxjs'
import {map} from 'rxjs/operators'
import type {ListBuilder, StructureBuilder, StructureResolverContext} from 'sanity/structure'

import {
  canonicalModalDocumentId,
  MODAL_USAGE_PREDICATE,
  modalListTitle,
  modalUsageBreakdown,
  modalUsageTitle,
  summarizeModalUsages,
  type ModalUsageDocument,
} from '../lib/modalUsage'

const API_VERSION = '2026-08-21'

type SiteLocale = {
  code?: string
  label?: string
}

type Site = {
  _id: string
  name?: string
  locales?: SiteLocale[]
}

type ModalSummary = {
  _id: string
  _originalId?: string
  _type?: 'modal'
  title?: string
  key?: string
}

function cleanId(id: string): string {
  return canonicalModalDocumentId(id)
}

function structureId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-')
}

/**
 * Use a navigation item for the Modal's management pane, not a document list
 * item: Sanity would otherwise try to preview the navigation ID as a document.
 */
function modalPane(
  S: StructureBuilder,
  context: StructureResolverContext,
  modalId: string,
  siteId: string,
  locale: string,
): Observable<ListBuilder> {
  const cleanModalId = cleanId(modalId)
  const draftModalId = `drafts.${cleanModalId}`

  const fetchQuery = `
    *[
      (_type == "modal" && _id in [$modalId, $draftModalId]) ||
      (${MODAL_USAGE_PREDICATE})
    ]{_id, _originalId, _type, title, key, site, locale}
  `
  const listenQuery = `
    *[
      (_type == "modal" && _id in [$modalId, $draftModalId]) ||
      (${MODAL_USAGE_PREDICATE})
    ]
  `

  const documents$ = context.documentStore.listenQuery(
    {fetch: fetchQuery, listen: listenQuery},
    {modalId: cleanModalId, draftModalId},
    {apiVersion: API_VERSION, perspective: 'drafts'},
  ) as Observable<Array<ModalSummary | ModalUsageDocument>>

  return documents$.pipe(
    map((documents) => {
      const modal = documents.find(
        (document): document is ModalSummary =>
          document._type === 'modal' && cleanId(document._id) === cleanModalId,
      )
      const {usages, outOfScope, counts} = summarizeModalUsages(
        documents.filter(
          (document): document is ModalUsageDocument =>
            (document._type === 'page' ||
              document._type === 'blog' ||
              document._type === 'navigationHeader' ||
              document._type === 'singleton' ||
              document._type === 'modal') &&
            cleanId(document._id) !== cleanModalId,
        ),
        siteId,
        locale,
      )
      const outsideIds = new Set(outOfScope.map((item) => cleanId(item._id)))
      const modalTitle = modal?.title?.trim() || 'Modal'

      const usageItems = usages.map((usage) => {
        const usageId = cleanId(usage._id)
        // Document preview IDs must be actual Sanity document IDs.
        return S.documentListItem()
          .id(usageId)
          .title(modalUsageTitle(usage, outsideIds.has(usageId)))
          .schemaType(usage._type)
          .icon(DocumentIcon)
          .child(S.document().schemaType(usage._type).documentId(usageId))
      })

      return S.list()
        .id(`modal-${structureId(cleanModalId)}`)
        .title(modalTitle)
        .items([
          S.listItem()
            .id(`edit-modal-${structureId(cleanModalId)}`)
            .title(`Edit ${modalTitle}`)
            .icon(EditIcon)
            .schemaType('modal')
            .child(S.document().schemaType('modal').documentId(cleanModalId)),
          S.divider(),
          S.listItem()
            .id(`modal-used-on-${structureId(cleanModalId)}`)
            .title(`Used On (${usages.length})`)
            .icon(DocumentIcon)
            .child(
              S.list()
                .id(`modal-usage-${structureId(cleanModalId)}`)
                .title(
                  outOfScope.length
                    ? `Used On (${usages.length}; ${outOfScope.length} outside Site/Locale)`
                    : modalUsageBreakdown(counts),
                )
                .items(usageItems),
            ),
        ])
    }),
  )
}

function localeModals(
  S: StructureBuilder,
  context: StructureResolverContext,
  siteId: string,
  locale: string,
): Observable<ListBuilder> {
  const fetchQuery = `
    *[
      _type == "modal" &&
      site._ref == $siteId &&
      locale == $locale
    ] | order(title asc) {
      _id,
      _originalId,
      title,
      key
    }
  `
  const listenQuery = `
    *[
      _type == "modal" &&
      site._ref == $siteId &&
      locale == $locale
    ]
  `

  const modals$ = context.documentStore.listenQuery(
    {fetch: fetchQuery, listen: listenQuery},
    {siteId, locale},
    {apiVersion: API_VERSION, perspective: 'drafts'},
  ) as Observable<ModalSummary[]>

  return modals$.pipe(
    map((modals) => {
      const byId = new Map<string, ModalSummary>()
      for (const modal of modals) {
        const id = cleanId(modal._originalId || modal._id)
        const existing = byId.get(id)
        const isDraft =
          modal._id.startsWith('drafts.') || modal._originalId?.startsWith('drafts.') === true
        const existingIsDraft =
          existing &&
          (existing._id.startsWith('drafts.') ||
            existing._originalId?.startsWith('drafts.') === true)
        if (!existing || (isDraft && !existingIsDraft)) byId.set(id, modal)
      }
      const sorted = [...byId.values()].sort((a, b) => (a.title || '').localeCompare(b.title || ''))

      return S.list()
        .id(`modals-${structureId(siteId)}-${structureId(locale)}`)
        .title('Modals')
        .initialValueTemplates([S.initialValueTemplateItem('modal-scoped', {siteId, locale})])
        .menuItems([
          S.menuItem()
            .title('Create Modal')
            .icon(AddIcon)
            .showAsAction(true)
            .intent({
              type: 'create',
              params: [
                {type: 'modal', template: 'modal-scoped'},
                {siteId, locale},
              ],
            }),
        ])
        .items(
          sorted.map((modal) => {
            const modalId = cleanId(modal._id)
            return S.listItem()
              .id(`modal-${structureId(modalId)}`)
              .title(modalListTitle(modal))
              .icon(DocumentIcon)
              .child(() => modalPane(S, context, modalId, siteId, locale))
          }),
        )
    }),
  )
}

export function modalSiteList(
  S: StructureBuilder,
  context: StructureResolverContext,
  sites: Site[],
) {
  return S.listItem()
    .id('modals')
    .title('Modals')
    .icon(RocketIcon)
    .child(
      S.list()
        .id('modal-sites')
        .title('Modals')
        .items(
          sites.map((site) => {
            const siteId = cleanId(site._id)
            const locales = (site.locales ?? []).filter(
              (locale): locale is SiteLocale & {code: string} => Boolean(locale.code),
            )

            return S.listItem()
              .id(`modal-site-${structureId(siteId)}`)
              .title(site.name ?? 'Unnamed Site')
              .child(
                S.list()
                  .id(`modal-locales-${structureId(siteId)}`)
                  .title(site.name ?? 'Unnamed Site')
                  .items(
                    locales.map((locale) =>
                      S.listItem()
                        .id(`modal-locale-${structureId(siteId)}-${structureId(locale.code)}`)
                        .title(locale.label ? `${locale.label} (${locale.code})` : locale.code)
                        .child(() => localeModals(S, context, siteId, locale.code)),
                    ),
                  ),
              )
          }),
        ),
    )
}
