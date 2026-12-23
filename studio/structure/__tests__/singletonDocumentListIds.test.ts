import {readFileSync} from 'node:fs'
import {describe, expect, it} from 'vitest'

// A navigation item with a custom management pane should be S.listItem(),
// not S.documentListItem(), which tries to load a document-status preview.
// Direct document actions (Edit and Used On pages/blogs) must keep real IDs.
const source = readFileSync(new URL('../singletonSection.ts', import.meta.url), 'utf8')

describe('Singleton structure document identity', () => {
  it('uses a navigation list item for the Singleton management pane, not a document preview', () => {
    const singletonEntries = source.match(
      /sortedSingletons\.map\([\s\S]*?\.child\(\(\) => singletonPane\([^\n]*\)\)/,
    )?.[0]
    expect(singletonEntries).toBeDefined()
    expect(singletonEntries).toMatch(
      /S\.listItem\(\)\s*\.id\(`singleton-\$\{structureId\(singletonId\)\}`\)/,
    )
    expect(singletonEntries).not.toMatch(/return S\.documentListItem\(\)/)
    expect(singletonEntries).not.toContain(".schemaType('singleton')")
    expect(singletonEntries).toContain('.title(singletonListTitle(singleton))')
    expect(singletonEntries).toContain('singletonPane(S, context, singletonId, siteId, locale)')
  })

  it('retains the real document ID for the explicit Edit action', () => {
    const editPane = source.match(
      /\.id\(`edit-singleton-[\s\S]*?\.documentId\(cleanSingletonId\)\)/,
    )?.[0]
    expect(editPane).toBeDefined()
    expect(editPane).toContain(".schemaType('singleton')")
    expect(editPane).toContain('.documentId(cleanSingletonId)')
  })

  it('uses the real Page/Blog ID for Used On document previews', () => {
    const usageEntries = source.match(
      /const usageItems = usages\.map\([\s\S]*?\.child\(S\.document\(\)\.schemaType\(usage\._type\)\.documentId\(usageId\)\)/,
    )?.[0]
    expect(usageEntries).toBeDefined()
    expect(usageEntries).toMatch(/S\.documentListItem\(\)\s*\.id\(usageId\)/)
    expect(usageEntries).toContain('.documentId(usageId)')
  })
})
