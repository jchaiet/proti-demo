/** Preview projection shared by Header, Footer, and nested navigation items. */
export type NavigationLinkPreview = {
  type?: string
  internalTitle?: string
  internalRef?: string
  externalUrl?: string
  email?: string
  phone?: string
  anchor?: string
}

/**
 * Keep reference resolution failures distinguishable from an unselected target.
 * These labels are advisory; validation still owns whether a link is publishable.
 */
export function describeNavigationLink(link: NavigationLinkPreview): string {
  switch (link.type) {
    case 'internal':
      if (link.internalTitle?.trim()) return `Page: ${link.internalTitle.trim()}`
      return link.internalRef?.trim()
        ? 'Page title unavailable — check reference'
        : 'Choose an Internal Page'
    case 'external':
      return link.externalUrl?.trim()
        ? `External URL: ${link.externalUrl.trim()}`
        : 'Enter an External URL'
    case 'email':
      return link.email?.trim() ? `Email: ${link.email.trim()}` : 'Enter an Email Address'
    case 'phone':
      return link.phone?.trim() ? `Phone: ${link.phone.trim()}` : 'Enter a Phone Number'
    case 'anchor':
      return link.anchor?.trim() ? `Anchor: #${link.anchor.trim()}` : 'Enter an Anchor'
    case 'none':
      return 'Legacy No Link — choose a destination'
    default:
      return 'Choose a Link destination'
  }
}

/** Paths supplied as `preview.select` values on objects containing a `link`. */
export const navigationLinkPreviewSelection = {
  linkType: 'link.type',
  internalTitle: 'link.internalPage.title',
  internalRef: 'link.internalPage._ref',
  externalUrl: 'link.externalUrl',
  email: 'link.email',
  phone: 'link.phone',
  anchor: 'link.anchor',
} as const

export function describeSelectedNavigationLink(selected: {
  linkType?: string
  internalTitle?: string
  internalRef?: string
  externalUrl?: string
  email?: string
  phone?: string
  anchor?: string
}): string {
  return describeNavigationLink({...selected, type: selected.linkType})
}
