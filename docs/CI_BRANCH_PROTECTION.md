# CI and Branch Protection

This guide describes the CI workflow and intended branch-protection setup. The current workflow was audited against `.github/workflows/ci.yml`; always confirm ruleset enforcement in GitHub repository settings (the ruleset itself is managed by GitHub, not this Markdown file).

## Purpose

The CI workflow is Proti's automated pre-merge quality gate.

When a pull request targets `main`, GitHub runs the required validation suite. The PR cannot be merged until all required checks pass.

After the PR is merged, CI runs again against the resulting `main` branch.

## CI Triggers

```yaml
on:
  pull_request:
  push:
    branches:
      - main
```

This provides:

```text
Pull request
→ Pre-merge validation

Push / merge to main
→ Post-merge verification
```

## Required CI Jobs

### Studio

```text
Frozen workspace install
Run `pnpm test:proti` (initializer, Git safeguards, seed/check, acceptance)
Run Studio tests
Build Studio (mode-specific public production Presentation URL; no hardcoded localhost override)
```

### Web

```text
Install dependencies
Run Vitest
Generate Next.js route types
Run TypeScript
Run ESLint
Build production Web app
```

Type checking must generate Next.js types first:

```bash
pnpm exec next typegen && pnpm exec tsc --noEmit
```

### Playwright Smoke

Runs functional browser tests against a production build using Chromium desktop/mobile and Firefox desktop/mobile-width projects. The smoke job uses `http://localhost:3000`, `pnpm exec next start -p 3000`, `PLAYWRIGHT_SKIP_WEBSERVER="0"`, `E2E_HOME_PATH=/`, and `PROTI_VISUAL_FIXTURES="0"`. Readiness is `/api/health`, while route assertions require published Sanity Site/Home content and a `localhost` Site domain.

### Playwright Visual

Runs required visual regression tests against the approved Chromium baselines:

```text
chromium-desktop
chromium-mobile
```

The visual job uses `http://127.0.0.1:3000`, `pnpm exec next start -p 3000 -H 127.0.0.1`, `PLAYWRIGHT_SKIP_WEBSERVER="0"`, and `PROTI_VISUAL_FIXTURES="1"`. It does not require `E2E_HOME_PATH`. Visual regression is blocking.

## Required Status Checks

The protected `main` branch requires:

```text
Studio
Web
Playwright smoke
Playwright visual
```

If any required check fails, GitHub prevents the PR from being merged.

## Branch Ruleset

Configure the `main` ruleset under:

```text
Repository
→ Settings
→ Rules
→ Rulesets
```

Recommended rules:

```text
Require a pull request before merging              ON
Require status checks to pass before merging       ON
Require conversation resolution before merging     ON
Require branch to be up to date before merging     Optional
Require signed commits                             OFF
Require merge queue                                OFF
```

Force pushes and deletion of `main` should remain disabled.

## Pull Request Flow

```text
Feature branch
      ↓
Open PR to main
      ↓
Studio
Web
Playwright smoke
Playwright visual
      ↓
All required checks pass
      ↓
Review conversations resolved
      ↓
Merge
      ↓
CI runs again on main
      ↓
Vercel production deployment
```

## Vercel Deployment

The Web application is hosted on Vercel.

GitHub Actions and Vercel use separate environment-variable systems. A value configured as a GitHub secret is not automatically available to Vercel.

Configure the following Web settings in Vercel separately. The project ID, dataset and Studio URL are core settings; tokens and signing secrets are supplied for the enabled integrations:

```text
NEXT_SANITY_PROJECT_ID
NEXT_SANITY_DATASET
NEXT_SANITY_STUDIO_URL
SANITY_API_READ_TOKEN
SANITY_API_WRITE_TOKEN
SANITY_REVALIDATE_SECRET
```

The current Proti production deployment has been validated successfully on Vercel.

## Runtime Versions

```text
Node: 24.19.0
pnpm: 10.34.1
```

The root `.nvmrc` pins Node and `package.json#packageManager` pins pnpm to the CI versions. Use an aligned toolchain locally and keep both pins in sync when upgrading CI.

## pnpm Workspace Cache

CI uses the **single root workspace lockfile**. Do not retain a separate `web/pnpm-lock.yaml` alongside it; Vercel with Root Directory `web` may select that stale nested lockfile instead:

```yaml
cache: pnpm
cache-dependency-path: pnpm-lock.yaml
```

A first-run message such as `pnpm cache is not found` is normal.

## Local Mino Tarball

Web currently consumes:

```text
web/mino-ui-0.0.6.tgz
```

When Mino changes, bump its version and create a **new versioned tarball filename**; do not silently replace bytes behind an existing committed version. Update Web's tarball reference and the root lockfile:

```bash
pnpm install --no-frozen-lockfile
pnpm install --frozen-lockfile
```

Commit the new tarball, updated `web/package.json`, and `pnpm-lock.yaml` together.

## Independent-project prerequisites

GitHub Actions secrets/variables are set **per repository**, not inherited from the demo, local dotenv files or Vercel. Configure them at **Settings → Secrets and variables → Actions**, using the six names referenced by `.github/workflows/ci.yml`:

| GitHub tab | Repository entry           | Value                                                                                                 |
| ---------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| Secrets    | `NEXT_SANITY_PROJECT_ID`   | Required project ID; non-secret configuration stored as a secret because the workflow reads it there. |
| Secrets    | `SANITY_API_READ_TOKEN`    | Optional dedicated Viewer token, if CI needs it.                                                      |
| Secrets    | `SANITY_API_WRITE_TOKEN`   | Optional dedicated write token, only if CI needs it.                                                  |
| Secrets    | `SANITY_REVALIDATE_SECRET` | Optional signing secret, only if CI needs it.                                                         |
| Variables  | `NEXT_SANITY_DATASET`      | Dataset; falls back to `production`.                                                                  |
| Variables  | `NEXT_SANITY_STUDIO_URL`   | Deployed Studio URL; falls back to `http://localhost:3333` until known.                               |

Use your project's own values. The Studio job maps `NEXT_SANITY_PROJECT_ID` and `NEXT_SANITY_DATASET` to its own environment names and supplies `SANITY_STUDIO_TITLE`; no separate Studio repository entries are needed. The current workflow does not read Poll or Form configuration, and the CLI-only seed token must never be added to CI. Configure production settings separately using [Deployment](DEPLOYMENT.md).

The published Sanity Site must include `localhost` and a published default-locale homepage with visible Page Content for smoke tests. Fixture visuals do not need CMS pages. See [the smoke checklist](PROJECT_INITIALIZATION.md#7-verify-ci-smoke-tests) and run local smoke before pushing. A homepage-only project with visible content is sufficient; leave optional route variables blank. New projects should run `pnpm proti:visual:init` once and commit **their own** desktop/mobile baselines before requiring visual CI. The Studio job must not pass `SANITY_STUDIO_PREVIEW_URL=http://localhost:3000` in CI; the tracked `studio/.env.production` controls Production Presentation.

Source checkout safety is protected by `git config --local proti.sourceRepository true` and the guarded `proti:init --new-project` flow; source and independent sites must retain separate Git histories.

## Result

```text
Code change
→ PR
→ Automated quality gates
→ Merge
→ main verification
→ Production deployment
```
