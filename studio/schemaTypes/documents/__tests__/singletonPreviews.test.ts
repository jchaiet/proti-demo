import {describe, expect, it} from 'vitest'

import {singletonType} from '../singletonType'

describe('Singleton previews and authoring guidance', () => {
  it('shows component type, Site, Locale, and key in its preview', () => {
    expect(
      singletonType.preview?.prepare?.({
        title: 'Site-wide Alert',
        key: 'site-alert',
        site: 'Example Website',
        locale: 'en-us',
        componentType: 'noticeBlock',
      }),
    ).toMatchObject({
      title: 'Site-wide Alert',
      subtitle: 'Notice / Callout · Example Website · en-us · site-alert',
    })
  })

  it('shows Metrics without exposing its raw Sanity type', () => {
    const preview = singletonType.preview?.prepare?.({
      title: 'Global Stats',
      key: 'stats',
      site: 'Example Website',
      locale: 'es-us',
      componentType: 'metricsBlock',
    })
    expect(preview?.subtitle).toContain('Metrics / Statistics')
    expect(preview?.subtitle).not.toContain('metricsBlock')
  })

  it('preserves stored fields and explains cross-page reuse', () => {
    expect(singletonType.fields.map(({name}) => name)).toEqual([
      'title',
      'key',
      'component',
      'site',
      'locale',
    ])
    expect(singletonType.fields.find(({name}) => name === 'component')?.description).toContain(
      'updates',
    )
    expect(singletonType.validation).toBeTypeOf('function')
    expect(singletonType.fields.find(({name}) => name === 'site')?.description).toContain('Used On')
    expect(singletonType.fields.find(({name}) => name === 'locale')?.description).toContain(
      'Used On',
    )
  })
})
