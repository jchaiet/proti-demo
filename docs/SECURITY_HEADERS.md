# Web security headers (v0.9.0, Batches 1B.1–1B.4)

## Scope and source audit

Web and Studio deploy independently. The application baseline is declared in
`web/next.config.ts` using `headers()` with `/:path*`; it does not depend on
`web/proxy.ts` (which deliberately excludes API and static asset paths and only
forwards the pathname for locale resolution). Studio's `sanity.cli.ts` does not
configure Web response headers. Its Presentation `allowOrigins` controls
preview messaging, not the browser's permission to frame Web.

| Header / control                 | Baseline decision                                                                                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| X-Content-Type-Options           | Retain `nosniff`.                                                                                                                                                                                                        |
| Referrer-Policy                  | Retain `strict-origin-when-cross-origin`.                                                                                                                                                                                |
| Permissions-Policy               | Retain `camera=(), microphone=(), geolocation=()`; future features requiring these capabilities need review.                                                                                                             |
| X-Powered-By                     | Disable through Next.js `poweredByHeader: false`. This reduces framework disclosure, not vulnerability exposure itself.                                                                                                  |
| Strict-Transport-Security (HSTS) | HTTPS ingress owns this; Vercel documents a default `max-age=63072000`. Verify actual public responses; configure separately for other hosts. Do not set HSTS on local development or assume subdomain/preload coverage. |
| X-Frame-Options                  | Do not add a global DENY or SAMEORIGIN policy; cross-origin Sanity Presentation needs framing.                                                                                                                           |
| Content-Security-Policy          | Static CSP enforces in production builds by default; development defaults to Report-Only. `frame-ancestors` protects against unlisted framing in enforcement mode.                                                       |
| COOP / COEP / CORP               | No global policy yet; cross-origin preview, pop-out windows and resources require compatibility review.                                                                                                                  |

The baseline headers are environment-independent, except for host-managed HSTS.
The CSP uses build-time Web environment configuration. There is no
nonce, request-time header computation, dependency, or rendering/cache change.
Enforcement restricts resource origins and framing, but inline scripts remain
allowed, so this is not a strict nonce/hash XSS policy. It does not change CORS, authentication,
Draft Mode cookies or the Studio deployment configuration.

Reference: [Next headers](https://nextjs.org/docs/app/api-reference/config/next-config-js/headers),
[poweredByHeader](https://nextjs.org/docs/app/api-reference/config/next-config-js/poweredByHeader),
[Vercel response headers](https://vercel.com/docs/headers/response-headers),
[Sanity Presentation](https://www.sanity.io/docs/visual-editing/configuring-the-presentation-tool).

## Verification

From the repository root:

```bash
pnpm --dir web exec vitest run src/lib/security/security-headers.test.ts src/lib/security/content-security-policy.test.ts
pnpm verify:all
# Stop the previous server, and rebuild without fixtures for real CMS smoke.
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 pnpm --dir web test:e2e:smoke
```

The unit suite checks the application configuration; the smoke suite checks
actual page responses and the health and method-rejection API responses.
`verify:all` includes the unit suite but does not replace CMS-backed smoke.

After starting the Web server (`pnpm --dir web start`), inspect actual GET
response headers without following redirects:

```bash
for path in / /api/health /api/revalidate /robots.txt /sitemap.xml; do
  curl -sS -D - -o /dev/null "http://localhost:3000${path}"
done
```

Expect the three baseline header values, exactly one CSP header matching the
build mode (`Content-Security-Policy` by default in production builds), and
no `X-Powered-By`.
`/api/revalidate` is POST-only, so GET should return 405. Check one real
secondary locale URL and a missing page as well. Local HSTS is not required.

Repeat against an actual HTTPS preview and production hostname (with access
if deployment protection is enabled), confirm HSTS has a positive max-age,
check for duplicate/conflicting headers or provider-added frame restrictions,
and confirm HTTP redirects to HTTPS. The provider may handle some responses
before Next.js (redirects, protected previews, CDN/edge errors); application
configuration tests do not establish headers on those responses. If a
separate proxy/CDN is used, configure and verify HTTPS/HSTS there. Do not
turn on includeSubDomains or preload without auditing all affected hosts.

Open Sanity Presentation in both local and deployed environments, select a
page, edit a draft, verify live refresh and click-to-edit, navigate within the
iframe, and exit Draft Mode. Verify public Search, Forms and Polls as applicable.
Do not interpret the absence of browser CSP violations as proof of a secure
policy. Check functionality as well as reports.

## Policy directives (introduced in Batch 1B.2)

`web/src/lib/security/content-security-policy.ts` constructs the candidate
policy from static deployment configuration, not request headers or CMS
content. Next's `headers()` serves exactly one policy header on `/:path*`,
selected by the build mode described below.
Changes to configuration require a new Web build and deployment.

| Directive                                | Default candidate sources                                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `default-src`, `base-uri`, `form-action` | `'self'`                                                                                                             |
| `script-src`                             | `'self' 'unsafe-inline'`; `'unsafe-eval'` only in `next dev`                                                         |
| `style-src`                              | `'self' 'unsafe-inline'`                                                                                             |
| `img-src`                                | `'self' data: blob: https://cdn.sanity.io`                                                                           |
| `font-src`, `frame-src`                  | `'self'`                                                                                                             |
| `connect-src`                            | `'self'`, exact configured project API and API CDN HTTPS origins; loopback HMR WebSocket sources in development only |
| `frame-ancestors`                        | `'self'` and the configured Studio origin; localhost:3333 fallback only in development                               |
| `media-src`                              | `'self' blob: https://cdn.sanity.io`                                                                                 |
| `worker-src`                             | `'self' blob:`                                                                                                       |
| `object-src`                             | `'none'`                                                                                                             |

This policy is intentionally compatible with Next bootstrap/hydration and
inline component styles, including Mino UI. Inline scripts remain allowed,
so enforcement is not a substitute for a strict XSS-mitigating nonce/hash CSP.
There is no global HTTPS wildcard or wildcard Sanity project allowlist. The
source contains author-configured Hero video URLs; their actual hosts and
other externally configured resource hosts need to be audited per deployment.
CSP does not replace CORS, input validation, authentication or webhook checks.
`frame-ancestors` in Report-Only does not prevent framing; browsers may not
report that directive reliably. Inspect the candidate allowlist and test real
Studio origins before enforcement.

### Configuration

Existing `NEXT_SANITY_PROJECT_ID` and `NEXT_SANITY_STUDIO_URL` supply the
project-specific HTTPS API origins and exact Studio framing origin. No
additional required variable is introduced. If the project ID is absent, no
Sanity API origin is added (useful for fixtures); normal Web preflight still
requires it. A missing Studio URL gives a loopback default only in development.
Explicit `http://localhost` or `http://127.0.0.1` Studio origins are supported
for local production-mode tests; use HTTPS Studio origins on deployed builds.
If multiple Studios can frame Web, list extra exact origins under
`frame-ancestors`. Do not use `SANITY_STUDIO_PREVIEW_URL` as the Studio origin:
that is the Web preview URL consumed by Studio, not the origin of Studio.

Optional `PROTI_CSP_ALLOWED_ORIGINS` is a JSON object keyed by the resource
category. Example only (replace the example hosts with actual reviewed ones):

```dotenv
PROTI_CSP_ALLOWED_ORIGINS='{"media-src":["https://video.example.com"],"frame-src":["https://www.youtube-nocookie.com"],"style-src":["https://fonts.googleapis.com"],"font-src":["https://fonts.gstatic.com"],"frame-ancestors":["https://studio.example.com"]}'
```

In Vercel enter the JSON object without the surrounding dotenv quotes. The
optional variable is public configuration, not a secret. It accepts arrays of
exact HTTPS origins (DNS names or IPv4; optional ports and a trailing `/`),
with loopback HTTP allowed in development and for explicitly configured
Studio framing origins in local production-mode builds. IPv6 source literals,
paths, credentials, queries, fragments, wildcards and raw CSP keywords are
rejected. The extendable keys are `script-src`, `style-src`, `img-src`,
`font-src`, `connect-src`, `frame-src`, `frame-ancestors`, `media-src` and
`worker-src`. The base, default, object and form directives cannot be extended.
Invalid configuration fails header generation with a fixed error that does
not echo the configured value. The JSON input is limited to 4096 characters;
the generated policy is limited to 6000 ASCII characters. Review total
response header size with the actual hosting provider. The allowlist is
shared by every Site served by the same Web deployment; separate deployments
are needed for distinct policies. Avoid adding speculative or broad origins.

### Browser observation and compatibility acceptance

The smoke suite checks exactly one expected CSP header on document and API
responses. It installs a browser event listener before navigation and attaches
`csp-violation-directives` (JSON directive counts) to each document smoke test
in the Playwright report. Counts are informational in Report-Only; unexpected
violations collected during ordinary page loads fail the enforced smoke test. Open the report with
`pnpm --dir web test:e2e:report` after the CMS-backed smoke run. The counts
cover the initial document and only events delivered before collection;
interactions, nested frames and later asynchronous activity require additional
manual testing. A zero count is not proof of compatibility. Batch 1B.2a adds
`report-uri /api/csp-report`, a same-origin receiver, and a browser probe that
must observe a harmless `connect-src` violation; the data fetch succeeds in
Report-Only and is blocked under enforcement.
The smoke suite separately POSTs a browser-format report to verify the receiver.
The event probe does not assert delivery of the browser's actual report; verify
that delivery in DevTools or with the optional local server diagnostics.
Use browser DevTools locally and redact URLs/tokens before sharing. Do not
copy full raw violation payloads.

In a fixture-disabled production-mode build, exercise navigation, secondary
locales, Search, Forms, Polls, modal/accordion/carousel interactions and
configured images, media and fonts. Separately exercise authenticated Studio
Presentation (local and deployed), live edits, visual overlays, navigation and
exit Draft Mode; inspect the iframe's console for CSP warnings. Record the
violated directive and reviewed origin only. Do not mistake a development
HMR warning or extension-generated warning for a production requirement.
Preview and production deployments must be checked separately, including
any platform-added CSP and HSTS headers. Resolve actual compatibility gaps
before enabling enforcement on the target deployment. No screenshot updates
are expected.

References: [Next.js CSP without nonces](https://nextjs.org/docs/14/app/building-your-application/configuring/content-security-policy#without-nonces),
[MDN CSP testing](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP#testing_your_policy),
[Sanity API URL format](https://www.sanity.io/docs/content-lake/http-urls),
[Sanity Live Content API](https://www.sanity.io/docs/http-reference/live).

## Batch 1B.2a: CSP reporting

The candidate includes `report-uri /api/csp-report` to address Firefox's
missing reporting destination warning. This older directive is supported by
current target browsers. The receiver also understands `application/reports+json`
CSP batches for future migration; `report-to` and `Reporting-Endpoints` are not
advertised yet, to avoid switching to deferred/batched delivery during the
compatibility audit. The resource allowlist and reporting destination are
identical in both CSP modes.

The public POST receiver uses the shared bounded reader (16 KiB maximum),
validates the envelope and limits modern batches to 16 reports. It returns 204
for accepted reports, 400 for malformed bodies, 413 for oversized bodies and
415 for unsupported content types. It stores nothing. It does not authenticate
reports; callers can fabricate them. Default behavior is silent, including for
rejections. For a temporary local audit only, start the server with:

```bash
PROTI_CSP_REPORT_LOGGING=1 pnpm --dir web start
```

The optional server-only setting logs at most 10 accepted request summaries per
minute per server process. Each summary contains only known directive categories,
normalized blocked origins or fixed scheme categories, and report disposition.
Paths, credentials, query strings, fragments, source samples, document URLs and
headers are not logged by the application. Origins themselves are untrusted and
may contain sensitive hostname labels; do not share without review. This is not a
request rate limiter or a distributed logging quota. Hosting access logs and
browser DevTools can independently retain data. Keep logging off in normal
production; use hosting-edge request limits if continuous collection is needed.

To verify the receiver:

```bash
curl -i -X POST http://localhost:3000/api/csp-report \
  -H 'Content-Type: application/csp-report' \
  --data '{"csp-report":{"effective-directive":"connect-src","blocked-uri":"https://example.invalid/path?token=example","disposition":"report"}}'
```

Expect 204 and, if logging is opted in and budget remains, a `proti.csp` log
with `https://example.invalid` only. In Firefox on the local homepage, the
missing-reporting-destination warning should disappear after rebuilding and
restarting. Run the smoke probe and inspect the browser Network/Console or local
server logs for real reports. Browser delivery is best-effort; an empty report
or no log is not proof of compatibility. For production builds use the same
fixture-disabled build and smoke workflow above.

## Batch 1B.4: enforcement and rollback

`PROTI_CSP_MODE` is an optional build-time setting. Accepted values are exactly
`enforce` or `report-only`. Unset defaults to `enforce` for `NODE_ENV=production`
(including local `next build`/`next start` and Vercel Preview builds), and
`report-only` otherwise. Empty or whitespace-only values select the same default; invalid nonempty values fail configuration rather than silently weakening it. There is no `off` mode. Mode changes select only the
header name; directives, allowed origins, baseline headers and `report-uri`
are identical for the same environment. The static header requires a rebuild
and redeployment after mode or allowlist changes, not just a server restart.

For local production-mode builds with a local Studio at port 3333, keep the
real deployed Studio URL and add the exact local origin in `web/.env.local`:

```dotenv
PROTI_CSP_ALLOWED_ORIGINS='{"frame-ancestors":["http://localhost:3333"]}'
```

Merge this key into any existing JSON allowlist rather than replacing unrelated
entries. Do not add local Studio origins to deployed production configuration.
Verify the actual Studio address and all ancestors if it is nested in an iframe.

Run both modes with explicit matching shell environment settings so Playwright
knows what to expect independently of the response. Stop the previous server
before each build/test pair. `verify:all` builds fixtures, so build again without
them for CMS-backed smoke:

```bash
PROTI_CSP_MODE=report-only PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_CSP_MODE=report-only PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 pnpm --dir web test:e2e:smoke
PROTI_CSP_MODE=enforce pnpm verify:all
PROTI_CSP_MODE=enforce PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_CSP_MODE=enforce PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 pnpm --dir web test:e2e:smoke
```

The smoke suite tests a synthetic same-origin parent (permitted in both modes)
and a synthetic unlisted ancestor (permitted in Report-Only, blocked under
enforcement), while loading the real Web child document. Authenticated Studio
Presentation is a separate manual check; synthetic framing is not a substitute.
Start the enforced build locally with optional temporary diagnostics:

```bash
PROTI_CSP_REPORT_LOGGING=1 pnpm --dir web start
```

Verify actual response headers, regular page/component behavior, Studio preview,
visual overlays, live draft edits and exit Draft Mode. A deliberate console
`fetch("data:text/plain,proti-csp-probe")` should now reject, produce a browser
violation with disposition `enforce`, and may deliver a sanitized server report.
Do not allow `data:` in `connect-src` to silence that deliberate violation.

For Vercel, use an explicit Report-Only mode in a target environment until its
resource and framing requirements are verified, then set `PROTI_CSP_MODE=enforce`
and redeploy. Validate preview before production. If a legitimate integration
breaks, set `PROTI_CSP_MODE=report-only` and rebuild/redeploy; do not broadly
relax the allowlist. Verify the new response headers and restore enforcement once
reviewed. Rollback deliberately suspends CSP blocking and clickjacking protection.
Batch 2D adds a separate [local request budget](RATE_LIMITING.md) and ten-second
body-read deadline to the public reporting endpoint; leave server logging off in normal production. Actual deployment headers, Studio origins and
content workflows still require acceptance testing.
