# Deployment and release checklist

Use these checks for the current project's release, not a particular starter
version. Select the applicable manual checks and record results on the release
candidate.

## Preparation

- [ ] Review changes and package versions; align root, Web and Studio project metadata where appropriate.
- [ ] Preserve the single root lockfile and local Mino UI archive. Match Node and pnpm versions in CI.
- [ ] Review changed dependencies and security audit findings. Keep local dotenv files, credentials, generated reports, and build output out of Git.
- [ ] Update the project's README/changelog or release notes as needed.

## Automated verification

Run from the repository root. Stop other servers on the test port first.

```bash
pnpm install --frozen-lockfile
pnpm audit
pnpm audit --prod
pnpm verify:all
pnpm --dir studio build
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 pnpm --dir web test:e2e:smoke
```

- [ ] Offline preflight, root/Web/Studio tests, types, Web lint, fixture visuals, accessibility and Lighthouse budgets pass.
- [ ] Normal Web and Studio builds pass. CMS smoke uses actual published Site/locale/hostname configuration.
- [ ] Normal Web fixture routes return 404; CI validates the complete route gate. Never deploy fixture-enabled builds.
- [ ] CI passes on the intended commit, including Lighthouse report uploads.

## Provider and content acceptance

- [ ] Production Web and Studio use the intended project/dataset, origins, domains and canonical host; production signing secrets are stable.
- [ ] No provisioning token is deployed. Tokens and secret placement follow [Environment Inventory](ENVIRONMENT_INVENTORY.md) and [Sanity token permissions](SANITY_TOKEN_PERMISSIONS.md).
- [ ] Verify published content, navigation, localized routes, Search, SEO, reusable content and relevant UI links.
- [ ] Test authenticated Studio/Presentation and a controlled publish/revalidation event, including visible cache freshness ([Cache regression](CACHE_REGRESSION.md)).
- [ ] Check enabled Forms and Polls with correct public origins and test data. Do not alter a live user's content or votes unnecessarily.

## Deploy and publish

- [ ] Merge approved changes, deploy the intended Web and Studio commit independently, and review runtime errors.
- [ ] Record commit SHA, deployment identifiers, environment and rollback target.
- [ ] Smoke-test the actual production host; confirm the public fixture routes stay disabled and applicable feature integrations work.
- [ ] If publishing a Git release, create a new tag on the verified deployed commit, and publish matching project release notes. Do not move existing tags.

See [Deployment](DEPLOYMENT.md), [Production readiness](PRODUCTION_READINESS.md), and [Testing](TESTING.md).
