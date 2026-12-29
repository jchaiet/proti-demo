> Historical starter development record. For current operational instructions, use the active guides in the parent documentation directory.

# Proti v0.9.2 — Release Checklist

**Status:** Candidate. Complete each applicable item on the final release commit. Never move an existing release tag.

## 1. Release contents

- [ ] Root, Web and Studio package versions are `0.9.2`; dependency declarations and workspace overrides remain unchanged.
- [ ] Preserve the single root `pnpm-lock.yaml` and the local Mino UI `file:mino-ui-0.0.6.tgz` archive. Regenerate the lockfile using CI's pinned pnpm 10.34.1; do not upgrade dependencies as part of the version bump.
- [ ] README release target, changelog entry and [v0.9.2 release notes](../v0.9.2.md) agree.
- [ ] All 37 deterministic fixture PNGs remain; legacy CMS visual specs/screenshots and obsolete generated artifacts are absent.
- [ ] Review staged files: no local dotenv, credentials, generated performance reports, diagnostic logs, or Git backup directories.

## 2. Verification

Run from the repository root with Node 24.19.0 and pnpm 10.34.1 (match CI). Free port 3000 before browser and Lighthouse checks.

```bash
pnpm install --lockfile-only --no-frozen-lockfile
pnpm install --frozen-lockfile
node scripts/audit-v080-doc-drift.mjs --strict
pnpm audit
pnpm audit --prod
pnpm verify:all
pnpm --dir studio build
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
PROTI_VISUAL_FIXTURES=0 PLAYWRIGHT_SKIP_WEBSERVER=0 pnpm --dir web test:e2e:smoke
```

- [ ] Review the lockfile diff; investigate unexpected dependency changes and any new audit findings or install warnings.
- [ ] Root tooling tests, Web and Studio lint/typecheck where applicable, unit tests, fixture visuals, accessibility and Lighthouse budgets pass.
- [ ] Normal Web and Studio builds pass; CMS-backed smoke uses a matching published Site/hostname and passes independently of fixture tests.
- [ ] Confirm the fixture route gate in the normal build (the CI smoke job validates all fixture routes return 404).
- [ ] Local secret files are ignored; scan Git history with a credential scanner when available. A clean file-name inventory alone is not a complete credential audit.

## 3. Manual acceptance

- [ ] Validate independent-project onboarding in a disposable clean clone, not the maintained source repository. Check the correct token placement, signing-secret/origin guidance, Git reset guard and independent package versions.
- [ ] Verify Studio editing and authenticated Presentation; publish a controlled change and confirm signed Web revalidation and cache freshness ([Combined cache acceptance](../../CACHE_REGRESSION.md)).
- [ ] Representative Pages, Blogs, translation/navigation workflows, reusable content, Search, SEO output, optional/required links, Forms and Polls work where configured. Retain existing content and deployment settings.
- [ ] Confirm stable Poll secrets and allowed Web origins; never deploy the provisioning token or fixture-enabled builds.

## 4. CI, deploy and publish

- [ ] Release PR CI passes, including Studio, Web, CMS smoke and deterministic fixture checks. Lighthouse workflow summary/artifacts use the correct directory.
- [ ] Merge into main; Web and Studio deploy independently. Record the verified release SHA, deployment identifiers and rollback target.
- [ ] Verify public Web homepage, representative content, navigation, authenticated Studio/Presentation, publish/revalidation, enabled features and absence of public fixture routes. Check runtime errors.
- [ ] Confirm the versioned commit on main matches the deployed release; do not tag a different commit.

```bash
git switch main
git pull --ff-only origin main
git status -sb
git log -1 --oneline
# Confirm HEAD is the verified and deployed release commit before tagging.
git tag -a v0.9.2 -m "Proti v0.9.2 — Developer Onboarding & Repository Maintenance"
git push origin refs/tags/v0.9.2
```

- [ ] Publish the GitHub Release using [v0.9.2 release notes](../v0.9.2.md); mark latest, not a prerelease.
- [ ] Verify the published release and tag point to the recorded deployed SHA.

After release, favor measured maintenance and user-facing improvements. Do not reinitialize an established project.
