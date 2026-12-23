import {describe, expect, it, vi} from 'vitest'

import {
  createBlogTranslation,
  createKeyedContentTranslation,
  createNavigationTranslation,
  createPageTranslationWithAncestors,
} from '../translationCreation'
import type {StudioClient, TranslatableDocument} from '../translationQueries'

function clients(fetch: (query: string, params: Record<string, unknown>) => unknown) {
  const created: TranslatableDocument[] = []
  const client = {
    create: vi.fn(async (doc: TranslatableDocument) => {
      created.push(doc)
      return doc
    }),
  } as unknown as StudioClient
  const draftClient = {
    fetch: vi.fn(async (query: string, params: Record<string, unknown>) => fetch(query, params)),
  } as unknown as StudioClient
  const rawClient = {fetch: vi.fn(async () => [])} as unknown as StudioClient
  return {created, client, draftClient, rawClient}
}

const site = {_ref: 'drafts.site-a'}
const locale = 'es-us'

describe('translation creation', () => {
  it('creates missing ancestors before children with a weak reference to the draft parent', async () => {
    const parent = {_id: 'parent', _type: 'page', slug: 'products', site, locale: 'en-us'}
    const source = {_id: 'child', slug: 'widget', parent: {_ref: 'parent'}, site, navigation: 'old'}
    const c = clients((_query, params) => (params.documentId === 'parent' ? parent : []))

    const id = await createPageTranslationWithAncestors(
      c.client,
      c.draftClient,
      c.rawClient,
      source,
      'site-a',
      locale,
    )
    const [createdParent, child] = c.created
    expect(c.created).toHaveLength(2)
    expect(createdParent).toMatchObject({slug: 'products', locale, site: {_ref: 'site-a'}})
    expect(child).toMatchObject({
      _id: `drafts.${id}`,
      slug: 'widget',
      locale,
      parent: {
        _type: 'reference',
        _ref: createdParent._id!.replace(/^drafts\./, ''),
        _weak: true,
        _strengthenOnPublish: {type: 'page'},
      },
    })
    expect(child).not.toHaveProperty('navigation')
  })

  it('reuses a matching blog instead of creating another draft', async () => {
    const c = clients(() => ({_id: 'drafts.existing-blog'}))
    const source = {site, slug: {current: 'article'}}
    const id = await createBlogTranslation(
      c.client,
      c.draftClient,
      c.rawClient,
      source,
      'site-a',
      {locale, label: 'Spanish', state: 'missing'},
      'article',
    )
    expect(id).toBe('existing-blog')
    expect(c.created).toEqual([])
  })

  it('preserves shared author and taxonomy references when creating a blog', async () => {
    const c = clients(() => null)
    const source = {
      site,
      slug: {current: 'article'},
      author: {_ref: 'author'},
      taxonomy: [{_ref: 'topic'}],
    }
    await createBlogTranslation(
      c.client,
      c.draftClient,
      c.rawClient,
      source,
      'site-a',
      {locale, label: 'Spanish', state: 'missing'},
      'article',
    )
    expect(c.created[0]).toMatchObject({locale, author: source.author, taxonomy: source.taxonomy})
  })

  it('converts a navigation link with a missing target Page translation to No Link', async () => {
    const c = clients((_query, params) => {
      if (params.documentId === 'source-page') {
        return {_id: 'source-page', slug: 'products', site, locale: 'en-us'}
      }
      return params.slug ? [] : null
    })
    await createNavigationTranslation(
      c.client,
      c.draftClient,
      c.rawClient,
      {site, key: 'main', links: [{type: 'internal', internalPage: {_ref: 'source-page'}}]},
      'site-a',
      locale,
      'navigationHeader',
    )
    expect(c.created[0].links).toEqual([{type: 'none'}])
  })

  it('remaps a translated singleton CTA to the matching target-locale modal', async () => {
    const c = clients((_query, params) => {
      if (params.documentId === 'source-modal') return {_id: 'source-modal', key: 'signup'}
      if (params.documentType === 'modal' && params.key === 'signup') return {_id: 'target-modal'}
      return null
    })
    await createKeyedContentTranslation(
      c.client,
      c.draftClient,
      c.rawClient,
      {site, key: 'promo', cta: {actionType: 'modal', modal: {_ref: 'source-modal'}}},
      'site-a',
      locale,
      'singleton',
    )
    expect(c.created[0].cta).toEqual({
      actionType: 'modal',
      modal: {_type: 'reference', _ref: 'target-modal'},
    })
  })
})
