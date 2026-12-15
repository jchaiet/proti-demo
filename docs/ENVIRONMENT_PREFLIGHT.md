# Proti — Offline environment preflight

`pnpm proti:env:check` checks **local configuration before building**. It is
read-only and offline: no network calls, filesystem writes, Git changes, or
Sanity mutations. It reports names of invalid/missing variables, **never secret
values**, and exits nonzero on errors. Optional integrations produce warnings
unless configured incorrectly in the shared integration readiness checks.

## Commands (from repository root)

```bash
# Standard development project: Web, Studio, and cross-app consistency
pnpm proti:env:check

# Check one application (useful before building it)
pnpm proti:env:check --target=web --mode=development
pnpm proti:env:check --target=studio --mode=development

# Preflight followed by the relevant local production build
pnpm build:web:checked
pnpm build:studio:checked

# In GitHub Actions, with credentials/configuration already exported
pnpm proti:env:check --target=web --mode=ci

# Verify a real Web deployment environment before shipping it
pnpm proti:env:check --target=web --mode=production
```

CLI flags: `--target=all|web|studio` (default `all`) and
`--mode=development|production|ci` (default `development`; `local` is accepted as
an alias for `development`). `--help` displays usage.

### What it validates

| Layer              | Checks                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web                | `NEXT_SANITY_PROJECT_ID`, `NEXT_SANITY_DATASET`, `NEXT_SANITY_STUDIO_URL` have usable values and format.                                                         |
| Studio             | `SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET`, `SANITY_STUDIO_PREVIEW_URL` present; development permits local HTTP, production requires public HTTPS.      |
| Project            | When `proti.config.json` is present, Web/Studio Sanity identifiers, dataset, Studio URL, and the current mode's Presentation URL match its Sanity settings.      |
| Cross-app          | When checking `all`, Web and Studio point to the same Sanity project and dataset.                                                                                |
| Secrets            | Warns when optional read/write/webhook secrets are absent; **rejects secret-looking `NEXT_PUBLIC_` and `SANITY_STUDIO_` exports**. Does not print values.        |
| Deployment hygiene | Rejects `PROTI_VISUAL_FIXTURES=1` in `production` mode; permits CI fixtures with a warning. Prevents `studio/.env.local` from overriding Presentation mode URLs. |

See the [Environment and Secret Inventory](ENVIRONMENT_INVENTORY.md) for the full configuration surface. The offline check uses the same CSP policy builder as Next.js, including its allowlist, mode and size constraints. It also checks public-variable names and warns about CLI-only seed credentials in the Web environment. The public Studio Form destination label list also rejects apparent JSON and HTTP(S) URLs. These are structural checks, not arbitrary secret-value scanning or proof of actual token permissions.

This is **structural configuration validation**, not proof of an active Sanity
connection, correct token permissions, a published Site, or an operating webhook.
For connectivity and Site checks, run `pnpm proti:check` after initialization/seeding. It uses only a Viewer credential or anonymous access; a successful authenticated check does not prove anonymous dataset access or token role scope. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md) and
[Production Readiness](PRODUCTION_READINESS.md) for Forms/Polls.

### Optional Forms and Polls checks

The offline preflight now reuses the existing Forms/Polls integration readiness
validator. It reports malformed `FORM_WEBHOOK_DESTINATIONS` JSON, missing halves
of the default webhook pair, invalid webhook URLs/origins, and incomplete Poll
configuration without printing secrets or configured URLs. Both default and named webhook URL checks use the same parser as runtime delivery. A write token without Poll-specific settings receives a warning about the missing `POLL_VISITOR_SECRET`; a short supplied secret, incomplete explicitly enabled Poll settings, and invalid production origins remain errors. **Do not add literal
single quotes around JSON** when pasting it into Vercel environment variables.
Production checks use production URL requirements even if the current shell has
`NODE_ENV=development`.

Forms and Polls remain **optional**. An unconfigured integration does not block
installation. Batch 2A removed the unused Redis helpers and their preflight checks; retired settings are ignored. The structural check
does not test a webhook delivery, Sanity permissions, or hosting-provider edge
protection. For a deeper audit use `pnpm proti:check` and the existing
[Production Readiness](PRODUCTION_READINESS.md) guide.

### CSP and optional settings

Blank or whitespace-only `PROTI_CSP_MODE` selects the normal default: `report-only` for development, `enforce` for production builds. Invalid nonempty values (including padded explicit mode names) still fail. Blank allowlist JSON means no additional origins. CI checks production CSP restrictions; local development preflight checks development restrictions, so a local production build may reject HTTP origins allowed only in development. Local Studio `frame-ancestors` remains supported. `report-only` in production is a warning, not a bypass of CSP validation. Diagnostic flags accept exact `1` to enable logging and `0` or unset to disable; suspicious values generate warnings. A nonempty test-only API base override is an error in app preflight.

### Source precedence and modes

- **development:** checks exported process variables first, then local Next/Sanity
  dotenv files (`.env.development.local`, `.env.local`, `.env.development`,
  `.env`, in descending precedence). The initializer creates local files.
- **production:** checks exported variables first, then equivalent
  `.env.production.local`, `.env.local`, `.env.production`, `.env` files. Use
  actual deployment variables when running this check before shipping.
- **ci:** checks only exported Web variables. For Studio, it also reads the
  tracked `studio/.env.production` (Presentation URL), never `.env.local`.
  This avoids accepting local credentials silently in CI.

The offline parser reads dotenv values without evaluating Next.js variable interpolation; use concrete configuration values for reliable preflight results.

On a new independent checkout, `proti.config.json` is required for local
(`development`) validation. Run `pnpm proti:init --new-project` in a **clean,
independent clone** first. Do **not** run that initializer in the maintained
original source repository. For CI/deployment, `proti.config.json` may not be
packaged with the app; its absence produces a warning and checks still validate
exported values.

### Running from a Web/Studio deployment

The CLI lives at the **repository root**. The production build commands are not
changed by this batch: `pnpm --dir web build` and `pnpm --dir studio build`
still work as before. This intentionally avoids requiring root scripts from a
Vercel project whose Root Directory is `web`. The optional `build:*:checked`
commands are for root-local development. CI can add an explicit preflight step
in a future workflow revision once its environment/working directory is confirmed.

### Troubleshooting

- `Missing NEXT_SANITY_PROJECT_ID`: initialize an independent site or set the
  Sanity Web project ID in `web/.env.local` (or exported deployment variables).
- `SANITY_STUDIO_PREVIEW_URL` invalid in production: replace localhost with a
  public HTTPS origin in `studio/.env.production`. Then redeploy Studio.
- `Studio environment` error: remove `SANITY_STUDIO_PREVIEW_URL` from
  `studio/.env.local` and use mode-specific files instead.
- `Sanity consistency` error: Web and Studio point at different project IDs or
  datasets. Check them against the intended `proti.config.json`.
- `Visual fixtures` error for a production deployment: unset
  `PROTI_VISUAL_FIXTURES` or set it to `0`; fixture routes must return 404 on
  normal public deployments.
- Warnings about API tokens: required only for the features named in the
  message. Do not weaken production feature checks; use `pnpm proti:check`.

## Tests

```bash
node --test scripts/proti-env-check.test.mjs scripts/proti-integration-readiness.test.mjs
pnpm test:proti:security
pnpm test:proti
```

The preflight unit tests use temporary directories and do not contact Sanity.
