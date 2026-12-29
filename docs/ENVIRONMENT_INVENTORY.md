# Environment and secret inventory — v0.9.0 / Batch 1C.5

This inventory describes the current implementation, including credential isolation, server-only boundaries, integration authentication and configuration preflight through Batch 1C.5. It covers the Web and Studio source/configuration, repository scripts, E2E settings and available deployment documentation after Batch 1B. No credential values are needed. The live hosting dashboards, actual token roles, tracked dotenv files, Git ignore rules and CI workflow files were not available for this review; verify them in the maintained checkout and provider accounts before release.

## Classification and ownership

- **Public configuration**: not a credential; may be visible in content, headers or a Studio bundle. This does not imply that every Web variable is automatically included in a client bundle.
- **Server configuration**: keep on the server; includes internal destinations, trust flags and diagnostics. Treat endpoint URLs as sensitive if they contain private routing details or credentials.
- **Secret**: store in an appropriate secret store; never commit or print. A preview-exposed credential is explicitly identified below.
- **Core**: required for the supported setup/preflight. **Feature**: necessary only when using that integration. **Optional**: defaults or optional tooling.
- **Build**: rebuild/redeploy after changing. **Runtime**: read by server code at execution or module initialization; restart/redeploy to load changed values. **Tool**: consumed by a CLI/test process. For identifiers used at build and runtime, keep both environments consistent.

## CLI — root `.env.local`

| Variable                | Exposure        | Requirement / timing                                   | Current consumer and behavior                                                                                                                                                                                                                   |
| ----------------------- | --------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SANITY_API_SEED_TOKEN` | CLI-only secret | Provisioning; command environment or root `.env.local` | Preferred Editor-capable credential for `proti:seed` reads, creates and updates. Not loaded from Web/Studio dotenv or used by Web runtime, Studio or `proti:check`. Do not deploy. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md). |

## Web — core content and credentials

| Variable                   | Exposure                                             | Requirement / timing                          | Current consumer and behavior                                                                                                                                                                 |
| -------------------------- | ---------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_SANITY_PROJECT_ID`   | Public configuration                                 | Core; build + runtime                         | `web/src/sanity/env.ts`, CSP builder and preflight; selects Content Lake project.                                                                                                             |
| `NEXT_SANITY_DATASET`      | Public configuration                                 | Core; build + runtime                         | `sanity/env.ts`; selects dataset.                                                                                                                                                             |
| `NEXT_SANITY_STUDIO_URL`   | Public configuration                                 | Core for supported preflight; build + runtime | `sanity/live.ts` (local fallback), CSP `frame-ancestors` (development fallback), source maps. Use actual Studio origin.                                                                       |
| `SANITY_API_READ_TOKEN`    | Secret; intentionally shared with Draft Mode browser | Feature; runtime + CLI                        | `sanity/fetch.ts` (draft/raw), `sanity/live.ts` (both server and browser token), Draft Mode enable route, `proti:check`. Viewer-equivalent read access only; never use a write-capable token. |
| `SANITY_API_WRITE_TOKEN`   | Server-only secret                                   | Feature; runtime + CLI                        | Poll status reads and vote mutations; legacy fallback for `proti:seed` only. Never used by `proti:check`. Use a distinct CLI provisioning credential where possible.                          |
| `SANITY_REVALIDATE_SECRET` | Server-only secret                                   | Feature; runtime                              | `/api/revalidate` validates Sanity webhook signature. Missing secret returns 503. Must match webhook provider configuration.                                                                  |

The base `sanityClient` is published-perspective, `useCdn: false`, and has **no token**. The published Search and ordinary published content queries, and revalidation dependency queries using the base client, do not acquire the read token automatically. A private dataset is therefore not established as supported simply by supplying `SANITY_API_READ_TOKEN`. The Web API version is a source constant (`2026-08-20` in `sanity/env.ts`), not an environment setting.

### Preview credential boundary (priority finding)

`web/src/sanity/live.ts` passes the same read token to `defineLive({ serverToken, browserToken })`. `web/src/components/Preview/PreviewTools.tsx` renders `<SanityLive includeDrafts />`; the root layout imports that component only when Draft Mode is active and fixtures are disabled. Sanity's documented behavior is to deliver the browser token to Draft Mode clients. This is an intentional credential transfer, not proof of a public-page token leak. A `server-only` import by itself would not prevent this transfer. Treat anyone with preview access as able to read that token; use a dedicated minimal read-only role and review the scope of preview authorization. Do not place it in `NEXT_PUBLIC_*`. Batch 1C.2 retains the documented Viewer token pattern; a server-side relay is a separate future architecture option. See [Secret exposure regression](SECRET_EXPOSURE.md) for the opt-in public asset and response scan.

## Web — CSP and diagnostics

| Variable                    | Exposure             | Requirement / timing | Current consumer and behavior                                                                                                                                         |
| --------------------------- | -------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROTI_CSP_MODE`            | Public configuration | Optional; build      | `enforce` or `report-only`; unset or whitespace-only production enforces, other environments report-only. Nonempty invalid values fail configuration.                 |
| `PROTI_CSP_ALLOWED_ORIGINS` | Public configuration | Optional; build      | Directive-specific exact-origin JSON; no arbitrary CSP expressions. Local Studio HTTP allowance belongs only in local environment unless explicitly needed elsewhere. |
| `PROTI_CSP_REPORT_LOGGING`  | Server configuration | Optional; runtime    | `1` enables bounded CSP summaries; otherwise off. Keep off for ordinary production.                                                                                   |
| `PROTI_SEARCH_PERF_DEBUG`   | Server configuration | Optional; runtime    | `1` enables Search route/resolver performance logging; use temporarily for measurement.                                                                               |

CSP source lists are visible in HTTP headers. Do not put credential-bearing URLs in those lists. CSP framing permissions do not authorize Draft Mode or replace Sanity CORS/authentication.

## Web — Forms

| Variable                    | Exposure                                 | Requirement / timing | Current consumer and behavior                                                                                                                                                            |
| --------------------------- | ---------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FORM_WEBHOOK_URL`          | Server configuration; treat as sensitive | Feature; runtime     | Default destination URL; HTTPS in production, local HTTP permitted in development.                                                                                                       |
| `FORM_WEBHOOK_SECRET`       | Secret                                   | Feature; runtime     | Default destination signing secret, nonempty; required together with the default URL.                                                                                                    |
| `FORM_WEBHOOK_DESTINATIONS` | Secret (whole JSON value)                | Feature; runtime     | Named destination keys, URLs, secrets, optional `siteIds`. Default destination is separate; unknown named key does not fall back.                                                        |
| `FORM_ALLOWED_ORIGINS`      | Server configuration                     | Feature; runtime     | Exact comma-separated browser origins; production uses configured origins and/or trusted Vercel deployment origins. Local development has a same-origin fallback if none are configured. |

See [Form webhook routing](FORMS_WEBHOOK_ROUTING.md). Store the complete named destination JSON as a secret, not Studio data. Dotenv may quote JSON; provider UI values must contain JSON itself, without extra literal shell quotes. Redis is not required.

## Web — Polls

| Variable               | Exposure             | Requirement / timing | Current consumer and behavior                                                                                                                                    |
| ---------------------- | -------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POLL_VISITOR_SECRET`  | Secret               | Feature; runtime     | At least 32 characters after trimming for validation; signs anonymous vote history. Needed even for cookie-aware GET status. Rotation invalidates old histories. |
| `POLL_ALLOWED_ORIGINS` | Server configuration | Feature; runtime     | Explicit comma-separated origins for production POSTs; same-origin fallback in development only. No automatic Vercel fallback.                                   |

Both status and vote handlers also need `SANITY_API_WRITE_TOKEN`. Without token and visitor secret the feature returns 503; this is not a global website startup failure. Origin configuration affects POST. Existing signed cookies do not provide exact-once voting across cleared cookies or browsers. See [Poll diagnostics](POLL_OPERATIONAL_DIAGNOSTICS.md).

### Retired rate-limit settings

Batch 2A removed the unused Redis helpers and their settings from the supported configuration. See [Abuse prevention audit](ABUSE_PREVENTION_AUDIT.md) for the migration list. Neither endpoint has distributed rate limiting.

## Studio — browser-visible build configuration

| Variable                                  | Exposure             | Requirement / timing                   | Current consumer and behavior                                                                              |
| ----------------------------------------- | -------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `SANITY_STUDIO_PROJECT_ID`                | Public configuration | Core; build + CLI                      | Required by Studio config; CLI also uses it.                                                               |
| `SANITY_STUDIO_DATASET`                   | Public configuration | Core for preflight; build + CLI        | Studio config falls back to `production`; CLI and Web must target same dataset.                            |
| `SANITY_STUDIO_TITLE`                     | Public configuration | Optional; build                        | Defaults to `Proti Studio`.                                                                                |
| `SANITY_STUDIO_APP_ID`                    | Public configuration | Optional; build + CLI                  | Sanity deployment app identifier, read by `sanity.cli.ts`; not an auth token.                              |
| `SANITY_STUDIO_PREVIEW_URL`               | Public configuration | Core for Presentation/preflight; build | Defaults to local Web in source; set in `.env.development` and `.env.production`, not shared `.env.local`. |
| `SANITY_STUDIO_FORM_WEBHOOK_DESTINATIONS` | Public configuration | Optional; build                        | Authoring key/label options, not actual URLs or secrets.                                                   |

Sanity includes `SANITY_STUDIO_*` values in the Studio browser bundle. Login does not make these bundle values secret. Never put read/write tokens, webhook secrets or actual named webhook JSON in that namespace. Studio editors use Sanity authentication, not a shared Web write token.

## Testing, CI and development tools

All entries in this table are noncredential tooling configuration. Keep test-only settings out of deployed Web/Studio environments. `PROTI_SANITY_API_BASE_URL` is particularly security-sensitive despite not being a secret.

| Variable                        | Requirement / timing                    | Current consumer and behavior                                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PROTI_VISUAL_FIXTURES`         | Optional; build + runtime + tool        | `1` enables deterministic fixture routes/tests. Never deploy public fixtures; production preflight rejects `1`.                                                                                                                |
| `PROTI_VISUAL_PORT`             | Optional; tool                          | Visual initializer port, default 3000.                                                                                                                                                                                         |
| `NO_COLOR`                      | Optional; tool                          | Disables initializer terminal colors when set. No application dotenv or deployment setting is needed.                                                                                                                          |
| `TERM`                          | Optional; tool                          | Terminal-provided variable; disables initializer colors when set to `dumb`.                                                                                                                                                    |
| `PLAYWRIGHT_BASE_URL`           | Optional; tool                          | Default `http://localhost:3000`.                                                                                                                                                                                               |
| `PLAYWRIGHT_WEB_SERVER_COMMAND` | Optional; tool                          | Override server command; default production `next start` on base-URL port.                                                                                                                                                     |
| `PLAYWRIGHT_SKIP_WEBSERVER`     | Optional; tool                          | `1` uses existing/remote server; otherwise starts its own.                                                                                                                                                                     |
| `PLAYWRIGHT_INCLUDE_WEBKIT`     | Optional; tool                          | `1` adds WebKit projects.                                                                                                                                                                                                      |
| `E2E_HOME_PATH`                 | Optional; tool                          | Homepage route, default `/`.                                                                                                                                                                                                   |
| `E2E_PAGE_PATH`                 | Optional; tool                          | CMS-backed Page route.                                                                                                                                                                                                         |
| `E2E_BLOG_PATH`                 | Optional; tool                          | CMS-backed Blog route.                                                                                                                                                                                                         |
| `E2E_AUTHOR_PATH`               | Optional; tool                          | CMS-backed Author route.                                                                                                                                                                                                       |
| `E2E_TAXONOMY_PATH`             | Optional; tool                          | CMS-backed Taxonomy route.                                                                                                                                                                                                     |
| `E2E_SEARCH_PATH`               | Optional; tool                          | CMS-backed Search route.                                                                                                                                                                                                       |
| `E2E_SECONDARY_LOCALE_PATH`     | Optional; tool                          | CMS-backed translated route.                                                                                                                                                                                                   |
| `NAVIGATION_VISUAL`             | Optional; tool                          | `1` enables opt-in navigation visual suite.                                                                                                                                                                                    |
| `PROTI_PERF_PORT`               | Optional; tool                          | Performance runner port, default 3000.                                                                                                                                                                                         |
| `PROTI_PERF_RUNS`               | Optional; tool                          | Default 3; CI requires 3, local runner validates 1–10.                                                                                                                                                                         |
| `PROTI_PERF_PROFILE`            | Tool-generated                          | Performance runner sets `desktop`/`mobile` for Lighthouse collection.                                                                                                                                                          |
| `PROTI_SANITY_API_BASE_URL`     | Optional; tool only, security-sensitive | `proti:check` and `proti:seed` override Sanity API base URL. Restricted to test mode, numeric loopback HTTP with explicit port, and reserved synthetic fixture credentials or anonymous access. Leave unset for real projects. |

`PROTI_CSP_MODE` is also the smoke suite's expected mode (defaults to enforce there); use the same mode as the existing Web build. E2E route variables are read dynamically from `web/e2e/.env.e2e` or exported environment variables. Tests may also use synthetic fixture-only environment values; those are not supported deployment settings.

## Framework and platform-provided settings

| Variable                        | Exposure / timing                             | Consumer                                                                                                             |
| ------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                      | Public configuration; framework build/runtime | Development versus production behavior, CSP, caching, origins, cookies, fixture tools. Let framework/tooling set it. |
| `CI`                            | Tool configuration                            | Playwright worker/retry behavior, diagnostics, Lighthouse run count.                                                 |
| `VERCEL`                        | Platform configuration; runtime               | Forms only trust platform domain variables when this equals `1`.                                                     |
| `VERCEL_ENV`                    | Platform configuration; runtime + tool        | Forms production origin selection and readiness checks.                                                              |
| `VERCEL_URL`                    | Platform configuration; runtime               | Deployment hostname for Forms.                                                                                       |
| `VERCEL_BRANCH_URL`             | Platform configuration; runtime               | Branch hostname for Forms.                                                                                           |
| `VERCEL_PROJECT_PRODUCTION_URL` | Platform configuration; runtime               | Production hostname for Forms, only when `VERCEL_ENV=production`.                                                    |

Use provider-injected Vercel values, not arbitrary manually supplied hostnames. GitHub Secrets/Variables and Vercel environment variables are separate. Provider-native CLI authentication (for example `SANITY_AUTH_TOKEN` if used in automated Studio deployment) is a separate secret, not a Proti application variable; verify actual CI usage and permissions in the workflow, which was not included. Never give a public build step deployment or mutation credentials merely because they exist in the provider account.

## Existing preflight versus actual behavior

Run `pnpm proti:env:check` for offline structural checks, and `pnpm proti:check` for the live Site check and integration readiness. Preflight uses the actual CSP builder and Form webhook URL parser, checks the `NEXT_PUBLIC_*` and `SANITY_STUDIO_*` namespaces for suspicious names, and warns on a write token without a Poll visitor secret. It also warns about CLI provisioning credentials in the Web environment and rejects test-only API overrides. Name-based checks do not detect all possible secrets embedded in otherwise legitimate configuration. No check establishes real token roles, actual deployed values or webhook delivery. See [Environment preflight](ENVIRONMENT_PREFLIGHT.md).

Use the committed `web/.env.example` and `studio/.env.example` for application settings, not as a replacement for existing `.env.local` files. Tool-only variables belong in the invoking environment or the E2E configuration. The seed token belongs only in the CLI process environment.

## Batch 1C follow-up

Credential isolation, server-only boundaries, integration authentication, CSP validation and the templates are implemented. Verify provider roles, deployed HTTPS/HSTS, CSP, Presentation, and signed revalidation/content freshness in the maintained deployment. The unused rate-limit helpers were removed in Batch 2A; broader Forms/Polls abuse controls remain Batch 2 work. Git ignore rules and CI workflow files were not available for inspection; verify that only templates and deliberately public mode-specific Studio files are tracked.

Review provider roles and credential consumers without copying token strings into chat, logs or documentation. Keep deployment acceptance checks open for HTTPS/HSTS, CSP, Presentation and signed revalidation/content freshness.

## Framework references

- [Sanity client and Live configuration](https://www.sanity.io/docs/nextjs/configure-sanity-client-nextjs)
- [Sanity Studio environment variables](https://www.sanity.io/docs/studio/environment-variables)
- [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables)
