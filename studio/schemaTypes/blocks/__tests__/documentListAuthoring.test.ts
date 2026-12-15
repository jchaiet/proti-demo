import {describe, expect, it} from 'vitest'

import {documentListBlockType} from '../documentListBlockType'

type Field = {
  name: string
  hidden?: boolean | ((context: {parent?: Record<string, unknown>}) => boolean)
  description?: string
}

const fields = documentListBlockType.fields as Field[]

function hidden(name: string, parent: Record<string, unknown>): boolean {
  const condition = fields.find((field) => field.name === name)?.hidden
  return typeof condition === 'function' ? condition({parent}) : condition === true
}

describe('Document List authoring clarity', () => {
  it('keeps manual cards and dynamic scope controls separate without changing saved fields', () => {
    expect(hidden('documents', {sourceMode: 'manual'})).toBe(false)
    expect(hidden('documents', {sourceMode: 'dynamic'})).toBe(true)
    expect(hidden('dynamicContentTypes', {sourceMode: 'manual'})).toBe(true)
    expect(hidden('dynamicContentTypes', {sourceMode: 'dynamic'})).toBe(false)
    expect(hidden('dynamicSort', {sourceMode: 'manual'})).toBe(true)
    expect(hidden('dynamicSort', {sourceMode: 'dynamic'})).toBe(false)
  })

  it('keeps search and visitor sorting available in either source mode', () => {
    for (const mode of ['manual', 'dynamic']) {
      expect(hidden('enableSearch', {sourceMode: mode})).toBe(false)
      expect(hidden('enableSorting', {sourceMode: mode})).toBe(false)
    }
    expect(hidden('itemsPerPage', {enablePagination: false})).toBe(true)
    expect(hidden('itemsPerPage', {enablePagination: true})).toBe(false)
  })

  it('exposes SEO visibility only for Dynamic Document Lists', () => {
    expect(hidden('respectSeoVisibility', {sourceMode: 'manual'})).toBe(true)
    expect(hidden('respectSeoVisibility', {sourceMode: 'dynamic'})).toBe(false)
    expect(fields.find((field) => field.name === 'respectSeoVisibility')).toMatchObject({
      initialValue: false,
    })
  })

  it('previews a heading and explicitly identifies manual or dynamic mode', () => {
    const headingTitle = [{_type: 'block', children: [{_type: 'span', text: 'Research Library'}]}]
    const manual = documentListBlockType.preview?.prepare?.({
      headingTitle,
      sourceMode: 'manual',
      documents: [{_key: 'a'}, {_key: 'b'}],
      dynamicContentTypes: [],
      dynamicTaxonomy: [],
    })
    expect(manual).toMatchObject({title: 'Research Library', subtitle: 'Manual · 2 items'})

    const dynamic = documentListBlockType.preview?.prepare?.({
      headingTitle,
      sourceMode: 'dynamic',
      dynamicContentTypes: ['page', 'blog'],
      dynamicTaxonomy: [],
      documents: [],
    })
    expect(dynamic).toMatchObject({title: 'Research Library', subtitle: 'Dynamic · page, blog'})
  })

  it('explains how Dynamic scope differs from visitor filters', () => {
    expect(fields.find((field) => field.name === 'dynamicTaxonomy')?.description).toContain(
      'visitor-selectable',
    )
    expect(fields.find((field) => field.name === 'dynamicLimit')?.description).toContain(
      'Items Per Page',
    )
  })
})
