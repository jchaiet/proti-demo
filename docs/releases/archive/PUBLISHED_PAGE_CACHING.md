> Historical starter development record. For current operational instructions, use the active guides in the parent documentation directory.

# Published page caching — Batch 3C.4 decision record

**Decision:** retain request-time HTML and React Server Component (RSC)
rendering with published CMS data caching. Do not enable Cache Components,
force-static, ISR for the catch-all route, or shared CDN response caching in
this release without a separate architecture change and acceptance tests.

## Evidence

The Batch 3A homepage report measured 49.1 ms median TTFB and 53.4 ms
median total HTTP response. Batch 3C.3 measured `/search` at 50.2 / 53.4 ms,
`/search?q=first` at 45.2 / 49.3 ms and the page-2 request at 44.0 / 47.3 ms
(TTFB / total, five measured localhost production requests each).
These are warm lab measurements, not deployed latency or concurrency tests.
The page-2 URL does not establish actual pagination because the term had two
matches. All these HTML responses reported private/no-store Cache-Control.
The Search API returned two matches in 11 ms median after 3C.3; the shared
published dataset cache is already providing useful source reuse.

## Current architecture audit

| Source                                         | Runtime dependency                                                         | Reason to retain request-time rendering                                                         |
| ---------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `web/proxy.ts`                                 | Incoming URL pathname; replaces `x-proti-pathname`                         | Initial document language is request-specific.                                                  |
| `web/src/app/layout.tsx`                       | `headers()`, `draftMode()`, validated Host, pathname                       | Site/locale selection and preview-only tools affect the root document.                          |
| `web/src/app/[[...path]]/page.tsx`             | Host in metadata and page, route segments, Draft Mode, search params       | Canonicals, redirects, locale routes, authored lists and editorial rendering differ by request. |
| `web/src/cms/resolvers/route.ts`               | Site, locale, path, visual editing                                         | Published routes apply authored redirects; draft preview bypasses those redirects.              |
| `web/src/components/SiteLayout/SiteLayout.tsx` | Resolved Site/locale, navigation overrides, locale links, visual editing   | Shared shell content is not necessarily shared between Sites or locales.                        |
| `web/src/sanity/fetch.ts`                      | Published/draft/raw perspective, explicit cache lifetime                   | Published data can persist across dynamic renders; draft uses Sanity Live.                      |
| `web/src/sanity/queries/search-source.ts`      | Explicit production, Draft Mode off, project/dataset/query/Site/locale key | The Search API and full Document List path share published sources but not filtered responses.  |
| `web/src/app/api/revalidate/route.ts`          | Signed before/after webhook and dependency plan                            | Invalidates affected paths and existing Search/Site tags.                                       |

React render-local memoization of Site/Page/Blog/Author/Taxonomy lookups
remains in place. Batch 3C.5 changes ordinary published Sanity fetches to a five-minute
fallback (`revalidate: 300`), distinct from the 60-second Search source and
Search Site lookup caches. The signed webhook remains the primary refresh
mechanism. The fallback is request-triggered and may serve stale data while
refreshing; it is not a maximum staleness guarantee. The Search page's authored
block configuration can still lag behind the Search dataset. The cause of the
previously observed missing SEO setting has not been established. Verify the
published dedicated Search page has Respect SEO Visibility enabled; see
[Combined cache acceptance](../../CACHE_REGRESSION.md).

## Alternatives considered

- **Force static / full route cache:** not suitable for the current catch-all
  route. Request APIs and host/preview decisions are essential; static params
  alone cannot disambiguate identical paths on different hosts.
- **Force dynamic:** unnecessary; the existing dynamic APIs select request
  rendering. Blanket force-no-store can also undermine existing data caching.
- **Shared CDN HTML/RSC cache:** not safe to enable globally. A future design
  needs verified Site/host, locale, path, search parameter, preview exclusion,
  RSC variation and invalidation semantics. Do not use a blanket `s-maxage`
  header or rely on `Vary: Cookie` as a privacy boundary. CDN policies can
  override browser policies or be consumed at ingress.
- **Cache Components / partial prerendering:** viable research for a future
  release, not a config-only change. Runtime request reads require appropriate
  boundaries; the root Site and locale-dependent shell must be redesigned or
  isolated, and metadata, RSC, redirects and Sanity Live retested. Consider
  profiling before investing in this migration.
- **Retain data caching + request-time rendering:** preferred given the
  evidence. No new runtime cache layer, no change to draft isolation or cache
  durations. Revisit with deployed load and cost data (3F).

Framework references (reviewed for this decision):

- https://nextjs.org/docs/app/guides/migrating-to-cache-components
- https://nextjs.org/docs/app/api-reference/directives/use-cache
- https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config
- https://nextjs.org/docs/app/guides/cdn-caching
- https://vercel.com/docs/caching/cache-control-headers

## Optional HTTP policy regression

The existing published HTTP sampler now supports `--require-no-store`.
It checks every warmup and measured HTML response for an explicit, unambiguous
`no-store` directive. Visible CDN-specific Cache-Control headers, if present,
must also explicitly prohibit storage. For this conservative contract the
check rejects quoted policies and explicit `public` or `s-maxage` directives,
even in combination with no-store. These are deliberate guardrails, not a
complete generic HTTP cache-control parser. It records `Vary` and visible
`CDN-Cache-Control` / `Vercel-CDN-Cache-Control` along with existing cache
headers. Normal sampling without the flag is backward compatible; JSON gets
additional header keys, and guarded reports add `requiredNoStore: true`.

With the normal CMS production server running, from the repository root:

```bash
node web/scripts/published-performance-baseline.mjs \
  --base-url http://localhost:3000 \
  --path / --path /search \
  --require-no-store --samples 5 --warmup 1 \
  --json-out /tmp/proti-3c4-pages.json
```

Add actual published Page, Blog, Author, Taxonomy and `es-us` paths using
repeatable `--path`. Only include routes that exist and render the intended
content; use canonical paths without query parameters. Output file must not
exist. This sampler sends no cookies/credentials and does not follow redirects.
Use the existing Search sampler for query-dependent paths. For deployed tests
use an authorized test origin; run separately for each configured Site host
and verify content/canonical/locale identity manually. Do not spoof Host or
send preview credentials through this sampler. Run it again against the test
deployment to observe edge policy, but note that visible response headers may
not include CDN-specific policies stripped by ingress. Passing does not prove
RSC or CDN isolation or actual cache hit counts.

## Acceptance checklist (manual unless separately automated)

| Check                                                                       | Expected result                                                                             |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Ordinary HTML, local and deployed test origin                               | Guard passes; canonical content and language correct.                                       |
| Site A then B at the same pathname, if two Sites configured                 | Correct Site content, metadata and navigation in both directions.                           |
| Unknown Host, via authorized test setup                                     | Existing invalid/unknown Host handling; never another Site's content.                       |
| Default locale and `/es-us` equivalent                                      | Correct language/alternates and default-locale redirect.                                    |
| Search query changes, filters, sorting, actual page 2 with enough data      | Correct independent results, not reused final HTML.                                         |
| Dedicated Search with Respect SEO Visibility on                             | Diagnostic is true; published `noindex` test Page excluded after refresh.                   |
| Editorial list with policy off                                              | Same published data may include that Page.                                                  |
| Authenticated Presentation followed by anonymous clean session at same path | Draft/stega only in authenticated preview; no draft or preview tools in anonymous HTML/RSC. |
| Dynamic list preview diagnostic                                             | `sourceCacheEligible: false` in preview, true in eligible published production.             |
| Published redirect and draft preview of same route                          | Existing redirect behavior preserved; preview can inspect underlying draft.                 |
| Publish, unpublish/delete, change navigation/SEO/list settings              | Verify fresh HTML/RSC after real signed webhook on deployed test environment.               |
| Search and draft-mode API                                                   | Existing no-store contract and published-only public Search preserved.                      |

Use browser DevTools to inspect actual RSC navigations and preview responses;
the sampler checks HTML only. A second Site, enough matching documents, and a
reachable signed webhook test endpoint may be unavailable locally; record
these as pending deployment acceptance, not passing tests. Do not change the
production webhook to perform local testing. Keep the 3C.3 SEO and preview
checks open until their logs confirm success.

Next: Batch 3C.5 combined cache regression and deployment acceptance. Continue
with frontend optimization after correctness is verified. No new performance
budget or runtime change is introduced by this decision.
