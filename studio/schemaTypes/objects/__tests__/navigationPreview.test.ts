import {describe, expect, it} from 'vitest'

import {describeNavigationLink, navigationLinkPreviewSelection} from '../navigationLinkPreview'
import {navigationItemType} from '../navigationItemType'
import {navigationSubItemType} from '../navigationSubItemType'
import {footerLinkType} from '../footerLinkType'
import {navigationSocialLinkType} from '../navigationSocialLinkType'
import {linkType} from '../linkType'

type Prepared = {title?: string; subtitle?: string}
type Preview = {
  select: Record<string, string>
  prepare: (input: Record<string, unknown>) => Prepared
}
const preview = (schema: {preview?: unknown}): Preview => schema.preview as Preview

const selected = {
  linkType: 'internal',
  internalTitle: 'About Us',
  internalRef: 'page-a',
}

describe('Navigation preview UX', () => {
  it('describes each destination without displaying internal IDs', () => {
    expect(describeNavigationLink({type: 'internal', internalTitle: 'About Us'})).toBe(
      'Page: About Us',
    )
    expect(describeNavigationLink({type: 'external', externalUrl: 'https://example.com'})).toBe(
      'External URL: https://example.com',
    )
    expect(describeNavigationLink({type: 'email', email: 'hello@example.com'})).toBe(
      'Email: hello@example.com',
    )
    expect(describeNavigationLink({type: 'phone', phone: '+1 555 123 4567'})).toContain('Phone:')
    expect(describeNavigationLink({type: 'anchor', anchor: 'learn'})).toBe('Anchor: #learn')
  })

  it('distinguishes a missing target from an unresolved referenced title', () => {
    expect(describeNavigationLink({type: 'internal'})).toBe('Choose an Internal Page')
    expect(describeNavigationLink({type: 'internal', internalRef: 'page-a'})).toBe(
      'Page title unavailable — check reference',
    )
    expect(describeNavigationLink({type: 'none'})).toContain('Legacy No Link')
  })

  it('selects the correct nested Link fields in reusable navigation objects', () => {
    for (const schema of [
      footerLinkType,
      navigationSubItemType,
      navigationSocialLinkType,
      navigationItemType,
    ]) {
      expect(preview(schema).select).toMatchObject(navigationLinkPreviewSelection)
    }
  })

  it('renders meaningful Footer and dropdown link previews', () => {
    expect(
      preview(footerLinkType).prepare({title: 'Company', ...selected, badge: 'New'}),
    ).toMatchObject({title: 'Company', subtitle: 'Page: About Us • Badge: New'})
    expect(
      preview(navigationSubItemType).prepare({
        title: 'Careers',
        linkType: 'external',
        externalUrl: 'https://example.com/jobs',
      }).subtitle,
    ).toBe('External URL: https://example.com/jobs')
    expect(
      preview(navigationSocialLinkType).prepare({
        title: 'Social',
        linkType: 'external',
        externalUrl: 'https://example.com',
      }).subtitle,
    ).toBe('External URL: https://example.com')
  })

  it('ignores stale hidden children when rendering an explicit top-level Link preview', () => {
    expect(
      preview(navigationItemType).prepare({
        title: 'Services',
        mode: 'link',
        children: [{_key: 'old'}],
        linkType: 'external',
        externalUrl: 'https://example.com',
      }).subtitle,
    ).toBe('Link • External URL: https://example.com')
  })

  it('renders active dropdown and mega counts (including legacy dropdowns)', () => {
    expect(
      preview(navigationItemType).prepare({title: 'Services', mode: 'dropdown', children: [{}, {}]})
        .subtitle,
    ).toBe('Dropdown • 2 items')
    expect(
      preview(navigationItemType).prepare({
        title: 'Services',
        mode: 'mega',
        megaMenu: {sections: [{}, {}]},
        children: [{}],
      }).subtitle,
    ).toBe('Mega Menu • 2 sections')
    expect(preview(navigationItemType).prepare({title: 'Services', children: [{}]}).subtitle).toBe(
      'Dropdown • 1 item',
    )
  })

  it('identifies missing internal Page destinations in the shared Link preview', () => {
    expect(preview(linkType).select.internalRef).toBe('internalPage._ref')
    expect(preview(linkType).prepare({type: 'internal', internalRef: 'deleted-page'}).title).toBe(
      'Page title unavailable — check reference',
    )
  })
})
