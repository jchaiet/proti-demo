# Proti v0.8.0 — Final Regression & Release Checklist

**Release status:** Candidate. This list tracks sign-off; passing local verification is not the same as a production release. Check boxes only when the corresponding evidence is available. Preserve historical release notes and the existing `CHANGELOG.md` entries.

## 1. Release contents and version consistency

- [ ] Root `package.json`, `web/package.json`, and `studio/package.json` all declare `0.8.0`.
- [ ] Prepend the v0.8.0 entry to `CHANGELOG.md`, keeping all earlier release history intact.
- [ ] Review [v0.8.0 release notes](releases/v0.8.0.md) and this checklist for accuracy.
- [ ] The **independently versioned** Mino dependency remains `file:mino-ui-0.0.6.tgz`; the real tarball, Web manifest and single root `pnpm-lock.yaml` agree.
- [ ] Run `pnpm install --frozen-lockfile` in a clean checkout after the version bump. Regenerate the lockfile only if the package manager requires it; don't change dependency versions solely for the Proti release.
- [ ] No credentials, local environment files, generated reports, or unrelated changes are staged.
- [ ] Run `node scripts/audit-v080-doc-drift.mjs --strict` and `node --test scripts/audit-v080-doc-drift.test.mjs` to catch documentation regressions.

## 2. Local regressions and reproducible builds

From the monorepo root (with the repository's supported Node/pnpm versions):

```bash
pnpm install --frozen-lockfile
pnpm verify:all
pnpm --dir studio build
# Important: rebuild Web WITHOUT fixture mode before deploying.
PROTI_VISUAL_FIXTURES=0 pnpm --dir web build
```

- [x] `pnpm verify:all` — developer reported passing for Batch 3C (rerun after release-file changes and the version bump).
- [ ] `pnpm verify:all` passes on the exact release candidate commit.
- [ ] Studio production build passes on the exact release candidate commit.
- [ ] Normal, **fixture-disabled** Web production build passes on the exact release candidate commit.
- [ ] Root DX/initializer, Web/Studio unit tests, Web lint/typecheck, accessibility, fixture visual, Grid image, and Lighthouse budget checks remain green.
- [ ] All visual differences are reviewed; no snapshots were updated merely to silence failures.
- [ ] In a disposable clone, exercise project initialization and `pnpm proti:check` as applicable; **never** reset the maintained source repository.

**Important:** `pnpm verify:all` produces a fixture-enabled Web build and does **not** run a normal deployable Web build, the Studio build, or CMS-backed smoke testing. Do not deploy its fixture build. Ensure production has no `PROTI_VISUAL_FIXTURES=1` environment setting.

## 3. v0.8.0 reusable-content workflows (Studio)

- [ ] **Singleton:** Create or inspect one shared Singleton used by at least two Pages/Blogs. Check `Used On` links, draft-first deduplication, and the `Different Site/Locale` label on mismatches.
- [ ] **Singleton warnings:** Changing Site/Locale of a referenced Singleton surfaces non-blocking scope guidance; restoring the correct assignment keeps references usable.
- [ ] **Modal:** Create a Modal in a Site/Locale section and verify its Site and Locale are preselected by the scoped template.
- [ ] **Modal Used On:** Confirm stored references from Pages, Blogs, Header Navigation, Singletons, and Modals are shown and draft/published duplicates are grouped. Verify cross-scope labels and that hidden/historical CTA references are not misrepresented as confirmed active clicks.
- [ ] **Modal CTA:** An existing valid Modal CTA still opens/closes correctly; missing/unresolved modal selections are identifiable in Studio previews; no reference shape changed.
- [ ] **Navigation active links:** For Link, Dropdown, Mega Menu, Footer, and Social items, verify required destinations for **Internal Page, External URL, Email, Phone, Anchor**. A populated _inactive_ destination must not satisfy the selected type's validation.
- [ ] **Navigation legacy data:** Existing Header modes and legacy link/children fallback still render and edit correctly. Review the previews when Page title references cannot resolve.
- [ ] No Sanity document migration or Web API contract change is required by the v0.8.0 Studio workflow updates.

## 4. Existing feature, security, and locale regression

- [ ] Notice, Metrics, Grid, Tabs, Carousel, Document List, Search, Modal, Poll, and Form experiences still render and behave on representative desktop/mobile routes.
- [ ] Conditional Forms show/hide and validate the correct branches; hidden fields are cleared and excluded at the submission endpoint. Re-test existing nonconditional Forms.
- [ ] Webhook secrets, Form destinations, Poll duplicate-vote protection, search cache invalidation and preview permissions remain valid in the deployment environment.
- [ ] EN/ES translation selector, canonical/hreflang, metadata, JSON-LD/structured data, sitemap and robots are correct.
- [ ] The single root lockfile and local Mino 0.0.6 tarball remain consistent, with no accidental package upgrade.
- [ ] Security dependency audit findings are reviewed and exceptions documented.

## 5. CI and release PR sign-off

- [ ] Release PR checks are green: root/DX, Web lint/typecheck/build/unit tests, Studio test/build, CMS-backed Playwright smoke, fixture visuals/accessibility, and Lighthouse workflows.
- [ ] No required jobs are unexpectedly skipped; branch protections are satisfied.
- [ ] Git diff contains only intentional source, version, documentation, or lockfile changes.
- [ ] No secrets or environment-specific credentials appear in diffs or logs.

## 6. Deploy and production smoke (before tagging)

Use safe test content and avoid disturbing live customer submissions or votes.

- [ ] Deploy the intended release commit to Web (when redeploying), with fixture mode **disabled**, then Studio; verify both report the expected commit/build.
- [ ] A representative Page, Blog, and Author route works; EN/ES exact translations, canonical URLs and hreflang are correct.
- [ ] In production Studio, confirm Singleton/Modal `Used On` and reference warnings for safe test documents; confirm the scoped Modal creation workflow.
- [ ] Validate a Header link, Dropdown/Mega Menu child, Footer/Social link, and Modal CTA in Studio and on the published site.
- [ ] Publish a safe update to reusable content; verify expected Web content refresh via signed Sanity revalidation (and preview access stays private).
- [ ] Submit a controlled Form; confirm destination delivery and visible-field-only payload. Confirm a test Poll first vote, repeat vote, refresh and results state.
- [ ] `/visual-fixtures/*` is inaccessible on production; no unexpected 4xx/5xx or client/server console errors occur during smoke.

## 7. Release and rollback record

Complete only after the release PR is merged to `main`, CI is green, and deployed smoke passes:

```bash
git checkout main
git pull --ff-only
git status --short
# Check that HEAD is exactly the verified + deployed commit.
git tag -a v0.8.0 -m "Proti v0.8.0"
git push origin v0.8.0
```

- [ ] The annotated `v0.8.0` tag points to the verified production commit.
- [ ] Publish the GitHub Release using `docs/releases/v0.8.0.md` after changing its status from candidate to released.
- [ ] Record the commit SHA, Web deployment, Studio deployment, release URL, and rollback target.
