# Performance measurement and regression

Measure before changing queries, rendering boundaries or assets. Keep generated
reports outside version control, use synthetic content or public test routes,
and compare the same data, browser, build, hostname, locale and machine. Local
measurements are not production throughput guarantees.

## Deterministic fixture budgets

From the repository root, with port 3000 free and Chrome/Chromium available:

```bash
pnpm --dir web test:performance:unit
pnpm verify:performance
```

The runner builds fixture mode and checks Hero, Grid and Navigation on desktop
and mobile. Three Lighthouse runs per route/profile are aggregated by median;
performance ≥ 90, LCP ≤ 2.5 s and CLS ≤ 0.1 are blocking; TBT ≤ 200 ms is a
warning. These are lab measurements, not real-user INP. Reports and
`summary.json`/`summary.md` are saved under
`web/performance-results/lighthouse/`; CI uploads them even on failure. A new
run replaces its own Lighthouse output, so copy reports needed for comparisons
elsewhere before rerunning. Do not commit generated results or deploy fixture
builds. See [Testing](TESTING.md) and [Visual CI](VISUAL_CI.md).

## Published pages and Search

Build and start a normal, anonymous production server with real published
test content and the appropriate Site hostname:

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 pnpm --dir web start
```

In a second terminal, from the root:

```bash
node web/scripts/published-performance-baseline.mjs \
  --base-url http://localhost:3000 --path / --path /search \
  --samples 5 --warmup 1 --require-no-store --verify-rsc \
  --json-out /tmp/proti-published.json

node web/scripts/search-performance-baseline.mjs \
  --base-url http://localhost:3000 --locale en-us \
  --term health --second-term nutrition --samples 5 --warmup 1 \
  --json-out /tmp/proti-search.json
```

Replace example paths, locale and search terms with actual published content.
For published-page HTTP and concurrency commands, `--path` must be a canonical
pathname **without a query or fragment**. Use the Search runner for search
queries; optionally supply `--list-path` for a published dynamic Document List.
The HTTP policy checks evaluate visible responses; they do not prove isolation
or provider cache behavior. See [Cache regression](CACHE_REGRESSION.md).

For a controlled concurrency baseline (run only against an authorized server):

```bash
node web/scripts/published-concurrency-baseline.mjs \
  --base-url http://localhost:3000 --path / --path /search \
  --samples 20 --json-out /tmp/proti-concurrency.json
```

The concurrency tool is bounded. Do not use it to stress real production without
permission or treat the results as a capacity guarantee. Search concurrency,
contract and comparison tools also live in `web/scripts/`; review their help
before selecting a workload. Compare correct response status/content,
latency distributions, throughput and errors; never hide failing samples.

## Dataset and prepared index scale

Use controlled synthetic datasets rather than production content. These are
opt-in and may take substantial CPU/memory:

```bash
PROTI_SEARCH_DATASET_SCALE=1 PROTI_SEARCH_DATASET_SCALE_JSON_OUT=/tmp/proti-dataset-scale.json \
pnpm --dir web exec vitest run src/cms/resolvers/search-dataset-scale.test.ts

PROTI_SEARCH_PREPARED_SCALE=1 PROTI_SEARCH_PREPARED_SCALE_JSON_OUT=/tmp/proti-prepared-scale.json \
pnpm --dir web exec vitest run src/cms/resolvers/search-prepared-scale.test.ts
```

Compare result parity, actual cache status, cold/warm/bypass timings, oversize
streaming and retained memory estimates. Provider source-cache entry limits,
runtime heap use and distributed concurrency remain separate concerns.

## Frontend assets and JavaScript

With the same normal production build running, capture first-load browser
resources from representative public pages:

```bash
node web/scripts/performance-asset-audit.mjs \
  --base-url http://localhost:3000 --path / --path /search \
  --profile both --samples 3 --json-out /tmp/proti-assets.json

node web/scripts/performance-bundle-audit.mjs \
  --base-url http://localhost:3000 --path / --path /search \
  --profile both --samples 3 --json-out /tmp/proti-bundles.json
```

These browser tools accept published query URLs such as `/search?q=first`.
Include representative Page, Blog, Author, localized and interactive routes
when available. For deterministic asset-only measurements, use a separate
fixture-enabled build/server and routes such as `/visual-fixtures/hero`,
`/visual-fixtures/grid` and `/visual-fixtures/navigation`. Never use fixture
mode for public deployment.

Use fresh browser contexts, inspect actual requested image widths against
rendered size and DPR, and check hero priority, lazy loading, reserved image
space, font readiness, stylesheets and first-party JavaScript resources. Build
inventory size is not per-route transfer size; transfer and decoded bytes
are different. Zero transfers may be reused resources, and cross-origin
timing can hide size information. Preloaded resources are not proof of
execution. The mobile sampler changes device/viewport, not Lighthouse CPU
or network throttling. Do not log secret URLs or real search histories.

Stop the app server before running the installed Next analyzer:

```bash
PROTI_VISUAL_FIXTURES=0 pnpm --dir web exec next experimental-analyze --port 4000
```

Inspect the CMS catch-all route, root layout, client module import chains and
preview boundaries. Correlate the graph with requested chunks from the same
build; an unrequested module is not proof of a route bottleneck. Preserve SSR,
interactive accessibility, localized routing, preview and LCP when changing
component boundaries.

## Regression acceptance

- Run `pnpm verify:all` plus representative CMS smoke and the applicable
  measurements after a performance change; do not update screenshot baselines
  solely to hide a regression.
- Compare repeatable before/after reports, record workload and environment,
  and retain raw reports privately or as controlled CI artifacts.
- Confirm response policy, preview isolation, signed revalidation and visible
  freshness on the actual test deployment before making cache/scale claims.
