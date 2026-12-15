# Proti production integration readiness (v0.6.0 Stage 1)

Run `pnpm proti:env:check` for offline structural configuration and `pnpm proti:check` from the repository root after configuring your project. The latter checks the _shape_ of local `web/.env.local` and exported runtime variables; it does not read values from a hosting provider's dashboard, verify webhook delivery, or mutate Sanity. Existing Sanity Site connectivity checks remain part of `proti:check`.

## How to interpret results

- `✓`: A setting is absent by design (optional integration) or has a structurally valid configuration.
- `!`: Something warrants operator review. The checker returns success if only warnings are present.
- `✗`: An explicitly configured integration is incomplete or invalid. `proti:check` returns a nonzero exit status.

Optional Forms and Polls are **not required** for a new Proti site. To validate the _production_ configuration locally, export `NODE_ENV=production` (or `VERCEL_ENV=production`) for the checker and provide the relevant non-secret/secret environment variables from a secure source. Do not paste real secrets into tickets or CI logs. `PROTI_VISUAL_FIXTURES=1` is intentionally rejected in production mode.

## Browser security headers

The Web baseline retains MIME-sniffing protection, referrer policy and
camera/microphone/geolocation restrictions, and disables `X-Powered-By`.
HSTS is managed by the HTTPS ingress. Verify actual deployment headers and
Presentation compatibility using [Security Headers](SECURITY_HEADERS.md).
A static CSP defaults to enforcement in production builds, with a build-time
Report-Only rollback mode. Enforced `frame-ancestors` limits framing to approved
origins. Deployment-specific resource/Studio compatibility and actual header
verification remain release acceptance checks.
Inline script allowance is a documented trade-off, not a strict XSS policy.
A bounded same-origin CSP report receiver is available with logging disabled
by default. Reports are untrusted; Batch 2D adds a local request budget and
a ten-second body-read deadline.

## Credentials and environment

See the [Environment and Secret Inventory](ENVIRONMENT_INVENTORY.md) for the current variable classifications and limitations. The current Sanity Live read token is shared with Draft Mode browsers; use a dedicated Viewer-equivalent token. Batch 1C.2 adds optional CLI-only provisioning credentials and removes write-token fallback from connectivity checks. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md). Batch 1C.3 adds server-only guards, restricts CLI API destination overrides and adds an opt-in synthetic credential exposure audit. See [Secret exposure regression](SECRET_EXPOSURE.md). Actual token roles, public response scan results and provider configuration remain acceptance checks.

Batch 1C.4 adds preview endpoint cache/referrer restrictions, bounded locate inputs, consistent Form webhook URL validation and bounded Poll cookie parsing. See [Integration authentication](INTEGRATION_AUTHENTICATION.md) for the authentication model, rotation guidance and remaining limitations.

## Forms

Choose either the default destination (`FORM_WEBHOOK_URL` and `FORM_WEBHOOK_SECRET`) or a JSON mapping in `FORM_WEBHOOK_DESTINATIONS`. Named mappings require a lower-case key and an object with `url` (HTTPS) and nonempty `secret`. Optional `siteIds` restrict destination usage. Do not add extra literal quotes around JSON when storing it in Vercel environment variables.

If Forms are configured, set exact comma-separated `FORM_ALLOWED_ORIGINS` (e.g., `https://www.example.com`), or use a trusted Vercel platform hostname. The local development fallback is not valid in production. The validator rejects malformed origins and credential-bearing URLs; it deliberately never prints the URL or signing secret.

**Runtime protection:** The current Forms endpoint validates JSON and field values, checks request origins, applies a honeypot, and forwards to configured webhooks. Batch 2B adds a 10-second body-read deadline, cheap envelope checks, a bounded process-local in-flight guard and signed retry identifiers. Verify that each webhook receiver accepts the optional `submissionId` property and, if deduplication is required, implements durable receiver-side idempotency. See [Form submission protection](FORM_SUBMISSION_PROTECTION.md). Batch 2D adds a process-local request budget and a per-IP budget on trusted Vercel ingress, not distributed or per-person rate limiting. Proti does **not require Redis/Upstash** to submit forms. Use Vercel or other hosting-edge controls for IP-based abuse limits where appropriate; verify policies separately, and don't claim protection exists until configured in your hosting account. CSS-hidden forms or honeypots alone do not prevent automated requests.

## Polls

When polls are enabled, `POLL_VISITOR_SECRET` must contain at least 32 characters after trimming and `SANITY_API_WRITE_TOKEN` must be configured with the required permissions. Production voting requires exact `POLL_ALLOWED_ORIGINS` (e.g., `https://www.example.com`); unlike Forms, the reviewed Poll origin helper does **not** automatically derive a Vercel hostname.

**Runtime protection:** Poll voting uses a signed HttpOnly visitor cookie, a client-side lock, bounded POST reads and concurrency, and a revision-checked Sanity increment with a recent attempt receipt for new clients. This improves retry safety across instances while a receipt is retained, but does not guarantee one vote per person across browsers, cleared cookies, new attempts, or automated clients. See [Poll vote integrity](POLL_VOTE_INTEGRITY.md). Proti does **not require Redis/Upstash** for Polls. Avoid describing cookie protection as exact-once voting or as a substitute for the separate application rate limiter. Configure edge protections separately if abuse is a concern.

## Abuse prevention and retired settings

Batch 2A removed the inactive Redis helpers, their tests and configuration checks. See [Abuse prevention audit](ABUSE_PREVENTION_AUDIT.md) for migration and remaining risks. Forms and Polls do not require Redis; the absence of a warning is not evidence of distributed protection. Batch 2D adds [local API rate limits](RATE_LIMITING.md) with separate Forms, Poll POST/GET, Search and CSP budgets. Verify provider rules and adjust source-level defaults against load tests before release.

## Revalidation and visual fixtures

The v0.9.0 application boundary checks cover published-only public Search,
validated Host-based Site selection, bounded signed revalidation requests
(256 KiB), validated snapshots, and sanitized revalidation diagnostics.
See [API Boundary Regression](API_BOUNDARY_REGRESSION.md) for the acceptance
procedure and [Deployment](DEPLOYMENT.md) for the webhook contract. A valid
hostname is not an authorization mechanism for Forms, Polls, or Draft Mode.
The webhook protections do not implement rate limiting, replay deduplication,
request deadlines, or guaranteed cache regeneration. Verify delivery and
content freshness against the actual deployment.

`SANITY_REVALIDATE_SECRET` remains checked by the existing setup checker. Treat a missing secret as an operational warning; no live revalidation is triggered.

Fixture routes are only intended for local/CI visual regression builds. Ordinary production deployments must not set `PROTI_VISUAL_FIXTURES=1`. The runtime route guard already exists from v0.5.0; the new readiness checker flags accidental production enablement as a separate defense in depth.

## Dependency audit

Re-run the dependency audit when changing dependency versions or before release:

```bash
pnpm audit --json > proti-v0.6-audit.json
pnpm audit --prod --json > proti-v0.6-audit-prod.json
```

`pnpm audit` may exit nonzero when vulnerabilities exist; review the JSON files rather than treating the nonzero exit as a command error. Compare production versus development-only advisories before deciding on upgrades. Do not commit raw audit files or indiscriminately run `pnpm audit --fix` until compatibility is reviewed.

## After installing this cleanup

```bash
node --test scripts/proti-integration-readiness.test.mjs
pnpm test:proti
pnpm proti:check
```

No production API, schema, or fixture screenshot changes are included. The existing setup checker continues to validate Forms/Polls signing, origin configuration, and fixture route gating.

### Batch 1C.5 security regression

Use `pnpm test:proti:security` for offline CLI and Web security regressions. The live synthetic exposure audit remains opt-in and replaces the local build; see [Secret exposure](SECRET_EXPOSURE.md). Validate deployed configurations and provider-side roles separately. No Redis instance is required; inactive rate-limit settings were removed in Batch 2A.

### Batch 2E abuse-prevention acceptance

Run `pnpm test:proti:abuse` and follow [Abuse prevention acceptance](ABUSE_PREVENTION.md). Local automated and manual checks do not establish deployed quota behavior, durable receiver idempotency or one-vote-per-person enforcement. Keep the loopback test receiver and test URLs out of production configuration.

### Batch 3A performance baseline

Capture and retain the fixture and CMS-backed measurements in [Performance baseline and architecture audit](PERFORMANCE_BASELINE.md) before changing runtime queries, cache policy or asset loading. Source audit findings are candidates, not proven performance defects. Live CMS and deployed metrics remain acceptance evidence; existing fixture budgets are unchanged.

Batch 3C.1 introduces [published Search dataset caching](SEARCH_DATASET_CACHE.md) with conservative signed-webhook tag expiration. Verify real production-mode source reuse, public/preview isolation, matching Search results and deployed publish/update/delete freshness. Batch 3C.2 enables the native webhook query propagation delay and rejects signed draft/version snapshots before invalidation. Use the deployed freshness acceptance matrix in that guide, including failed/missed deliveries on an isolated test deployment. The fallback interval is not a hard staleness limit; large dataset and hosting cache usage are later acceptance checks.

### Batch 3C.5 cache regression

Use [Combined cache acceptance](CACHE_REGRESSION.md) to verify the 300-second published-data fallback, 60-second Search caches, HTML/RSC response policies, SEO-aware Search, multi-site/locale isolation and real signed webhook delivery before release. Header probes and modeled cache tests do not prove distributed isolation.
