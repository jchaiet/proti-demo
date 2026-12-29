> Historical starter development record. For current operational instructions, use the active guides in the parent documentation directory.

# Frontend bundle analysis (v0.9.0, Batch 3D.1)

## Decision

Measure before changing component boundaries. Preserve server-rendered content,
accessibility, keyboard/focus behavior, localized routing and editorial preview.
This batch adds opt-in diagnostics only. No runtime, CSS, dependency, source-map,
Lighthouse budget or caching changes. The module analyzer is already available
in Next.js 16.1+; Proti's reconstructed package manifest pins 16.4.5.

## Existing evidence

Batch 3A recorded 41 build JS files (1,766,838 raw bytes, 571,454 gzip bytes,
491,556 Brotli bytes) and about 194.6 KiB first-party JS over 14 homepage resource
entries on desktop/mobile. Largest observed homepage chunks were 71.9 and
35.1 KiB. These are historical measurements, not new measurements for 3D.1.
Build-wide file sizes are not per-route downloads; an unrequested large chunk
is not evidence of a homepage bottleneck. Keep the old measurement utility for
comparison because the new sampler has slightly different resource accounting.

## Source audit and investigation priorities

The supplied source archives plus the earlier batch overlays were reviewed;
installed dependencies, the local Mino UI tarball and compiled build are absent.
The source identifies candidates, not measured module byte contributions.

| Existing boundary                                                                                          | Observation                                                                                                                         | Next action                                                                                                           |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `src/app/layout.tsx`                                                                                       | Imports `PreviewTools` on the server only for Draft Mode (except fixtures); `HtmlLanguageSync` remains a client boundary            | Check anonymous first-load resources and analyzer import chains; do not remove locale synchronization or draft gating |
| `src/components/BlockRenderer/Hero.tsx`, `HeroActions.tsx`, `RichText.tsx`, `RichTextLink.tsx`             | Server rendering with narrower interactive actions/links is already implemented                                                     | Preserve SSR and LCP; verify actual Mino package boundaries                                                           |
| `FormLazy.tsx`, `PollLazy.tsx`, `DocumentListLazy.tsx`                                                     | Client `next/dynamic` wrappers preserve SSR                                                                                         | Check whether separate chunks download only when needed; do not convert to `ssr: false`                               |
| `Content.tsx`, `Metrics.tsx`, `Notice.tsx`, `Grid.tsx`, `Accordion.tsx`, `Tabs.tsx`, `Carousel.tsx`        | Client wrappers around Mino subpath imports                                                                                         | Identify which wrappers actually require browser code; inspect installed Mino exports and test before changing        |
| `src/components/SiteLayout/SiteHeader.tsx`, `HeaderUtilities/HeaderUtilities.tsx`                          | Global interactive navigation/language/search controls                                                                              | Profile navigation separately; preserve keyboard and mobile focus behavior                                            |
| `src/components/Author/AuthorTemplate.tsx`, `src/components/Blog/BlogHero.tsx`                             | Broad client boundaries; Author imports `react-icons/fa6` and rich text                                                             | Inspect actual module contributions and potential narrower islands                                                    |
| `src/components/ModalRegistry/ModalRegistry.tsx`, `ModalRegistryClient.tsx`, `src/sanity/queries/modal.ts` | Every SiteLayout renders registry; queries all Site/locale modals and constructs block content passed to client even when none open | Prioritize 3D.3 payload and render audit; preserve event-based opening, SSR/preview, focus and existing authoring     |
| `src/app/globals.css`                                                                                      | Global Mino tokens and overrides                                                                                                    | Separate CSS analysis in later asset work; not part of JS reduction                                                   |

Mino imports already use component-level paths (e.g. `mino-ui/core/Modal`,
`mino-ui/blocks/ContentBlock`). This alone does not prove tree shaking; inspect
actual packaged code, React peer dependency externalization and module graph.
A client directive does not prove a given component ships on every CMS page.

## A. Collect actual first-load route resources

From the repository root, stop any dev/fixture server and build the normal CMS
application (retain the installed dependencies and correct local env):

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 pnpm --dir web start
```

In another terminal:

```bash
node web/scripts/performance-bundle-audit.mjs \
  --base-url http://localhost:3000 \
  --path / --path /search --path '/search?q=first' \
  --samples 3 --profile both \
  --json-out /tmp/proti-3d1-bundles.json
```

Add real, published, nonredirecting paths for a normal Page, Blog, Author,
Taxonomy, secondary locale (e.g. `/es-us` if published), interactive page and a
page with an authored modal trigger. No form submission, poll vote or modal
interaction is performed. If a page type is unavailable, record the gap. Use
only public paths and non-sensitive search terms. `--profile desktop|mobile|both`,
`--samples 1..10`, `--settle-ms 0..10000` (default 2000), and `--static-dir` are
optional; the default static directory is relative to the Web scripts, not cwd.
The server must serve the same local production build as the inventory. Do not
run against an unrelated deployed build. A name match is not byte identity.

The report includes build inventory and raw/gzip/Brotli bytes, first-party JS
resource entries and unique pathnames, transfer/encoded/decoded bytes, zero
transfer counts, largest chunks per sample, matched build filenames, median
raw-byte totals, third-party script resource counts by origin only, and observed
route overlap by profile. Script timing entries or `.js`/`.mjs` resources count;
this includes preloads and not necessarily executed JS. Same-path resources are
grouped, query strings stripped from resource names. Fresh anonymous Chromium
contexts block service workers. Transfer bytes include HTTP headers and may be
zero for reused resources. Decoded bytes are not transferred bytes. The mobile
profile changes viewport/device flags, not CPU/network throttling. Observation
ends at load plus the fixed settle interval; pending/later or inline JS, workers,
client-side navigation and interaction costs are not measured. Third-party sizes
are not assumed from restricted timing data. Reports contain requested route
paths and script pathnames but no response bodies or source maps.

The command rejects non-200/non-HTML navigations, changed final URLs, first-party
script failures seen within the observation window, empty first-party JS results,
resource timing overflow and unmatched Next.js static chunk names. It does not
prove absence of all JS errors or unused code. Overlap compares union of names
across samples, not true module sharing or guaranteed cache reuse.

## B. Attribute modules using the installed Next.js analyzer

After the route report is collected, stop the app server. Run from root:

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web exec next experimental-analyze --port 4000
```

Open the local analyzer URL printed by Next.js. Filter to client JavaScript,
select the CMS catch-all route (`/[[...path]]` in the filesystem), inspect the
largest modules and import chains. Also inspect the root layout and preview
module import chains as available in the analyzer. All CMS page types share the
catch-all filesystem route: its graph can include modules not actually fetched
on a given authored URL. Cross-check the browser report before concluding that a
module is shipped on first load. Use the module size mode displayed in the UI
and label it; do not add its values to network bytes. Investigate React/Next,
Mino UI, `next-sanity` / visual editing, Portable Text, `react-icons` / `lucide-react`,
application code and repeated package copies. Only attribute modules supported
by the analyzer; ambiguous cases stay unknown. Browser coverage in DevTools
(optional, same page/profile) is a separate observation of executed ranges, not
proof that unused code can be safely removed.

Optional offline artifact instead of the interactive server:

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web exec next experimental-analyze --output
```

Output is `.next/diagnostics/analyze` under Web. Keep the output local, outside
version control and deployment; module graphs can reveal internal paths/code.
Do not upload the whole report by default. Share sanitized screenshots of the
client treemap and top import chains, or a short table of module, reported size,
size mode, and importing component. If the experimental command fails, record
its output; do not switch bundlers or add analyzer packages just for this batch.
See official Next.js docs: https://nextjs.org/docs/app/guides/package-bundling
and https://nextjs.org/docs/app/api-reference/cli/next.

## Acceptance and follow-up

```bash
node --test web/scripts/performance-bundle-audit.test.mjs
pnpm --dir web test:performance:unit
```

The new tests exercise argument validation, byte accounting, grouping/redaction,
route overlap, error handling and report orchestration with a real fixture
asset directory and mocked browser. Live browser and analyzer reports are
required for actual dependency attribution. No runtime performance improvement
is claimed. Keep Batch 3C.5 freshness, SEO, draft and release webhook checks
open unless independently confirmed. Use the new report as the baseline for
3D.2 server/client boundary changes; repeat identical paths, content, build
settings and profiles in 3D.5. Prioritize reductions supported by data, not
blanket client removal, disabling SSR, or speculative optimization settings.

## Batch 3D.2 — Initial server/client boundary refactor

The 3D.1 browser report (four routes, two profiles, three samples each)
measured 199,188 transferred JS bytes on both homepages and 199,637 on Search
with or without a query. The fourteen homepage resources were observed on all
sampled routes. That establishes delivery overlap, not module attribution.
The analyzer output was not supplied; no framework/package bytes are attributed
or savings promised here. The largest build chunk was not observed on these
routes. Continue collecting native analyzer evidence and representative Blog,
Author, Form and Poll route measurements before broader refactors.

This batch makes two conservative application-side changes:

- `BlogHero` is no longer explicitly client-side; it uses the same Mino
  HeroBlock import as the existing server-compatible `Hero`. All localized
  links, metadata, responsive image props and LCP hints are unchanged.
- `AuthorTemplate` renders its profile layout, credentials, affiliation, and
  Portable Text on the server, and maps localized article dates and URLs there.
  `AuthorSocialLinks` receives deduplicated URLs and a fallback label, retaining
  the existing Mino buttons and react-icons implementation. `AuthorArticles`
  receives mapped documents and localized strings, preserving the original
  divider and DocumentListBlock. `AuthorLegacyBio` preserves the old Mino string
  rendering path as a conditional client boundary. The CSS and markup structure
  are unchanged by design; these islands still participate in SSR.

Do not remove `use client` from Content, Metrics, Grid, Notice, Accordion,
Carousel or Tabs without inspecting the packaged Mino implementations. The
Mino tarball, installed dependencies and analyzer output are unavailable in the
reconstructed source. Modal registry changes remain scoped to 3D.3. No change
is made to dynamic rendering, caching, preview behavior, or package versions.

### Acceptance

Run from repository root:

```bash
pnpm --dir web exec vitest run src/components/Author/AuthorTemplate.test.tsx \
  src/components/Blog/BlogHero.test.tsx src/components/Blog/BlogHero.server.test.tsx \
  src/components/Blog/BlogTemplate.test.tsx \
  src/components/BlockRenderer/Hero.server.test.tsx \
  src/components/BlockRenderer/RichText.server.test.tsx
pnpm --dir web typecheck
pnpm verify:all
```

Stop any existing server before the full regression/build. Rebuild with
`PROTI_VISUAL_FIXTURES=0 pnpm --dir web build` and start with
`PROTI_VISUAL_FIXTURES=0 pnpm --dir web start`. Repeat the 3D.1 browser command
with `--path / --path /search --path '/search?q=first' --path /es-us`, same
three samples and both profiles, output `/tmp/proti-3d2-bundles.json`.
Add actual published Blog/Author paths where available. Since those were not
sampled before, establish their first baseline; to measure a Blog/Author delta,
collect the same paths from a pre-3D.2 build with the same content/dependencies.
Inspect the native analyzer again for module attribution. No fixed reduction
threshold is asserted because module costs are unknown and these changes target
rendering boundaries as well as transfer. A production build is required:
component-tree parity and renderToStaticMarkup tests are not RSC compiler tests.

Manual checks: English/Spanish Blog headline, semantic date, image dimensions,
byline and taxonomy links; Author portrait, credentials, responsive rail, social
icons/new-tab links, Portable Text marks/links, legacy biography, localized
article dates/links and empty lists. Verify JavaScript-disabled published content
where practical, client navigation, browser console, visual snapshots and
Presentation/Visual Editing. Do not update visual baselines simply to hide a
regression. Keep remaining cache freshness/SEO/Draft Mode/deployed webhook
acceptance checks open until confirmed.

## Batch 3D.3 — Route-scoped Modal Registry

3D.2 measured 191,831 transferred JS bytes on both homepages and 192,280
on Search, down 7,357 bytes (about 3.7%) per sampled route from 3D.1. Homepage
decoded JS fell from 639,545 to 616,850 bytes. These are anonymous local
production-mode measurements, not execution or hydration timings. The two
largest transferred chunks are unchanged. Module attribution is still pending.

### Decision

The existing `ModalRegistry` fetched all Site/locale modal documents and passed
all their server-rendered `BlockRenderer` slots to `ModalRegistryClient` even
when closed. Scope the published registry to authored CTA references on the
current route and its **resolved** Navigation Set. Read the raw projected CMS
objects rather than guessing from page type, scraping HTML, or traversing
React children. The same `modal._ref` shape is projected by CTA fragments and
navigation utility actions. This covers nested CTA groups, legacy CTA arrays,
tabs, accordions and expanded singleton components. A conservative traversal
also retains inactive modal references. Normalize `drafts.` IDs consistently
with the existing CTA mapper, deduplicate IDs, and follow modal-to-modal
references transitively. Missing/out-of-scope targets cannot enter the registry;
cycles terminate. Preserve CMS order and existing modal props/content.

- No known references: skip `getModals()` and omit the registry client entirely.
- Known references: fetch the existing Site/locale-scoped modal dataset once;
  construct only reachable slots. This avoids additional request roundtrips for
  chains and retains the existing published cache and broad webhook invalidation.
- Visual Editing: retain the original full registry and Sanity Live behavior.
- Custom layout callers (including the existing 404 layout) that omit
  `modalSources`: retain the original full registry. `modalSources={[]}` means
  the body is known not to contain authored modal references, not that navigation
  has no modals. The layout always includes the selected navigation in its scan.
- A scoped registry key changes when Site, locale or available IDs change so a
  previously active modal cannot reappear when navigating back to another scope.

No new API, Server Action, cache, dependency, Studio schema or Mino component.
The supported existing CMS modal trigger remains `mino:open-modal` with a
registered ID. If a custom integration emits this event for an ID not present
in projected CMS sources, it must omit `modalSources` (full-registry fallback)
or explicitly include `{ modal: { _ref: id } }` in its sources. The standard
CMS routes are opted into scoping; arbitrary unreferenced programmatic IDs on
those routes no longer open. Before enabling a new CTA-bearing schema or custom
component, ensure its projection preserves the modal reference shape or include
its IDs explicitly. The existing Modal schema permits Content, Notice,
Rich Text, Accordion, Tabs and Form; Poll is not an allowed modal body block.
Form context, client event handler, focus/scroll behavior and Mino dialog remain
unchanged. No new lazy dialog fetch on first click.

This is selective eager rendering, not full on-demand retrieval. Pages with
at least one reachable CTA still fetch the full modal dataset; all reachable
bodies are still serialized initially. If navigation references most/all
modals, savings may be modest. Next.js may retain shared chunks in the catch-all
route even without a registry instance. Do not claim a JavaScript or TTFB
reduction until measured. Future on-demand delivery needs an explicit security,
preview, accessibility and latency design, not an unverified Server Action.

### Verification

```bash
pnpm --dir web exec vitest run src/components/ModalRegistry \
  src/components/SiteLayout/SiteLayout.modal.test.tsx \
  src/sanity/queries/modal.test.ts \
  src/components/BlockRenderer/Hero.server.test.tsx \
  src/components/BlockRenderer/Form.test.tsx \
  src/cms/revalidation/dependencies.test.ts
pnpm --dir web typecheck
pnpm verify:all
```

Before and after applying the patch, use the same content and normal production
build (`PROTI_VISUAL_FIXTURES=0 pnpm --dir web build`, then `start` with the
same variable). Measure identical paths and profiles with the bundle audit and
published HTTP sampler (including `--verify-rsc --require-no-store`). Use the
3D.2 JavaScript report and 3C.5 HTTP report for historical context; for a clean
modal-specific HTML/RSC comparison, collect a fresh pre-patch HTTP report with
3D.2 and the same content. Include a page with no modal CTA (including its
navigation), one with a local modal CTA, one with a navigation CTA, and one
with a modal Form. Include the original four routes where possible. Keep the
same authored modal dataset across measurements.

Use a disposable unrelated published modal with a unique ASCII body marker
(e.g. `protiunrelatedmodal3d3`) and a referenced modal with a different marker.
Check the initial HTML source and the RSC response size; an unrelated marker
must not be serialized on the scoped published page. The referenced marker may
still be serialized even though its dialog is closed. Verify that the unrelated
modal opens normally on another page that references it. Check nested CTA
chains, navigation overrides, shared singleton CTAs, locale-specific targets,
keyboard activation, Escape, focus restoration, scroll locking, mobile,
modal Forms (with a safe test destination), client navigation between scopes,
and Sanity Presentation edits. A page with no CTA should not fetch modals; the
new unit test checks the no-query path. Do not change the visual baselines to
hide regressions. Keep the prior cache acceptance checks open until confirmed.
