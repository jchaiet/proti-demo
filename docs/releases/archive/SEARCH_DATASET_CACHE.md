> Historical starter development record. For current operational instructions, use the active guides in the parent documentation directory.

# Published Search dataset cache (v0.9.0, Batch 3C.1–3C.3)

## Scope

Cache the three **published** source queries used by Search, not the visitor's
query or final results. Use the existing Next.js Data Cache (`unstable_cache`)
without adding a cache service, dependency, or environment variable. The
separate Host → Site cache is retained. The public API remains request-time,
rate limited and `Cache-Control: no-store`.

| Context                                                                          | Source reads                                         |
| -------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Production public Search                                                         | Tagged Data Cache, 60-second revalidation interval   |
| Development public Search                                                        | Uncached, published-only                             |
| Public Search with authenticated Draft Mode                                      | Uncached, published-only                             |
| Production Dynamic Document Lists using the full Search resolver, Draft Mode off | Same tagged published source cache as the API        |
| Development or Draft Mode Dynamic Document Lists                                 | Uncached source reads, inherited request perspective |
| Lightweight Dynamic Document Lists and manual lists                              | Unchanged                                            |
| No Next.js request store                                                         | Uncached, published-only for published callers       |
| Empty public query                                                               | No source reads                                      |

The cache wrapper calls the tokenless base client (published perspective,
`useCdn: false`) directly with `revalidate: 0`. Do not call `draftMode`, `headers`,
`cookies` or the request-aware `sanityFetch` inside the persistent cache callback.
The resolver checks eligibility first, requiring production mode and an explicitly disabled Draft Mode flag for either caller perspective. It normalizes the source memoization key to published only when eligible. The request perspective itself is preserved for preview and uncached reads. `en-us` and `es-us` are examples of the
canonical lowercase language-region locale format.

## Keys and invalidation

Each entry is identified by the versioned namespace, Sanity project, dataset,
API version, exact internal GROQ query, Site ID and locale. The raw search term,
filters, sorting, pagination and host header never form part of the dataset key.
Three entries per Site/locale are eligible, not one per visitor query. Index
construction, filtering and scoring still execute per request. No prepared-index
cache or full-page HTML cache is introduced.

The Search route uses `dynamic = "auto"` (normal uncached GET Route Handler
behavior) instead of forcing all data reads to be uncached. Next.js 16.4.5's
`unstable_cache` implementation skips cache reads when the work store uses
`force-no-store`. The route still reads the request URL and headers and sends
`Cache-Control: no-store` on successful responses. No other route config changes.

All three source entries share `proti:public-search-dataset`. The existing signed
Sanity publish webhook calls `revalidateTag(tag, { expire: 0 })` after successful
path invalidation for Page, Blog, Author, Taxonomy, Singleton and Site changes,
including deletes and zero-path plans. Site changes still invalidate the separate
Host → Site tag first. This deliberately broad invalidation covers dependencies,
shared references and old/new Site or locale scopes without relying on a
site/locale-specific dependency list. It still requires successful dependency
planning and path registration. Unrelated navigation, redirect and modal
events do not expire the Search dataset tag. The current Studio schema does not
include the legacy `article`, `news`, or `resource` search types; extensions that
introduce these or new dereferenced types must extend webhook support.

No webhook filter/projection changes are required for the existing Studio types.
Keep published create/update/delete events enabled and drafts/versions disabled.
The signed route also rejects `drafts.` and `versions.` document IDs in either
snapshot before planning. An accidentally enabled draft/version webhook receives
400 and does not invalidate public content. The native signature verifier now
uses its documented query propagation delay (`parseBody(..., true)`, normally
about three seconds after a valid signature). This reduces the chance of
refilling the cache before the GROQ index sees the publish transaction; it is
not a consistency guarantee. The delay affects authenticated webhook delivery,
not normal Search response time.

Webhook or dependency failure can leave cached data stale until a successful
retry or time-based refresh. A 500 may follow partial invalidation; registered
calls are not rolled back. No custom retry loop or cross-instance lock is added.
Sanity query-index visibility, in-flight cache fills and provider propagation
remain deployed acceptance concerns. The 60-second interval is a Next.js
revalidation interval, **not a strict freshness deadline**: stale data can be
served while it refreshes and refresh failures can prolong staleness.

## Verification

From the repository root:

```bash
pnpm --dir web exec vitest run src/cms/resolvers/search-cache.test.ts \
  src/cms/resolvers/search.test.ts src/cms/resolvers/request-memoization.test.ts \
  src/sanity/queries/site.search-cache.test.ts src/app/api/search/route.test.ts \
  src/app/api/revalidate/route.test.ts
pnpm test:proti:security
pnpm verify:all
```

The cache tests model key isolation, successful-result reuse, bypass and
failed-read behavior. The handler-to-resolver regression uses the actual
revalidation handler and Search resolver with modeled cache eviction, mocked
signature verification, dependency planning and published CMS projections. It
covers create/update/delete, document and Site SEO visibility, referenced Author,
Taxonomy and Singleton changes, Site/locale moves, non-published/unauthenticated
rejection, and successful retry after dependency failure. Separate route tests
exercise the native signature verifier and check that the propagation delay is
enabled. These tests do not establish real cache-provider invalidation. Run a real production server to verify the Next.js
cache behavior:

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_SEARCH_PERF_DEBUG=1 PROTI_VISUAL_FIXTURES=0 pnpm --dir web start
```

From another terminal, run the previous benchmark with identical parameters:

```bash
node web/scripts/search-performance-baseline.mjs \
  --base-url http://localhost:3000 --locale en-us \
  --term health --second-term health --samples 5 --warmup 1 \
  --json-out /tmp/proti-3c1-search.json
```

Use a second matching term for a representative nonempty result set; the 3B
`health` benchmark had zero matches. Retain both reports. In the server terminal,
`[Proti search perf]` now includes `stage: "source-refill"` per successful source
callback execution and `sourceCacheEligible` in resolver diagnostics. Eligibility
is not proof of a cache hit. A fresh cache should show three source refill logs
on the first eligible nonempty query, then none on warm requests within the
interval. Existing cache entries can eliminate even the first refill. Refreshes
or evictions can produce additional logs. No term, Site ID or document body is
logged by these new diagnostics. Timings remain client-observed lab data.

Verify the Search response retains `Cache-Control: no-store`, varying queries
still return independent results and unsupported locales are rejected. Check
English and Spanish content, independent filtering and pagination, and verify
public Search never includes draft-only content even inside a preview session.
In development, publish a test Page and confirm normal Search freshness. On a
deployment with the existing signed webhook configured, use a disposable test
Page and verify publish, update, SEO visibility, unpublish/delete, and referenced
Singleton/Author/Taxonomy changes trigger refreshed results. Inspect successful
webhook diagnostics for `searchDatasetTagRegistered: true` and, on Site changes,
`siteTagRegistered: true`. Local localhost is not directly reachable by Sanity's
webhook service, so local publish tests alone cannot validate webhook delivery.

## Batch 3C.2: deployed freshness acceptance

Use an isolated published test Site/dataset and a reachable deployment with its
own signed webhook. Never repoint the production webhook at a local server. If
only local testing is available, mark real delivery acceptance pending rather
than claiming a pass. Use a distinctive visible word in a test Page or Blog
(e.g. `proticachealpha`) that is not present in other content; ensure SEO indexing
is allowed and the public route resolves. For each change:

1. Warm the old Search result with two clean, cookie-free requests to
   `/api/search?locale=en-us&q=proticachealpha` (or the appropriate locale/term).
   Record the result IDs/count, HTTP status and time. Check `no-store`.
2. Publish the change. Record the publish time and webhook delivery response
   time/request ID. Inspect `source: "proti.revalidation"`, `event: "completed"`,
   `searchDatasetTagRegistered: true` and, for Site updates, `siteTagRegistered:
true`. Verify the webhook is targeting the deployment under test.
3. Immediately after successful delivery, issue a fresh cookie-free request.
   Record the expected and actual result IDs/count and the first observed fresh
   response time. Repeat once for a warm read. If not fresh, check the actual
   delivery/propagation and repeat at modest intervals (e.g. 2–5 seconds for
   up to one minute), recording the first fresh response. Do not conceal delayed
   freshness by only checking after the fallback interval. Do not hammer the API.
4. Revert or clean up test content and verify the inverse result. A 200 from the
   webhook indicates registration, not confirmed regeneration or data freshness.

| Test                                            | Expected public Search behavior                                                     |
| ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| New indexed Page / Blog                         | Unique token appears after publish                                                  |
| Published title or visible body update          | Old unique token disappears; new token appears                                      |
| Draft-only change                               | Public unchanged; authenticated Presentation sees draft                             |
| Unpublish / delete                              | Test result disappears                                                              |
| Document SEO noindex / restore                  | Result disappears / returns                                                         |
| Site default indexing change                    | Inheriting test document disappears / returns; restore immediately on isolated Site |
| Referenced Author rename                        | Updated author information and keyword results                                      |
| Taxonomy title change                           | Updated classification, matching keyword and facet label                            |
| Referenced Singleton visible copy               | Old token removed and new token matched                                             |
| Locale or Site move (if supported by authoring) | Old scope loses result; destination gains it; no draft data                         |
| Missed delivery (isolated deployment only)      | Time-based refresh eventually recovers; record elapsed time, not a hard SLA         |

For the missed-delivery scenario, optionally disable **only** the dedicated test
webhook, publish a disposable change after warming the cache, and poll sparingly
past the 60-second interval. Re-enable the webhook and clean up immediately. Do
not disable or break the production webhook. If the environment is unavailable,
leave this check pending. A concurrent-refill check can be performed by issuing
one request near the interval boundary while publishing a test change, then
checking fresh results after the signed event and again on subsequent reads.
This is a smoke check, not proof of race-free distributed invalidation.

References: Sanity [webhook signature validation and propagation delay](https://www.sanity.io/docs/nextjs/validating-sanity-webhooks-nextjs),
[transaction consistency](https://www.sanity.io/docs/content-lake/transactions),
[webhook delivery/retry behavior](https://www.sanity.io/docs/content-lake/webhooks),
and Next.js [revalidateTag](https://nextjs.org/docs/app/api-reference/functions/revalidateTag).

## Limits

This is a cache optimization, not a new search index or traffic protection.
Large source projections can exceed hosting-provider entry limits; cache
capacity, retention, regional behavior, usage quotas and charges are governed
by the host. Check refill logs and measure representative datasets before
claiming savings. No custom memory cache is introduced. Each source is cached
independently; they are not a transactional snapshot. Cold concurrent requests
may still fetch the same data. Prepared-index reuse, large-dataset behavior,
and deployed invalidation acceptance/load testing remain subsequent work.

## Batch 3C.3: Dynamic Document Lists and scale evaluation

The full Search path used by Dynamic Document Lists now shares the three
published source entries with the API. Manual lists and the lightweight
listing query are unchanged. The author's Respect SEO Visibility setting is
applied independently per call after source retrieval; no filtered response is
cached. In Draft Mode, editorial lists still inherit the request's perspective,
while the public API remains published-only. If Draft Mode state cannot be read,
the persistent cache is bypassed.

For local acceptance, use a normal production build and the opt-in Search
performance diagnostics. Run the Search HTTP sampler with `--list-path /search`
(or your actual Search page path) and a matching term such as `first`. Repeat
with a representative Dynamic Document List route if available. Confirm `perspective: "request"` and `sourceCacheEligible: true`, and low
warm fetch times. Compare against a pre-change production build using the same
paths, dataset and machine if available; earlier development timings are not a
like-for-like baseline. The first read may refill, and time-based refresh is
stale-while-revalidate. Verify SEO-aware and editorial lists, independent filters,
locale isolation, normal browse mode and authenticated Presentation. In preview,
`sourceCacheEligible` must be false. A production test deployment must verify
webhook invalidation for the API **and** the website list, including the authoring
configuration itself (which is cached separately from Search source data).

Run the opt-in synthetic benchmark from the repository root:

```bash
PROTI_SEARCH_SCALE=1 PROTI_SEARCH_SCALE_JSON_OUT=/tmp/proti-3c3-scale.json \
  pnpm --dir web exec vitest run src/cms/resolvers/search-scale.test.ts
```

It exercises the real resolver with deterministic 10, 100, 1,000, 5,000 and
10,000-document datasets, including visible Portable Text, SEO policies,
Taxonomy, ranking, sorting and pagination. There are two warmups and five
measured runs per scenario. It reports median and descriptive p95 timings,
projected source JSON size and GC-sensitive net heap deltas. Network, Next cache
serialization and image URL generation are mocked; these timings do not measure
production throughput or peak memory. There is no machine-dependent timing
assertion, and the benchmark is skipped in routine test runs. Larger cache
entries may exceed provider limits; a prepared index cache is intentionally not
introduced pending representative measurements and a storage/freshness review.

### Batch 3C.5 cache regression

Batch 3C.5 adds a 300-second fallback for ordinary published CMS reads, including the Search page block configuration. Search source and Search Site lookup intervals remain 60 seconds; they may refresh independently. See [Combined cache acceptance](../../CACHE_REGRESSION.md) for real expiry and visibility checks.
