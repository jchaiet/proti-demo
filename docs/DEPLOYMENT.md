# Deployment, Presentation, and revalidation (v0.4.0)

Proti Web and Sanity Studio are deployed **independently**. The v0.4.0 standalone-project rehearsal validated a fresh Sanity project/Studio, a Vercel Web deployment, published Site routing, draft Presentation, and signed publish/revalidation. This guide describes the reproducible process; provision provider accounts, IDs, permissions, and secrets yourself.

## 1. Prepare the independent project

Create an independent implementation with `pnpm proti:init --new-project` **in a fresh clone**, not the maintained Proti repository. Configure Sanity credentials and run `pnpm proti:seed --starter-content` for a minimal Home/navigation. Confirm the Site record and homepage are **published**. Site → Routing should include:

```text
localhost
<your-web-project>.vercel.app
```

Set `canonicalDomain` to your production hostname, not localhost. `localhost` is needed for local development and GitHub Actions; it is not the canonical public URL. Keep `proti.config.json` in sync with the published Site.

## 2. Deploy Web to Vercel

Create a Vercel project connected to your **independent GitHub repository**. Recommended settings for the validated setup:

| Setting          | Value                                                               |
| ---------------- | ------------------------------------------------------------------- |
| Framework preset | Next.js                                                             |
| Root Directory   | `web`                                                               |
| Node.js          | 24 (validated with 24.19.0)                                         |
| Install/build    | Use the pnpm workspace/lockfile and default Next.js build for `web` |
| Output Directory | Default (do not set a custom output path)                           |

The `web/` application consumes a local `mino-ui-<version>.tgz` dependency. Commit the tarball and a correct **root** `pnpm-lock.yaml` so cloud installs can resolve it.

Set production Web environment variables in **Vercel** (separate from GitHub Actions):

```text
NEXT_SANITY_PROJECT_ID
NEXT_SANITY_DATASET
NEXT_SANITY_STUDIO_URL
SANITY_API_READ_TOKEN
SANITY_API_WRITE_TOKEN
SANITY_REVALIDATE_SECRET
```

Use the matching independent project, dataset, and Studio deployment. Store the read/write tokens and webhook secret as protected Web environment variables. Keep the write token and webhook secret server-only; the read token is intentionally passed to Draft Mode browsers by Sanity Live, so use a dedicated Viewer-equivalent read-only token. Do not deploy `SANITY_API_SEED_TOKEN`; it is an optional CLI-only credential. Use distinct Poll and provisioning tokens, and omit the deployed write token if Polls are disabled. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md) and the [Environment and Secret Inventory](ENVIRONMENT_INVENTORY.md) for feature-specific settings and exposure. If you use Forms webhook forwarding, configure `FORM_WEBHOOK_DESTINATIONS` as a server-side production variable without wrapping the JSON in literal shell quotes; see [Multiple Form Webhooks](FORMS_WEBHOOK_ROUTING.md). Redeploy Web when required for changed runtime/build settings.

For Polls, configure both `SANITY_API_WRITE_TOKEN` and `POLL_VISITOR_SECRET` (at least 32 characters after trimming), plus `POLL_ALLOWED_ORIGINS` for production POSTs (e.g. `https://www.example.com,https://example.com` in Vercel). Use the actual public Web origins, not Studio URLs, paths, wildcards or localhost. The deduplication warning is an expected advisory, not a missing deployment setting. Generate a stable secret with `openssl rand -hex 32` only if one does not already exist. For Forms use the Web template for the default or named destinations and origins. Remove retired Redis and rate-limit configuration from existing deployments after confirming no custom consumers. Run `pnpm proti:env:check --target=web --mode=production` against the actual deployment configuration before building. Keep all `SANITY_STUDIO_*` values public-only.

Confirm `https://<web-host>/` loads its published Homepage. A 404 with a healthy Next server usually means a missing **published Site/domain/homepage**, not a broken Playwright server. `/api/health` confirms only server readiness.

### Request host and reverse proxies

Proti selects the Site from the validated `Host` header, not `X-Forwarded-Host` or `Forwarded`. Vercel provides the same value in `Host` and `X-Forwarded-Host` by design ([request headers](https://vercel.com/docs/headers/request-headers)). No new environment variable is required. If self-hosting or placing another proxy in front of Proti, configure ingress to accept only intended domains and preserve the public Host when forwarding. Do not depend on a forwarded-host override. Register each production or preview hostname on its intended Site (including a stable preview alias if used). Keep canonicalDomain set to the canonical public hostname. Unknown or invalid Host values do not select a default Site.

### Browser security headers

Web applies baseline security headers from `web/next.config.ts` and disables
Next.js's `X-Powered-By` header. Verify public HTTPS responses and ingress-managed
HSTS, including any separate CDN/proxy; Vercel documents a default two-year
HSTS policy. Do not add blanket framing restrictions that block Studio
Presentation. Follow [Security Headers](SECURITY_HEADERS.md) for the current
policy, response checks and CSP rollout. CSP is generated at Web build time
from the existing Sanity environment configuration and optional
`PROTI_CSP_ALLOWED_ORIGINS`. Production builds default to enforcement; set
`PROTI_CSP_MODE=report-only` for staged compatibility testing or rollback,
then rebuild/redeploy after mode or origin changes. Verify the actual header
and authenticated Presentation in Preview before enabling enforcement in
Production. Both modes advertise the same-origin `/api/csp-report` receiver. Keep optional
`PROTI_CSP_REPORT_LOGGING` unset in normal production; the public receiver
bounds individual payloads but is not a request rate limiter.

## 3. Deploy Sanity Studio

Studio reads shared connection values (`SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET`, optional `SANITY_STUDIO_APP_ID`) from its environment; `studio/sanity.cli.ts` does **not** hardcode the demo Sanity App ID. Ensure Studio builds/deploys to your project's own Studio application.

From `studio/`:

```bash
pnpm build
pnpm deploy
```

The Studio's Presentation URL is **mode-specific**:

```text
studio/.env.development → SANITY_STUDIO_PREVIEW_URL=http://localhost:3000
studio/.env.production  → SANITY_STUDIO_PREVIEW_URL=https://<web-host>
```

These two files should be tracked if they contain only public preview URLs. Keep IDs/App ID/local overrides in `studio/.env.local` (not committed). In GitHub's Studio job, **do not set** `SANITY_STUDIO_PREVIEW_URL=http://localhost:3000` as a global override; that can supersede the production file.

If the production Web hostname was unknown during init, configure it once deployed:

```bash
pnpm proti:configure:production --url=https://<web-host>
```

Run that command from the **repository root**, using the full public HTTPS origin (no path/query). It updates `studio/.env.production` and `proti.config.json`, not the dev URL or Sanity Site document. **Redeploy Studio** after this change. Confirm Studio Presentation opens the production Web URL rather than localhost. The URL change alone does not require redeploying Web.

Also configure allowed origins/CORS and any Presentation/preview access settings for the actual Web and Studio hosts in Sanity's project management UI.

## 4. Configure signed Sanity publish revalidation

Webhook URL:

```text
POST https://<web-host>/api/revalidate
```

The deployed Web uses `SANITY_REVALIDATE_SECRET` to validate the Sanity document webhook signature. If not already configured, generate a production secret with `openssl rand -hex 32` and set it in Vercel. In [Sanity Manage](https://www.sanity.io/manage), open the project’s API → Webhooks, create or edit the document webhook and enter the **same secret** in its Secret field. See [Sanity webhook configuration](https://www.sanity.io/docs/content-lake/webhooks#secret). Coordinate any rotation on both sides. Do **not** paste an invented or incomplete filter/projection: use the canonical exports from:

```text
web/src/cms/revalidation/webhook.ts
```

Settings:

- Document webhook; **Include drafts: off** and **Include versions: off**.
- Use the exported filter and projection, including `before()` and `after()` snapshots.
- Target the actual deployed hostname; previous failures came from an incorrect endpoint URL even when the server/Studio were healthy.
- Check Sanity delivery logs and Vercel function logs if publishing does not invalidate content.

The Web's `/api/revalidate` route validates the signature, resolves affected dependencies (including route changes/deletes), and invalidates the relevant published paths. Publishing content in Sanity should update production without a redeploy.

The revalidation endpoint accepts up to 256 KiB (262,144 bytes) of the projected webhook body. It enforces this limit on the actual request stream even if `Content-Length` is absent or understates the size. A missing signature is rejected before reading; the original bounded body is then passed to Sanity's native signature verifier, and both document snapshots are checked before dependency planning. Keep the canonical projection narrow: do not send full page content. The native verifier enables its query-index propagation delay (normally about three seconds after a valid signature). Signed draft/release-version snapshots are rejected with `400` before dependency planning; keep both inclusion settings off. This delay reduces, but cannot eliminate, stale-refill races.

For a configured endpoint, oversized signed-header requests return `413`; missing signatures and invalid signatures on parseable bodies return `401`; malformed JSON or unsupported/invalid snapshots return `400`. Missing server configuration still returns `503`. No dependency planning or cache invalidation occurs for rejected requests. Next.js handles unsupported methods. The limit does not implement rate limiting, replay deduplication or request deadlines. If legitimate projected events exceed the cap, review their actual payload size before changing it.

### Revalidation delivery diagnostics

Every response generated by the POST handler includes a server-generated `X-Proti-Request-Id` header. Use it to match the Sanity delivery response to structured Web function logs (`source: "proti.revalidation"`). The incoming `idempotency-key` is not used as a log identifier; repeated deliveries receive fresh request IDs and are processed normally. The existing authenticated success response is unchanged.

| Event                 | Meaning                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `started`             | Signature and snapshots accepted; dependency planning begins.                             |
| `completed`           | All synchronous path/tag invalidation calls returned and a success response was prepared. |
| `rejected`            | Request or configuration rejected; `reason` and status explain the boundary.              |
| `dependency_failed`   | Dependency planning threw or rejected.                                                    |
| `invalidation_failed` | A path or tag invalidation call threw.                                                    |
| `unexpected_error`    | Another unhandled processing error occurred.                                              |

Logs include stage, duration and request ID; after authentication and snapshot validation they may also include document type, operation, planned path count, registered path count and Site/Search dataset tag registration status. They do not include raw errors, headers, document IDs, payload values, tokens, signatures, or individual paths. Successful/started events are informational; client rejections are warnings; 500/503 failures are errors.

A dependency or synchronous invalidation failure returns HTTP `500` with a generic message. The handler stops at the first failure; prior invalidation calls are not rolled back. `registeredPathCount` counts successful calls to `revalidatePath`, not confirmed cache refreshes. `siteTagRegistered` is present when a Site tag invalidation is attempted; `searchDatasetTagRegistered` is present for Search source invalidation attempts. A `200` confirms the handler registered its invalidation calls, not that every page has regenerated or that downstream cache work cannot fail. Check Sanity delivery logs for retry status and verify the affected public pages. Re-deliver a failed signed event if needed using the existing Sanity delivery tooling; no automatic retry or persistent deduplication is added by Proti. Continue to verify successful publishing against the actual deployed endpoint. See [Search dataset freshness acceptance](SEARCH_DATASET_CACHE.md#batch-3c2-deployed-freshness-acceptance) for the test matrix and fallback limitations.

## 5. Verify Presentation, publication, and privacy

1. Publish Site and homepage and verify the public Web URL.
2. In Sanity Studio, edit the homepage **without publishing**.
3. Open **Presentation** and confirm the draft appears there.
4. Open the public Web URL in a clean/incognito session; confirm the unpublished draft is **not visible**.
5. Publish the edit and confirm the public site updates through webhook revalidation without redeploying.
6. Revert/publish an innocuous change to test the inverse path.
7. Verify links, SEO canonical/hreflang, sitemap, robots, and at least one secondary locale if authored.

Do not use a local `pnpm start` server as proof the remote webhook reaches production: the local server ordinarily has no publicly reachable webhook endpoint.

For the combined v0.9.0 application boundary acceptance checks, including
published Search within Draft Mode and signed webhook delivery correlation,
see [API Boundary Regression](API_BOUNDARY_REGRESSION.md).

## 6. GitHub Actions and visuals

The CI workflow has Studio, Web, Playwright smoke, and Playwright visual jobs. It uses **`http://localhost:3000`** in browser jobs, starts `pnpm exec next start -p 3000`, and checks readiness through `/api/health`. The published Site must include `localhost` and the published default-locale homepage or the homepage smoke tests fail with 404. See [smoke setup and troubleshooting](PROJECT_INITIALIZATION.md#7-verify-ci-smoke-tests).

Before the first PR in an independent project, create and commit its own screenshot baselines:

```bash
pnpm --dir web exec playwright install --with-deps chromium firefox
pnpm proti:visual:init
```

CI does **not** regenerate baselines. These fixture snapshots are independent of published Sanity content. Run the separate CMS smoke suite on a normal production build before pushing; evaluate screenshot differences rather than increasing tolerance automatically.

## Release deployment checklist

- [ ] Root/Web/Studio versions, Mino tarball, and lockfile agree.
- [ ] GitHub `main`/PR history protected; `pnpm test:proti` and all required jobs green.
- [ ] `proti:check` has no unexpected errors; `localhost` and production host exist in the **published** Site domains.
- [ ] Studio project/dataset/App ID and production Presentation point to this implementation, not the demo or localhost.
- [ ] Web hosting contains the required credentials and **correct** webhook secret.
- [ ] Draft visible only through authenticated Presentation; publishing refreshes public content.
- [ ] All example/environment artifacts are reviewed for secret leakage.
- [ ] Production URLs, canonical/hreflang, and navigation are checked before release/tag.

See [Configuration](CONFIGURATION.md), [Editor Guide](EDITOR_GUIDE.md), and [Release Checklist](RELEASE_CHECKLIST.md).

## Integration authentication and credential rotation

See [Integration authentication](INTEGRATION_AUTHENTICATION.md) for preview endpoint privacy headers, trusted webhook destinations, cookie constraints and coordinated credential rotation. Verify actual deployed preview responses and signed webhook delivery; do not log secret-bearing preview URLs.

### Local API rate limits and optional edge protection

Batch 2D enables process-local budgets on Forms, Poll GET/POST, Search and CSP reports without additional credentials or services. See [Rate limiting](RATE_LIMITING.md) for the exact limits, optional Vercel Firewall rules and reverse-proxy caveats. Do not add arbitrary forwarding-header trust or turn on provider rules without testing legitimate clients, shared networks and preview deployments.

### Batch 3C.5 cache regression

The signed webhook remains the primary invalidation mechanism; ordinary published CMS data now has a 300-second fallback interval, and Search has a separate 60-second interval. Neither guarantees a maximum stale age. Verify actual delivery and cross-route freshness using [Combined cache acceptance](CACHE_REGRESSION.md).
