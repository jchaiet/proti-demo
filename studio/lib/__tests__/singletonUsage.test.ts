import {describe, expect, it} from 'vitest'

import {
  canonicalDocumentId,
  SINGLETON_USAGE_PREDICATE,
  singletonUsageTitle,
  summarizeSingletonUsages,
  type SingletonUsageDocument,
} from '../singletonUsage'

const usage = (
  id: string,
  type: SingletonUsageDocument['_type'],
  title: string,
  site = 'site-a',
  locale = 'en-us',
): SingletonUsageDocument => ({
  _id: id,
  _type: type,
  title,
  site: {_ref: site},
  locale,
})

describe('Singleton usage discovery', () => {
  it('checks all referring Pages/Blogs, not only the current scope', () => {
    expect(SINGLETON_USAGE_PREDICATE).toContain('references($singletonId)')
    expect(SINGLETON_USAGE_PREDICATE).toContain('references($draftSingletonId)')
    expect(SINGLETON_USAGE_PREDICATE).not.toContain('site._ref ==')
    expect(SINGLETON_USAGE_PREDICATE).not.toContain('locale ==')
  })

  it('deduplicates draft/published documents, preferring the draft', () => {
    const {usages} = summarizeSingletonUsages(
      [
        usage('page-a', 'page', 'Published'),
        usage('drafts.page-a', 'page', 'Draft'),
        usage('drafts.blog-a', 'blog', 'Blog'),
        usage('page-b', 'page', 'Another page'),
      ],
      'site-a',
      'en-us',
    )

    expect(usages.map((item) => item.title)).toEqual(['Another page', 'Draft', 'Blog'])
    expect(canonicalDocumentId(usages[1]._id)).toBe('page-a')
  })

  it('keeps assignments from other sites/locales visible but flagged', () => {
    const summary = summarizeSingletonUsages(
      [
        usage('page-en', 'page', 'Home'),
        usage('page-es', 'page', 'Inicio', 'site-a', 'es-us'),
        usage('blog-b', 'blog', 'Article', 'site-b'),
      ],
      'site-a',
      'en-us',
    )

    expect(summary.usages).toHaveLength(3)
    expect(summary.pages).toHaveLength(2)
    expect(summary.blogs).toHaveLength(1)
    expect(summary.outOfScope.map((item) => item._id)).toEqual(['page-es', 'blog-b'])
    expect(singletonUsageTitle(summary.outOfScope[0], true)).toBe(
      'Page: Inicio · Different Site/Locale',
    )
  })

  it('uses readable names for incomplete documents', () => {
    expect(singletonUsageTitle(usage('a', 'blog', '  '), false)).toBe('Blog: Untitled Blog')
    expect(singletonUsageTitle(usage('b', 'page', 'Some page'), false)).toBe('Page: Some page')
  })
})
