import {describe, expect, it} from 'vitest'

import {
  hasLinkDestination,
  linkDestinationIssue,
  validateNavigationItemDestination,
  validateRequiredLink,
  validateLinkTypeSelection,
} from '../linkDestination'

describe('link destination validation', () => {
  const complete = [
    {type: 'internal', internalPage: {_ref: 'page-a'}},
    {type: 'external', externalUrl: 'https://example.com'},
    {type: 'email', email: 'hi@example.com'},
    {type: 'phone', phone: '+1 555 123 4567'},
    {type: 'anchor', anchor: 'overview'},
  ]

  it('accepts empty optional links and explicit No Link', () => {
    expect(validateLinkTypeSelection(undefined, undefined)).toBe(true)
    expect(validateLinkTypeSelection(undefined, {_type: 'link', openInNewTab: false})).toBe(true)
    expect(validateLinkTypeSelection('none', {externalUrl: 'https://example.com'})).toBe(true)
    expect(validateRequiredLink(undefined)).not.toBe(true)
    expect(validateRequiredLink({type: 'none'})).not.toBe(true)
  })

  it('requires a type when a destination has been entered', () => {
    expect(validateLinkTypeSelection(undefined, {externalUrl: 'https://example.com'})).toBe(
      'Choose a Link Type.',
    )
    expect(validateLinkTypeSelection('unknown', {})).toBe('Choose a valid Link Type.')
    for (const link of complete) {
      expect(validateLinkTypeSelection(link.type, link)).toBe(true)
    }
  })

  it('requires a target value for each supported link type', () => {
    for (const link of complete) {
      expect(hasLinkDestination(link)).toBe(true)
      expect(validateRequiredLink(link)).toBe(true)
    }
  })

  it.each([
    [{type: 'internal'}, 'Select an Internal Page.'],
    [{type: 'external', externalUrl: '   '}, 'Enter an External URL.'],
    [{type: 'email'}, 'Enter an Email Address.'],
    [{type: 'phone'}, 'Enter a Phone Number.'],
    [{type: 'anchor'}, 'Enter an Anchor.'],
  ] as const)('rejects a missing selected target', (link, error) => {
    expect(hasLinkDestination(link)).toBe(false)
    expect(linkDestinationIssue(link)).toBe(error)
    expect(validateRequiredLink(link)).toBe(error)
  })

  it('does not mistake stale hidden values for the selected destination', () => {
    expect(hasLinkDestination({type: 'external', internalPage: {_ref: 'page-a'}})).toBe(false)
    expect(hasLinkDestination({type: 'none', externalUrl: 'https://example.com'})).toBe(false)
    expect(hasLinkDestination({type: 'unknown', externalUrl: 'https://example.com'})).toBe(false)
  })

  it('preserves consumer-specific messages for absent and legacy no-link values', () => {
    expect(validateRequiredLink({type: 'none'})).toBe('Link must have a destination.')
    expect(validateRequiredLink({type: 'none'}, 'CTA must have a destination.')).toBe(
      'CTA must have a destination.',
    )
  })

  it('allows a top-level Navigation Item to be dropdown-only', () => {
    expect(validateNavigationItemDestination({link: {type: 'none'}, children: [{_key: 'a'}]})).toBe(
      true,
    )
  })

  it('requires an active destination in Link mode', () => {
    expect(validateNavigationItemDestination({mode: 'link', link: {type: 'internal'}})).toBe(
      'Complete the Link destination: Select an Internal Page.',
    )
    expect(validateNavigationItemDestination({mode: 'link', children: [{_key: 'a'}]})).toBe(
      'Add a Link destination.',
    )
    expect(validateNavigationItemDestination({mode: 'link', link: complete[0]})).toBe(true)
  })

  it('validates only the active Header navigation branch', () => {
    expect(
      validateNavigationItemDestination({
        mode: 'dropdown',
        children: [{}],
        link: {type: 'internal'},
      }),
    ).toBe(true)
    expect(
      validateNavigationItemDestination({
        mode: 'mega',
        megaMenu: {sections: [{}]},
        link: {type: 'internal'},
      }),
    ).toBe(true)
    expect(validateNavigationItemDestination({mode: 'dropdown', link: complete[1]})).toBe(
      'Add at least one Dropdown Item.',
    )
  })

  it('accepts legacy child-only navigation and preserves its incomplete fallback', () => {
    expect(validateNavigationItemDestination({children: [{}]})).toBe(true)
    expect(validateNavigationItemDestination({link: {type: 'none'}})).toBe(
      'Add a Link or at least one Dropdown Item.',
    )
  })
})
