# Testing and regression workflow

## Onboarding acceptance

Use the Node test runner via pnpm from the root:

```bash
pnpm test:proti
pnpm test:proti:dx
pnpm test:proti:integration
```

These automated suites exercise isolated temporary projects with synthetic or mocked provider access. They check naming, locale/domain validation, ignored environment files, preservation of existing secrets and custom configuration, Git reset confirmation and rollback, fresh-project documentation and versioning, idempotent seeding, published Site checks, fixture PNG lifecycle, production URL changes, and reinitialization safety. `test:proti:dx` also verifies offline preflight, fixture route protection and documentation/command contracts; it is included in `verify:quick`. They do not deploy applications or require live credentials.

For a real installation, follow [Project Initialization](PROJECT_INITIALIZATION.md) in a disposable clean starter clone with an independent Sanity project and repository. Verify:

1. `proti:init --new-project` rejects maintained or dirty checkouts; a confirmed clean clone has new Git history, project manifests at `0.0.1`, project-owned README/changelog, no inherited release archive or temporary Git backup.
2. Configure tokens and signing secrets; run `pnpm proti:env:check`, `pnpm proti:seed --starter-content` and `pnpm proti:check`. Check the actual Site domains and published homepage.
3. Install Chromium; run `pnpm proti:visual:init` and `pnpm verify:all`, then build normally and run CMS smoke. Confirm all fixture routes are hidden in normal builds.
4. Push to the new remote and verify CI, separate Web/Studio deployments, authenticated Presentation and signed revalidation. Use the [Deployment Checklist](DEPLOYMENT_CHECKLIST.md).
5. Rerun ordinary initialization if needed: credentials, remote, authored docs, release records, project versions and new baselines must survive.

Proti tests three parts of the monorepo:

| Location  | Commands                                                     | What they verify                                                                   |
| --------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Root      | `pnpm test:proti`, `pnpm proti:check`                        | Initialization, seeding, visual-baseline lifecycle, independent project acceptance |
| `studio/` | `pnpm test`, `pnpm typecheck`, `pnpm build`                  | Sanity schema and Studio integration                                               |
| `web/`    | `pnpm test:run`, `pnpm typecheck`, `pnpm lint`, `pnpm build` | Vitest, TypeScript, ESLint, Next production build                                  |
| `web/`    | `pnpm test:e2e:smoke`                                        | Actual CMS-backed pages in Chromium and Firefox                                    |
| `web/`    | `pnpm test:e2e:visual`                                       | Deterministic fixture screenshots (Chromium desktop/mobile)                        |
| Root      | `pnpm verify:fixtures`                                       | Fixture visuals, accessibility, and Grid layout in Chromium desktop/mobile         |

## Developer shortcuts

Run `pnpm proti:commands` to list workflows. `pnpm verify:quick` validates the
local configuration and runs code/unit checks without building fixture pages.
`pnpm verify:fixtures` builds the production Web app with fixture routes and
compares visual screenshots while running accessibility and Grid layout checks.
`pnpm verify:performance` builds fixtures and runs Lighthouse budgets;
`pnpm verify:all` performs all three groups with only one fixture build.
See [Developer Commands](DEVELOPER_COMMANDS.md) for prerequisites, dry runs,
and the **never deploy a fixture-enabled build** warning. Existing CI jobs are
unchanged. For the complete release sequence (including dependency audits, normal production builds and live acceptance), use the [Deployment Checklist](DEPLOYMENT_CHECKLIST.md).

### Focused coverage and discovery

- `pnpm test:proti` and `pnpm --dir web test:performance:unit` discover every top-level `*.test.mjs` in their respective `scripts/` directories using Node 24. This includes the documentation audit, published/Search concurrency, asset, Search contract and comparison tests.
- `pnpm --dir web test:run` remains the full Vitest run; focused aliases share selectors in `web/scripts/test-groups.mjs`. `test:security` combines API-boundary and abuse coverage in one Vitest run, and `test:cache` includes prepared Search regression.
- `pnpm --dir web test:search` includes the prepared-cache, oversize, dataset and scale test files. Expensive scale measurements remain opt-in via the existing `PROTI_SEARCH_SCALE`, `PROTI_SEARCH_DATASET_SCALE` and `PROTI_SEARCH_PREPARED_SCALE` flags; their normal characterization tests still run.
- `verify:quick` checks Web and Studio TypeScript; real browser, Lighthouse and live HTTP benchmarks remain separate.

## Combined security regression

Run `pnpm test:proti:security` at the root. It executes offline environment, integration readiness, DX, connectivity/seed CLI fixtures and the Web API-boundary, CSP, Draft Mode, Forms and Polls unit tests. It does not build Web, start an external service or mutate Sanity. Local receiver and Forms route integration tests use ephemeral loopback HTTP servers and synthetic credentials. The root `test:proti` suite also includes integration readiness tests; `verify:all` already runs root and Web suites. The separate synthetic exposure audit and CMS-backed browser smoke remain necessary for release acceptance.

## Form submission protection

The combined security regression includes the Form adapter and conditional Form tests, in-flight guard tests, bounded body reader tests and route/webhook tests. Use the [Form submission protection](FORM_SUBMISSION_PROTECTION.md) checklist to verify legitimate submissions, retries, honeypot discards and signed receiver compatibility. Use a controlled destination and synthetic answers, never customer data.

## Application and API boundary regression

Run `pnpm --dir web test:api-boundaries` for the focused Search perspective,
request-host, signed revalidation, and diagnostic regression suites. The
existing `pnpm --dir web test:revalidation` shortcut also includes the new body,
payload, and diagnostic tests. These tests are already included in the normal
Web unit test run (`verify:quick` and `verify:all`); neither shortcut starts a
server or requires a live Sanity dataset.

See [API Boundary Regression](API_BOUNDARY_REGRESSION.md) for the complete
acceptance checklist, including production-mode builds, authenticated
Presentation, and signed webhook delivery to a deployed endpoint. Fixture
verification is not a substitute for those checks.

## Browser security header regression

Run `pnpm --dir web exec vitest run src/lib/security/security-headers.test.ts src/lib/security/content-security-policy.test.ts src/app/api/csp-report/route.test.ts`
for baseline and both CSP mode configuration tests (included in `verify:all`).
CMS-backed `test:e2e:smoke` checks real document and API response headers and
attaches sanitized CSP directive counts (`csp-violation-directives`) to the
Playwright report. It checks the receiver, a deliberate harmless data fetch
(allowed in Report-Only, blocked in enforcement), and same-origin/unlisted
framing. Actual browser report delivery and authenticated Studio remain
manual checks (see [Security Headers](SECURITY_HEADERS.md)). Unexpected CSP
violations collected on ordinary page loads fail enforced smoke tests;
Report-Only counts remain informational. Run both modes with a fixture-disabled
build and matching `PROTI_CSP_MODE` shell settings for build and smoke.
See [Security Headers](SECURITY_HEADERS.md) for ingress/HSTS and Presentation
acceptance checks that require a deployed environment.

## Credential exposure regression

The offline DX suite checks credential-reading server module guards, CLI destination restrictions and synthetic scanner behavior. Run `node scripts/proti-secret-exposure.mjs` separately for a fixture-disabled local build and published HTML/RSC scan with fake credentials. This replaces `web/.next`: **never deploy the synthetic build**, and rebuild normally afterwards. See [Secret exposure regression](SECRET_EXPOSURE.md).

## Smoke tests versus visual tests

**Smoke** checks published pages via the real Site resolver and needs configured
Sanity content. It uses `http://localhost:3000`, since hostname matching means
`127.0.0.1` may not resolve the same Site. Build with
`PROTI_VISUAL_FIXTURES=0`. A homepage-only project is supported. See the
[published Site/homepage checklist](PROJECT_INITIALIZATION.md#7-verify-ci-smoke-tests).
Fixture route gating is tested separately by fixture specs when fixtures are disabled.

**Visual** checks version-controlled component fixture routes. It uses real
Proti/Mino UI rendering but no live CMS content; build with
`PROTI_VISUAL_FIXTURES=1`. It is expected to skip its route-gating checks in
this mode. It runs only Chromium desktop and mobile screenshot comparisons.

**Never compare both modes against the same build:** run a separate `pnpm build`
when switching the flag.

## Local commands

From the repository root:

```bash
pnpm test:proti
pnpm proti:env:check  # offline environment preflight; no Sanity requests
pnpm --dir studio test
pnpm --dir studio build
pnpm --dir web test:run
pnpm --dir web typecheck
pnpm --dir web lint

# CMS-backed smoke (stop any server on port 3000 first)
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 \
PLAYWRIGHT_BASE_URL=http://localhost:3000 \
PLAYWRIGHT_WEB_SERVER_COMMAND='pnpm exec next start -p 3000' \
E2E_HOME_PATH=/ pnpm --dir web test:e2e:smoke

# Fixture visual regression (rebuild first)
PROTI_VISUAL_FIXTURES=1 pnpm --dir web build
PROTI_VISUAL_FIXTURES=1 PLAYWRIGHT_SKIP_WEBSERVER=0 \
pnpm --dir web test:e2e:visual
```

For newly initialized sites, once environment setup is complete, run `pnpm proti:visual:init` to create project-owned **fixture** snapshots. The initializer checks the expected inventory in `scripts/proti-visual-fixtures.mjs`. Use `--force` only when deliberately reviewing and replacing existing baselines; never run it to silence unexplained differences.

## Screenshot policy

Compare without `--update-snapshots` by default. On a failure, inspect
expected, actual, diff, trace, and context in `web/test-results/` and
`web/playwright-report/`. When the difference is understood and approved,
rebuild in fixture mode, update **only the affected fixture spec** with
`pnpm --dir web exec playwright test <fixture-spec> --update-snapshots`
(and the relevant Chromium projects), inspect the changed PNGs, then rerun
comparisons without updating. CI never accepts new baseline images automatically.

`web/e2e/.env.e2e` is for CMS-backed integration routes; `.env.local` secrets must not be committed. Playwright's exact projects, screenshots, and readiness endpoint are configured in `web/playwright.config.ts`.

## Verify a UI or block change

1. Run `pnpm verify:quick` at the root (offline env check + root/Web/Studio tests, lint/typecheck and runner tests).
2. Run `pnpm verify:fixtures` (one guarded production Web build, Chromium desktop/mobile fixture screenshots, automated accessibility and delayed Grid image-layout checks).
3. Run `pnpm verify:performance` when the change affects layout, images, CSS, fonts, JavaScript or critical rendering; it builds fixtures and runs Lighthouse on Hero, Grid and Navigation. `pnpm verify:all` combines the workflows with a single fixture build.
4. Review failed screenshots **before** updating baselines. After confirming a visual change is intended, rebuild fixtures, run the **specific fixture spec** with `--update-snapshots`, inspect PNGs, and rerun without updating. The `pnpm --dir web test:e2e:update` shortcut updates all six fixture specs; use it only when intentionally reviewing the full baseline set.
5. For changes to Sanity data, routing, publication or revalidation, run the separate CMS-backed smoke suite against a **normal non-fixture** build (and ensure the appropriate published Site domain is configured).

## Lighthouse performance checks

The deterministic Lighthouse runner records desktop/mobile medians from three runs per route. Current enforced goals: Lighthouse score **≥ 90**, LCP **≤ 2.5 s**, CLS **≤ 0.1**; TBT **≤ 200 ms** is a warning-only optimization target. These are **lab** measurements, not real-user INP. Reports are saved under `web/performance-results/lighthouse/`, including `summary.md` and `summary.json`; GitHub Actions should retain raw reports when a budget fails. See [Developer Commands](DEVELOPER_COMMANDS.md).

See [Visual CI](VISUAL_CI.md), [Project Initialization](PROJECT_INITIALIZATION.md),
[SEO/GEO](SEO_GEO.md), and [Deployment Checklist](DEPLOYMENT_CHECKLIST.md).

## Integration authentication regression

See [Integration authentication](INTEGRATION_AUTHENTICATION.md) for the focused tests and manual acceptance procedure. CMS-backed smoke tests check unauthenticated preview enable/locate rejection and the fixed exit redirect, including no-store and no-referrer headers. Authenticated Studio Presentation and real integration delivery still require manual verification.

### Poll vote integrity

Run `pnpm --dir web exec vitest run src/lib/polls src/app/api/poll/vote/route.test.ts src/components/BlockRenderer/Poll.test.tsx` or the combined `pnpm test:proti:security`. These cover the bounded reader, capacity guard, attempt receipts, revision conflict recovery, ambiguous commit failures, legacy cookies and browser adapter retry behavior. For disposable live Poll checks and limitations, see [Poll vote integrity](POLL_VOTE_INTEGRITY.md).

### API rate limiting

Run `pnpm --dir web exec vitest run src/lib/security/rate-limit.test.ts src/app/api/forms/submit/route.test.ts src/app/api/poll/vote/route.test.ts src/app/api/search/route.test.ts src/app/api/csp-report/route.test.ts`. The combined security command includes these tests. Use fresh isolated limiter instances in route tests to avoid order-dependent counters; no production bypass is needed. Test the aggregate budget locally with the read-only smoke procedure in [Rate limiting](RATE_LIMITING.md). Provider-level IP trust and distributed limits require deployed acceptance checks; never load-test production without authorization.

### Combined abuse prevention

Run `pnpm test:proti:abuse` for focused Forms, Polls, Search, CSP and request-budget regression, including the local webhook receiver and real HTTP Forms delivery test. Run `pnpm proti:forms:webhook` for manual local testing; follow [Abuse prevention acceptance](ABUSE_PREVENTION.md) for setup and release checks. No live Sanity credentials are needed for the automated abuse suite.

### Published performance baseline

Use the [Performance guide](PERFORMANCE.md) to capture real CMS-backed HTTP, Search and browser samples separately from fixture Lighthouse budgets. `pnpm --dir web test:performance:unit` covers all unit tests for the read-only HTTP, asset and Search benchmark tooling. No production runtime changes or new latency gates are introduced in this batch.

### Published Search dataset caching

Run `pnpm --dir web test:search` and `pnpm --dir web test:revalidation` for the source reuse and tag registration tests, followed by the real production-server benchmark and signed webhook freshness checks in [Cache regression](CACHE_REGRESSION.md). Batch 3C.2 extends `search-cache.test.ts` with handler-to-resolver freshness tests using a modeled cache, adds draft/version rejection regressions, and enables the native Sanity query propagation delay. Follow the deployed acceptance matrix in the same guide. Mocked cache tests do not establish real Next.js cache hit rates or provider propagation.

### Cache regression

Run `pnpm test:proti:cache` for the combined offline cache regression. The full Web unit run and performance tooling suite already include these cases. Real Next.js cache expiry, HTML/RSC policy, draft isolation and signed deployed webhook delivery are separate checks in [Combined cache acceptance](CACHE_REGRESSION.md).
