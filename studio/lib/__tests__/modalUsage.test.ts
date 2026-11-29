import {describe, expect, it} from 'vitest'

import {
  canonicalModalDocumentId,
  MODAL_USAGE_PREDICATE,
  modalListTitle,
  modalUsageBreakdown,
  modalUsageTitle,
  summarizeModalUsages,
  type ModalUsageDocument,
} from '../modalUsage'

function usage(
  id: string,
  type: ModalUsageDocument['_type'],
  title: string,
  site = 'site-a',
  locale = 'en-us',
): ModalUsageDocument {
  return {_id: id, _type: type, title, site: {_ref: site}, locale}
}

describe('Modal reference discovery', () => {
  it('includes CTA-bearing Page, Blog, Header, Singleton, and Modal documents across scopes', () => {
    for (const type of ['page', 'blog', 'navigationHeader', 'singleton', 'modal']) {
      expect(MODAL_USAGE_PREDICATE).toContain(`"${type}"`)
    }
    expect(MODAL_USAGE_PREDICATE).toContain('references($modalId)')
    expect(MODAL_USAGE_PREDICATE).toContain('references($draftModalId)')
    expect(MODAL_USAGE_PREDICATE).not.toContain('site._ref ==')
    expect(MODAL_USAGE_PREDICATE).not.toContain('locale ==')
  })

  it('deduplicates by canonical ID and prefers drafts', () => {
    const {usages, counts} = summarizeModalUsages(
      [
        usage('page-1', 'page', 'Published page'),
        usage('drafts.page-1', 'page', 'Edited page'),
        usage('drafts.singleton-2', 'singleton', 'Shared promo'),
        usage('header-3', 'navigationHeader', 'Main header'),
        usage('blog-4', 'blog', 'Article'),
      ],
      'site-a',
      'en-us',
    )

    expect(usages.map((item) => item.title)).toEqual([
      'Edited page',
      'Article',
      'Main header',
      'Shared promo',
    ])
    expect(canonicalModalDocumentId(usages[0]._id)).toBe('page-1')
    expect(counts).toMatchObject({page: 1, blog: 1, navigationHeader: 1, singleton: 1, modal: 0})
    expect(modalUsageBreakdown(counts)).toBe('Used On (1 Page · 1 Blog · 1 Header · 1 Singleton)')
  })

  it('flags references outside the current Site and Locale', () => {
    const result = summarizeModalUsages(
      [
        usage('page-en', 'page', 'Home'),
        usage('blog-es', 'blog', 'Noticias', 'site-a', 'es-us'),
        usage('header-b', 'navigationHeader', 'Header B', 'site-b'),
      ],
      'site-a',
      'en-us',
    )

    expect(result.outOfScope.map((item) => item._id)).toEqual(['blog-es', 'header-b'])
    expect(modalUsageTitle(result.outOfScope[0], true)).toBe(
      'Blog: Noticias · Different Site/Locale',
    )
    expect(modalUsageTitle(result.outOfScope[1], true)).toBe(
      'Header: Header B · Different Site/Locale',
    )
  })

  it('provides safe fallback labels for untitled documents and Modals', () => {
    expect(modalUsageTitle(usage('a', 'singleton', ' '), false)).toBe(
      'Singleton: Untitled Singleton',
    )
    expect(modalListTitle({title: ' Signup ', key: ' newsletter '})).toBe('Signup · newsletter')
    expect(modalListTitle({})).toBe('Untitled Modal')
    expect(
      modalUsageBreakdown({page: 0, blog: 0, navigationHeader: 0, singleton: 0, modal: 0}),
    ).toBe('Used On (0)')
  })
})
