import {describe, expect, it} from 'vitest'

import {
  BLOCK_TYPE_LABELS,
  blockTypeLabel,
  singletonListTitle,
  singletonPreviewDetails,
} from '../blockPreview'

describe('reusable component labels', () => {
  it('covers all Page Builder Singleton component types, including Notice and Metrics', () => {
    expect(Object.keys(BLOCK_TYPE_LABELS).sort()).toEqual([
      'accordionBlock',
      'carouselBlock',
      'contentBlock',
      'documentListBlock',
      'formBlock',
      'gridBlock',
      'heroBlock',
      'metricsBlock',
      'noticeBlock',
      'pollBlock',
      'richTextBlock',
      'tabsBlock',
    ])
    expect(blockTypeLabel('noticeBlock')).toBe('Notice / Callout')
    expect(blockTypeLabel('metricsBlock')).toBe('Metrics / Statistics')
  })

  it('degrades gracefully for an unknown or incomplete component type', () => {
    expect(blockTypeLabel('customBlock')).toBe('customBlock')
    expect(blockTypeLabel(undefined)).toBe('Component')
    expect(blockTypeLabel('')).toBe('Component')
  })

  it('includes Site, Locale, type, and key in the reusable document context', () => {
    expect(
      singletonPreviewDetails({
        componentType: 'noticeBlock',
        site: 'Example Website',
        locale: 'en-us',
        key: 'urgent-alert',
      }),
    ).toBe('Notice / Callout · Example Website · en-us · urgent-alert')
  })

  it('does not print undefined, null, or blank values in previews', () => {
    expect(singletonPreviewDetails({componentType: 'heroBlock', key: ''})).toBe('Hero')
    expect(singletonPreviewDetails({})).toBe('')
    expect(singletonListTitle({title: 'Global CTA', componentType: 'contentBlock'})).toBe(
      'Global CTA · Content Block',
    )
    expect(singletonListTitle({title: '', componentType: 'metricsBlock', key: 'facts'})).toBe(
      'Untitled Singleton · Metrics / Statistics · facts',
    )
  })
})
