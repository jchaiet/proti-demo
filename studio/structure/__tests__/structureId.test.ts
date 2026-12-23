import {describe, expect, it} from 'vitest'

import {structureId} from '../structureId'

describe('Studio pane IDs', () => {
  it('preserves the existing allowed characters and replaces each other character', () => {
    expect(structureId('Site_1-en-us')).toBe('Site_1-en-us')
    expect(structureId('drafts.foo/bar:en us')).toBe('drafts-foo-bar-en-us')
    expect(structureId('a..b')).toBe('a--b')
    expect(structureId('')).toBe('')
  })
})
