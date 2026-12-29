> Historical starter development record. For current operational instructions, use the active guides in the parent documentation directory.

# 3F.3-B.2 — bounded prepared Search index cache

## Behavior

- Published source reads still occur before every Search resolution (subject to
  the existing render-local memoization). The three existing Data Cache keys,
  60-second revalidation interval and dataset tag retain their semantics.
  The source format/key version is bumped to v2 because each cached projection
  now contains its data and a UUID generated once per successful refill.
- The process-local index is reusable only when **all three** source revisions
  match (Site settings, content, taxonomy). Its scope also includes Site,
  locale and SEO visibility policy. A change in a referenced author, taxonomy,
  singleton, parent path, or Site setting cannot reuse an index prepared from
  different source projections. No full-dataset hash, raw object identity or
  parent-document timestamp is used as a revision.
- Webhook invalidation and TTL remain owned by the existing source cache. The
  prepared index cannot extend source freshness; it follows the exact source
  revisions returned by Next, including any pre-existing provider revalidation
  behavior. No separate invalidation endpoint, cache tags or CMS changes.
- Preparation stores only text, normalized fields, paths, taxonomy and source
  array positions, not raw document graphs or images. The current source
  projection supplies result metadata. Scores, snippets, visitor filters,
  facets, ordering, paging and image URL generation remain request-specific.
  Returned taxonomy objects are copied so consumers cannot mutate the index.
- Production published-source eligibility is required; development, Draft
  Mode (even explicitly published Search requests) and missing request state
  bypass the index. No authenticated draft content is stored.
- Cache retention: LRU, at most eight Site/locale/policy scopes and **96 MiB
  estimated aggregate size** per process. Each entry expires after 60 seconds
  without refresh-on-hit, with lazy removal during cache access. Size uses
  UTF-16 code-unit counts and fixed per-object allowances, not precise heap
  measurements. An oversize preparation abandons its partial candidate and
  returns complete results by streaming; a tiny revision-bound marker avoids
  repeated partial allocations until expiry or a new source revision.
  No persistently retained raw sources or query-specific state are added.
  Active requests, temporary candidates, GC and source parsing still require
  additional memory; this limit is not a process heap limit.
- Preparation and insertion contain no asynchronous yield. Same-process
  requests with the same completed source revisions can share preparation,
  but concurrent upstream refills can legitimately produce different
  revisions. No distributed cache, cross-instance single-flight or new
  dependency is introduced.

The source-cache version bump causes one-time cold source reads after deploying.
Large projections that the hosting provider cannot retain in the Data Cache
will not reliably hit the prepared index. Local warm-hit timings are not
evidence of production Data Cache capacity.

## Verification

Apply the ZIP over the repo root **after B.1**. From the root:

```bash
pnpm --dir web exec vitest run \
  src/cms/resolvers/search.test.ts \
  src/cms/resolvers/search-cache.test.ts \
  src/cms/resolvers/search-prepared-cache.test.ts \
  src/cms/resolvers/search-prepared-oversize.test.ts \
  src/cms/resolvers/search-prepared-scale.test.ts \
  src/cms/resolvers/search-dataset-scale.test.ts \
  src/cms/resolvers/document-list.test.ts \
  src/app/api/search/route.test.ts

pnpm verify:quick
```

The existing source cache integration tests now model fresh JSON-parsed
objects on every cache hit. They exercise authenticated webhook refreshes and
independent projection refills, including taxonomy parent paths, Site SEO
policy, content, preview isolation and result mutation. New tests cover
bounded LRU, expiry, oversized streaming, concurrent same-revision reuse,
and full response parity across cold, warm and bypass paths.

Run the paired diagnostic benchmark (stop the server/other benchmarks first):

```bash
PROTI_SEARCH_PREPARED_SCALE=1 \
PROTI_SEARCH_PREPARED_SCALE_JSON_OUT=/tmp/proti-3f3b2-prepared-scale.json \
pnpm --dir web exec vitest run src/cms/resolvers/search-prepared-scale.test.ts
```

The report uses the same 50 scenarios and dataset sizes (100–25,000) as B.1:
two warmups and seven recorded samples per scenario in each of cold, warm
and bypass modes, with independent correctness checks and full response
equality. All three modes parse fresh mock JSON projections; cold varies the
revision, warm repeats it, bypass streams as in B.1. The report distinguishes
actual prepared hits from oversize streaming. Compare warm vs bypass and
cold vs bypass within this report, not wall times directly against B.1's
non-serialized fixture reads. The new indexMs also includes page/taxonomy map
building on misses, unlike B.1. Review memory snapshots cautiously.

For live confirmation, start a local **production build** with
`PROTI_SEARCH_PERF_DEBUG=1`, without Draft Mode, and make repeated eligible
Search requests against the same Site/locale at different query terms.
Resolver logs include `preparedCacheStatus` (miss, hit, bypass, oversize);
source-refill records remain separate. A hit is expected when all three
persistent source revisions remain unchanged and the index fits. Check that
the next eligible request after a source refill rebuilds; no query text,
source revisions, Site identifiers or CMS contents are logged by the new
diagnostic. Do not confuse a route/CDN cache hit (no resolver execution) with
prepared index reuse.

## Patch preparation checks

The project dependencies are not installed in the patch preparation workspace.
Node TypeScript syntax validation and a standalone actual-resolver/source-cache
harness with mocked Next, Sanity, React and image boundaries checked all 50
synthetic cases for complete response parity with B.1, cold/warm status,
freshness, result mutation isolation, policy separation and cache limits.
In that diagnostic, all public scenarios hit when warm, including 25,000
documents; the 25,000-document editorial cases exceeded the accounting
budget and streamed. This is intentional: correctness is preserved without
enlarging memory retention. Actual Vitest, typechecking and production build
verification remain local requirements. Do not use the standalone timing
measurements as a new baseline.

Next: B.3 performance regression using the paired report and published
Search measurements, followed by the planned safeguards and cache/resilience work.
