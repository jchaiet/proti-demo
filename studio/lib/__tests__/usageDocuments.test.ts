import {describe, expect, it} from 'vitest'

import {summarizeModalUsages} from '../modalUsage'
import {summarizeSingletonUsages, type SingletonUsageDocument} from '../singletonUsage'

describe('draft-aware usage summaries', () => {
  it('uses _originalId to prefer a draft even when the perspective exposes a published ID', () => {
    const published: SingletonUsageDocument = {
      _id: 'page-a',
      _type: 'page',
      title: 'Published',
      site: {_ref: 'site-a'},
      locale: 'en-us',
    }
    const draft = {
      ...published,
      _originalId: 'drafts.page-a',
      title: 'Draft',
      site: {_ref: 'drafts.site-a'},
      locale: 'es-us',
    }

    for (const documents of [
      [published, draft],
      [draft, published],
    ]) {
      for (const summarize of [summarizeModalUsages, summarizeSingletonUsages]) {
        const result = summarize(documents, 'site-a', 'en-us')
        expect(result.usages).toEqual([draft])
        expect(result.outOfScope).toEqual([draft])
        expect(summarize(documents, 'drafts.site-a', 'es-us').outOfScope).toEqual([])
      }
    }
  })
})
