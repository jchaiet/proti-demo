# Configuration and environments (v0.4.0)

Proti's configuration has distinct **project**, **Web**, **Studio shared**, **Studio mode-specific**, and **test/CI** layers. Avoid putting a variable in the wrong file: we previously saw Production Presentation point at localhost because a shared/CI preview URL overrode the production file.

See the [Environment and Secret Inventory](ENVIRONMENT_INVENTORY.md) for the complete source-derived variable list, feature requirements, timing and credential boundaries.

## Project record: `proti.config.json`

Created by `pnpm proti:init --new-project` in an independent clean clone; the starter includes `proti.config.example.json`. The record stores names, Sanity IDs, Site key, locale list, allowed **hostnames**, canonical hostname, and Web/Studio preview URLs. It contains no API tokens and should be committed after review.

| Config path                           | Meaning                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| `sanity.projectId` / `sanity.dataset` | Independent Content Lake connection                                             |
| `sanity.studioUrl`                    | Studio origin consumed by Web (`NEXT_SANITY_STUDIO_URL`)                        |
| `sanity.previewUrl`                   | **Development** Web origin for Presentation                                     |
| `sanity.productionPreviewUrl`         | **Production** HTTPS Web origin for Presentation                                |
| `site.domains`                        | Allowed hosts (for example `localhost`, `example.com`), **without** scheme/port |
| `site.canonicalDomain`                | Preferred production hostname; must occur in `site.domains`                     |
| `site.defaultLocale` / `site.locales` | Default unprefixed locale and supported language-region codes                   |

Initial `site.domains` automatically includes `localhost`. Keep `proti.config.json` aligned with the **published** Site → Routing document; editing local JSON alone does not update Sanity. In particular, a missing published `localhost` domain causes local Web/CI homepage 404s despite `/api/health` responding successfully.

## CLI: root `.env.local` (secret; ignored)

`pnpm proti:init` generates this file for `SANITY_API_SEED_TOKEN`. Use an Editor-capable Sanity project token for `pnpm proti:seed`. A nonblank shell value takes priority over the root file, followed by the legacy write-token fallback. Do not deploy this file or add the seed token to the Web/Studio dotenv files. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md).

## Web: `web/.env.local` (secret; ignored)

Use `web/.env.example` for a new setup, or merge only missing entries into existing local configuration. Do not overwrite working secrets. `SANITY_API_SEED_TOKEN` is CLI-only, not a Web dotenv entry. Redis is not required; obsolete rate-limit helpers and settings were removed in Batch 2A. The initializer includes blank entries for `SANITY_REVALIDATE_SECRET` and `POLL_VISITOR_SECRET`. Generate distinct values with `openssl rand -hex 32`, only if not already configured. The production revalidation secret must match the Sanity webhook. The visitor secret is required with the write token when Polls are enabled and must remain stable; production Poll POSTs also require `POLL_ALLOWED_ORIGINS`, which the initializer now includes as a blank entry. See [Generate signing secrets](PROJECT_INITIALIZATION.md#generate-signing-secrets) and [Configure Poll allowed origins](PROJECT_INITIALIZATION.md#configure-poll-allowed-origins-optional).

| Variable                    | Purpose                                                                                         | Exposure                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `NEXT_SANITY_PROJECT_ID`    | Web Content Lake project                                                                        | Public configuration                                       |
| `NEXT_SANITY_DATASET`       | Dataset                                                                                         | Public configuration                                       |
| `NEXT_SANITY_STUDIO_URL`    | Actual Studio origin for visual editing                                                         | Public configuration                                       |
| `PROTI_CSP_MODE`            | Optional build-time mode (`enforce` or `report-only`); defaults to enforce in production builds | Public configuration                                       |
| `PROTI_CSP_ALLOWED_ORIGINS` | Optional directive-specific origin JSON for CSP                                                 | Public configuration                                       |
| `PROTI_CSP_REPORT_LOGGING`  | Optional temporary local CSP report summaries (`1` enables; unset disables)                     | Server-only configuration                                  |
| `SANITY_API_READ_TOKEN`     | Draft Mode/draft and raw reads; Live preview                                                    | **Secret; shared with Draft Mode browsers by Sanity Live** |
| `SANITY_API_WRITE_TOKEN`    | Poll reads/writes; legacy seed fallback                                                         | **Server-only secret**                                     |
| `SANITY_REVALIDATE_SECRET`  | Verify signed Sanity webhook requests; must match the webhook secret                            | **Server-only secret**                                     |
| `POLL_VISITOR_SECRET`       | Sign visitor cookies for Polls; stable secret of at least 32 characters                         | **Server-only secret**                                     |
| `POLL_ALLOWED_ORIGINS`      | Exact comma-separated Web origins; local HTTP for development, HTTPS in production              | Server configuration                                       |

Keep API tokens and the webhook secret out of `NEXT_PUBLIC_*`, `SANITY_STUDIO_*`, Git, and screenshots/logs. The current Live configuration explicitly supplies the read token as `browserToken` in Draft Mode; use a dedicated read-only Viewer-equivalent credential. Published queries use the tokenless base client, so a private dataset is not automatically supported. Production equivalents must be configured separately in **Vercel**; GitHub Actions secrets are not automatically copied there. Forms may require additional `FORM_WEBHOOK_DESTINATIONS` server-side configuration for webhook destinations; see [Multiple Form Webhooks](FORMS_WEBHOOK_ROUTING.md). Before deploying, run `pnpm proti:env:check --target=web --mode=production` with the actual deployment environment exported: the offline preflight validates webhook JSON shape, origin lists, and Poll signing configuration without exposing secret values. The feature integrations remain optional. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md) for role selection, CLI-only seeding, and migration.

The candidate CSP uses `NEXT_SANITY_PROJECT_ID` and `NEXT_SANITY_STUDIO_URL` at Web build time. Optional `PROTI_CSP_ALLOWED_ORIGINS` adds only reviewed exact origins to individual directives; see [Security Headers](SECURITY_HEADERS.md) for the format, local testing and limitations. `PROTI_CSP_MODE` defaults to `enforce` in production builds and `report-only` otherwise; blank or whitespace-only values select the default, and invalid nonempty values fail configuration. Rebuild after changing the mode or origin settings. The receiver accepts reports without logging by default; `PROTI_CSP_REPORT_LOGGING=1` enables bounded local diagnostics at server runtime (restart after changes). Keep it off for normal production.

When rerunning `pnpm proti:init` in an already initialized independent project, the initializer updates its managed Web/Studio environment keys but preserves other `.env.local` variables and comments (for example Form webhook and Poll configuration). It does not reconfigure production secrets stored in Vercel. Review the values before rerunning initialization against a different Sanity project.

## Studio shared values: `studio/.env.local` (ignored)

| Variable                                  | Purpose                                                    |
| ----------------------------------------- | ---------------------------------------------------------- |
| `SANITY_STUDIO_PROJECT_ID`                | Studio Sanity project (matches Web)                        |
| `SANITY_STUDIO_DATASET`                   | Studio dataset (matches Web)                               |
| `SANITY_STUDIO_TITLE`                     | Display title                                              |
| `SANITY_STUDIO_APP_ID`                    | Optional deployment App ID; read by `studio/sanity.cli.ts` |
| `SANITY_STUDIO_FORM_WEBHOOK_DESTINATIONS` | Optional public authoring destination keys and labels      |

Use `studio/.env.example` as the shared template. Every `SANITY_STUDIO_*` value is browser-visible configuration, not a place to store secrets. The CLI reads project/dataset/App ID from the environment instead of hardcoded demo IDs. Keep **`SANITY_STUDIO_PREVIEW_URL` out of `studio/.env.local`**: it belongs in one of the mode files below.

## Studio Presentation: mode-specific public URL files

These files contain **only non-secret URL configuration** and are intended to be tracked:

```dotenv
# studio/.env.development
SANITY_STUDIO_PREVIEW_URL=http://localhost:3000
```

```dotenv
# studio/.env.production
SANITY_STUDIO_PREVIEW_URL=https://your-site.vercel.app
```

`studio/sanity.config.ts` uses `SANITY_STUDIO_PREVIEW_URL` for Presentation. `studio/.env.production` is updated after Web deployment with:

```bash
pnpm proti:configure:production --url=https://your-site.vercel.app
```

This also updates `sanity.productionPreviewUrl` in `proti.config.json`, without changing the development URL or Studio App ID. **Redeploy Studio** after the production URL changes. Remove any hardcoded `SANITY_STUDIO_PREVIEW_URL=http://localhost:3000` from the **Studio CI job**; process env overrides can take precedence over mode files.

Suggested root `.gitignore` treatment, adjusted to your actual existing rules:

```gitignore
.env*
!.env.example
!e2e/.env.e2e.example
!studio/.env.development
!studio/.env.production
```

Verify tracking with:

```bash
git ls-files --error-unmatch studio/.env.development studio/.env.production
git ls-files web/.env.local studio/.env.local web/e2e/.env.e2e
```

The first command should list the two public mode files; the second should return nothing.

## Playwright and screenshot initialization

`web/playwright.config.ts` currently defaults to:

| Variable                        | Meaning/default                                                 |
| ------------------------------- | --------------------------------------------------------------- |
| `PLAYWRIGHT_BASE_URL`           | `http://localhost:3000`                                         |
| `PLAYWRIGHT_WEB_SERVER_COMMAND` | `pnpm exec next start -p <base-URL port>`                       |
| `PLAYWRIGHT_SKIP_WEBSERVER`     | `0`/unset: start production server; `1`: use an existing server |
| `E2E_HOME_PATH`                 | `/` for the seeded homepage                                     |
| `PLAYWRIGHT_INCLUDE_WEBKIT=1`   | Optional WebKit browser project (requires browser installation) |
| `PROTI_VISUAL_PORT`             | Port used only by `pnpm proti:visual:init` (default `3000`)     |

The server-readiness URL is `<baseURL>/api/health`, separate from the CMS-backed route assertions. `reuseExistingServer` is false: if the desired port is busy, stop that process rather than accidentally testing a different server. E2E route selections live in `web/e2e/.env.e2e` (ignored); copy its committed example file.

Typical GitHub Actions settings for **both** Playwright jobs:

```yaml
PLAYWRIGHT_BASE_URL: http://localhost:3000
PLAYWRIGHT_WEB_SERVER_COMMAND: pnpm exec next start -p 3000
PLAYWRIGHT_SKIP_WEBSERVER: "0"
E2E_HOME_PATH: /
```

The Site document must have a published `localhost` domain and published homepage. Screenshots are site-specific until a future deterministic fixture harness replaces CMS-dependent visual baselines.

## Git source/initialized markers

The maintained original Proti checkout should have the **local-only** setting:

```bash
git config --local proti.sourceRepository true
```

It prevents `proti:init` from modifying that checkout and allows `proti:check` to recognize its legitimate `proti-demo` remote. New clones **do not inherit** `.git/config`. Independent init writes its own `proti.initialized=true` Git setting. See [Project Initialization](PROJECT_INITIALIZATION.md).

## Secret and provider hygiene

- Commit project config and public Studio mode URLs, **never credentials**.
- Store production secrets in Vercel and/or provider-specific secret stores; configure GitHub Secrets/Variables separately for CI.
- Configure Sanity CORS and Presentation to allow the actual deployed Web/Studio origins.
- Ensure signed document webhook secret matches the deployed Web environment; avoid surrounding values with shell quote characters when entering provider UI fields.
- Review environment files before committing; rotate a token if accidentally disclosed.

See [Deployment](DEPLOYMENT.md), [Setup Check](PROTI_CHECK.md), and [Release Checklist](RELEASE_CHECKLIST.md).

## Offline pre-build validation (v0.6.0)

From the repository root, run `pnpm proti:env:check` to check Web/Studio
variables, URLs, and cross-app consistency without accessing Sanity. Use
`pnpm build:web:checked` or `pnpm build:studio:checked` for an explicit
preflight before a local build. Production and CI flags, precedence, and error
messages are documented in [Environment Preflight](ENVIRONMENT_PREFLIGHT.md).

The existing `pnpm proti:check` remains the full online setup and integration
readiness check; the new command does not replace it.
