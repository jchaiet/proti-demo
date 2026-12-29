# Cache regression and acceptance

## Architecture decision

Keep dynamic HTML/RSC responses and published-data caching; do not enable
Cache Components, ISR or shared CDN page caching without a separate architecture and isolation review. See
[Architecture](ARCHITECTURE.md).

| Layer                                                                         | Policy                                                                     | Invalidation                                           |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------ |
| Ordinary `sanityFetch` published reads                                        | 300 seconds; development 0; explicit overrides honored outside development | Existing signed webhook path plan; time-based fallback |
| Direct published readers (SEO, page URL, redirects, sitemap, structured data) | 300 seconds via `PUBLISHED_SANITY_FETCH_OPTIONS`                           | Existing path plan; time-based fallback                |
| Search Site lookup                                                            | Existing 60 seconds                                                        | Existing Site tag on Site events                       |
| Full Search dataset (API and eligible Dynamic Document Lists)                 | Existing 60 seconds                                                        | Existing shared dataset tag                            |
| React resolver memoization                                                    | Render-local                                                               | End of render scope                                    |
| Draft reads                                                                   | Sanity Live, no new persistent cache                                       | Editorial live updates                                 |
| Raw perspective                                                               | Existing behavior (unchanged)                                              | Existing explicit override behavior                    |
| Webhook dependency planning, Forms/Polls current validation                   | Existing fresh reads (unchanged)                                           | Not given a new fallback cache                         |
| HTML/RSC                                                                      | Intended private/no-store                                                  | Render per request; no new response cache              |

A five-minute fallback reduces the risk of indefinitely stale published data
when a webhook is missed. It is a source-level engineering default, not an SLA,
not a scheduled poll, and not a hard bound on staleness. The first request after
expiry may receive stale data and initiate refresh; errors may prolong staleness.
Separately cached data can refresh at different times. Explicit `false` and `0`
retain their meanings, and explicit shorter or longer intervals remain intact.
Older persisted entries may retain their prior policy until invalidated or
replaced. Use a clean local build to verify the new policy; check deployed cache
migration at release. The direct helper has no new development override; Next's
development/HMR cache behavior can differ from production. Do not rely on this
fallback to revoke access to sensitive content: `noindex` is not authorization.

Reference: https://nextjs.org/docs/app/api-reference/functions/fetch and
https://nextjs.org/docs/app/guides/caching-without-cache-components.

## Automated checks

From the repository root:

```bash
pnpm test:proti:cache
pnpm test:proti
pnpm test:proti:security
pnpm verify:all
```

The focused command runs the HTTP sampler's Node tests followed by existing Web
Vitest suites for published fetch options, Search source sharing, independent SEO
visibility, request memoization, direct published readers, SEO output,
revalidation planning and signature validation, and preview enablement. The full
suite already includes these tests. Cache models in Vitest do not model actual
Next.js TTL timing, distributed persistence or propagation.

## Local production acceptance

Stop the local server. If verifying the new fallback from a prior indefinite
cache, remove only the generated local `web/.next` directory before building.
Do not clear production caches indiscriminately.

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_SEARCH_PERF_DEBUG=1 PROTI_VISUAL_FIXTURES=0 pnpm --dir web start
```

In another terminal (choose real published canonical routes; output must not
already exist):

```bash
node web/scripts/published-performance-baseline.mjs \
  --base-url http://localhost:3000 --path / --path /search \
  --require-no-store --verify-rsc --samples 5 --warmup 1 \
  --json-out /tmp/proti-3c5-pages.json
```

The optional RSC probe makes one anonymous header-only Flight request per route,
separate from the HTML timing samples. It checks status, content type, nonempty
body and visible no-store headers. It permits one same-origin/same-path 307
correction of the framework `_rsc` key and refuses other redirects. It does not
retain response bodies or send authentication cookies. It is not a complete
browser navigation simulation or proof of CDN cache-key or draft isolation.

### Manual verification (disposable published test content)

| Scenario                                                           | Expected                                                                                            |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Search for a known matching term as a normal visitor               | API and full Dynamic Document List reuse published sources; correct results                         |
| Dedicated Search list Respect SEO Visibility ON, test page noindex | Hidden after the relevant caches refresh                                                            |
| Same setting ON, test page inherits Site index                     | Eligible again after refresh                                                                        |
| Editorial list Respect SEO Visibility OFF                          | Otherwise eligible noindex content appears                                                          |
| Change authored Search list policy                                 | New configuration arrives after the page cache refresh; independent of the Search dataset           |
| Edit a draft, do not publish                                       | Preview sees draft; public visitor/API does not                                                     |
| Authenticated Presentation search                                  | `sourceCacheEligible: false`; preview updates correctly                                             |
| Different Sites, identical slugs; en-us and es-us                  | Correct host/locale, no cross-scope content                                                         |
| Standard Page, Blog, Author, Taxonomy, sitemap, redirects          | Existing behavior and metadata preserved                                                            |
| Publish ordinary content locally after priming its cache           | Without local webhook, request after 300 seconds may trigger refresh; retry after refresh completes |
| Publish indexed content locally after priming Search cache         | 60-second Search refresh remains separate from authored block refresh                               |

For a local fallback test, use a disposable Page with distinct visible text,
prime its published page cache, change the text and publish, then request again
without rebuilding or restarting. Observe the old/new text. Request after the
five-minute interval and again after refresh completes. The entry may refresh
earlier (eviction, another invalidation), and a failed refresh can delay updates.
If it remains stale after successful source refresh opportunities, investigate
rather than declaring the fallback verified. Do not disable a production webhook
for this test. Restore the test content when finished.

## Deployed release gate (not established by local tests)

On an authorized test deployment receiving the signed webhook, record delivery
status and time to visibility for page/blog publish, unpublish/delete, SEO,
Author/Taxonomy/Singleton dependencies, Site configuration and route/locale
moves. Verify old and new URLs, sitemap and Search. Check the dedicated Search
block's authored policy after webhook refresh, and compare public and authenticated
preview sessions, including real browser RSC navigation. Verify visible HTML/RSC
headers and provider-side cache rules across Sites and locales. Test missed
webhook recovery only in an isolated test environment. Keep existing production
webhooks intact. Record observed results, not just successful delivery status.

Outstanding: real cache propagation/races, hosting entry sizes and quotas,
concurrent load, full Lighthouse fixture report, and broader route baselines.
The bounded prepared Search index is enabled for eligible published requests; its availability depends on source revision reuse and capacity.

## Published Search source and prepared index

Normal published Search requests and eligible published Document Lists reuse the three tagged source projections (Site settings, content and taxonomy), with a 60-second fallback owned by Next. Public Search never reads drafts, including in a Draft Mode browser; development and preview requests bypass persistent published source and prepared caches. Trusted editorial callers can use request perspective for preview. Source projections are independently retained and are not a transactional snapshot.

The process-local prepared index is scoped by Site, locale and SEO policy, and requires all three source revisions to match. It retains normalized text, paths and taxonomy data rather than raw CMS graphs or visitor query results. Limits: eight entries, 96 MiB estimated aggregate retention, and 60 seconds without refresh-on-hit. Oversize inputs stream complete results instead; the limit is not a process heap cap. Source refills trigger new revisions; no independent index invalidation endpoint or shared distributed index is needed. Scores, filters, pagination, snippets and image URLs remain request-specific.

Verify using:

```bash
pnpm test:proti:cache
pnpm --dir web test:search
```

For a diagnostic paired prepared-index benchmark:

```bash
PROTI_SEARCH_PREPARED_SCALE=1 \
PROTI_SEARCH_PREPARED_SCALE_JSON_OUT=/tmp/proti-prepared-scale.json \
pnpm --dir web exec vitest run src/cms/resolvers/search-prepared-scale.test.ts
```

Use [Performance](PERFORMANCE.md) for live anonymous HTTP and dataset benchmarks. With `PROTI_SEARCH_PERF_DEBUG=1` on a controlled production-mode local server, compare `preparedCacheStatus` (hit, miss, bypass or oversize) and source refill records; disable diagnostic logging during ordinary production. A route or CDN cache hit is not evidence of prepared-index reuse.

### Deployed Search freshness

Use disposable published content on an authorized test deployment. Prime two anonymous Search requests with a unique token, publish a change, record signed webhook response/delivery and actual first fresh results, then reverse the change. Check old/new tokens, publish/unpublish, SEO visibility and default Site settings, referenced Authors/Taxonomies/Singletons, locale/site moves, and draft/public isolation. Webhook success confirms registration, not actual data freshness. Record latency and retry modestly if stale. Test missed-delivery fallback only in an isolated test environment; never disable production webhooks. Provider limits, concurrent refills and propagation/retention remain workload-specific.
