/** Default fallback for ordinary published CMS reads. Webhooks remain the
 * primary invalidation mechanism; this interval permits request-triggered
 * refresh after a missed delivery. Not a hard maximum staleness guarantee.
 */
export const PUBLISHED_SANITY_REVALIDATE_SECONDS = 300;

/** Direct published-only readers (SEO, page URLs, redirects, etc.).
 * Keep this out of webhook/dependency-planning queries: those reads need
 * the freshest published state while calculating the invalidation plan.
 */
export const PUBLISHED_SANITY_FETCH_OPTIONS = {
  next: {
    revalidate: PUBLISHED_SANITY_REVALIDATE_SECONDS,
  },
} as const;
