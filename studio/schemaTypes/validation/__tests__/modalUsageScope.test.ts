import {describe, expect, it} from 'vitest'

import {validateModalUsageScope} from '../modalUsageScope'
import {createValidationContext} from './testUtils'

const modal = {_id: 'drafts.modal-a', site: {_ref: 'site-a'}, locale: 'en-us'}

describe('Modal Site and Locale usage warnings', () => {
  it('skips queries until assignment is complete', async () => {
    const {context, fetch} = createValidationContext()
    await expect(validateModalUsageScope({_id: 'modal-a'}, context)).resolves.toBe(true)
    await expect(validateModalUsageScope({...modal, locale: undefined}, context)).resolves.toBe(
      true,
    )
    await expect(validateModalUsageScope({...modal, _id: undefined}, context)).resolves.toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not warn when all references match the current scope', async () => {
    const {context, fetch} = createValidationContext({
      fetchResults: [
        [{_id: 'page-a', _type: 'page', title: 'Home', site: {_ref: 'site-a'}, locale: 'en-us'}],
      ],
    })
    await expect(validateModalUsageScope(modal, context)).resolves.toBe(true)
    expect(fetch.mock.calls[0][1]).toEqual({
      modalId: 'modal-a',
      draftModalId: 'drafts.modal-a',
    })
    expect(fetch.mock.calls[0][0]).toContain('references($modalId)')
  })

  it('warns on other sites without double-counting drafts', async () => {
    const {context} = createValidationContext({
      fetchResults: [
        [
          {
            _id: 'page-a',
            _type: 'page',
            title: 'Original',
            site: {_ref: 'site-a'},
            locale: 'en-us',
          },
          {
            _id: 'drafts.page-a',
            _type: 'page',
            title: 'Draft',
            site: {_ref: 'site-b'},
            locale: 'en-us',
          },
        ],
      ],
    })
    await expect(validateModalUsageScope(modal, context)).resolves.toEqual({
      message: expect.stringContaining(
        '1 referring document is assigned to a different Site or Locale',
      ),
      path: ['site'],
    })
  })

  it('warns on locale mismatches in Header navigation CTAs', async () => {
    const {context} = createValidationContext({
      fetchResults: [
        [
          {
            _id: 'header-a',
            _type: 'navigationHeader',
            title: 'Site Header',
            site: {_ref: 'site-a'},
            locale: 'es-us',
          },
        ],
      ],
    })
    await expect(validateModalUsageScope(modal, context)).resolves.toMatchObject({
      message: expect.stringContaining('Header: Site Header'),
      path: ['locale'],
    })
  })
})
