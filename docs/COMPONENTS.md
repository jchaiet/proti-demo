# Page Builder components and Mino UI integration

Editors author sections in Sanity; the Web app queries content, maps it to component props, and renders using Mino UI where applicable. This separates CMS storage from presentational component behavior.

**Current visual approach:** Proti uses deterministic fixture routes (`web/src/app/visual-fixtures/`) with CMS-shaped data (`web/src/visual-fixtures/`). They render the real `BlockRenderer`/Mino adapters without depending on published Sanity content. New independent projects generate approved baselines with `pnpm proti:visual:init`. See [Visual CI](VISUAL_CI.md).

## Current block catalogue

| Block               | Editorial purpose                                                  | Web mapping/rendering                                        |
| ------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------ |
| Hero                | Prominent heading/media/CTA section; multiple layouts/alignment    | `hero.ts` / `BlockRenderer/Hero.tsx`                         |
| Content             | Content + optional media with default/split layouts                | `content.ts` / `Content.tsx`                                 |
| Carousel            | Repeated slide/card experiences                                    | `carousel.ts` / `Carousel.tsx`                               |
| Accordion           | Expand/collapse content groups                                     | `accordion.ts` / `Accordion.tsx`                             |
| Tabs                | Tabbed content                                                     | `tabs.tsx` / `Tabs.tsx`                                      |
| Grid                | Layout for card or image items, optionally split                   | `grid.tsx` / `Grid.tsx`                                      |
| Form                | Editor-configurable forms, including conditional fields/Fieldsets  | `form.tsx` / `Form.tsx`                                      |
| Document List       | Curated or dynamic content with search/filter/sort/paging          | `document-list.ts` / `DocumentList.tsx`                      |
| Notice              | Persistent informational, warning, success or promotional callouts | `notice.tsx` / `Notice.tsx`                                  |
| Metrics             | Static statistics in default, card, or divided layouts             | `metrics.tsx` / `Metrics.tsx`                                |
| Rich Text           | Portable Text body sections                                        | `rich-text.tsx` / `RichText.tsx`                             |
| Poll                | Interactive question and vote behavior                             | `poll.ts` / `Poll.tsx`                                       |
| Singleton Reference | Include reusable authored content                                  | `studio/.../singletonReferenceBlockType.ts`; `BlockRenderer` |

Not every document allows every block: consult `studio/schemaTypes/documents/pageType.ts` and `blogType.ts`. The registry is `studio/schemaTypes/index.ts`.

## Shared heading and block styling

The shared `sectionHeading` object supports structured title/description, including actual heading levels. Placement and typography alignment are separate concerns: an author may align the content area differently from how text is aligned.

`blockStyles` provides semantic authoring controls: vertical padding, background, and content width. The renderer applies them through `web/src/components/BlockRenderer/BlockStyles/`. The values are design-system choices, **not arbitrary CSS**. Mino UI CSS variables can be customized through Web overrides (`web/src/app/mino-overrides.css`).

## CTAs and modals

Use the shared `ctaGroup` object for CTA items, alignment and stack direction where offered. A CTA can target a link or authored Modal. Modal rendering and accessibility behavior live in Web/Mino UI (`ModalRegistry` and UI components): test focus management, Escape dismissal, and background scroll locking after changes. Avoid replacing working modal behavior with manual DOM overlays.

## Grid and cards

Grid accepts image and supported card types (Article, Resource, Testimonial, Full Bleed), along with split/stacked layout options. **Desktop Columns** is the principal authored column count; the responsive renderer handles smaller breakpoints (mobile single column, tablet up to two, subject to the layout).

## Document List behavior

Document List supports manual selection and dynamic lists. Dynamic settings include content types, initial taxonomy constraints, initial sorting, search, visitor filters, optional grouped taxonomy filters, visitor sorting, and loading more results.

**Require Search or Filter** keeps the list in an initial state until the visitor enters a meaningful search or selects an active filter. Its stored field remains `requireSearchQuery` for compatibility. A reset/All choice does not count as an active filter; a completed query with no matches displays the empty state.

Each visitor Filter Group specifies its title, single/multiple selection, allowed Term values, and Any/All semantics **within the group**. Separate groups combine with AND. Sorting offers Relevance, Newest, Oldest, Title A–Z, Title Z–A, plus editor-configured supported custom sorts; arbitrary GROQ is not exposed to editors.

## Mino UI versus Proti ownership

Proti imports UI components using package subpaths such as `mino-ui/blocks/AccordionBlock`. Its Web dependencies declare the **versioned local Mino archive** (`web/mino-ui-0.0.6.tgz` as shipped in v0.7.0), and `web/src/app/globals.css` imports `mino-ui/tokens` before local overrides. A Mino package update must include the correctly versioned tarball, `web/package.json` and the **single root** `pnpm-lock.yaml` updates as needed, and both focused and visual regression tests.

**Prefer Mino UI** for shared styling, layout and interaction fixes that should carry across sites. **Prefer Proti** for mapping Sanity field values, fallback handling, server-side data, and site-specific wrappers. For example, `web/src/components/BlockRenderer/Accordion.tsx` is a thin adapter for Mino's `AccordionBlock`; `web/src/cms/mappers/blocks/accordion.ts` maps stored Sanity items to Mino's `AccordionBlockProps`. Don't fork a Mino component merely to expose another editor control.

## Worked example: add an Accordion editor field

This is a trace through **existing source**, not a request to add a second Accordion implementation. The `multiple` field (allow multiple items open) demonstrates every layer:

1. **Editor field:** `studio/schemaTypes/blocks/accordionBlockType.ts` declares `multiple` as a boolean, with a default. Editor authors see it alongside the Accordion items.
2. **Projection:** `web/src/sanity/fragments/blocks/accordion.ts` includes `multiple` in `ACCORDION_BLOCK_FRAGMENT`; `web/src/sanity/queries/page.ts`, `blog.ts` and `modal.ts` include that fragment when resolving their sections.
3. **CMS type:** `web/src/cms/types/blocks/accordion.ts` declares `multiple?: boolean` in `CmsAccordionBlock` so older documents without the field still work.
4. **Mapping:** `web/src/cms/mappers/blocks/accordion.ts` supplies `accordionProps: { items, multiple: block.multiple ?? true }`, preserving the default when stored content omits it.
5. **Rendering:** `web/src/components/BlockRenderer/index.tsx` dispatches `_type: "accordionBlock"` to the mapper and the existing `Accordion` adapter, which renders Mino's `AccordionBlock`.
6. **Verification:** check Studio field validation and the mapped props in unit tests; then run `pnpm verify:quick` and `pnpm verify:fixtures` for a change that alters UI or behavior. The relevant fixture is `/visual-fixtures/accordion` and its test is `web/e2e/visual-accordion.spec.ts`.

For a **new** field, follow that same chain. Where a field changes layout/interaction, confirm Mino's prop type supports it before adding the editor option. Maintain backwards-compatible defaults for existing documents and do not silently rename stored fields.

## Shipped blocks: Notice and Metrics (v0.7.0)

**Notice / Callout (`noticeBlock`)** is a persistent page section, not a toast or live alert. Add it to a Page, Blog, Singleton, or supported Modal content. Use **Content** (shared `sectionHeading`) for a title and/or description; at least one must be provided. Select **Appearance** (Neutral, Information, Success, Warning, or Promotion), optional decorative icon, Content Alignment, optional CTA Group, and shared Block Styles. Warnings must explain their meaning in text; an icon alone isn't sufficient. The icon has no special alert semantics. For editor steps, see [Editor Guide](EDITOR_GUIDE.md).

**Metrics / Statistics (`metricsBlock`)** is available on Pages, Blogs, and reusable Singletons. Use an optional Section Heading, choose **Default**, **Cards**, or **Divided** Appearance, and set 2, 3 or 4 Desktop Columns (small screens adapt automatically). Add 1–12 metrics; each has a required **Value** and **Label**, and optional **Prefix**, **Suffix**, and Supporting Text. Enter values as **text** so values such as `2M`, `24/7`, and `1,200` remain intact. Avoid entering `%` in both Value and Suffix. Metrics are deliberately static (no count-up animation). For editor steps, see [Editor Guide](EDITOR_GUIDE.md).

The registered data flow for both blocks follows the same chain:

| Layer          | Notice                                         | Metrics                                         |
| -------------- | ---------------------------------------------- | ----------------------------------------------- |
| Studio block   | `studio/schemaTypes/blocks/noticeBlockType.ts` | `studio/schemaTypes/blocks/metricsBlockType.ts` |
| GROQ fragment  | `web/src/sanity/fragments/blocks/notice.ts`    | `web/src/sanity/fragments/blocks/metrics.ts`    |
| CMS type       | `web/src/cms/types/blocks/notice.ts`           | `web/src/cms/types/blocks/metrics.ts`           |
| Mapper         | `web/src/cms/mappers/blocks/notice.tsx`        | `web/src/cms/mappers/blocks/metrics.tsx`        |
| Adapter        | `web/src/components/BlockRenderer/Notice.tsx`  | `web/src/components/BlockRenderer/Metrics.tsx`  |
| Mino component | `mino-ui/blocks/NoticeBlock`                   | `mino-ui/blocks/MetricsBlock`                   |

Both use `sectionHeading` and `blockStyles`; Notice additionally uses `ctaGroup` and `iconPicker`. If changing any block, update schema, relevant GROQ projections, types, mapper and renderer together, then validate the relevant fixture and tests. These are **existing implemented features**, not proposals.

## Conditional Forms (v0.7.0)

On eligible Form fields or Fieldsets, use **Show This Field When…** to set one visibility rule using the exact **Field Name** of an earlier, enabled, unconditional Select, Radio Group, or Checkbox. Choose **Equals**, **Does Not Equal**, or **Contains Selection** (for a multiple Select), and set the _submitted option value_, not the display label. The rule may refer to an earlier step. Conditional chains and references to later or disabled fields are not supported.

When a condition becomes false, the field or Fieldset disappears, hidden answers are cleared, and hidden required fields don't block submission. The published form definition is independently validated server-side: known hidden values are stripped before webhooks receive them; unknown fields or invalid trigger selections are rejected. File Upload remains unavailable. For authoring steps and validation limits, see [Editor Guide](EDITOR_GUIDE.md).

## New block extension checklist

For a future block, add its Studio schema and registry entry, expose it in the intended Page/Blog/Singleton/Modal content arrays, project it in the relevant GROQ queries, add CMS types and mapper, register it in `BlockRenderer`, and add focused tests and a gated visual fixture. Follow the working Notice and Metrics implementations above rather than copying the obsolete hypothetical Notice stub.

**First make the data contract explicit:**

1. Register a schema named `yourBlock` in `studio/schemaTypes/blocks/` and `studio/schemaTypes/index.ts`. Add it only to the document content arrays where editors should use it (`pageType`, `blogType`, `modalType`, or `singletonType`). Do **not** allow Singleton references inside Singletons.
2. Export the matching `YOUR_BLOCK_FRAGMENT` from `web/src/sanity/fragments/blocks/index.ts`. Include that fragment in the Page/Blog/Modal query **for every document type that permits the block**, and in `web/src/sanity/fragments/blocks/singleton.ts` if it is reusable. Project the actual fields and shared `blockStyles`, not just `_type`.
3. Define `CmsYourBlock` in `web/src/cms/types/blocks/`, export it through the block type barrel, and include it in `CmsReusableBlockData` in `web/src/cms/types/block.ts`. Preserve compatibility with existing saved records and optional fields.
4. Add `mapYourBlock` in `web/src/cms/mappers/blocks/` and export it; render the mapped component in `web/src/components/BlockRenderer/index.tsx`. Decide what belongs in Proti adapters versus the reusable Mino UI package. Keep Mino's exported props aligned with the installed `web/mino-ui-*.tgz` package.
5. Run `pnpm proti:blocks:check`, then Studio validation tests, Web mapper/renderer tests, and a gated visual/a11y fixture. The contract command also runs in `pnpm verify:quick` and `pnpm verify:all`.

**What the automated check covers:** Studio block schema registration, document allow-lists, GROQ block discriminator and fragment references, CMS union/type exports, mapper exports/source, and `BlockRenderer` cases. It runs offline and never changes files. It deliberately does **not** prove that every nested CMS field is projected or that component props are correct; TypeScript, mapper unit tests, published-content tests, and visual tests remain essential. The Studio schemas and queries remain the source of truth—there is no manually maintained allow-list in the checker.

## Test and release checklist for component changes

- **Unit/schema:** Run relevant Studio `vitest` validation tests and Web mapper/renderer tests; ensure absent legacy fields do not crash the page.
- **Functional/a11y:** Check keyboard semantics, focus/target sizes when applicable, heading order, meaningful image alt text, and mobile behavior.
- **Visual:** Build with `PROTI_VISUAL_FIXTURES=1` and compare deterministic baselines. Review expected/actual/diff before changing a PNG; never auto-approve in CI.
- **Performance:** Run Lighthouse budgets when images, CSS, font loading, hydration or interactive code changes. Reserve space for images before they load to protect CLS.
- **Deployment:** Build normally with fixtures **disabled**. Publish Sanity schema changes only when the corresponding Web data contract is ready.

The exact property names and supported document block lists are authoritative in the current Studio schemas, not screenshots or older guides. See [Architecture](ARCHITECTURE.md), [Testing](TESTING.md), and [Developer Commands](DEVELOPER_COMMANDS.md).
