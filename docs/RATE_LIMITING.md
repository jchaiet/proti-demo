# API rate limiting (v0.9.0 Batch 2D)

## Scope and defaults

`web/src/lib/security/rate-limit.ts` is a server-only Node utility. It uses a monotonic clock, independent fixed windows starting on the first request to each policy, and no external storage, dependencies, new environment variables or timer jobs. The first check in each protected handler charges a slot before parsing the body, checking origins or querying Sanity. Invalid requests consume the same budget as valid requests if admitted. Requests rejected by the limiter do not consume more slots, read the body, make Sanity requests or deliver webhooks. No rate-limit rejection logs or client digests are emitted by the limiter.

| Route               | Method | Per trusted IP / 60 seconds | Total per loaded process / 60 seconds |
| ------------------- | ------ | --------------------------: | ------------------------------------: |
| `/api/forms/submit` | POST   |                          10 |                                   120 |
| `/api/poll/vote`    | POST   |                          20 |                                   240 |
| `/api/poll/vote`    | GET    |                         120 |                                  1200 |
| `/api/search`       | GET    |                          60 |                                   600 |
| `/api/csp-report`   | POST   |                          30 |                                   300 |

These defaults are source-controlled in `API_RATE_POLICIES`, not runtime tuning variables. Tune against observed traffic and cost before a busy rollout. Revalidation and Draft Mode retain their existing authentication, validation and caching restrictions; no new application rate limit is imposed on them to avoid interrupting CMS updates and previews. Health is a cheap static JSON response and receives no new limit. Protect ingress for these endpoints separately where appropriate. CSP report bodies now also have a ten-second read deadline; the existing ten-log-summary-per-minute diagnostic limit remains independent.

## Identity, privacy and bounded memory

Only when `VERCEL=1` (set by the actual deployment platform) does the application consider `x-vercel-forwarded-for`. Vercel documents this as its client-IP header, distinct from the potentially proxy-overwritten `x-forwarded-for`. Do not set `VERCEL=1` to emulate a trusted deployment or expose an alternate untrusted ingress. See [Vercel request headers](https://vercel.com/docs/headers/request-headers). The header must contain one valid IP literal; lists, ports, zones and malformed values are rejected as identities. Equivalent IPv6 spellings and IPv4-mapped IPv6 are canonicalized. The app never falls back to `x-forwarded-for`, `x-real-ip`, cookies, user agents or arbitrary request headers. A proxy in front of Vercel can collapse many users into one IP; verify the real ingress behavior before using this as a per-IP control.

On local development, self-hosted installations, or requests lacking a valid trusted IP, only the aggregate process budget applies. This is intentional: standard Route Handler Request objects do not provide a verified TCP peer address. A spoofed header cannot create new aggregate budgets. Configure a trusted edge/proxy independently for per-client limits on self-hosted deployments.

IP values are processed transiently and HMAC-hashed with a randomly generated key per policy/window. Only digests and counts are stored; no new cookies, IP logs, permanent identity records, shared signing secrets or database records are added. Each policy tracks at most 512 distinct digests in a window, rejecting new identities at capacity without evicting live entries. The entire window and key are replaced on the next request after expiration (idle state stays bounded until then or process termination). This is pseudonymous ephemeral processing, not a promise of zero personal-data processing; hosting access logs are separate.

## Responses and limitations

Exhausted budgets return `429 Too Many Requests`, `Cache-Control: no-store`, a generic JSON error and `Retry-After` in whole seconds until the window expires. Existing successful responses, webhook payloads, Poll cookies, attempt receipts and submission IDs are unchanged. Clients can retry manually after the indicated interval; no new automatic retry loops are added. A blocked CSP report is discarded.

Fixed windows permit a burst around a boundary. Multiple functions, workers, regions, deployments, cold starts and separately loaded modules have independent budgets. These are not distributed limits or one-vote-per-person protection. Shared networks can reach a common IP quota, IP rotation can bypass individual buckets, and hostile traffic can fill a process's aggregate budget or client map and temporarily reject legitimate requests. This protection limits admitted request frequency, not concurrent connections or maximum end-to-end request duration. Existing in-flight guards and body deadlines remain relevant. Use edge protection and monitor legitimate rejection rates for production traffic.

## Optional hosting protection

Vercel documents [WAF rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) on all plans, with plan-specific quotas and possible usage charges; verify current entitlements and pricing in the dashboard. No rule is provisioned by Proti. In Firewall → Configure, create a rule scoped to an exact route and method. Use log/observe first, then an IP-based 429 action when thresholds are appropriate. Prefer Forms POST first if only one rule is available; evaluate Poll POST and Search separately if your plan permits more. Avoid challenging Sanity webhook calls or the embedded Studio preview handshake. Do not exempt untrusted clients based on user-supplied headers. Self-hosted equivalents may be implemented at the trusted ingress. No mandatory WAF, CAPTCHA or Redis.

## Local verification

Run `pnpm test:proti:security` and `pnpm verify:all`. For a non-mutating smoke test, restart the local Web dev server and send requests with an empty JSON object to Forms (no valid form identifiers, no outbound delivery), with no other concurrent testing. On a single loaded handler instance, this should eventually return 429 after 120 admitted requests in one minute. The following loop prints only statuses and stops at the first 429; no Sanity documents are changed:

```bash
for i in $(seq 1 121); do
  status=$(curl -sS -o /dev/null -w '%{http_code}' \
    -X POST http://localhost:3000/api/forms/submit \
    -H 'Origin: http://localhost:3000' \
    -H 'Content-Type: application/json' --data '{}')
  printf '%s %s\n' "$i" "$status"
  [ "$status" = 429 ] && break
done
```

Expect 400 until the aggregate quota is exhausted (403 if the local origin is not allowed), then 429. Inspect `curl -i` with the same request for `Retry-After` and `Cache-Control`. After the window expires, verify the same request returns its ordinary validation response. Dev-server reloads or multiple workers may reset/divide counters, so the deterministic unit tests are authoritative for policy behavior. Never run this loop against a live site. Separately verify ordinary Forms, Polls and Search on the local application with your usual configuration, and inspect deployed firewall behavior without synthetic load. The anonymous Poll deduplication and distributed-protection warnings remain intentional.
