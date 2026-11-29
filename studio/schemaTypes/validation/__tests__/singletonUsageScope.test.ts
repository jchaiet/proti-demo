import {describe, expect, it} from 'vitest'

import {validateSingletonUsageScope} from '../singletonUsageScope'
import {createValidationContext} from './testUtils'

describe('Singleton scope safety warning', () => {
  const singleton = {
    _id: 'drafts.singleton-a',
    site: {_ref: 'site-a'},
    locale: 'en-us',
  }

  it('does not query until the Singleton has an ID, Site, and Locale', async () => {
    const {context, fetch} = createValidationContext()
    await expect(validateSingletonUsageScope({_id: 'drafts.singleton-a'}, context)).resolves.toBe(
      true,
    )
    await expect(
      validateSingletonUsageScope({...singleton, locale: undefined}, context),
    ).resolves.toBe(true)
    await expect(
      validateSingletonUsageScope({...singleton, _id: undefined}, context),
    ).resolves.toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('accepts unreferenced and properly scoped Singletons', async () => {
    const {context, fetch} = createValidationContext({
      fetchResults: [
        [{_id: 'page-a', _type: 'page', title: 'Home', site: {_ref: 'site-a'}, locale: 'en-us'}],
      ],
    })
    await expect(validateSingletonUsageScope(singleton, context)).resolves.toBe(true)
    expect(fetch.mock.calls[0][1]).toEqual({
      singletonId: 'singleton-a',
      draftSingletonId: 'drafts.singleton-a',
    })
    expect(fetch.mock.calls[0][0]).toContain('references($singletonId)')
  })

  it('warns on out-of-site references without preventing editing existing content', async () => {
    const {context} = createValidationContext({
      fetchResults: [
        [
          {
            _id: 'drafts.page-a',
            _type: 'page',
            title: 'Home',
            site: {_ref: 'site-b'},
            locale: 'en-us',
          },
          {_id: 'page-a', _type: 'page', title: 'Home', site: {_ref: 'site-b'}, locale: 'en-us'},
        ],
      ],
    })
    await expect(validateSingletonUsageScope(singleton, context)).resolves.toEqual({
      message: expect.stringContaining(
        '1 referring document is assigned to a different Site or Locale',
      ),
      path: ['site'],
    })
  })

  it('points locale-only mismatches to the Locale field', async () => {
    const {context} = createValidationContext({
      fetchResults: [
        [{_id: 'blog-a', _type: 'blog', title: 'Post', site: {_ref: 'site-a'}, locale: 'es-us'}],
      ],
    })
    await expect(validateSingletonUsageScope(singleton, context)).resolves.toMatchObject({
      message: expect.stringContaining('Blog “Post”'),
      path: ['locale'],
    })
  })
})
