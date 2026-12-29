# Abuse prevention and acceptance

This guide describes the built-in controls and acceptance checks for Forms, Polls, Search and CSP reports. Hosting-level protection and capacity calibration are separate tasks. No mandatory Redis, CAPTCHA or paid service is required.

## Current controls and boundaries

| Surface                     | Built-in controls                                                                                                                                                                    | Remaining limitations                                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forms POST                  | Origin/JSON checks, 40 KiB/10-second body reader, honeypot, published field validation, signed webhook with 8-second delivery timeout, bounded in-flight guard, retry ID, rate limit | A receiver must implement durable idempotency; bots can avoid a honeypot or generate IDs; no whole-request deadline                                                     |
| Poll POST                   | Origin/JSON checks, 2 KiB/10-second reader, published options, client lock, signed history, in-flight guard, revision-checked increment and latest 128 attempt receipts, rate limit  | A receipt identifies an attempt, not a person; receipt eviction, cleared cookies, separate tabs/browsers and new attempts can allow another vote; contention under load |
| Poll GET                    | Published lookup, scoped result validation, independent rate limit                                                                                                                   | Public queries still cost resources; shared networks can exhaust budgets                                                                                                |
| Search GET                  | Published perspective, validated parameters, independent rate limit                                                                                                                  | Cost and capacity depend on dataset/query complexity                                                                                                                    |
| CSP POST                    | 16 KiB/10-second body reader, sanitized summaries, independent request and logging limits                                                                                            | Reports are untrusted and may be dropped                                                                                                                                |
| Preview/revalidation/health | Existing authentication or cheap health response                                                                                                                                     | No additional application rate budget; review trusted ingress controls separately                                                                                       |

See [Forms](FORM_SUBMISSION_PROTECTION.md), [Polls](POLL_VOTE_INTEGRITY.md), [Rate limiting](RATE_LIMITING.md), and [integration authentication](INTEGRATION_AUTHENTICATION.md) for details. All process-local budgets and concurrency guards are independent across instances and may reset on cold starts. No claim of global quotas, exact-once delivery, one vote per person, or comprehensive bot prevention is made. Provider-side rules must be configured and verified separately. Keep existing signing secrets stable.

## Automated regression (no live CMS credentials)

```bash
pnpm test:proti:abuse
pnpm test:proti:security
pnpm verify:all
```

The focused abuse command runs the Node receiver tests and Web body reader, limiter, API route, Form/Poll utilities and adapter tests. The new Forms route integration test uses actual loopback HTTP delivery, real HMAC signing and the receiver, with only the CMS lookup mocked. It tests trap discard, required fields, a 500 receiver response, successful retry with the same ID, and rejection of an incorrect signing secret. Receiver tests bind ephemeral loopback ports and use synthetic values; no actual .env file or external service is loaded. All new tests are included in root/Web full regression and combined security regression. The rate limiter's deterministic unit tests exercise thresholds, reset and trusted IP behavior without generating production traffic.

## Local manual Forms receiver

Use a disposable published test Form with the default destination, synthetic answers and a development-mode Web server. Set these values in `web/.env.local` (do not overwrite other credentials):

```dotenv
FORM_WEBHOOK_URL=http://127.0.0.1:4000/webhook
FORM_WEBHOOK_SECRET=<local-test-secret>
FORM_ALLOWED_ORIGINS=http://localhost:3000
```

Generate a local-only secret with `openssl rand -hex 32` if needed. In separate terminals:

```bash
pnpm proti:forms:webhook
pnpm --dir web dev
```

The receiver defaults to 200; type `fail` to return 500 for authenticated requests, then `ok` to restore 200. It listens only on 127.0.0.1:4000 and prints signature status and a valid opaque submission ID, not submitted fields or signing secrets. It is not a production receiver, does not persist submissions or implement deduplication, and rejects production CLI execution. Older clients without IDs are accepted. Stop with Ctrl+C. Do not deploy the receiver or its local URL; restore the prior destination before production-mode builds/preflight. HTTP loopback destinations are rejected by the production sender.

## Acceptance matrix

| Check                                                                      | Expected outcome                                                                                            | Evidence                                         |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Form success / native required validation / conditional and multistep flow | Only valid answers delivered; hidden fields omitted; no invalid delivery                                    | Browser and receiver                             |
| Form double click / simultaneous request                                   | One client request; overlapping same ID rejected by one process                                             | Browser and route tests                          |
| Receiver fail → unchanged retry → edited retry → recovery                  | Same ID for unchanged retry; new ID for edited data; success after recovery                                 | Receiver terminal and Network panel              |
| Receiver signature and actual integration contract                         | Exact raw body HMAC verified; optional ID accepted; receiver deduplication independently tested if required | Local integration and actual receiver test       |
| Poll vote, reload, second option and locale/layout variations              | One successful increment, signed status restored, correct scoped totals                                     | Disposable Poll                                  |
| Same recent Poll attempt without cookie                                    | No extra increment; existing totals returned                                                                | Disposable Poll replay procedure in Poll guide   |
| Conflicting or uncertain Poll mutations                                    | Bounded retry and receipt recovery without lost increments or false success                                 | Mocked revision-aware tests; live staging checks |
| Search and multiple Poll results on page                                   | Normal results and navigation                                                                               | Browser                                          |
| Invalid Form requests until local budget exhausted                         | 429, no-store, Retry-After; ordinary validation and valid form delivery resume after reset                  | Local-only procedure in Rate limiting guide      |
| Security and preview                                                       | CSP behavior, Presentation, revalidation and normal published content preserved                             | Existing smoke suite and manual checks           |
| Environment                                                                | Preflight zero errors; documented Forms/Poll warnings acceptable; no retired secrets                        | Local and deployment review                      |

## Before production release

Run the fixture-disabled production build and CMS-backed smoke checks in addition to `verify:all` (which leaves a fixture-enabled build). Keep the separate synthetic credential scan opt-in, rebuild with normal configuration afterwards, and never deploy either fixture or synthetic builds. Verify actual destination URLs/secrets, signing compatibility, Poll token permissions, trusted origins, Vercel ingress header behavior, edge rules (if enabled), and realistic traffic/cost/rejection rates. Do not load-test a live site with synthetic votes or submissions. Batch 3 will calibrate capacity, latency and caching; Batch 4 will address observability; Batch 5 is final deployed acceptance.

## Older installations

The unused Redis integrations were retired. Remove these settings from local configuration, CI and hosting **only if no custom consumer still needs them**:

- `FORM_UPSTASH_REDIS_REST_URL`, `FORM_UPSTASH_REDIS_REST_TOKEN`, `FORM_RATE_LIMIT_SALT`, `FORM_TRUST_PROXY_HEADERS`, `FORM_CLIENT_IP_HEADER`.
- `POLL_UPSTASH_REDIS_REST_URL`, `POLL_UPSTASH_REDIS_REST_TOKEN`, `POLL_RATE_LIMIT_SALT`, `POLL_TRUST_PROXY_HEADERS`.

Keep working Forms destination/origin settings and Poll write token, visitor signing secret and origins. No Poll totals migration is needed. The offline preflight does not flag retired unused variables.
