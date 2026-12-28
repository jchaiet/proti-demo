# Proti Project Initialization

Proti includes a repository-level setup workflow for creating a new implementation from the starter without editing source files just to connect a new Sanity project.

## Commands

```bash
pnpm proti:init --new-project  # run only in a clean, independent clone
pnpm proti:seed
pnpm proti:seed --starter-content
pnpm proti:check
```

## 1. Start from a clean independent clone

Use Node, pnpm, and Git versions described in [Getting Started](GETTING_STARTED.md). Clone the starter and enter its repository root. **Do not install or edit files before running `--new-project`**: the initializer deliberately refuses a dirty starter clone, including untracked files.

```bash
git clone https://github.com/jchaiet/proti-demo.git my-proti-site
cd my-proti-site
```

Proti uses the root `pnpm-workspace.yaml` and `pnpm-lock.yaml`; do not create a second workspace or lockfile under `web/`.

## 2. Initialize

In a fresh clone of the starter, run **before editing files**:

```bash
pnpm proti:init --new-project
```

The command requires a clean clone with the expected starter remote and the exact typed `RESET GIT HISTORY` confirmation. The clone must not contain stashes or local-only Git history (including reflog-only commits not reachable from the starter's remote-tracking refs). It moves the old `.git` to a temporary sibling folder, creates a new independent repository with no remote or inherited commits, and deletes that temporary folder after successful initialization. A failed Git initialization restores the old Git metadata; if initialization is interrupted after the Git reset, the printed temporary backup path is available for manual recovery. **The confirmation permanently discards the old local Git history on success. Never run it in the maintained source repository.**

To verify independence from the project root:

```bash
git remote -v
git rev-list --count --all
git config --local --get proti.initialized
```

Before making the first commit or adding your own remote, the first command should produce no output, the second should return `0`, and the third should return `true`. If an earlier initializer left a sibling `<project>-git-backup-...` folder, it is not used by the new repository. After verifying the project and confirming you do not need the old metadata for recovery, manually delete that exact folder; do not delete the current project's `.git`. The initializer only removes the temporary backup created by its own successful invocation, never older backups.

The initializer prompts for:

- project name
- package/project slug
- Sanity project ID
- Sanity dataset
- Studio URL used by the Web app
- development Web URL used by Sanity Presentation
- initial Site name
- initial Site key
- Site domains
- canonical domain
- production Web URL used by Sanity Presentation (optional)
- default locale
- supported locales

Site domains are hostname-only (for example `example.com` or `localhost`). The canonical domain must be one of those configured Site domains and is the hostname Proti uses for canonical URLs, hreflang, sitemap URLs, robots.txt, and structured data.

The production Presentation URL has no default on first initialization. Press Enter to leave it blank; the example URL is only a hint. After deploying the Web app, set its real HTTPS origin with `pnpm proti:configure:production`. Rerunning initialization in an already initialized project preserves its configured production Presentation URL when you press Enter.

Proti locale codes use lowercase language-region format:

```text
en-us
es-us
fr-ca
fil-ph
```

The initializer writes:

```text
proti.config.json
.env.local                 # CLI seed token
web/.env.local             # Web runtime credentials
studio/.env.local
studio/.env.development
studio/.env.production
```

It also updates the package names in the root, Web, and Studio `package.json` files. When creating a fresh independent Git repository, all three package versions start at `0.0.1`; dependency version declarations and the lockfile are not modified. Existing repositories retain their manifest versions, including on subsequent initialization runs.

The initial run creates managed `.env.local` entries. If you later rerun `pnpm proti:init` in an _already initialized, independent project_, it updates the keys it manages while preserving unrelated environment variables and comments, including optional Form and Poll integration settings. It removes the old `SANITY_STUDIO_PREVIEW_URL` from `studio/.env.local`, keeping Presentation URLs in the two Studio mode files. **Configuration values you intentionally change in the prompts will still replace their corresponding managed keys.** Back up local configuration before substantial reconfiguration.

Run `proti:init --new-project` only on an independent new checkout. For an existing configured project, use `pnpm proti:env:check` and `pnpm proti:check` rather than reinitializing Git/project identity. Local secrets are kept in ignored `.env.local` files; the Studio mode-specific Presentation URL files contain non-secret public URLs.

## 3. Install dependencies and add local secrets

From the initialized repository root:

```bash
pnpm install --frozen-lockfile
```

The initializer does not ask for secrets interactively. In [Sanity Manage](https://www.sanity.io/manage), select your project, open **API → Tokens**, then create the credentials needed for your features:

| Suggested token name | Permission | Variable                 | File              |
| -------------------- | ---------- | ------------------------ | ----------------- |
| Proti Seed           | Editor     | `SANITY_API_SEED_TOKEN`  | Root `.env.local` |
| Proti Preview        | Viewer     | `SANITY_API_READ_TOKEN`  | `web/.env.local`  |
| Proti Polls          | Editor     | `SANITY_API_WRITE_TOKEN` | `web/.env.local`  |

The seed token is used to provision the Site and starter content. Paste it into the generated repository-root file:

```dotenv
# .env.local (repository root)
SANITY_API_SEED_TOKEN=
```

Configure the Web credentials separately:

```dotenv
# web/.env.local
SANITY_API_READ_TOKEN=
SANITY_API_WRITE_TOKEN=
SANITY_REVALIDATE_SECRET=
POLL_VISITOR_SECRET=
POLL_ALLOWED_ORIGINS=
```

The read token enables Draft Mode / Visual Editing. The write token is only needed for Polls at runtime; it also remains a legacy seeding fallback. The two signing secrets below are generated by you, not issued by Sanity. Never deploy the seed token or commit any credentials. After seeding, you may revoke the seed token and clear its entry. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md) for role details and token precedence.

### Generate signing secrets

The initializer creates blank entries for both secrets in `web/.env.local`. It does not print, generate or rotate the actual secrets. Preserve existing nonblank values.

**Revalidation:** Generate a value once for the environment:

```bash
openssl rand -hex 32
```

Paste the output into `SANITY_REVALIDATE_SECRET` in `web/.env.local`. This secret signs/verifies publish revalidation requests. When deploying Web, configure the production value in Vercel and enter that same value in the Sanity project's **API → Webhooks → Secret** field for the webhook targeting `https://<web-host>/api/revalidate`. The local environment may use a separate value. Follow [Deployment](DEPLOYMENT.md#4-configure-signed-sanity-publish-revalidation) for the full filter, projection and delivery verification.

**Poll visitor signing (optional):** If Polls are enabled, run the command again to generate a **different** value:

```bash
openssl rand -hex 32
```

Paste the second output into `POLL_VISITOR_SECRET` in `web/.env.local`. Poll status and voting also require `SANITY_API_WRITE_TOKEN`. This secret signs visitor cookies, must be at least 32 characters after trimming, and must remain stable within each environment. Rotating it invalidates existing signed vote histories. For production, configure the stable production value in Vercel alongside the write token. Neither signing secret belongs in Studio, root CLI dotenv, public variables or Git.

### Configure Poll allowed origins (optional)

If Polls are enabled, set the generated `POLL_ALLOWED_ORIGINS` entry in `web/.env.local` to your actual Web origin during development:

```dotenv
POLL_ALLOWED_ORIGINS=http://localhost:3000
```

If you use a different port or hostname, use that exact origin instead (the preflight permits local HTTP only for `localhost` or `127.0.0.1` in development; otherwise use HTTPS). The origin is the **Web site** where visitors vote, not the Studio origin. In development, an unset allowlist falls back to the request's own origin, but the checker warns because production requires an explicit list.

In Vercel's Web environment variables, configure the exact public HTTPS origin(s) for the deployment, for example:

```dotenv
POLL_ALLOWED_ORIGINS=https://www.example.com,https://example.com
```

Only include hosts where voting should be accepted. Use comma-separated origins with scheme and hostname (and port if needed); no trailing slash, URL path, wildcard or query string. Do not include localhost HTTP in production. Polls do not automatically trust Vercel-provided hostnames. Leave the write token, visitor secret and allowlist blank if Polls are disabled.

The **Poll origins** warning should disappear after setting a valid list. The **Poll vote deduplication** warning is an expected advisory, not a missing setting: the existing signed cookies and bounded retry receipts deter repeats, but do not guarantee exactly one vote per person across browsers, cleared cookies or evicted receipts. No additional configuration is required. See [Poll vote integrity](POLL_VOTE_INTEGRITY.md).

Before seeding, validate the generated local configuration without a network request:

```bash
pnpm proti:env:check
```

This reports configuration errors separately from missing optional integration credentials. The online checker (`pnpm proti:check`) comes after seeding.

## 4. Seed Sanity

There are two supported flows.

### Minimal setup

Run:

```bash
pnpm proti:seed
```

This creates only the configured Site document.

If the Site already exists, content is not overwritten. If the Site predates the canonical-domain field and that field is missing, `proti:seed` safely backfills it from `proti.config.json`. An already-authored canonical domain is never replaced.

### Optional starter content

Run:

```bash
pnpm proti:seed --starter-content
```

This ensures the Site exists and then creates a minimal usable structure for the Site default locale:

```text
<default locale>
├── Home
├── Default Header
├── Default Footer
└── Default Navigation
```

Starter content is deliberately minimal. It does not create demo articles, authors, taxonomy, marketing copy, or translated duplicates.

The operation is non-destructive:

- existing documents are not replaced
- an existing homepage for the Site + default locale is reused
- matching `default-header`, `default-footer`, and `default` navigation documents are reused
- newly seeded documents use deterministic IDs
- `createIfNotExists` is used for new documents
- rerunning the command is safe
- only the Site default locale receives starter content

Starter content can also be added later:

```bash
pnpm proti:seed
# ...later...
pnpm proti:seed --starter-content
```

## 5. Verify setup

After seeding, open Studio and ensure the Site and default-locale homepage are **published**. A draft-only homepage will not resolve for ordinary Web visitors. Run:

```bash
pnpm proti:check
```

The check is read-only. It uses `SANITY_API_READ_TOKEN` if present, otherwise anonymous access; it never falls back to a write or provisioning token. It verifies:

- `proti.config.json`
- Web environment alignment
- Studio environment alignment
- root/Web/Studio package names
- required token/secret presence
- Sanity connectivity
- published Site identity, canonical domain, and locale configuration
- published Site includes the CI hostname and has a published default-locale homepage

Because starter content is optional, missing starter documents do not make `proti:check` fail. Resolve **Smoke Site domain** and **Smoke homepage** warnings before running CI.

## Deterministic visual baseline setup (v0.5.0)

After initializing a new project, `proti:init --new-project` clears inherited
screenshot PNGs. Configure `web/.env.local`, install dependencies, and use:

```bash
pnpm proti:visual:init
```

This builds with `PROTI_VISUAL_FIXTURES=1` and captures version-controlled
component fixture screenshots (not your published homepage or Sanity content).
It requires an available local port (default 3000, override with
`PROTI_VISUAL_PORT=3100`), and refuses to overwrite existing screenshots unless
`--force` is explicitly specified. Review and commit all generated PNGs.
The `proti:check` command warns if any fixture baseline is missing; it does not
block early project setup for that reason. Visual fixture mode must remain
**disabled in public deployment environments**.

See [Visual CI](VISUAL_CI.md) and [Testing](TESTING.md).

## 6. Start Studio and Web

Run in separate terminals:

```bash
pnpm dev:studio
```

```bash
pnpm dev:web
```

Default local URLs:

```text
Studio  http://localhost:3333
Web     http://localhost:3000
```

Use `localhost` for the local Site domain unless the Site is intentionally configured differently.

## 7. Verify CI smoke tests

A homepage-only site is sufficient. Smoke tests use the real published Site at
`http://localhost:3000/`, independently of Vercel and the visual fixtures.

1. In Studio, open the **Site → Routing → Domains** list. Include the exact
   hostname `localhost` (no scheme, port or trailing slash) alongside your
   deployed hostname(s), then publish. Keep the production canonical domain
   unchanged. Keep `proti.config.json` in sync; changing that file alone does
   not update existing Sanity documents.
2. Open the default-locale **Page → Routing**. Select the same Site,
   its exact default locale, enable **Homepage**, and publish. A page titled
   Home, a draft, or a homepage for another locale does not satisfy `/`.
   If you have not created a homepage, use
   `pnpm proti:seed --starter-content` and verify the published result.
3. Run `pnpm proti:check`. Resolve its **Smoke Site domain** and
   **Smoke homepage** warnings. Ensure GitHub Actions uses the pilot's
   `NEXT_SANITY_PROJECT_ID`, `NEXT_SANITY_DATASET` and
   `NEXT_SANITY_STUDIO_URL` (set them in the repository secrets/variables
   referenced by the workflow, separately from Vercel). The normal public
   Web client reads published content anonymously; a Viewer token for Draft
   Mode is not a substitute for public dataset visibility.
4. Leave optional `E2E_*_PATH` values unset or blank in
   `web/e2e/.env.e2e` and GitHub Actions until those routes exist. Keep
   `E2E_HOME_PATH=/`. Blog, author, taxonomy, search and secondary-locale
   content are not required for the initial smoke run.
5. Stop any Web server on port 3000. From the repository root, install
   Chromium and Firefox; run the real CMS smoke suite on a fresh non-fixture
   production build (especially after visual initialization):

   ```bash
   pnpm --dir web exec playwright install --with-deps chromium firefox
   PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
   PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 \
     PLAYWRIGHT_BASE_URL=http://localhost:3000 \
     PLAYWRIGHT_WEB_SERVER_COMMAND='pnpm exec next start -p 3000' \
     E2E_HOME_PATH=/ pnpm --dir web test:e2e:smoke
   ```

   The current smoke suite runs 24 tests across four browser configurations
   for a homepage-only site. Expect all to pass. Fixture visual initialization
   is separate: its normal build-mode/viewport skips are expected, and passing
   it does not prove that `/` resolves.

**Troubleshooting HTTP 404:** `/api/health` can return 200 while `/` returns 404. If homepage and CSP browser tests all fail at their initial homepage
request, fix Site/domain/locale/publication or CI project/dataset alignment
first. Do not disable CSP or skip homepage tests. If local smoke passes but
CI fails, compare the Actions build/test environment against the same
project/dataset and URL; the workflow does not receive your ignored local
dotenv files. Rerun the failed GitHub Actions job after resolving the issue.

See [Testing](TESTING.md) and [CI branch protection](CI_BRANCH_PROTECTION.md).

## Generated configuration

A typical `proti.config.json` looks like:

```json
{
  "version": 1,
  "projectName": "Acme Health",
  "packageName": "acme-health",
  "sanity": {
    "projectId": "abc123",
    "dataset": "production",
    "studioUrl": "http://localhost:3333",
    "previewUrl": "http://localhost:3000",
    "productionPreviewUrl": ""
  },
  "site": {
    "name": "Acme Health",
    "key": "acme-health",
    "domains": ["localhost"],
    "canonicalDomain": "localhost",
    "defaultLocale": "en-us",
    "locales": [
      { "code": "en-us", "label": "English (US)" },
      { "code": "es-us", "label": "Spanish (US)" }
    ]
  }
}
```

## Studio environment

`studio/sanity.config.ts` uses:

```text
SANITY_STUDIO_PROJECT_ID
SANITY_STUDIO_DATASET
SANITY_STUDIO_TITLE
SANITY_STUDIO_PREVIEW_URL
```

## CI

The Proti setup regression suite runs with:

```bash
pnpm test:proti
```

CI should keep frozen lockfile installation enabled:

```bash
pnpm install --frozen-lockfile
```

## Vercel

The initializer configures local files only. Vercel environment variables are separate and must be configured on the Vercel project.

## Not automated

The initializer does not:

- create a Sanity project
- create Sanity API tokens
- configure GitHub secrets/variables
- configure Vercel environment variables
- deploy Studio or Web
- create translated content
- create opinionated demo content

### Configuration templates and security preflight

The initializer manages core settings; use `web/.env.example` and `studio/.env.example` as references for optional features without replacing existing local files. Use `SANITY_API_SEED_TOKEN` in the root `.env.local` for CLI provisioning. Run `pnpm proti:env:check` before building, and `pnpm proti:check` after seeding. See [Environment preflight](ENVIRONMENT_PREFLIGHT.md).
