/**
 * Editor-facing component labels, shared between Singleton previews and
 * the Site/Locale navigation. These do not affect stored document values.
 */
export const BLOCK_TYPE_LABELS: Readonly<Record<string, string>> = {
  accordionBlock: 'Accordion',
  carouselBlock: 'Carousel',
  contentBlock: 'Content Block',
  documentListBlock: 'Document List',
  formBlock: 'Form',
  gridBlock: 'Grid',
  heroBlock: 'Hero',
  metricsBlock: 'Metrics / Statistics',
  noticeBlock: 'Notice / Callout',
  pollBlock: 'Poll',
  richTextBlock: 'Rich Text',
  tabsBlock: 'Tabs',
}

export function blockTypeLabel(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return 'Component'
  return BLOCK_TYPE_LABELS[value] ?? value
}

/** Subtitle for a Singleton document or reference preview. */
export function singletonPreviewDetails({
  componentType,
  site,
  locale,
  key,
}: {
  componentType?: unknown
  site?: unknown
  locale?: unknown
  key?: unknown
}): string {
  const details = [
    componentType ? blockTypeLabel(componentType) : undefined,
    site,
    locale,
    key,
  ].filter((part): part is string => typeof part === 'string' && part.trim().length > 0)

  return details.join(' · ')
}

/** Label used in the Site → Locale → Singletons navigation list. */
export function singletonListTitle({
  title,
  componentType,
  key,
}: {
  title?: unknown
  componentType?: unknown
  key?: unknown
}): string {
  const name = typeof title === 'string' && title.trim() ? title : 'Untitled Singleton'
  const details = singletonPreviewDetails({componentType, key})
  return details ? `${name} · ${details}` : name
}
