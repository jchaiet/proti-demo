# Batch 3E.1 — Image, font and asset delivery baseline

## Scope and reference

This batch adds measurement tooling and relocates Lighthouse output. It does not change application rendering, image URL generation, Mino UI imports, fonts, CSS, CMS schemas, cache policies or screenshot baselines. Keep the restored 3D.3 runtime architecture and the 3D.5 regression reference.

3D.5 (December 11, 2026) recorded 187.3 KiB of initial homepage JavaScript transfer and 602.4 KiB decoded JS, with unchanged HTML/RSC sizes versus 3D.3. The full build had 21 CSS files (285,807 raw bytes; 50,483 gzip bytes); those totals are NOT per-page CSS delivery. Six fixture/profile Lighthouse medians achieved score 100, CLS 0, LCP 245–566 ms desktop / 1059–1206 ms mobile, TBT 0 desktop / 34–65 ms mobile. These are local lab measurements, not production field results. Do not tighten budgets just because these simple fixtures score 100.

## Lighthouse report location

`pnpm verify:performance` still builds with fixtures enabled, starts its own server, collects three runs per fixture/profile, enforces the existing budgets and stops the server. Reports now go to `web/performance-results/lighthouse/` (summary.json, summary.md, desktop/, mobile/). A subsequent Playwright run clearing `web/test-results/` no longer deletes them. Each new Lighthouse run replaces only the dedicated Lighthouse directory; copy a report you intend to compare elsewhere before running again. The new `web/performance-results/.gitignore` keeps generated reports out of version control.

The supplied source archive did not include `.github/` or `web/.lighthouserc.cjs`. Preserve the actual Lighthouse configuration. If a workflow uploads `web/test-results/performance`, update that artifact path to `web/performance-results/lighthouse/` (or the equivalent relative path for its working directory). Retain existing `if: always()`/failure behavior, artifact name and retention policy. Check with `grep -R -n 'test-results/performance' .github 2>/dev/null` from the repository root. Do not replace a workflow from a reconstructed copy. Existing reports are not migrated automatically.

## Current source review (not a runtime diagnosis)

- `web/src/cms/resolvers/image.ts` already uses the complete Sanity image object to preserve crop/hotspot, automatic format negotiation, width/height/quality transforms, and responsive candidates bounded by source width. The fixture path bypasses the CDN and does not advertise CDN variants.
- `web/src/cms/resolvers/image-widths.ts` defines shared hero, standard and content width ladders; image delivery and size mapper tests already exist.
- `web/src/app/globals.css` imports Mino UI tokens and `mino-overrides.css`; the body default is Arial/Helvetica/sans-serif. Actual Mino package CSS and network font delivery must be measured, not inferred from this default.
- The installed Mino tarball was absent from the supplied archive. The earlier dynamic-import CSS regressions remain deferred; no import or cascade restructuring is proposed here.

## Verify the tooling

From the repository root:

```sh
node --test web/scripts/performance-asset-audit.test.mjs web/scripts/performance-runner.test.mjs
pnpm --dir web test:performance:unit
```

The runner unit tests use a fake pnpm/Lighthouse server. The asset-audit unit tests use synthetic Resource Timing data and a mocked browser; they are not live browser measurements. The existing performance unit command now also includes the 3D.5 comparator and new asset-audit tests.

Stop any running web server, then run `pnpm verify:performance`. Check and copy the new summary:

```sh
ls -lh web/performance-results/lighthouse/
cp web/performance-results/lighthouse/summary.json /tmp/proti-3e1-lighthouse.json
```

The fixture build from this command can be reused for the fixture asset audit. If the earlier 3D.5 SSR checks are still outstanding, run them now before starting a persistent server:

```sh
PROTI_VISUAL_FIXTURES=1 pnpm --dir web exec playwright test e2e/frontend-ssr.spec.ts --project chromium-desktop --project chromium-mobile --workers=1
```

The Lighthouse summary should remain in the new location after Playwright exits.

## Fixture asset baseline

Start the existing fixture-enabled production build:

```sh
PROTI_VISUAL_FIXTURES=1 pnpm --dir web start
```

In a second terminal, from repository root:

```sh
node web/scripts/performance-asset-audit.mjs \
  --base-url http://localhost:3000 \
  --path /visual-fixtures/hero \
  --path /visual-fixtures/content \
  --path /visual-fixtures/grid \
  --path /visual-fixtures/cards \
  --path /visual-fixtures/carousel \
  --path /visual-fixtures/navigation \
  --profile both --samples 3 \
  --json-out /tmp/proti-3e1-fixture-assets.json
```

Fixtures establish stable DOM/asset behavior, not real Sanity image byte costs.

## Published asset baseline

Stop the server, then build and start with fixtures disabled:

```sh
rm -rf web/.next
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 pnpm --dir web start
```

In a second terminal:

```sh
node web/scripts/performance-asset-audit.mjs \
  --base-url http://localhost:3000 \
  --path / --path /search --path '/search?q=first' --path /es-us \
  --profile both --samples 3 \
  --json-out /tmp/proti-3e1-published-assets.json
```

Add explicit `--path` values for the actual standard page, Blog, Author and Taxonomy URLs from your E2E configuration (if configured), especially pages with large hero images and many cards. Do not pass placeholder paths, authenticated URLs, or draft/preview URLs. The tool requires a 200 HTML response at the exact path and rejects navigation redirects. Use a new output filename when repeating an audit; it will not overwrite an existing report.

## How to interpret the report

Fresh anonymous Chromium contexts, service workers blocked, desktop 1440×900 and mobile 390×844 at DPR 2 (same profiles as the bundle audit), three samples per route/profile, load plus a 2-second observation window. No scrolling, interaction, extra resource fetches, CPU/network throttling or new dependencies. This measures the initial observation window, not a whole scroll session, cold CDN cache or field performance.

Each sample records:

- image, font and stylesheet Resource Timing entries with observed transfer/encoded/decoded bytes, timing, origin, selected response status, content type and cache-control when available;
- cross-origin resource counts, size-unavailable counts, zero-transfer counts, asset request failures and asset URLs observed by Playwright without a corresponding timing entry;
- selected image source, declared dimensions, rendered dimensions, natural dimensions, viewport intersection heuristic, loading/fetchpriority/decoding, srcset presence, sizes, picture source count and requested URL width when available;
- approximate requested-width / (rendered CSS width × DPR) ratio for explicit width parameters only. A ratio above 1 is not automatically waste: responsive candidate ladders, crop, zoom and image quality matter. Natural width can be density corrected;
- font-face loading state, stylesheet order and preload links; and last observed LCP candidate (URL/tag/time when available).

Resource Timing may hide all cross-origin sizes unless Timing-Allow-Origin permits access. Such entries carry null sizes and are excluded from measured-byte totals, which are lower bounds rather than total network cost. Zero same-origin transfer may indicate cache reuse, not a missing asset. Asset-request failures and untimed requests are advisory, not silently counted as zero-size successes. Response metadata is matched by URL and is not a full redirect/duplicate-request trace. Inspect repeated failures before optimizing. Browser currentSrc/geometry are observations at the end of the window, not guaranteed initial SSR attributes; viewport intersection is not a complete visibility or LCP test. CSS background images may appear in resource entries, not in the DOM image inventory. Inline assets do not have independent network transfers. The LCP observation is not equivalent to Lighthouse LCP; null candidates are not zero. Font loading state does not prove glyph usage. This baseline is not a new release gate.

The report strips arbitrary asset query values and inline data, but public route paths, asset paths, and the selected safe transform parameters remain. Review reports before sharing and use only public, non-sensitive paths.

## Acceptance and next step

- New and existing available performance unit tests pass.
- Lighthouse reports survive subsequent Playwright cleanup; existing score/LCP/CLS budgets still pass.
- Both asset reports contain successful route/profile samples with explicit unavailable-size/failure evidence. No new CSS or rendering changes.
- Review production image selection, LCP candidates, CSS/font transfer and unknown CDN sizes before choosing changes in 3E.2. For inaccessible cross-origin sizes, inspect the browser Network panel (actual response sizes) or detailed Lighthouse reports; do not assume they cost zero.

Return the two asset JSON reports and the new Lighthouse summary. Keep prior 3D.5 bundle and HTTP measurements; no need to repeat them for this tooling-only batch. Bundle module attribution, Mino CSS isolation, preview/deployed cache checks remain open independently.
