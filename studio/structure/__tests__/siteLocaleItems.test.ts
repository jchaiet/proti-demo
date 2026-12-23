import type {StructureBuilder} from 'sanity/structure'
import {describe, expect, it} from 'vitest'

import {siteLocaleItems} from '../siteLocaleItems'

class MockPane {
  idValue?: string
  titleValue?: string
  childValue?: unknown
  itemsValue: MockPane[] = []

  id(value: string) {
    this.idValue = value
    return this
  }

  title(value: string) {
    this.titleValue = value
    return this
  }

  child(value: unknown) {
    this.childValue = value
    return this
  }

  items(value: MockPane[]) {
    this.itemsValue = value
    return this
  }
}

describe('scoped Site / Locale navigation', () => {
  it('preserves pane IDs, labels, scope parameters and lazy child construction', () => {
    const S = {
      listItem: () => new MockPane(),
      list: () => new MockPane(),
    } as unknown as StructureBuilder

    let opened: string[] = []
    const items = siteLocaleItems(
      S,
      [
        {
          _id: 'drafts.site.one',
          name: 'Example',
          locales: [{code: 'en-us', label: 'English'}, {label: 'Missing code'}, {code: 'es-us'}],
        },
        {_id: 'site-two'},
      ],
      'singleton',
      (item, siteId, locale) =>
        item.child(() => {
          opened = [siteId, locale]
          return S.list()
        }),
    ) as unknown as MockPane[]

    expect(items.map((item) => [item.idValue, item.titleValue])).toEqual([
      ['singleton-site-site-one', 'Example'],
      ['singleton-site-site-two', 'Unnamed Site'],
    ])
    const locales = items[0].childValue as MockPane
    expect(locales.idValue).toBe('singleton-locales-site-one')
    expect(locales.itemsValue.map((item) => [item.idValue, item.titleValue])).toEqual([
      ['singleton-locale-site-one-en-us', 'English (en-us)'],
      ['singleton-locale-site-one-es-us', 'es-us'],
    ])
    expect((items[1].childValue as MockPane).itemsValue).toEqual([])
    expect(opened).toEqual([])
    const openLocale = locales.itemsValue[1].childValue as () => unknown
    openLocale()
    expect(opened).toEqual(['site.one', 'es-us'])
  })
})
