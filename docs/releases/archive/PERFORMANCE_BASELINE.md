> Historical starter development record. For current operational instructions, use the active guides in the parent documentation directory.

# Performance baseline and architecture audit (v0.9.0, Batch 3A)

## Scope and status

Record the baseline after Batch 2E and **before** optimizing queries, caching,
rendering or assets. This is a measurement-only batch: no application runtime,
Sanity schema, credential, dependency or security policy changes. Source findings
below are hypotheses to test, not measured regressions. The actual CMS-backed
measurements must be collected in an installed workspace with published content.

## Source audit

| Area                     | Observed baseline                                                                                                                                                                                                                                                                                                                                                                                                    | Candidate / measurement                                                                                                                                                         | Batch |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Host and Page resolution | `sanity/queries/site.ts` memoizes Site by host with React `cache`; `sanity/queries/page.ts` memoizes Page ID and Page lookup using primitive route keys.                                                                                                                                                                                                                                                             | Retain existing guards. Count actual repeated work rather than adding another cache.                                                                                            | 3B    |
| Blog / Author / Taxonomy | `app/[[...path]]/page.tsx` calls their resolvers in metadata; `cms/resolvers/route.ts` resolves them again for rendering (Author via `getAuthorPage`). No explicit equivalent React resolver cache in these three modules.                                                                                                                                                                                           | Measure redundant resolver invocations, distinguish cache hits from network requests, consider primitive-key request memoization keyed by visual-editing semantics.             | 3B    |
| Translations and layout  | Metadata and page rendering both resolve translations for relevant routes; `resolveDocumentTranslations` queries Site data. `SiteLayout` already parallelizes navigation and locale lookups, then maps header/footer in parallel.                                                                                                                                                                                    | Evaluate overlapping Site projections and actual dependency waterfalls; preserve locale availability, canonical URLs and navigation.                                            | 3B    |
| Search                   | `searchContent` uses three parallel request-time Sanity reads (Site settings, content, taxonomy) then builds an index, scopes, facets, filters and sorts in JavaScript. Host-to-Site resolution has a separate 60-second tagged published cache.                                                                                                                                                                     | Measure existing `PROTI_SEARCH_PERF_DEBUG` stage durations, document counts and HTTP latency; avoid caching arbitrary user queries or leaking draft content.                    | 3B/3C |
| Dynamic Document Lists   | Block mapping can use the Search engine or the dedicated resolver; the latter queries items and may fetch parent paths. `BlockRenderer` maps blocks in parallel.                                                                                                                                                                                                                                                     | Compare lists with different content volume and pagination modes; investigate repeated path/reference lookups.                                                                  | 3B    |
| Cache policy             | At the original 3A baseline, `sanity/fetch.ts` defaulted to `revalidate: false` for production published reads and `0` in development; Batch 3C.5 changes the published default to 300 seconds. Published SEO and structured-data helpers use explicit published-client options; revalidation calls `revalidatePath` and expires the Search Site lookup tag. Draft reads use Live and raw reads use a separate path. | Validate real freshness and network/cache behavior before changing TTLs, tags or route rendering. Preserve preview and tokenless public reads.                                  | 3C    |
| Render / hydration       | Root layout lazily imports Preview Tools only in Draft Mode. Form, Poll and DocumentList use lazy wrappers. `ModalRegistry` queries site/locale modals and supplies each modal's rendered block content to its client registry.                                                                                                                                                                                      | Measure route-specific JS and HTML/RSC payloads; examine actual modal overhead and lazy boundaries rather than assume they help or hurt.                                        | 3D    |
| Images and assets        | Leading Hero/Content and BlogHero already select eager loading; other blocks can use lazy image behavior. Existing build asset inventory reports gzip/Brotli estimates.                                                                                                                                                                                                                                              | Identify actual LCP element, requested image dimensions/transfer sizes, font requests and first-party JS/CSS. Do not globally preload everything.                               | 3E    |
| Concurrent traffic       | Five public operations have fixed-window process-local budgets; Poll writes use revision-checked receipts and bounded conflict retry; Forms use bounded in-flight attempts.                                                                                                                                                                                                                                          | Use controlled disposable content and local test receiver in a separate scalability batch, not this baseline. Assess 429/409/503, response latency and Sanity operation counts. | 3F    |

Request-level memoization is not the same as a persistent Data Cache hit; neither
an HTTP cache header nor an application function call count proves the number of
upstream Sanity requests. Route HTML timing also cannot isolate CMS time from
server rendering. Direct Sanity-client call sites must be included in any later
query instrumentation, not just the common fetch wrapper.

## Collection order (all commands from the monorepo root)

1. Record the source revision (`git rev-parse --short HEAD` if committed), working
   tree status (`git status --short`), Node/pnpm/Chrome versions, OS, target host,
   dataset name (not credentials), route matrix and approximate content volume.
   Keep the same machine, data, routes, flags, browser versions and network when
   comparing later batches. Avoid content edits during the samples. Do not
   commit local reports containing deployment details by default.
2. Stop the Web server. Run `pnpm verify:performance` to build visual fixtures
   and collect three desktop/mobile Lighthouse runs per Hero, Grid and Navigation
   fixture. Preserve `web/performance-results/lighthouse/summary.json` and the raw
   reports in a separate baseline directory before another run overwrites them.
   Existing budgets stay unchanged: score >= 90, LCP <= 2500 ms, CLS <= 0.1;
   TBT <= 200 ms is warning-only. The fixture test build must never be deployed.
3. Build with `PROTI_VISUAL_FIXTURES=0 pnpm --dir web build`, then run
   `PROTI_VISUAL_FIXTURES=0 pnpm --dir web start` in a separate terminal. Use the
   actual Site-configured hostname (e.g. localhost:3000). Do not use a dev server,
   Draft Mode, fixture-enabled build or a synthetic-credential exposure build.
4. Open the representative routes in a normal private browser; confirm correct
   published content, language, canonical URL and successful status. A 200 HTML
   response alone cannot prove that the intended content was served. Replace
   example routes below with real canonical paths from this Site, not guessed
   slugs. Use unprefixed default locale, prefixed secondary locale.

## A. Published-page HTTP baseline (new)

```bash
node web/scripts/published-performance-baseline.mjs \
  --base-url http://localhost:3000 \
  --path / \
  --samples 5 --warmup 1 --delay-ms 250 \
  --json-out /tmp/proti-3a-published.json
```

Add repeatable `--path` arguments for each representative route. Collect up to ten
paths per invocation. Use a new output filename if repeating the run; existing
files are not overwritten. The tool rejects redirects, non-200, non-HTML, empty
responses and excessive HTML size; a failed route does not produce a success
report. It reads HTML sequentially with bounded sample counts and a 30-second
request deadline, without cookies or auth headers. It captures client-observed
header arrival time (TTFB approximation), full body time, decoded HTML bytes and
selected cache headers. No body content is saved. The first warmup sample is
recorded separately; it is not a guaranteed cold-cache measurement. Five-sample
p95 is descriptive, not a statistical SLO. It does not measure wire transfer,
JavaScript, hydration, server timings or CMS request counts.

| Route type            | Select actual URL                            |
| --------------------- | -------------------------------------------- |
| Homepage              | `/`                                          |
| Typical Page          | Public page with multiple blocks             |
| Blog detail           | Published article                            |
| Author                | Published profile with articles              |
| Taxonomy              | Published category landing page              |
| Dynamic Document List | Page with search/filter controls             |
| Search                | Published search page                        |
| Secondary locale      | Published translated page                    |
| Interactive page      | Page with Forms/Polls (read-only navigation) |

Use a smaller set if a type has no representative published content. Do not submit
forms or vote for this measurement. For deployed sampling, use only an authorized
site, in a separate report; local and Vercel absolute timings are not directly
comparable. The baseline is not a load test.

## B. Search and Document List HTTP baseline (existing)

```bash
node web/scripts/search-performance-baseline.mjs \
  --base-url http://localhost:3000 --locale en-us --term health --second-term nutrition \
  --samples 5 --warmup 1 --delay-ms 250 \
  --json-out /tmp/proti-3a-search.json
```

Use the real locale and a representative public term. Add `--list-path` with the
actual Dynamic Document List path if available. This exercises empty/basic/multi-
word searches, page 2, newest sort, and optional Document List variants. Do not
compare different terms, paths, locale or sample settings. The existing
`search-performance-compare.mjs` can compare matching reports. For additional
stage diagnostics, run a separate local server with `PROTI_SEARCH_PERF_DEBUG=1`
and capture only the `[Proti search perf]` lines, then disable the flag for
normal timings. The resolver logs counts and stages, not raw query strings;
other application logs may contain sensitive details. Keep requests within the
current Search budget and stop if any 429 occurs. For a deployed run, consider
fewer cases/samples and honor `Retry-After` before continuing.

## C. Browser and asset samples (existing)

```bash
cd web
node scripts/measure-performance.mjs http://localhost:3000/ --mobile
node scripts/measure-performance.mjs http://localhost:3000/
node scripts/performance-route-js.mjs http://localhost:3000/ --mobile
node scripts/performance-route-js.mjs http://localhost:3000/
node scripts/performance-assets.mjs
```

Repeat the two browser scripts for the representative routes. Record three
samples per profile if practical and compare medians. The browser scripts use
fresh Chromium contexts and short post-load observation windows, not full
Lighthouse emulation, field CWV or INP. Their CLS sample is a cumulative sum
rather than a full session-window CWV calculation. JS script counts first-party
requested JS resources, not executed or unused JS; transfer sizes can be zero
for cached resources. Asset totals inventory all built JS/CSS and do not equal
route transfer size. Use browser DevTools Network/Performance for the actual LCP
resource, font loads, JS parse/execute, layout shifts and waterfalls if needed.

## Acceptance and later comparisons

- Fixture budgets pass and raw reports are retained; do not loosen budgets to
  mask a regression.
- Published HTTP and Search reports use real published paths and status 200;
  manual content checks pass. Keep raw samples and cache-header observations.
- Browser samples cover homepage, a content-heavy route and Search (desktop and
  mobile); note any missing routes. Record asset inventory separately.
- Keep local and deployed measurements separate. Verify editorial content
  freshness and Draft Mode during later cache changes.
- Do not claim a speed improvement until compared with a same-condition baseline.
  Use median as the primary small-sample measure and examine variance. Treat
  errors and content changes as invalid comparisons. No new hard CMS latency
  budgets until actual measurements establish reasonable thresholds.
- Batch 3B should prioritize actual measured duplicate work or large Search
  costs; if the baseline indicates a different bottleneck, reprioritize.

## Batch 3B — Request-local query reuse

- CMS and URL locale codes use lowercase language-region (`en-us`, `es-us`); the existing standards-oriented hreflang output is unchanged.
- Blog, Author and Taxonomy resolver lookups are memoized using React `cache` with primitive Site, locale, slug/path and visual-editing arguments. Separate render requests and stega-enabled reads remain isolated. Author articles still load separately. Taxonomy paths use serialized normalized segments rather than array identity.
- Search source reads (Site settings, documents, taxonomy) are memoized within a React server render, including the perspective in the key. Multiple editorial Document Lists may reuse the underlying source data, but their search, SEO visibility, filtering, sorting and facets are computed independently. Public API Route Handlers do not share this React render cache across requests. All Search reads retain `revalidate: 0`; no persistent Search cache is introduced in this batch.
- Existing `PROTI_SEARCH_PERF_DEBUG=1` logs provide per-source observed waits, index/scope/facet/filter/sort duration and document/result counts, without logging content or query text. Observed waits are not direct counts of upstream network traffic or cache hits. Enable locally and restart the production-mode server before sampling. Disable after measurement.
- The Search HTTP sampler now checks JSON shape, returned locale, successful status and content type on every request. Reports include `search.total`, `search.totalPages`, `search.page` and `search.returned` per API sample without storing documents. Empty results and insufficient pagination produce warnings. Use an actual matching term and `--second-term` for a meaningful multi-token case. Keep paths, terms, samples and server mode identical when comparing reports.
- Run `pnpm --dir web exec vitest run src/cms/resolvers/request-memoization.test.ts src/cms/resolvers/search.test.ts src/cms/resolvers/blog-taxonomy.test.ts src/cms/resolvers/author-locale-links.test.ts` plus the full verification suite. The new memoization test models the React render boundary; actual production render behavior still needs CMS-backed measurement.

Persistent published Search data/index caching and invalidation are deferred to Batch 3C. No reduction in cross-request Search latency is claimed by Batch 3B.

## Batch 3C.1 follow-up

The three published Search source reads now use a tagged, 60-second Next.js Data Cache in eligible production requests. The Batch 3B notes above describe the historical pre-cache baseline. Index construction and query-specific results remain uncached. See [Published Search dataset cache](SEARCH_DATASET_CACHE.md) for cache keys, invalidation and the before/after benchmark.

## Batch 3C.4 — Published page caching decision

Retain dynamic HTML/RSC and the existing published-data caches. The current
host, locale, preview, and query-dependent route architecture makes a blanket
shared HTML cache inappropriate. The measured warm Search page response was
49.3 ms locally; this is not a deployed performance target. See
[Published page caching decision and acceptance checklist](PUBLISHED_PAGE_CACHING.md)
for the source audit, alternatives, and the opt-in `--require-no-store` sampler
check. This flag checks visible HTML response headers, not actual RSC or CDN
isolation; verify those separately on the test deployment. No runtime or
Lighthouse budget changes are introduced.

Batch 3C.5 adds the optional `--verify-rsc` check (requires `--require-no-store`) and a five-minute fallback for ordinary published CMS data. See [Combined cache acceptance](../../CACHE_REGRESSION.md) for the test matrix and remaining deployment checks.

## Batch 3D.1 — Frontend JavaScript attribution

Use the opt-in `web/scripts/performance-bundle-audit.mjs` to collect first-load
route resource inventories correlated with the local build. See
[Frontend bundle analysis](FRONTEND_BUNDLE_ANALYSIS.md) for the source audit,
representative routes, native Turbopack analyzer workflow and measurement
limitations. No runtime or performance budget changes are introduced.
