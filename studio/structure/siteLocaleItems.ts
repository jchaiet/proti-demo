import type {ListItemBuilder, StructureBuilder} from 'sanity/structure'

import {cleanRequiredId as cleanId} from '../schemaTypes/utils/sanityIds'
import {structureId} from './structureId'

export type SiteLocale = {
  code?: string
  label?: string
}

export type Site = {
  _id: string
  name?: string
  locales?: SiteLocale[]
}

/** Shared Site → Locale items for scoped content sections; preserve each section's pane IDs. */
export function siteLocaleItems(
  S: StructureBuilder,
  sites: Site[],
  prefix: string,
  withChild: (item: ListItemBuilder, siteId: string, locale: string) => ListItemBuilder,
): ListItemBuilder[] {
  return sites.map((site) => {
    const siteId = cleanId(site._id)
    const locales = (site.locales ?? []).filter((locale): locale is SiteLocale & {code: string} =>
      Boolean(locale.code),
    )

    return S.listItem()
      .id(`${prefix}-site-${structureId(siteId)}`)
      .title(site.name ?? 'Unnamed Site')
      .child(
        S.list()
          .id(`${prefix}-locales-${structureId(siteId)}`)
          .title(site.name ?? 'Unnamed Site')
          .items(
            locales.map((locale) =>
              withChild(
                S.listItem()
                  .id(`${prefix}-locale-${structureId(siteId)}-${structureId(locale.code)}`)
                  .title(locale.label ? `${locale.label} (${locale.code})` : locale.code),
                siteId,
                locale.code,
              ),
            ),
          ),
      )
  })
}
