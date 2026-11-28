import {describe, expect, it} from 'vitest'

import {accordionBlockType} from '../accordionBlockType'
import {carouselBlockType} from '../carouselBlockType'
import {formBlockType} from '../formBlockType'
import {gridBlockType} from '../gridBlockType'
import {heroBlockType} from '../heroBlockType'
import {metricsBlockType} from '../metricsBlockType'
import {noticeBlockType} from '../noticeBlockType'
import {singletonReferenceBlockType} from '../singletonReferenceBlockType'
import {tabsBlockType} from '../tabsBlockType'

const headingTitle = [{_type: 'block', children: [{_type: 'span', text: 'Our Patient Resources'}]}]

describe('Page Builder previews', () => {
  it('shows the authored Hero heading and layout', () => {
    const preview = heroBlockType.preview?.prepare?.({
      title: headingTitle,
      layout: 'split',
      media: undefined,
    })
    expect(preview).toMatchObject({title: 'Our Patient Resources', subtitle: 'Hero · Split'})
  })

  it('uses the real Carousel heading path instead of the nonexistent top-level title', () => {
    expect(carouselBlockType.preview?.select?.headingTitle).toBe('heading.title')
    const preview = carouselBlockType.preview?.prepare?.({
      headingTitle,
      layout: 'split-35-65',
      items: [{_key: 'a'}, {_key: 'b'}],
    })
    expect(preview).toMatchObject({
      title: 'Our Patient Resources',
      subtitle: 'Carousel · Split 35 / 65 · 2 items',
    })
  })

  it('identifies single-page and multistep Forms without changing their fields', () => {
    const shared = {title: headingTitle, media: undefined}
    expect(
      formBlockType.preview?.prepare?.({
        ...shared,
        formMode: 'single',
        fields: [{_key: 'one'}, {_key: 'two'}],
        steps: [],
      }),
    ).toMatchObject({subtitle: 'Form · Single-page · 2 fields'})
    expect(
      formBlockType.preview?.prepare?.({
        ...shared,
        formMode: 'stepped',
        fields: [],
        steps: [{_key: 'one'}, {_key: 'two'}, {_key: 'three'}],
      }),
    ).toMatchObject({subtitle: 'Form · Multi-step · 3 steps'})
  })

  it('identifies item-based blocks by type when they have a custom heading', () => {
    expect(
      accordionBlockType.preview?.prepare?.({title: headingTitle, items: [{_key: 'one'}]}),
    ).toMatchObject({title: 'Our Patient Resources', subtitle: 'Accordion · 1 item'})
    expect(
      tabsBlockType.preview?.prepare?.({title: headingTitle, items: [{_key: 'one'}]}),
    ).toMatchObject({subtitle: 'Tabs · 1 tab'})
    expect(
      gridBlockType.preview?.prepare?.({
        title: headingTitle,
        layout: 'split',
        items: [{_key: 'one'}, {_key: 'two'}],
      }),
    ).toMatchObject({subtitle: 'Grid · Split · 2 items'})
    expect(
      metricsBlockType.preview?.prepare?.({
        title: headingTitle,
        variant: 'cards',
        metrics: [{_key: 'one'}],
      }),
    ).toMatchObject({subtitle: 'Metrics · Cards · 1 metric'})
    expect(
      noticeBlockType.preview?.prepare?.({
        title: headingTitle,
        description: [],
        variant: 'warning',
      }),
    ).toMatchObject({subtitle: 'Notice · Warning'})
  })

  it('shows the reusable block type and locale on Singleton references', () => {
    expect(
      singletonReferenceBlockType.preview?.prepare?.({
        title: 'Site-wide Alert',
        key: 'site-alert',
        componentType: 'noticeBlock',
        locale: 'en-us',
      }),
    ).toMatchObject({
      title: 'Site-wide Alert',
      subtitle: 'Reusable · Notice / Callout · en-us · site-alert',
    })
    expect(
      singletonReferenceBlockType.preview?.prepare?.({
        title: undefined,
        key: undefined,
        componentType: undefined,
        locale: undefined,
      }),
    ).toMatchObject({
      title: 'Choose a Singleton',
      subtitle: 'Reusable content · Select a Singleton',
    })
  })

  it('warns that changes to shared content affect every reference', () => {
    expect(
      singletonReferenceBlockType.fields.find((field) => field.name === 'singleton')?.description,
    ).toContain('updates every Page or Blog')
  })
})
