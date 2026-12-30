# Getting started with Proti (current developer workflow)

Proti is a Next.js Web + Sanity Studio starter powered by Mino UI. **Web and Studio are separate apps in one pnpm workspace**. Follow the path that matches your task:

- **Maintaining the existing Proti repository?** Do not run `proti:init` or `proti:seed` just to start development. Install dependencies, check the existing environment, and use the developer commands below.
- **Creating a site for a new client?** Start from a _fresh, clean, independent clone_ and run `proti:init --new-project`. This intentionally resets that clone's Git history; never run it in the maintained source checkout.

For implementation details see [Architecture](ARCHITECTURE.md), [Components / Mino UI](COMPONENTS.md), [Developer Commands](DEVELOPER_COMMANDS.md), and [Testing](TESTING.md).

## Prerequisites

Check the installed tools before cloning or initializing:

```bash
node --version
pnpm --version
git --version
```

- Node **24.19.0** and pnpm **10.34.1** (the versions used by the starter's validated setup), plus Git.
- The versioned Mino UI package archive referenced by `web/package.json` (check the actual file reference in the Web manifest); it must be present in `web/` for install and CI. Do not replace it with an unrelated published package.
- An existing Sanity project and dataset, or permission to create them in Sanity. Proti does **not** provision Sanity accounts, projects, or API tokens.
- Chromium for Playwright and a compatible Chrome/Chromium executable for Lighthouse when running the browser and performance suites.

Proti uses **one workspace manifest and one lockfile at the repository root** (`pnpm-workspace.yaml` and `pnpm-lock.yaml`). Do not create or commit `web/pnpm-workspace.yaml` or `web/pnpm-lock.yaml`: nested workspace metadata can change which dependency constraints pnpm applies, while stale lockfiles can cause Vercel to install a different Mino UI version than the workspace uses. When updating Mino, replace the versioned tarball reference in `web/package.json`, run `pnpm install --no-frozen-lockfile` from the repository root, and commit the new tarball and root lockfile with the manifest.

## Path A — Work on an existing configured Proti site

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm proti:env:check
pnpm proti:check
pnpm verify:quick
```

`proti:env:check` is **offline** and reads local `.env` files in its default development mode. `proti:check` additionally checks live Sanity configuration and connectivity. `verify:quick` runs environment validation, root/Web/Studio tests, linting, and type checking without starting a browser.

For existing sites, compare `web/.env.example` and `studio/.env.example` to your local files; merge missing feature settings without replacing existing credentials. `pnpm test:proti:security` runs the focused security regression suite without a live CMS or production build.

Start the apps in separate terminals:

```bash
pnpm dev:studio # normally http://localhost:3333
pnpm dev:web    # normally http://localhost:3000
```

The published Site's Routing `domains` must include `localhost` for `http://localhost:3000` to resolve. `127.0.0.1` is **not equivalent** unless separately configured. Do not set `PROTI_VISUAL_FIXTURES=1` in a normal public deployment.

## Path B — Create a new independent site

### 1. Initialize the new checkout

Use the [complete project initialization guide](PROJECT_INITIALIZATION.md#before-you-begin) for the prerequisites, [environment variable matrix](PROJECT_INITIALIZATION.md#environment-variable-matrix), [first-push commands](PROJECT_INITIALIZATION.md#8-first-push-to-your-independent-github-repository) and [completion checklist](PROJECT_INITIALIZATION.md#9-setup-completion-checklist). The terminal initializer also prints the ordered setup steps with expected results.

```bash
git clone https://github.com/jchaiet/proti-demo.git my-proti-site
cd my-proti-site
pnpm proti:init --new-project
```

Run initialization **before other edits**. It requires a clean clone with the expected starter remote and the exact typed confirmation `RESET GIT HISTORY`. Clones with stashes or local-only Git history are refused. It creates a new independent repository with no remote, temporarily retains the old Git metadata for rollback, and deletes that temporary backup on success. The reset permanently discards the old local history. Set your own project remote afterward. Never use this command to reset the maintained `proti-demo` repository.

The initializer collects project identity, Sanity project/dataset, Studio/Web URLs, Site domains/canonical domain, and locale configuration. It writes `proti.config.json`, a root CLI `.env.local`, Web/Studio local environment files, mode-specific Studio Presentation URLs, and project-specific package names. Fresh independent Git repositories start at package version `0.0.1` in all three manifests without changing dependencies. Existing repositories and reruns retain their package versions. It also removes inherited demo visual screenshots on first initialization. For an _already initialized independent site_, running `pnpm proti:init` again updates only managed environment keys: custom Form/Poll integration variables and comments remain intact. Never rerun with `--new-project` on an initialized site.

### 2. Install and add secrets

```bash
pnpm install --frozen-lockfile
```

In [Sanity Manage](https://www.sanity.io/manage), open your project's **API → Tokens** and create project tokens with the following roles:

| Variable                 | Permission          | Local file        |
| ------------------------ | ------------------- | ----------------- |
| `SANITY_API_SEED_TOKEN`  | Editor              | Root `.env.local` |
| `SANITY_API_READ_TOKEN`  | Viewer              | `web/.env.local`  |
| `SANITY_API_WRITE_TOKEN` | Editor (Polls only) | `web/.env.local`  |

Fill the generated entries in the indicated files. The root seed token is CLI-only; the read token is for Draft Mode, and the optional write token is for Polls. The initializer also provides blanks for two signing secrets and the optional Poll origin allowlist in `web/.env.local`:

```dotenv
SANITY_REVALIDATE_SECRET=
POLL_VISITOR_SECRET=
POLL_ALLOWED_ORIGINS=
```

Generate the revalidation secret with `openssl rand -hex 32`. If using Polls, run the command again for a separate visitor secret and configure the write token. Preserve any existing secrets. In production, the revalidation secret on Vercel must match the Sanity webhook's Secret field; the visitor secret must remain stable. For Polls, use `POLL_ALLOWED_ORIGINS=http://localhost:3000` locally (adjust to your actual Web origin) and exact public HTTPS Web origins on Vercel, comma-separated with no trailing slashes or paths. Leave Poll settings blank when disabled. The deduplication warning is an expected advisory, not a missing setting. See [Generate signing secrets](PROJECT_INITIALIZATION.md#generate-signing-secrets) and [Configure Poll allowed origins](PROJECT_INITIALIZATION.md#configure-poll-allowed-origins-optional).

Web also needs `NEXT_SANITY_PROJECT_ID`, `NEXT_SANITY_DATASET`, and `NEXT_SANITY_STUDIO_URL`, which the initializer configures. Studio uses `SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET`, and optional title/App ID from `studio/.env.local`. Studio Presentation uses the **tracked non-secret** `studio/.env.development` and `studio/.env.production` files; do not move its preview URL into `.env.local`.

Use the dedicated seed token when provisioning; existing Editor-capable write tokens remain a legacy fallback. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md). Never commit tokens or put the seed token in Web/Studio local files or deployment settings. You may revoke the seed token after setup.

For exact variable names, precedence, and troubleshooting see [Configuration](CONFIGURATION.md) and [Environment Preflight](ENVIRONMENT_PREFLIGHT.md).

Before seeding, run the new site's offline configuration check (`pnpm proti:env:check`). It catches missing/mismatched Sanity project settings and malformed optional integration configuration without contacting Sanity.

### 3. Seed and publish the starting Site

For a new project, the recommended seed creates the Site and minimal Home (welcome Content block)/Header/Footer/Navigation:

```bash
pnpm proti:seed --starter-content
pnpm dev:studio
```

Seeding is idempotent and does not replace existing authored content. Alternatively, `pnpm proti:seed` creates only the Site; you must create its homepage with visible Page Content before smoke tests. Open Studio and confirm that the Site, homepage and any needed navigation are **published**; Site → Routing should include `localhost` and your intended production hostname, with the public hostname selected as canonical when known. Verify the homepage has visible Page Content; if it is empty, add a Content block with a Heading 1 title and publish. Reseeding leaves existing homepages untouched.

### 4. Validate and run locally

With Studio running, open another terminal at the repository root:

```bash
pnpm proti:check
pnpm dev:web
```

Resolve errors and both Smoke readiness warnings, then verify the published homepage displays visible page content at `http://localhost:3000/` outside Draft Mode. Stop the Web dev server with Ctrl+C before browser tests; Studio may remain running.

If you need a failed check explained, use [Environment Preflight](ENVIRONMENT_PREFLIGHT.md) or [Project Check](PROTI_CHECK.md). **Do not** run `--mode=ci` locally expecting it to read `web/.env.local`: CI mode requires exported Web environment variables.

### 5. Generate project-owned fixture screenshots and verify smoke

```bash
pnpm --dir web exec playwright install --with-deps chromium firefox
pnpm proti:visual:init
```

This builds Web with the guarded **version-controlled, CMS-independent** fixture routes, captures Chromium desktop/mobile screenshots, and refuses to overwrite existing PNGs unless `--force` is explicitly passed. Review and commit the generated screenshots. Fixture visuals do not validate live Sanity content.

Before pushing, run quick checks and CMS-backed smoke tests on a **separate normal production build**. Follow the [smoke commands and expected results](PROJECT_INITIALIZATION.md#7-verify-ci-smoke-tests). Never expose `/visual-fixtures/*` in production. See [Visual CI](VISUAL_CI.md).

### 6. Publish the independent project

Follow the [first-push instructions](PROJECT_INITIALIZATION.md#8-first-push-to-your-independent-github-repository) and [setup completion checklist](PROJECT_INITIALIZATION.md#9-setup-completion-checklist). Configure GitHub Actions and Web hosting separately; never commit local credentials.

## Day-to-day developer workflow

| Task                                                   | From repository root                                  |
| ------------------------------------------------------ | ----------------------------------------------------- |
| Discover available checks                              | `pnpm proti:commands`                                 |
| Local checks before a PR                               | `pnpm verify:quick`                                   |
| Component visuals, accessibility, Grid image stability | `pnpm verify:fixtures`                                |
| Lighthouse desktop/mobile budgets                      | `pnpm verify:performance`                             |
| Full developer regression                              | `pnpm verify:all`                                     |
| Preview any check without executing                    | `pnpm verify:all --dry-run`                           |
| Build apps with local environment preflight            | `pnpm build:web:checked`, `pnpm build:studio:checked` |

For an isolated onboarding regression (including a disposable Git reset test), use `pnpm test:proti:dx`. See [Onboarding acceptance](TESTING.md#onboarding-acceptance) for the separate manual clean-install checklist.

`verify:all` performs the combined checks with **one fixture-enabled build**. These scripts neither deploy content nor update screenshots, and their fixture-enabled output **must never be deployed**. CI and Vercel have their own explicit build settings. See [Developer Commands](DEVELOPER_COMMANDS.md) and [Testing](TESTING.md).

## Deploy an independently initialized site

Deploy Web to Vercel with Root Directory **`web`** using a **normal** build (`PROTI_VISUAL_FIXTURES` unset or `0`), with server-side credentials configured on Vercel. Deploy Studio to the intended Sanity Studio application and point it at the same project/dataset.

After the public HTTPS Web URL is known:

```bash
pnpm proti:configure:production --url=https://your-site.vercel.app
```

Commit the updated public Studio production Presentation URL and project configuration; **redeploy Studio**. Add the Web hostname to the **published Site** domains and configure the signed Sanity document webhook at `https://your-site.vercel.app/api/revalidate`. Confirm both public pages and draft Presentation separately. Full instructions: [Deployment](DEPLOYMENT.md), [Production Readiness](PRODUCTION_READINESS.md).

## Extending a site

Start in [Components / Mino UI](COMPONENTS.md) for the actual Studio schema → GROQ → CMS type → mapper → `BlockRenderer` flow and a worked Accordion field example. New routes/templates involve the catch-all page and route/SEO resolvers; see [Architecture](ARCHITECTURE.md). Before merging, run `verify:quick`, followed by the fixture/other targeted suites appropriate to the change.

## Common setup failures

| Symptom                                              | First check                                                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `proti:init` rejects the original source repository  | Expected safeguard. Use a **clean independent clone**, never reset the maintained checkout.          |
| `/` returns 404 on a healthy local Web server        | Check **published** Site/homepage and `localhost` in Site Routing domains.                           |
| Preflight misses variables in `--mode=ci`            | That mode intentionally ignores local Web `.env` files. Use the default mode locally.                |
| Studio Presentation opens localhost after deployment | Update `studio/.env.production` via `proti:configure:production`, then redeploy Studio.              |
| Fixture route returns 404                            | Intentional in a normal build; build with `PROTI_VISUAL_FIXTURES=1` only for local/test use.         |
| Visual CI fails after an intentional styling change  | Inspect actual/diff artifacts and review only the affected snapshots before approving new baselines. |
| Production content stays stale after publishing      | Check webhook URL/signature, revalidation filter, and deployment logs.                               |

For editing content and translations, see [Editor Guide](EDITOR_GUIDE.md) and [Translations](TRANSLATIONS.md).
