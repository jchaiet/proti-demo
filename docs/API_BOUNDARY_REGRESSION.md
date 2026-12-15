# Application and API boundary regression (v0.9.0 Batch 1A)

This checklist combines Batch 1A.1–1A.4. Run it before closing Batch 1A and repeat the deployment checks before releasing v0.9.0. It supplements [Testing](TESTING.md), [Architecture](ARCHITECTURE.md), and [Deployment](DEPLOYMENT.md); it is not a security certification. Record the tested commit, environment, date, and pass/fail/not-run for each applicable check. Do not record credentials, raw webhook bodies or private content.

## 1. Automated regression

From the repository root, with the normal workspace installed and configured:

```bash
pnpm install --frozen-lockfile
pnpm --dir web test:api-boundaries
pnpm test:proti:dx
pnpm verify:all
pnpm audit
pnpm audit --prod
```

Stop any existing Next.js server before `verify:all`. The focused command runs existing suites; it does not replace the full Web unit suite. `verify:all` builds fixture-enabled Web and exercises visual, accessibility and performance budgets. Never deploy that build. Review audit findings rather than assuming earlier clean audits remain current.

| Boundary                | Focused regression coverage                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public Search           | Explicit published perspective for Site settings, documents and taxonomy; visitor perspective parameters ignored; response caching and request limits preserved. |
| Editorial previews      | Request-scoped Document Lists; concurrent lazy Sanity Live reads; forced published reads isolated from draft reads; stega behavior.                              |
| Request host            | Single validated Host; malformed and unknown domains; forwarded headers ignored; per-Site cache isolation.                                                       |
| SEO                     | Shared host selection for sitemap, robots and page metadata; configured canonical domain remains authoritative.                                                  |
| Revalidation            | Bounded bytes, streamed requests, signature verification, UTF-8 preservation, nullable snapshots, supported document types, dependencies and old/new paths.      |
| Operational diagnostics | Controlled processing failures, partial registration counts, Site tag failures, server-generated correlation IDs and redaction.                                  |

The focused command includes 16 existing Vitest files. The `test:proti:dx` suite checks both named security-related shortcuts refer to existing test files and that the local documentation links resolve. No live endpoint is contacted by these unit or tooling checks.

## 2. Local request boundary checks

Use `pnpm --dir web dev` for source-level debugging. The local Site must have a published `localhost` domain, and `SANITY_REVALIDATE_SECRET` must be configured for webhook rejection checks. In a separate terminal:

```bash
# Search: a normal request and an ignored forwarded host
curl -i 'http://localhost:3000/api/search?q=test'
curl -i -H 'X-Forwarded-Host: unknown.example.invalid' \
  'http://localhost:3000/api/search?q=test'

# An unconfigured Host must not select another Site
curl -i -H 'Host: unknown.example.invalid' \
  'http://localhost:3000/api/search?q=test'

# Invalid authority (may be rejected by the HTTP layer first)
curl -i -H 'Host: localhost, unknown.example.invalid' \
  'http://localhost:3000/api/search?q=test'

# No webhook signature
curl -i -X POST -H 'Content-Type: application/json' \
  -d '{}' http://localhost:3000/api/revalidate

# Oversized body with a nonempty but invalid signature header
head -c 262145 /dev/zero | tr '\0' 'a' | \
  curl -i -X POST -H 'Content-Type: application/json' \
    -H 'sanity-webhook-signature: invalid' --data-binary @- \
    http://localhost:3000/api/revalidate

# Unsupported method
curl -i http://localhost:3000/api/revalidate
```

Expected results in order: `200`, `200` (same Site and locale), `404`, `400` (or ingress rejection), `401`, `413`, `405`. If the webhook secret is absent, the POST handler returns `503` before processing signatures or bodies. A malformed signature or malformed JSON can produce `400` depending on the native verifier/parser; use the automated tests for cryptographically signed and tampered payloads. Do not copy or expose a real signing secret to construct ad hoc requests.

For the two rejected POSTs, match `X-Proti-Request-Id` with `proti.revalidation` logs. Expect a `rejected` event with `missing_signature` or `body_too_large`, respectively, and no `started` or `completed` event for that request ID. Rejected requests must not perform dependency planning or invalidation. Request IDs identify individual attempts, not unique content events.

## 3. Search and editorial acceptance

Use an eligible, searchable published test Blog and an existing Dynamic Document List that includes it. Prefer an isolated development or preview dataset for temporary content changes. Use a unique plain-text title token that will not match other content.

| Check                                                                    | Expected result                                                                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search for the published title                                           | The expected document appears in the intended Site and locale.                                                                                    |
| Change the title without publishing                                      | Public Search retains the published result; a search for the unique draft-only token does not return that document.                               |
| Repeat public Search from a browser with active authenticated Draft Mode | Same published-only behavior, including when `perspective=drafts` is supplied in the URL. Use that same browser session to test the API directly. |
| Open the Blog and eligible Document List in Presentation                 | The draft title appears; Visual Editing still works.                                                                                              |
| Open an ordinary clean browser session                                   | Neither the page nor Search exposes the draft-only change.                                                                                        |
| Publish the change and repeat Search                                     | The new title becomes searchable after published data is available.                                                                               |
| Restore and publish the original title                                   | Public pages and Search return to the baseline.                                                                                                   |
| Secondary locale, taxonomy filters and noindex behavior                  | Existing locale scope, filters and visibility rules remain intact.                                                                                |
| Disable Draft Mode                                                       | Editorial content returns to its published state.                                                                                                 |

Also confirm normal navigation, not-found rendering, and canonical/hreflang URLs. If multiple Sites or preview domains are configured, exercise each; ensure a different Host cannot substitute the other Site's content via a forwarded header. If no second Site is available, mark that deployed cross-Site check not run; the mocked isolation tests still run.

## 4. Fixture-disabled build and CMS smoke

Stop the development server and rebuild after fixture verification:

```bash
pnpm --dir studio build
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 pnpm --dir web test:e2e:smoke
```

The smoke suite uses the real configured CMS and a Playwright-managed production server. Verify fixture routes are unavailable in ordinary production mode. `next start` serves compiled files; rebuild after source changes. Local development bypasses the persistent published Data Cache and cannot prove production cache invalidation.

## 5. Signed delivery on a deployed environment

Use an authorized preview/staging deployment connected to test content and a Sanity webhook actually targeting that deployment, or a controlled production test at release sign-off. Follow the canonical filter and projection in `web/src/cms/revalidation/webhook.ts` and the configuration in [Deployment](DEPLOYMENT.md). Do not redirect the existing production webhook to localhost or a temporary environment. Keep Include drafts and Include versions off. Before editing, load the published consumer pages to exercise their existing cached content.

| Published change                      | Evidence to collect                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Temporary test Page or Blog create    | Signed delivery succeeds; new route appears.                                                                         |
| Existing test document update         | Signed delivery succeeds; changed content appears without redeployment.                                              |
| Temporary route rename or delete      | Old route no longer serves the removed content, subject to configured redirects; new route appears for a rename.     |
| Referenced Singleton update           | All known test consumer pages show the published update.                                                             |
| Site update (isolated test Site only) | Site tag registration is reported and Search uses the updated published configuration. Restore the original setting. |

For each delivery, check HTTP `200`, the server-generated request ID (where available from delivery details), and corresponding `started`/`completed` logs. Confirm the expected operation, document type and matching planned/registered path counts; for Search source document changes, confirm `searchDatasetTagRegistered: true`; for Site changes, also confirm `siteTagRegistered: true`. The native verifier now waits briefly for query propagation after a valid signature; signed draft/version snapshots are rejected before dependency planning. Check affected public pages independently in a clean browser. A `200` or a registered-path count alone does **not** prove regeneration or freshness.

Do not deliberately break a live Sanity token or cause cache failures in production. The automated suite covers planner failure, synchronous path/tag failure, partial registration and sanitized errors. If a real delivery fails, correlate the request ID with the logged stage; inspect provider retry/delivery status, fix the underlying issue, and re-deliver through the existing Sanity tooling if appropriate. Previously registered invalidations are not rolled back. Repeated deliveries are processed normally. See [Search dataset freshness acceptance](SEARCH_DATASET_CACHE.md#batch-3c2-deployed-freshness-acceptance) for the full publication and recovery matrix.

## 6. Completion criteria and exclusions

- Focused tests, root tooling tests, full verification, fixture-disabled build and CMS smoke pass.
- Public Search and editorial previews remain isolated; Host selection and canonical domains remain consistent.
- Rejection requests are controlled and do not trigger invalidations; diagnostics do not disclose secrets or raw exceptions.
- Signed delivery and actual published content freshness are checked on the deployed target. If this cannot be done before Batch 1B, record it as an outstanding release gate rather than claiming it passed.
- Record dependency audit results and any deferred peer-dependency warnings. Keep previous release versions until final v0.9.0 release preparation.

Outside this batch: CSP/browser headers, token permission review, Forms/Polls abuse controls, persistent webhook deduplication, request deadlines, search corpus optimization, cache recovery and performance at scale. Host validation alone does not authorize a request; edge ingress and deployment permissions still require review.
