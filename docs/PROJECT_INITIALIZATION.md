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

The command requires a clean clone with the expected starter remote and the exact typed `RESET GIT HISTORY` confirmation. It backs up the old `.git` beside the project and initializes an independent repository with no remote. **Never run it in the maintained source repository.**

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

It also updates the package names in the root, Web, and Studio `package.json` files.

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
```

The read token enables Draft Mode / Visual Editing. The write token is only needed for Polls at runtime; it also remains a legacy seeding fallback. The revalidation secret is a shared webhook secret, not a Sanity API token. Never deploy the seed token or commit any credentials. After seeding, you may revoke the seed token and clear its entry. See [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md) for role details and token precedence.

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
- configured Site identity, canonical domain, and locale configuration

Because starter content is optional, missing starter documents do not make `proti:check` fail.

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
