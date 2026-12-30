# Proti Project Initialization

Proti includes a repository-level setup workflow for creating a new implementation from the starter without editing source files just to connect a new Sanity project.

## Commands

```bash
pnpm proti:init --new-project  # run only in a clean, independent clone
pnpm proti:seed
pnpm proti:seed --starter-content
pnpm proti:check
```

## Before you begin

Use a **new, independent, clean clone** for a new website. Do not run the Git-reset flow in the maintained Proti source repository or an already initialized site. For an existing site, use the check commands instead of repeating provisioning.

- [ ] Node, pnpm and Git are installed. Compare the output below with [Getting Started](GETTING_STARTED.md) (validated Node 24.19.0 and pnpm 10.34.1; follow the versions required by your checkout).
- [ ] You have your own Sanity project, its Project ID, an existing **public** Content Lake dataset, access to Studio and permission to create project API tokens. Proti does not create the Sanity account or project.
- [ ] OpenSSL is available to generate signing secrets. Browser installation later may require installing Linux system packages.
- [ ] Before the first push, have an empty independent GitHub repository. Production Web and Studio URLs may be configured later.

```bash
node --version
pnpm --version
git --version
```

**Required** means needed for the standard local setup/CI. **Optional** means needed only for its feature. **Before production** means complete the applicable configuration before launching; do not expect local files to configure cloud environments automatically.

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

For a confirmed clean starter clone (`--new-project`), initialization also creates a project-owned README and changelog and removes the inherited `docs/releases/` tree (starter release notes and archived development records). It does not remove general documentation or change docs on ordinary reinitialization, in existing independent repositories, or when starting from a directory without starter Git history.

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

### Environment variable matrix

The initializer writes the local files, not the GitHub or Vercel environment. Use the **same Sanity project and dataset** throughout. A dash means the setting does not belong there.

| Setting                                                                                          | Required when                              | Local file                                                     | GitHub Actions                                                              | Vercel Web                                           | Sanity / Studio hosting                                                                                                    |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_SANITY_PROJECT_ID`, `NEXT_SANITY_DATASET`, `NEXT_SANITY_STUDIO_URL`                        | Core Web                                   | `web/.env.local`                                               | Project ID: repository secret; dataset and Studio URL: repository variables | Configure for Web; use deployed Studio URL           | —                                                                                                                          |
| `SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET`, `SANITY_STUDIO_TITLE`                       | Core Studio (title optional)               | `studio/.env.local`                                            | Derived from Web settings; title supplied by CI                             | —                                                    | Supply to the Studio build/deploy                                                                                          |
| `SANITY_STUDIO_APP_ID`                                                                           | Optional Studio deployment ID              | `studio/.env.local`                                            | Not used by current CI                                                      | —                                                    | Your own Studio App ID, not a token                                                                                        |
| `SANITY_STUDIO_PREVIEW_URL`                                                                      | Presentation; production URL before launch | Tracked `studio/.env.development` and `studio/.env.production` | Use tracked production file; no localhost override                          | —                                                    | Studio production build uses final HTTPS Web origin                                                                        |
| `SANITY_API_SEED_TOKEN`                                                                          | Seeding starter content                    | Root `.env.local` only                                         | **Never**                                                                   | **Never**                                            | Create separate Editor token in Sanity Manage; never embed in Studio                                                       |
| `SANITY_API_READ_TOKEN`                                                                          | Optional Draft Mode / Visual Editing       | `web/.env.local`                                               | Optional repository secret; only if needed by CI                            | Viewer secret if preview enabled                     | Create dedicated Viewer token in Sanity Manage                                                                             |
| `SANITY_API_WRITE_TOKEN`                                                                         | Optional Polls                             | `web/.env.local`                                               | Optional repository secret; only if needed by CI                            | Editor-capable secret if Polls enabled               | Create dedicated Poll token in Sanity Manage                                                                               |
| `SANITY_REVALIDATE_SECRET`                                                                       | Before production signed revalidation      | `web/.env.local`                                               | Optional repository secret; only if needed by CI                            | Production secret                                    | Match Vercel value in webhook Secret field; see [Deployment](DEPLOYMENT.md#4-configure-signed-sanity-publish-revalidation) |
| `POLL_VISITOR_SECRET`, `POLL_ALLOWED_ORIGINS`                                                    | Optional Polls                             | `web/.env.local`; local Web origin                             | Not used by current CI                                                      | Stable production secret + exact public Web origins  | —                                                                                                                          |
| `FORM_WEBHOOK_URL`, `FORM_WEBHOOK_SECRET` or `FORM_WEBHOOK_DESTINATIONS`; `FORM_ALLOWED_ORIGINS` | Optional Forms                             | `web/.env.local`                                               | Not used by current CI                                                      | Server-side destination settings and trusted origins | Studio can have optional public destination labels only                                                                    |
| `PROTI_VISUAL_FIXTURES`                                                                          | Test tooling only                          | Set in the invoking command                                    | Separate build modes: smoke `0`, visual `1`                                 | **Never enable**                                     | —                                                                                                                          |

Configure GitHub values at **Settings → Secrets and variables → Actions** in the new repository. Use the repository names listed in [first-push step 2](#8-first-push-to-your-independent-github-repository), not separate Studio environment names. The workflow maps the Web project ID/dataset into the Studio job. Configure production Web independently in Vercel's project environment settings. Do not grant tokens extra permissions or populate a disabled feature just to silence optional warnings.

Never copy secrets to `SANITY_STUDIO_*` or `NEXT_PUBLIC_*` settings. Studio build configuration is browser-visible; the dedicated Viewer token for authenticated preview is deliberately shared with authorized Draft Mode browsers. Never deploy the seed token. For the complete inventory, see [Environment Inventory](ENVIRONMENT_INVENTORY.md) and [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md).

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
├── Home (welcome Content block)
├── Default Header
├── Default Footer
└── Default Navigation
```

Starter content is deliberately minimal. A newly seeded Home contains one editable Content block with a Heading 1 welcome title and no external media. Replace or translate that placeholder in Studio. The seed does not create demo articles, authors, taxonomy, marketing copy, or translated duplicates.

The operation is non-destructive:

- existing documents are not replaced
- an existing homepage for the Site + default locale is reused unchanged, even if its Page Content is empty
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

After seeding, start Studio from the root:

```bash
pnpm dev:studio
```

Open the displayed URL (normally `http://localhost:3333`) and ensure the Site and default-locale homepage are **published**. A draft-only homepage will not resolve for ordinary Web visitors.

- Open the homepage's **Page Content** and verify that it includes a visible Content block (the newly seeded Home includes a welcome title).
- For a previously seeded or manually created empty homepage, add a **Content** block, enter a **Heading → Title** using Heading 1, and publish. Rerunning the seed will not modify an existing homepage.
- The homepage must display actual page content; a header and footer alone are insufficient for smoke tests.

Run the following in a separate terminal:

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
- published Site includes the CI hostname and has a published default-locale homepage with at least one Page Content section (this does not prove the section renders visibly)

Because starter content is optional, missing starter documents do not make `proti:check` fail. Resolve **Smoke Site domain** and **Smoke homepage** warnings before running CI.

## 6. Start Studio and Web

With Studio running from step 5, open a separate terminal and start Web:

```bash
pnpm dev:web
```

Default local URLs:

```text
Studio  http://localhost:3333
Web     http://localhost:3000
```

Use `localhost` for the local Site domain. Confirm the published homepage loads at `http://localhost:3000/` outside Draft Mode and displays its page content. A 404 requires correcting Site/domain/homepage configuration; a blank main area requires adding visible content and publishing. Stop the Web dev server with Ctrl+C before running browser tests so their own server can bind port 3000. Studio may remain open.

Install both Playwright browsers:

```bash
pnpm --dir web exec playwright install --with-deps chromium firefox
```

### Deterministic visual baseline setup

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

## 7. Verify CI smoke tests

A homepage-only site with visible published Page Content is sufficient. Smoke tests use the real published Site at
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
   In **Page Content**, ensure there is at least one visible block. The new
   starter Home contains a welcome title. If the existing Home is empty,
   add a Content block with a Heading 1 title and publish. The seed will
   not populate an existing homepage.
3. Run `pnpm proti:check`. Resolve its **Smoke Site domain** and
   **Smoke homepage** warnings. A published homepage with zero sections
   warns even if the page route resolves. A nonempty section array does not
   guarantee visible content, so also check the homepage in the browser.
   Ensure GitHub Actions uses the new project's
   `NEXT_SANITY_PROJECT_ID`, `NEXT_SANITY_DATASET` and
   `NEXT_SANITY_STUDIO_URL` (set them in the repository secrets/variables
   referenced by the workflow, separately from Vercel). The normal public
   Web client reads published content anonymously; a Viewer token for Draft
   Mode is not a substitute for public dataset visibility.
4. Leave optional `E2E_*_PATH` values unset or blank in
   `web/e2e/.env.e2e` and GitHub Actions until those routes exist. Keep
   `E2E_HOME_PATH=/`. Blog, author, taxonomy, search and secondary-locale
   content are not required for the initial smoke run.
5. Stop any Web server on port 3000. Ensure Chromium and Firefox were
   installed in step 6. From the repository root, run quick verification
   and the real CMS smoke suite on a fresh non-fixture production build
   (especially after visual initialization):

   ```bash
   pnpm verify:quick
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

**Troubleshooting empty homepage:** A homepage can return HTTP 200 and still fail
the smoke assertions for a visible `main` element, including the initial
same-origin CSP framing check. If the report shows `<main></main>` or a
hidden `main`, open the homepage in Studio, add or fix a visible Content
block, and publish. Rebuild without fixtures and rerun the smoke suite.
Do not weaken the visibility assertion or disable CSP.

**Troubleshooting HTTP 404:** `/api/health` can return 200 while `/` returns 404. If homepage and CSP browser tests all fail at their initial homepage
request, fix Site/domain/locale/publication or CI project/dataset alignment
first. Do not disable CSP or skip homepage tests. If local smoke passes but
CI fails, compare the Actions build/test environment against the same
project/dataset and URL; the workflow does not receive your ignored local
dotenv files. Rerun the failed GitHub Actions job after resolving the issue.

### Expected verification results

| Command / check                     | Expected before moving on                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile`    | Installs successfully with the root lockfile. Do not delete or silently bypass an inconsistent lockfile.                                                     |
| `pnpm proti:env:check`              | **Environment preflight passed.** Zero errors; optional warnings for disabled features are acceptable. No live Sanity check yet.                             |
| `pnpm proti:seed --starter-content` | Starter content seed completes, or reports existing content. Verify it in Studio, including publication.                                                     |
| `pnpm proti:check`                  | **Proti is ready.** or ready with warnings. Resolve all errors and both Smoke warnings; missing fixture baselines are expected before visual initialization. |
| Local `/`                           | Published homepage renders visible page content without Draft Mode. `/api/health` alone is insufficient.                                                     |
| `pnpm proti:visual:init`            | **Deterministic fixture visual baselines generated.** Required PNGs present and reviewed. Mode/viewport skips can be normal.                                 |
| `pnpm verify:quick`                 | **Verification complete**; every planned check passes (run before the normal production build and smoke).                                                    |
| Normal Web build + smoke            | Production build succeeds with fixtures disabled; zero failures in all required browser tests.                                                               |

See [Testing](TESTING.md) and [CI branch protection](CI_BRANCH_PROTECTION.md).

## 8. First push to your independent GitHub repository

Use these steps only for a freshly initialized independent project. If you already have a project remote/commits, preserve them and follow the existing PR workflow. Do not force-push.

1. Create an **empty** GitHub repository for the new project (do not initialize it with a README, license or `.gitignore`). In the local repository root:

   ```bash
   git remote -v
   git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
   git remote -v
   ```

   Replace placeholders. Skip `git remote add` if a correct origin already exists. Expect only your independent repository, not the starter remote.

2. Before the first push, open the new repository's **Settings → Secrets and variables → Actions**. The current `.github/workflows/ci.yml` reads these six repository entry names:

   **Secrets tab → New repository secret**
   - `NEXT_SANITY_PROJECT_ID` — required; your new Sanity project ID (not itself a credential, but CI reads it from secrets).
   - `SANITY_API_READ_TOKEN` — optional dedicated Viewer token if CI needs authenticated read access.
   - `SANITY_API_WRITE_TOKEN` — optional dedicated write token, only if CI needs it.
   - `SANITY_REVALIDATE_SECRET` — optional signing secret, only if CI needs it.

   **Variables tab → New repository variable**
   - `NEXT_SANITY_DATASET` — your dataset (defaults to `production`).
   - `NEXT_SANITY_STUDIO_URL` — your deployed Studio URL, or `http://localhost:3333` until known (the workflow default).

   Use the new project's own values, not demo credentials. The three feature secrets are optional for baseline CI; do not add unused credentials. The Studio job derives its project ID/dataset from the Web settings and supplies its title, so no separate `SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET` or `SANITY_STUDIO_TITLE` repository entries are needed. Do not add the seed token, Poll or Form settings to the current workflow. Configure enabled features independently in the local/deployed Web environment. See the [environment variable matrix](#environment-variable-matrix) and [CI guide](CI_BRANCH_PROTECTION.md).

3. Verify local secrets are ignored, and review all changes:

   ```bash
   git check-ignore .env.local web/.env.local studio/.env.local
   git status --short
   ```

   Expect the first command to list **all three paths**. If not, stop and fix the ignore/tracking rules; do not stage credentials. Public `studio/.env.development` and `studio/.env.production` should be tracked.

4. Only after verifying all changes are intended, stage and inspect the staged files:

   ```bash
   git add -A
   git diff --cached --name-only
   git diff --cached --stat
   ```

   Review content locally as necessary. If any secret or unintended file is staged, stop and unstage it before committing. Include the root lockfile, local Mino tarball, source, public Studio mode configuration and reviewed screenshot baselines.

5. Commit and push the new project's `main` branch:

   ```bash
   git commit -m "Initialize project from Proti"
   git push -u origin main
   ```

   Confirm your own repository contains the commit and GitHub Actions starts. Resolve any red required jobs before merging future PRs or enabling branch protection. If the remote is unexpectedly nonempty, stop and inspect its history; do not overwrite it.

## 9. Setup completion checklist

These are **manual acceptance checks**, not a claim that initialization has performed them. Complete the production steps in [Deployment](DEPLOYMENT.md).

### Required — local development and CI

- [ ] Environment preflight passes, and the read-only setup check has no errors or unresolved smoke-readiness warnings.
- [ ] Published Site includes `localhost`; default-locale Home resolves at `http://localhost:3000/`.
- [ ] Local quick checks, visual baseline initialization and CMS-backed smoke tests pass.
- [ ] All local `.env.local` files are ignored and no credentials are committed; the new Git history and remote are independent of the starter. The README/changelog belong to the new project and inherited starter release records are absent from a confirmed fresh clone.
- [ ] New project's remote is correct; Studio, Web, Playwright smoke and Playwright visual CI jobs pass.

### Required before production launch

- [ ] Vercel Web and Sanity Studio deploy using the independent project configuration. Public Web loads at the intended HTTPS URL.
- [ ] Published Site domains and `proti.config.json` include production host and `localhost`. The canonical domain is the actual public hostname.
- [ ] If using Presentation, production Web origin is recorded in Studio's tracked production mode file, Web has the correct deployed Studio origin, and authenticated preview works after deployment.
- [ ] Signed publish revalidation is configured and verified if enabled. Its Vercel secret matches the Sanity webhook secret and the required filter/projection.
- [ ] Optional Forms and Polls are configured and tested only if enabled. Public fixtures are disabled.
- [ ] Check production navigation and published content after a real publish; check the production deployment checklist for remaining acceptance items.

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
