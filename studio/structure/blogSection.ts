import AddIcon from '@sanity/icons/Add'
import ComposeSparklesIcon from '@sanity/icons/ComposeSparkles'

import type {StructureBuilder} from 'sanity/structure'

import {structureId} from './structureId'

import {siteLocaleItems, type Site} from './siteLocaleItems'

function localeBlogs(S: StructureBuilder, siteId: string, locale: string) {
  return S.documentList()
    .id(`blogs-${structureId(siteId)}-${structureId(locale)}`)
    .title('Blog')
    .schemaType('blog')
    .filter(
      `
      _type == "blog" &&
      site._ref == $siteId &&
      locale == $locale
    `,
    )
    .params({
      siteId,
      locale,
    })
    .defaultOrdering([
      {
        field: 'publishedAt',
        direction: 'desc',
      },
    ])
    .initialValueTemplates([
      S.initialValueTemplateItem('blog-scoped', {
        siteId,
        locale,
      }),
    ])
    .menuItems([
      S.menuItem()
        .title('Create Blog')
        .icon(AddIcon)
        .showAsAction(true)
        .intent({
          type: 'create',
          params: [
            {
              type: 'blog',
              template: 'blog-scoped',
            },
            {
              siteId,
              locale,
            },
          ],
        }),
    ])
}

export function blogSiteList(S: StructureBuilder, sites: Site[]) {
  return S.listItem()
    .id('blog')
    .title('Blog')
    .icon(ComposeSparklesIcon)
    .child(
      S.list()
        .id('blog-sites')
        .title('Blog')
        .items(
          siteLocaleItems(S, sites, 'blog', (item, siteId, locale) =>
            item.child(localeBlogs(S, siteId, locale)),
          ),
        ),
    )
}
