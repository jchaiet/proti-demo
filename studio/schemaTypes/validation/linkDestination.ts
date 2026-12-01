type LinkValue = {
  type?: string
  internalPage?: {_ref?: string}
  externalUrl?: string
  email?: string
  phone?: string
  anchor?: string
}

type NavigationItemValue = {
  link?: unknown
  children?: unknown[]
  mode?: string
  megaMenu?: {sections?: unknown[]}
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

/** Empty optional Link objects may contain Sanity metadata or default UI flags. */
export function validateLinkTypeSelection(value: unknown, parent: unknown): true | string {
  if (
    typeof value === 'string' &&
    ['none', 'internal', 'external', 'email', 'phone', 'anchor'].includes(value)
  ) {
    return true
  }
  if (value !== undefined && value !== null && value !== '') return 'Choose a valid Link Type.'
  const link = parent as LinkValue | undefined
  if (
    [link?.internalPage?._ref, link?.externalUrl, link?.email, link?.phone, link?.anchor].some(
      hasText,
    )
  ) {
    return 'Choose a Link Type.'
  }
  return true
}

/** Only the selected destination type is active; stale hidden values do not count. */
export function linkDestinationIssue(value: unknown): string | undefined {
  const link = value as LinkValue | null | undefined
  switch (link?.type) {
    case 'internal':
      return hasText(link.internalPage?._ref) ? undefined : 'Select an Internal Page.'
    case 'external':
      return hasText(link.externalUrl) ? undefined : 'Enter an External URL.'
    case 'email':
      return hasText(link.email) ? undefined : 'Enter an Email Address.'
    case 'phone':
      return hasText(link.phone) ? undefined : 'Enter a Phone Number.'
    case 'anchor':
      return hasText(link.anchor) ? undefined : 'Enter an Anchor.'
    default:
      // Includes unconfigured, legacy `none`, and invalid Link Types.
      return 'Link must have a destination.'
  }
}

/** An authored destination must have both a supported type and its target value. */
export function hasLinkDestination(value: unknown): boolean {
  return linkDestinationIssue(value) === undefined
}

/** Shared required-link validator for Footer, dropdown, Mega Menu, CTAs and social links. */
export function validateRequiredLink(
  value: unknown,
  message = 'Link must have a destination.',
): true | string {
  const issue = linkDestinationIssue(value)
  if (!issue) return true
  return issue === 'Link must have a destination.' ? message : issue
}

/**
 * Explicit Header modes only validate their active branch. Legacy items without
 * a mode retain the original link-or-children fallback.
 */
export function validateNavigationItemDestination(value: unknown): true | string {
  if (!value) return true
  const item = value as NavigationItemValue

  if (item.mode === 'mega') {
    return (item.megaMenu?.sections?.length ?? 0) > 0
      ? true
      : 'Add a Mega Menu with at least one section.'
  }
  if (item.mode === 'dropdown') {
    return (item.children?.length ?? 0) > 0 ? true : 'Add at least one Dropdown Item.'
  }
  if (item.mode === 'link') {
    const result = validateRequiredLink(item.link)
    return result === true
      ? true
      : result === 'Link must have a destination.'
        ? 'Add a Link destination.'
        : `Complete the Link destination: ${result}`
  }

  if (hasLinkDestination(item.link) || (item.children?.length ?? 0) > 0) return true
  return 'Add a Link or at least one Dropdown Item.'
}
