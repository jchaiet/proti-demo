# Proti Web

The Proti Web package is the Next.js application for the Website + CMS Starter. It resolves content from Sanity, renders Mino UI components, supports localized routes, search, Draft Mode/visual editing, webhook-driven cache revalidation, and Playwright regression testing.

Start with the repository [Getting Started](../docs/GETTING_STARTED.md) guide. For common developer checks use [Developer Commands](../docs/DEVELOPER_COMMANDS.md); for adding new CMS-driven components see [Components / Mino UI](../docs/COMPONENTS.md).

See also the repository-level [Architecture](../docs/ARCHITECTURE.md), [SEO/GEO](../docs/SEO_GEO.md), [Testing](../docs/TESTING.md), and [Deployment](../docs/DEPLOYMENT.md) guides.

## Technology

The current package includes:

- Next.js
- React
- next-sanity
- Mino UI
- Vitest
- Playwright

Use `package.json` as the source of truth for exact versions.

## Install

From the Web directory:

```bash
pnpm install
```

The package currently references Mino UI through a local tarball:

```text
mino-ui-0.0.3.tgz
```

Make sure that file is present at the expected path before installing dependencies.

## Environment Variables

Copy:

```bash
cp .env.example .env.local
```

Configure:

### `NEXT_SANITY_PROJECT_ID`

Sanity project ID used by the Web application's Sanity client.

### `NEXT_SANITY_DATASET`

Sanity dataset used by the Web application.

### `NEXT_SANITY_STUDIO_URL`

URL to the matching Sanity Studio. Locally this is normally:

```text
http://localhost:3333
```

It is used by Sanity visual editing/source-map behavior.

### `SANITY_API_READ_TOKEN`

Sanity read credential for Draft Mode and draft/raw perspective reads. The current `defineLive` configuration also supplies it as the `browserToken` to Draft Mode clients; use a dedicated Viewer-equivalent read-only token, never a write-capable credential. Do not expose this value through a `NEXT_PUBLIC_*` or `SANITY_STUDIO_*` variable. Published queries use the tokenless base client. See the [Environment and Secret Inventory](../docs/ENVIRONMENT_INVENTORY.md).

### `SANITY_API_WRITE_TOKEN`

Server-side Sanity write token for Poll status and voting. The seed CLI also accepts it for legacy compatibility; prefer a distinct CLI-only `SANITY_API_SEED_TOKEN` in the repository-root `.env.local` (not this Web file) for seeding. See [Sanity token permissions](../docs/SANITY_TOKEN_PERMISSIONS.md).

Do not expose this value to the browser.

### `SANITY_REVALIDATE_SECRET`

Shared secret used to verify signed Sanity revalidation webhook requests.

The deployed webhook and Web environment must use the same secret.

For Form Blocks routed to external systems, configure `FORM_WEBHOOK_DESTINATIONS` and any default `FORM_WEBHOOK_URL`, `FORM_WEBHOOK_SECRET`, and `FORM_ALLOWED_ORIGINS` as **server-side** environment variables for the target deployment; never put webhook destination secrets in Studio. See [Form webhook routing](../docs/FORMS_WEBHOOK_ROUTING.md).

## Independent-project setup

Do not run `proti:init` inside the maintained `proti-demo` repository. In a **clean, separate clone**, use `pnpm proti:init --new-project` with exact typed Git-history confirmation, then seed and verify the published Site. See [Project Initialization](../docs/PROJECT_INITIALIZATION.md). The Web package name and Sanity connection are project-specific, and demo screenshot baselines are removed on first independent initialization.

## Development

```bash
pnpm dev
```

The local site normally runs at:

```text
http://localhost:3000
```

Proti resolves the active Site from the **request hostname**. The **published** Sanity Site → Routing `domains` should contain `localhost` (no port) and the production hostname; `127.0.0.1` does not match `localhost` unless added separately. New-project initialization includes `localhost` automatically, but the Site document must still be published.

### Development caching

Published Sanity reads bypass the persistent production cache while `NODE_ENV=development`, so published Studio changes should appear locally after a normal refresh.

Production builds intentionally keep the persistent cache and rely on the Sanity revalidation webhook.

## Production Build

```bash
pnpm build
pnpm start
```

A local production build is useful for final routing, caching, and Playwright validation.

Do not expect a local `pnpm start` server to automatically receive a remotely-triggered Sanity webhook unless that local server is publicly reachable. Verify real webhook behavior against a deployed environment.

## Routing and Locales

Proti uses host-based Site resolution and locale-aware public URLs.

The default locale has no locale prefix:

```text
/products/widget
```

Additional locales use a prefix:

```text
/us-es/products/widget
```

Translated content should keep the same logical path when possible.

### Language selector

The language selector represents exact translations of the current route:

- Existing alternate translation: show it.
- Missing alternate translation: do not show it.
- No additional translations: hide the language selector.
- Do not redirect a missing translation to the alternate locale homepage.

Query strings are preserved when switching between exact translations.

## Sanity Draft Mode and Visual Editing

Draft Mode uses the Sanity drafts perspective and requires `SANITY_API_READ_TOKEN`.

Published reads use the published perspective. Draft reads use Sanity Live so Presentation/visual editing can update without a manual refresh.

The Studio URL is taken from `NEXT_SANITY_STUDIO_URL`, with local Studio typically running at `http://localhost:3333`.

## Cache Revalidation

Production published reads are cached until invalidated by the Sanity publish webhook.

The endpoint is:

```text
POST /api/revalidate
```

The route validates the signed Sanity webhook with `SANITY_REVALIDATE_SECRET` and computes all affected paths before calling Next.js `revalidatePath()`.

Webhook configuration is defined in:

```text
src/cms/revalidation/webhook.ts
```

That file exports the canonical webhook filter and projection.

When configuring the Sanity document webhook:

- Use the deployed `/api/revalidate` URL.
- Use the same secret as `SANITY_REVALIDATE_SECRET`.
- Keep **Include drafts** disabled.
- Keep **Include versions** disabled.
- Use the exported filter/projection from `src/cms/revalidation/webhook.ts`.

The projection includes both `before()` and `after()` states so route changes, deletes, locale changes, and similar updates can invalidate old and new paths.

## Search

Search uses visible CMS content rather than matching arbitrary rendered HTML/scripts.

Search behavior includes:

- Locale-aware results
- Taxonomy metadata
- Author metadata
- URL/query parameter state
- Relevance and supported sort modes

Use:

```bash
pnpm test:search
```

for the focused Search test suite.

## Document Lists

Document Lists support both manually selected and dynamically resolved content.

Dynamic lists support:

- Content types
- Initial taxonomy restrictions
- Initial sort
- Search
- Visitor filter groups
- Standard and custom sorting
- Pagination
- Empty/initial state messages

### Require Search or Filter

When **Require Search or Filter** is enabled, the Document List stays in its initial state until the visitor supplies at least one meaningful input.

Any of the following starts the result set:

- a non-empty search query
- an active standard visitor filter
- an active taxonomy Filter Group selection

A filter-only request uses the full eligible dynamic scope. Selecting an `All`/reset option does not count as an active filter.

If a search/filter runs and produces zero matches, the normal empty-state message is shown rather than the initial-state prompt.

### Taxonomy filter groups

Visitor taxonomy filters are explicit groups.

Example:

```text
Type
- Article
- Video

Treatment
- Asthma
- Diabetes
```

Each group controls:

- Display title
- Single vs Multiple selection
- Any vs All matching within that group
- Selected Taxonomy Terms

Different groups combine using AND semantics.

For example:

```text
(Type = Article OR Video)
AND
(Treatment = Asthma OR Diabetes)
```

### Sorting

Standard visitor sort options include:

- Relevance
- Newest
- Oldest
- Title A–Z
- Title Z–A

Custom sorts are restricted to supported/whitelisted fields and directions rather than arbitrary GROQ.

Use:

```bash
pnpm test:document-list
```

for focused Document List coverage.

## Responsive Grid Blocks

CMS Grid blocks interpret the numeric `cols` value as the desktop column count.

Mino GridBlock derives the default responsive columns as:

```text
sm: 1
md: min(desktop columns, 2)
lg: configured desktop columns
```

Examples:

```text
Desktop 1 → 1 / 1 / 1
Desktop 2 → 1 / 2 / 2
Desktop 3 → 1 / 2 / 3
Desktop 4 → 1 / 2 / 4
```

The core Mino `Grid` component keeps its original scalar semantics. Explicit responsive column objects passed directly to Mino bypass the CMS default behavior.

## Shared Block Styles

CMS blocks can project a shared `styles` configuration that is applied at the `BlockRenderer` boundary.

Supported controls are:

### Vertical Padding

- Default
- None
- Small
- Medium
- Large
- Extra Large
- 2× Extra Large
- 3× Extra Large

A non-default value replaces the block's existing vertical padding.

### Background

Current semantic options are:

- Default
- Canvas
- Surface
- Brand Subtle

Background styling is applied to the full-width block wrapper.

### Content Width

- Default
- Narrow
- Standard
- Wide
- Full Width

Content-width overrides reuse Mino's existing container/customization variables. Rich Text keeps its own reading-width behavior unless the shared Block Styles value explicitly overrides it.

When all shared style values are `Default`, the renderer preserves the original component output without adding a styling wrapper.

## Tests

### Main Vitest suite

Interactive/watch mode:

```bash
pnpm test
```

One complete run:

```bash
pnpm test:run
```

### Focused suites

```bash
pnpm test:routing
pnpm test:search
pnpm test:document-list
pnpm test:seo
pnpm test:seo-output
pnpm test:revalidation
```

### TypeScript

```bash
pnpm exec tsc --noEmit
```

### Lint

```bash
pnpm lint
```

### Production build

```bash
pnpm build
```

## Playwright

Playwright covers Chromium desktop, Chromium mobile (Pixel 7 emulation), Firefox desktop, and Firefox mobile-width testing (a narrow **desktop** Firefox viewport, not Android emulation). Optional WebKit mobile is enabled with `PLAYWRIGHT_INCLUDE_WEBKIT=1` after installing WebKit. Visual regression baselines are Chromium desktop/mobile only.

Install the managed browsers after installing dependencies:

```bash
pnpm exec playwright install chromium firefox
```

### E2E environment and server readiness

Copy the committed example and enable only routes that exist as published Sanity content:

```bash
cp e2e/.env.e2e.example e2e/.env.e2e
```

Typical configuration:

```dotenv
PLAYWRIGHT_BASE_URL=http://localhost:3000
PLAYWRIGHT_WEB_SERVER_COMMAND=pnpm exec next start -p 3000
PLAYWRIGHT_SKIP_WEBSERVER=0
E2E_HOME_PATH=/
```

`e2e/.env.e2e` is **ignored**; the example is committed. The default Playwright config starts the **production** Next.js server, with `reuseExistingServer: false`, and waits for `/api/health` rather than the CMS-backed homepage. That endpoint checks server readiness only: smoke tests still require a published Site and Home whose Routing domains include `localhost`. Port 3000 must be free.

If you explicitly start a **production** server yourself in a separate terminal (`pnpm build && pnpm start`), set `PLAYWRIGHT_SKIP_WEBSERVER=1`. Avoid combining a manually started server with `PLAYWRIGHT_SKIP_WEBSERVER=0`.

### Smoke tests

```bash
pnpm build
pnpm test:e2e:smoke
```

Smoke tests run on Chromium desktop/mobile and Firefox desktop/mobile-width projects. A homepage HTTP 404 often indicates a missing published Sanity Site/domain/homepage rather than a Playwright startup failure.

### First-time visual baselines for an independent project

From the **repository root**, after environment setup:

```bash
pnpm --dir web exec playwright install chromium
pnpm proti:visual:init
```

This checks port availability, builds fixture-enabled Web, captures all required Chromium desktop/mobile fixture screenshots, and confirms they exist. No published CMS pages are needed for these screenshots. Set `PROTI_VISUAL_PORT` to an available alternate port if needed. It refuses to overwrite existing screenshots unless run as `pnpm proti:visual:init --force`. Review and commit the new PNGs; CI **never** regenerates them.

### Normal visual-regression workflow

Run `pnpm verify:fixtures` from the repository root for the fixture-enabled build, screenshots, accessibility and Grid layout checks. To compare only the screenshots from `web/`:

```bash
PROTI_VISUAL_FIXTURES=1 pnpm build
PROTI_VISUAL_FIXTURES=1 PLAYWRIGHT_SKIP_WEBSERVER=0 pnpm test:e2e:visual
```

Keep port 3000 free. Review actual/expected/diff images before approving changes. Update only affected fixture specs where possible; for an intentional refresh of all fixture screenshots, run `PROTI_VISUAL_FIXTURES=1 pnpm test:e2e:update` against the fixture-enabled build. Review the PNGs, then rerun comparisons without updating. Never deploy a fixture-enabled build. CMS-backed smoke tests require a separate normal build. See [Visual CI](../docs/VISUAL_CI.md).

### Playwright report

```bash
pnpm test:e2e:report
```

Interactive UI mode:

```bash
pnpm test:e2e:ui
```

## Performance Budgets (v0.6.0 — Batches 1–3)

Lighthouse CI checks the fixture-backed production build on desktop and mobile,
three runs each for Hero, Grid, and Navigation (**18 total reports**).

**Blocking:** Performance ≥ 90, LCP ≤ 2.5 s, CLS ≤ 0.1.

**Warning only:** TBT ≤ 200 ms.

```bash
pnpm test:performance:unit
PROTI_VISUAL_FIXTURES=1 pnpm build
pnpm test:performance
```

Results are saved to `performance-results/lighthouse/summary.md` and `summary.json`,
with raw reports in `desktop/` and `mobile/`. An assertion failure exits with
code 1 **after preserving the reports**. The runner starts and stops its own
local production server; keep port 3000 free (or set `PROTI_PERF_PORT`).

GitHub Actions adds a standalone **Performance budgets** check on PRs and pushes
to `main` and uploads reports even when assertions fail. See
[Performance Budgets](docs/PERFORMANCE_BUDGETS.md) for requirements, limits,
Chrome setup, CI configuration and troubleshooting.

## Release Validation

Before deployment:

```bash
pnpm test:run
pnpm exec next typegen
pnpm exec tsc --noEmit
pnpm build
pnpm lint
```

Run smoke against the normal production build, then verify visual fixtures using a separate test build:

```bash
pnpm test:e2e:smoke
# From the repository root:
cd ..
pnpm verify:fixtures
```

Rebuild normally before deploying; never publish a fixture-enabled build.

After deployment, verify Sanity publish/revalidation behavior for representative Pages, Blogs, Authors, Navigation, translations, and taxonomy-driven content.
