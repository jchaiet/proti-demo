# Setup check

For a **fast, offline check before building**, run `pnpm proti:env:check`
([Environment Preflight](ENVIRONMENT_PREFLIGHT.md)). The full checker below
contacts Sanity and validates published Site configuration.

`pnpm proti:check` validates a configured implementation **without changing Git metadata, local files, or Sanity documents**. Run it from the repository root after initialization/seeding and after production URL changes.

```bash
pnpm proti:check
```

## What it checks

| Category                  | Checks                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Git                       | Repository rooted in current project; custom project remote independent of demo; maintained source acknowledged by its local-only marker     |
| Project                   | Valid `proti.config.json` and generated root/Web/Studio package names                                                                        |
| Web                       | Sanity project/dataset/Studio URL match config; operational server-only secrets present (missing may warn)                                   |
| Studio                    | Shared project/dataset/title; development and production Presentation URLs align with mode files                                             |
| Studio deployment hygiene | Warns when public mode files are Git-ignored or CI overrides the production URL with localhost                                               |
| Site                      | Reachable published Site in the configured Sanity dataset, key, domain/canonical, default and supported locales                              |
| Smoke readiness           | Warns if localhost is missing from the published Site or if the default-locale homepage is missing, unpublished or has zero content sections |
| Visual                    | Warns if project-specific Chromium desktop/mobile baselines are absent                                                                       |

**Source repository:** From the maintained original `proti-demo` checkout, set once:

```bash
git config --local proti.sourceRepository true
```

This is a per-checkout `.git/config` setting, **not** a tracked exception or permission to use init on the original repository. Once marked, the checker accepts its intentional source remote, while `proti:init` refuses to run there. New clones do **not** inherit the marker.

## Readiness and warnings

A configured independent project with no warnings prints `Proti is ready.` It can also report readiness **with warnings** for optional or not-yet-deployed pieces and intentional integration advisories, even when all required settings are valid. Examples:

- No production HTTPS Presentation URL yet: deploy Web, then use `pnpm proti:configure:production --url=https://...` and redeploy Studio.
- Missing visual baselines: run `pnpm proti:visual:init`, review/commit screenshots. Fixture baselines do not require published CMS pages.
- Missing operational read/write token or webhook secret: configure features that require those operations; do not expose secrets.
- **Poll origins:** If Polls are enabled, set `POLL_ALLOWED_ORIGINS=http://localhost:3000` in `web/.env.local` (or your actual local Web origin); set exact public HTTPS Web origins, comma-separated, in Vercel. See [Configure Poll allowed origins](PROJECT_INITIALIZATION.md#configure-poll-allowed-origins-optional).
- **Poll vote deduplication:** Expected advisory even when Polls are fully configured. No additional environment variable or service is needed. The current signed cookies and bounded receipts do not ensure one vote per person; see [Poll vote integrity](POLL_VOTE_INTEGRITY.md).
- Source Site domains differ from published Site metadata: check intentional drift and keep routing consistent.
- **Development hostname / Smoke Site domain:** Add `localhost` to **both** local config and published Site Routing for default CI/local host resolution.
- **Smoke homepage:** Publish a Page with Homepage enabled, the correct Site, and the Site's default locale (or seed starter content). If it has zero Page Content sections, add a Content block with a Heading 1 title and publish; reseeding does not fill an existing homepage. A nonempty section array does not prove visible rendering. Resolve both Smoke warnings before running the [CMS smoke suite](PROJECT_INITIALIZATION.md#7-verify-ci-smoke-tests).
- CI process sets a legacy `SANITY_STUDIO_PREVIEW_URL`: remove that environment override from the Studio job.

A missing published Site, Sanity connectivity/authentication failures, invalid or mismatched project configuration, or material environment mismatch are errors. The checker doesn't create CMS content; seed first with `pnpm proti:seed` or `pnpm proti:seed --starter-content`.

## Tests

```bash
pnpm test:proti
pnpm test:proti:integration
```

The check tests use a mock local Sanity API; no production Sanity changes occur. `PROTI_SANITY_API_BASE_URL` is a test-only override restricted to numeric loopback HTTP, `NODE_ENV=test`, and synthetic `proti-fixture-...` credentials or anonymous access. Leave it unset for normal use.

See [Project Initialization](PROJECT_INITIALIZATION.md), [Configuration](CONFIGURATION.md), and [Onboarding acceptance](TESTING.md#onboarding-acceptance).
