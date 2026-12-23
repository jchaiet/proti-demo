# Proti v0.9.1 — Release Checklist

**Status:** Candidate. Check each item against the final release commit. Historical release notes and changelog entries remain intact. The existing v0.9.0 tag is not moved or reused.

## 1. Release contents

- [ ] Root, Web and Studio package versions are `0.9.1`; preserve installed dependency changes and the single root lockfile.
- [ ] Web `next` and `eslint-config-next` are `16.4.5`; `@lhci/cli` is `0.16.1`.
- [ ] The lockfile resolves the patched FTP chain (observed `basic-ftp` 6.2.6) and patched minimatch for affected paths (observed 11.0.1); no unnecessary FTP override.
- [ ] Review targeted minimatch overrides and retain all unrelated workspace configuration. No global Vite or React override is introduced in this patch.
- [ ] Mino UI remains `file:mino-ui-0.0.6.tgz` and its archive is present.
- [ ] Review the v0.9.1 changelog entry, README release target, and [release notes](releases/v0.9.1.md).
- [ ] No temporary logging, local env files, secrets, generated performance reports, or audit output is staged.

## 2. Verification

This is the canonical release verification sequence. Run from the repository root; stop the development server before building if it shares the build output directory. `verify:all` includes quick (including both TypeScript checks), one fixture-enabled build, browser checks and Lighthouse. It is not a normal deployment build or a substitute for live CMS acceptance.

```bash
pnpm install --frozen-lockfile
node scripts/audit-v080-doc-drift.mjs --strict
pnpm audit
pnpm audit --prod
pnpm verify:all
pnpm --dir studio build
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
```

- [ ] Both audits report no known vulnerabilities; reassess any new findings rather than suppressing them.
- [ ] Existing peer/deprecation warnings are documented in the release notes; investigate any new warnings or failures.
- [ ] Full automated regression (including all tooling unit tests), Web lint, Web/Studio typecheck, visual, accessibility and performance checks pass.
- [ ] Studio and normal fixture-disabled Web builds pass.
- [ ] CMS-backed smoke tests pass separately from fixture tests (run `pnpm --dir web test:e2e:smoke` using the repository's CMS smoke environment).

## 3. Studio and Web manual checks

- [ ] Optional Full Bleed, Article and Resource cards in Grid/Carousel, and eligible image links: No Link is publishable, including when old destination values remain stored.
- [ ] Internal Page → No Link removes clickability; returning to Internal Page restores the previous destination if it remains stored. Repeat for External URL.
- [ ] A selected link type requires its own valid destination; inactive values cannot satisfy it. Required CTA and navigation links reject No Link; valid Modal CTAs still work.
- [ ] Open and edit a Page, Rich Text, Singleton and other reusable content; publish a controlled change and verify Presentation/Visual Editing. Pay particular attention to Portable Text editing given the reported React peer warning.
- [ ] Representative EN/ES Pages, Blogs, navigation, search, forms and polls remain functional. Verify SEO output and published revalidation.

- [ ] Verify the translated Page hierarchy, keyed Navigation/Singleton/Modal translations, and Modal/Singleton Used On views.
- [ ] Verify the real signed webhook, cache freshness and deployed HTML/RSC response policy using [Combined cache acceptance](CACHE_REGRESSION.md).

## 4. CI, deploy and release

- [ ] Review git diff and lockfile; CI green on the release candidate, including CMS smoke and fixture/Lighthouse workflows.
- [ ] Merge and deploy the intended Web and Studio commit. Fixture mode disabled in production.
- [ ] Production smoke: linked/unlinked cards, required navigation, preview, safe publish/revalidation, representative page, form and poll checks; fixture routes return 404. Review runtime errors.
- [ ] Ensure the README, changelog, and release notes match the versioned commit. The tag must identify the verified deployed commit; do not change metadata after deployment without verifying and redeploying the new commit.
- [ ] Record the release SHA, Web/Studio deployment identifiers and rollback target.

```bash
git checkout main
git pull --ff-only
git status --short
# Confirm HEAD is the verified and deployed release commit.
git tag -a v0.9.1 -m "Proti v0.9.1 — Production Hardening & Architecture Simplification"
git push origin v0.9.1
```

- [ ] Publish the GitHub Release from `docs/releases/v0.9.1.md` and mark it latest (not a prerelease).

After release, freeze the verified architecture and prioritize measured maintenance and user-facing improvements.
