import {readFileSync} from 'node:fs'
import {describe, expect, it} from 'vitest'

const source = readFileSync(new URL('../modalSection.ts', import.meta.url), 'utf8')
const studioConfig = readFileSync(new URL('../../sanity.config.ts', import.meta.url), 'utf8')

describe('Modal management structure', () => {
  it('registers the site/locale-scoped template used by the Modal list and Create action', () => {
    expect(source).toContain("S.initialValueTemplateItem('modal-scoped', {siteId, locale})")
    expect(source).toContain("{type: 'modal', template: 'modal-scoped'}")

    const registration = studioConfig.match(
      /id: 'modal-scoped',[\s\S]*?(?=\n      \{\n        id: '|\n    \],)/,
    )?.[0]
    expect(registration).toBeDefined()
    expect(registration).toContain("schemaType: 'modal'")
    expect(registration).toContain("{name: 'siteId', type: 'string'}")
    expect(registration).toContain("{name: 'locale', type: 'string'}")
    expect(registration).toContain("site: {_type: 'reference', _ref: siteId}")
    expect(registration).toMatch(/\n          locale,/)
  })

  it('uses a plain list item for management so Sanity does not preview a fake document ID', () => {
    const entry = source.match(
      /sorted\.map\(\(modal\) => \{[\s\S]*?modalPane\(S, context, modalId, siteId, locale\)\)/,
    )?.[0]
    expect(entry).toBeDefined()
    expect(entry).toContain('S.listItem()')
    expect(entry).toContain('modalListTitle(modal)')
    expect(entry).not.toContain('S.documentListItem()')
    expect(entry).not.toContain(".schemaType('modal')")
  })

  it('uses actual document IDs for Edit and Used On entries', () => {
    expect(source).toContain(".child(S.document().schemaType('modal').documentId(cleanModalId))")
    expect(source).toMatch(/S\.documentListItem\(\)\s*\.id\(usageId\)/)
    expect(source).toContain('.documentId(usageId)')
    expect(source).toContain('modalUsageBreakdown(counts)')
  })

  it('queries all stored references and listens for updates', () => {
    expect(source).toContain('MODAL_USAGE_PREDICATE')
    expect(source).toContain("perspective: 'drafts'")
    expect(source).toContain('modalId: cleanModalId, draftModalId')
  })
})
