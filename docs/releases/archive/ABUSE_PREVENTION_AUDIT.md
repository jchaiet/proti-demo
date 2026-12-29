> Historical starter development record. For current operational instructions, use the active guides in the parent documentation directory.

# Forms and Polls abuse prevention audit (v0.9.0 Batch 2A)

## Scope and baseline

Source review after Batch 1C.5: `web/src/app/api/forms/submit/route.ts`, `web/src/app/api/poll/vote/route.ts`, their validation, origin, webhook and visitor helpers, the Web Form/Poll adapters and integration tooling. This is a code audit, not a live load test or verification of hosting-level rules or the installed Mino UI internals.

## Cleanup and migration

Neither active API route imports the retired Redis helpers. Batch 2A removes the two helpers and their unit tests, unused environment configuration, preflight warning and synthetic canaries for those settings. It does not change the public route contracts, cookie format, Sanity schema, webhook payload or signing scheme. No new dependency or external service is required.

Remove these settings from local dotenv, CI and hosting configuration if no custom consumer uses them:

```dotenv
FORM_UPSTASH_REDIS_REST_URL
FORM_UPSTASH_REDIS_REST_TOKEN
FORM_RATE_LIMIT_SALT
FORM_TRUST_PROXY_HEADERS
FORM_CLIENT_IP_HEADER
POLL_UPSTASH_REDIS_REST_URL
POLL_UPSTASH_REDIS_REST_TOKEN
POLL_RATE_LIMIT_SALT
POLL_TRUST_PROXY_HEADERS
```

Keep the existing `POLL_VISITOR_SECRET`, `SANITY_API_WRITE_TOKEN`, `POLL_ALLOWED_ORIGINS` and configured Forms destinations and origins. Do not rotate working signing secrets for this cleanup. Retired keys are ignored by integration preflight; remove them from secret stores rather than relying on the checker to find them. No migration of Poll totals is needed.

## Forms: Batch 2A baseline controls and gaps

| Control                    | Current implementation                                                                                             | Residual risk / next action                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Origin and JSON validation | Origin checked before body; JSON only; bounded 40 KiB body stream                                                  | Origin is not client authentication; audit malformed and slow streams in 2B                                                          |
| Honeypot                   | Nonempty trap returns success before Sanity lookup or delivery; omitted trap is accepted for rollout compatibility | Bots can omit/avoid trap; preserve accessibility and backward compatibility                                                          |
| Published form and fields  | Published lookup, server-approved destination, conditional validation, field and string limits                     | Valid-shaped requests can still consume lookup resources                                                                             |
| Client duplicate handling  | Web adapter uses synchronous ref lock and hides form on success                                                    | Across tabs, reloads, network failures and direct requests, no durable idempotency                                                   |
| Delivery                   | HMAC signing, no redirects, eight-second timeout                                                                   | Ambiguous delivery failures may result in duplicate downstream submissions on retry; receiver idempotency needs an explicit contract |
| Rate limiting              | None in application                                                                                                | Hosting controls optional; no global request quota assumed                                                                           |

Batch 2B implements bounded request reads, early envelope validation, a bounded process-local in-flight guard and signed submission identifiers for retries. See [Form submission protection](../../FORM_SUBMISSION_PROTECTION.md) for current behavior, receiver compatibility and remaining risks. No hard minimum completion time is imposed.

## Polls: Batch 2A baseline controls and gaps

| Control                    | Current implementation                                                                                 | Residual risk / next action                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Origin and JSON validation | Explicit production origins for POST, bounded 2 KiB body, constrained identifiers and option IDs       | Direct clients can forge Origin; GET is public and can consume authenticated query capacity                              |
| Published eligibility      | Page/Blog option existence checked in published perspective                                            | Both GET and POST issue a Sanity lookup; repeated valid requests consume API capacity                                    |
| Signed history             | HMAC cookie checked before mutation; 100 fingerprints, 30-day age; cookie set after confirmed mutation | Clearing cookies, new browser, expiry, evicted history and concurrent requests can allow another vote                    |
| Counter update             | `createIfNotExists` then server-side patch `setIfMissing`/`inc`, direct result reads                   | Concurrent increments are not equivalent to per-visitor deduplication; lost mutation response may cause duplicate retry  |
| Client adapter             | Aborts obsolete GET requests; forwards votes to Mino PollBlock                                         | No adapter-level synchronous vote lock; inspect installed Mino behavior and test double clicks and stale responses in 2C |
| Rate limiting              | None in application                                                                                    | Hosting controls optional; no exact-once anonymous voting guarantee                                                      |

Batch 2C adds a synchronous adapter lock, bounded POST body read and process-local capacity guard, and a revision-checked increment with a bounded recent attempt receipt on the existing result document. No per-visitor identifier or extra vote document is introduced. See [Poll vote integrity](../../POLL_VOTE_INTEGRITY.md) for retry behavior, privacy, compatibility, contention and retention limitations. The table above describes the 2A baseline. A server receipt cannot establish one vote per human without stronger identity.

## Batch 2D and 2E

Batch 2D implements bounded process-local request budgets for Forms, Poll GET/POST, Search and CSP reports, with per-IP budgets only on trusted Vercel ingress. See [Rate limiting](../../RATE_LIMITING.md) for policy defaults, trust boundaries and hosting controls. The above tables are the 2A baseline. Batch 2E consolidates regression and acceptance checks in [Abuse prevention acceptance](../../ABUSE_PREVENTION.md), including a loopback webhook receiver and focused abuse test command. No mandatory Redis, CAPTCHA or paid service.

## Acceptance

- Run `pnpm proti:env:check`, `pnpm test:proti`, `pnpm test:proti:security` and `pnpm verify:all`.
- Confirm configured Forms deliver normally and the honeypot remains silent; check configured Poll voting, reload and repeat vote behavior.
- Verify no obsolete helpers remain after applying the deletion patch. If copying a ZIP overlay instead, delete the four helper/test files explicitly.
- Inspect deployment configuration and optional edge protections separately. The deduplication and Forms abuse warnings remain intentional until those risks are addressed.
