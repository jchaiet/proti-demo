import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import test from "node:test";

import {
  copyScript,
  createTempRepo,
  removeTempRepo,
  runNode,
  scriptedInput,
} from "./test-helpers.mjs";

const INIT_SCRIPT = new URL("./proti-init.mjs", import.meta.url);
const PACKAGE_MANIFESTS = [
  "package.json",
  "web/package.json",
  "studio/package.json",
];

async function setPackageVersions(repo, versions) {
  for (const [index, relativePath] of PACKAGE_MANIFESTS.entries()) {
    const file = path.join(repo, relativePath);
    const pkg = JSON.parse(await fs.readFile(file, "utf8"));
    pkg.version = versions[index];
    await fs.writeFile(file, `${JSON.stringify(pkg, null, 2)}\n`);
  }
}

async function assertPackageVersions(repo, expected) {
  const versions = await Promise.all(
    PACKAGE_MANIFESTS.map(
      async (file) =>
        JSON.parse(await fs.readFile(path.join(repo, file), "utf8")).version,
    ),
  );
  assert.deepEqual(versions, expected);
}

test("fresh clone uses generic defaults and language-region locales", async () => {
  const repo = await createTempRepo();

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    await setPackageVersions(repo, ["0.9.1", "0.9.1", "0.9.1"]);
    const webManifestPath = path.join(repo, "web", "package.json");
    const webManifest = JSON.parse(await fs.readFile(webManifestPath, "utf8"));
    webManifest.dependencies = { "fixture-package": "^1.2.3" };
    await fs.writeFile(
      webManifestPath,
      `${JSON.stringify(webManifest, null, 2)}\n`,
    );
    const lockfilePath = path.join(repo, "pnpm-lock.yaml");
    const lockfile = "lockfileVersion: '9.0'\n";
    await fs.writeFile(lockfilePath, lockfile);

    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "",
        "",
        "test123",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]),
    });

    assert.equal(result.code, 0, result.stderr);

    assert.match(result.stdout, /Project name \[Proti Site\]/);

    assert.match(result.stdout, /Package\/project slug \[proti-site\]/);

    assert.match(result.stdout, /Sanity project ID:/);

    assert.doesNotMatch(
      result.stdout,
      /Sanity project ID \[[^\]]+\]/,
      "A fresh clone must not prefill a real Sanity project ID.",
    );

    assert.match(result.stdout, /pnpm install --frozen-lockfile/);
    assert.match(result.stdout, /pnpm proti:env:check/);
    assert.match(result.stdout, /pnpm proti:seed --starter-content/);

    assert.match(result.stdout, /pnpm proti:check/);
    assert.match(result.stdout, /SANITY_API_SEED_TOKEN \(Editor; local only\)/);
    assert.match(
      await fs.readFile(path.join(repo, ".env.local"), "utf8"),
      /^SANITY_API_SEED_TOKEN=$/m,
    );
    const webEnv = await fs.readFile(
      path.join(repo, "web", ".env.local"),
      "utf8",
    );
    assert.doesNotMatch(webEnv, /^SANITY_API_SEED_TOKEN=/m);
    assert.match(webEnv, /^SANITY_REVALIDATE_SECRET=$/m);
    assert.match(webEnv, /^POLL_VISITOR_SECRET=$/m);
    assert.match(webEnv, /^POLL_ALLOWED_ORIGINS=$/m);
    assert.match(
      result.stdout,
      /Revalidation: if blank, generate a secret with openssl rand -hex 32/,
    );
    assert.match(
      result.stdout,
      /Polls \(optional\): if enabled and blank, generate a separate secret/,
    );
    assert.match(
      result.stdout,
      /same production secret in Vercel and the Sanity webhook/,
    );
    assert.match(
      result.stdout,
      /POLL_ALLOWED_ORIGINS=http:\/\/localhost:3000 in web\/\.env\.local/,
    );
    assert.match(result.stdout, /exact public HTTPS Web origins/);
    assert.match(
      result.stdout,
      /vote deduplication warning is an expected advisory/,
    );
    assert.match(result.stdout, /Routing > Domains including localhost/);
    assert.match(
      result.stdout,
      /Routing > Homepage enabled.*exact default locale/,
    );
    assert.match(result.stdout, /Smoke Site domain \/ Smoke homepage warnings/);
    assert.match(
      result.stdout,
      /playwright install --with-deps chromium firefox/,
    );
    assert.match(
      result.stdout,
      /Fixture visuals do not verify published Sanity content/,
    );
    assert.match(result.stdout, /PROTI_VISUAL_FIXTURES=0 pnpm --dir web build/);
    assert.match(
      result.stdout,
      /E2E_HOME_PATH=\/ pnpm --dir web test:e2e:smoke/,
    );
    assert.match(result.stdout, /Leave optional E2E_\*_PATH entries unset/);
    assert.match(result.stdout, /GitHub Actions secrets\/variables/);
    assert.equal(gitIn(repo, "check-ignore", "--", ".env.local"), ".env.local");

    const config = JSON.parse(
      await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
    );

    assert.equal(config.projectName, "Proti Site");

    assert.equal(config.packageName, "proti-site");
    await assertPackageVersions(repo, ["0.0.1", "0.0.1", "0.0.1"]);
    assert.deepEqual(
      JSON.parse(await fs.readFile(webManifestPath, "utf8")).dependencies,
      webManifest.dependencies,
    );
    assert.equal(await fs.readFile(lockfilePath, "utf8"), lockfile);
    assert.match(
      result.stdout,
      /Initialized root, Web and Studio package versions to 0\.0\.1/,
    );

    assert.equal(config.sanity.projectId, "test123");

    assert.equal(config.sanity.previewUrl, "http://localhost:3000");
    assert.equal(config.sanity.productionPreviewUrl, "");
    const studioEnv = await fs.readFile(
      path.join(repo, "studio", ".env.local"),
      "utf8",
    );
    const developmentEnv = await fs.readFile(
      path.join(repo, "studio", ".env.development"),
      "utf8",
    );
    const productionEnv = await fs.readFile(
      path.join(repo, "studio", ".env.production"),
      "utf8",
    );
    assert.doesNotMatch(studioEnv, /SANITY_STUDIO_PREVIEW_URL=/);
    assert.match(
      developmentEnv,
      /SANITY_STUDIO_PREVIEW_URL=http:\/\/localhost:3000/,
    );
    assert.match(productionEnv, /^SANITY_STUDIO_PREVIEW_URL=$/m);
    assert.match(result.stdout, /pnpm proti:configure:production/);

    assert.equal(config.site.canonicalDomain, "localhost");

    assert.equal(config.site.defaultLocale, "en-us");

    assert.deepEqual(config.site.locales, [
      {
        code: "en-us",
        label: "English (US)",
      },
      {
        code: "es-us",
        label: "Spanish (US)",
      },
    ]);
  } finally {
    await removeTempRepo(repo);
  }
});

test("initializer normalizes project names, domains, and locale input", async () => {
  const repo = await createTempRepo();

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");

    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "Acme Health",
        "",
        "abc123",
        "production",
        "https://studio.example.com",
        "https://www.example.com",
        "",
        "",
        "HTTPS://EXAMPLE.COM/, localhost, example.com",
        "",
        "https://www.example.com",
        "EN-US",
        "EN-US:English, ES-US:Español",
      ]),
    });

    assert.equal(result.code, 0, result.stderr);

    const config = JSON.parse(
      await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
    );

    assert.equal(config.packageName, "acme-health");

    assert.equal(config.site.key, "acme-health");

    assert.deepEqual(config.site.domains, ["example.com", "localhost"]);

    assert.equal(config.site.canonicalDomain, "example.com");

    assert.equal(config.sanity.productionPreviewUrl, "https://www.example.com");
    assert.match(
      await fs.readFile(path.join(repo, "studio", ".env.production"), "utf8"),
      /SANITY_STUDIO_PREVIEW_URL=https:\/\/www.example.com/,
    );
    assert.equal(config.site.defaultLocale, "en-us");

    assert.deepEqual(
      config.site.locales.map(({ code }) => code),
      ["en-us", "es-us"],
    );

    const rerun = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(new Array(13).fill("")),
    });
    assert.equal(rerun.code, 0, rerun.stderr);
    assert.match(
      rerun.stdout,
      /Production Web URL for Sanity Presentation \(optional; Enter to keep\) \[https:\/\/www\.example\.com\]:/,
    );
    const rerunConfig = JSON.parse(
      await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
    );
    assert.equal(
      rerunConfig.sanity.productionPreviewUrl,
      "https://www.example.com",
    );
    assert.match(
      await fs.readFile(path.join(repo, "studio", ".env.production"), "utf8"),
      /^SANITY_STUDIO_PREVIEW_URL=https:\/\/www\.example\.com$/m,
    );
  } finally {
    await removeTempRepo(repo);
  }
});

test("first init includes localhost when only a production domain is supplied", async () => {
  const repo = await createTempRepo();
  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "Production Only",
        "production-only",
        "abc123",
        "production",
        "",
        "",
        "",
        "",
        "new-site.example.com",
        "",
        "",
        "",
        "",
      ]),
    });
    assert.equal(result.code, 0, result.stderr);
    const config = JSON.parse(
      await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
    );
    assert.deepEqual(config.site.domains, [
      "new-site.example.com",
      "localhost",
    ]);
    assert.equal(config.site.canonicalDomain, "new-site.example.com");
    assert.equal(config.sanity.productionPreviewUrl, "");
    assert.match(
      await fs.readFile(path.join(repo, "studio", ".env.production"), "utf8"),
      /^SANITY_STUDIO_PREVIEW_URL=$/m,
    );

    const rerun = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(new Array(13).fill("")),
    });
    assert.equal(rerun.code, 0, rerun.stderr);
    const rerunConfig = JSON.parse(
      await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
    );
    assert.equal(rerunConfig.sanity.productionPreviewUrl, "");
  } finally {
    await removeTempRepo(repo);
  }
});

test("reinit preserves an intentional localhost removal from initialized Site domains", async () => {
  const repo = await createTempRepo();
  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    const first = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "Production Only",
        "production-only",
        "abc123",
        "production",
        "",
        "",
        "",
        "",
        "site.example.com",
        "",
        "",
        "",
        "",
      ]),
    });
    assert.equal(first.code, 0, first.stderr);
    const configPath = path.join(repo, "proti.config.json");
    const config = JSON.parse(await fs.readFile(configPath, "utf8"));
    config.site.domains = ["site.example.com"];
    await fs.writeFile(configPath, JSON.stringify(config, null, 2) + "\n");
    const second = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(Array(13).fill("")),
    });
    assert.equal(second.code, 0, second.stderr);
    const reinitialized = JSON.parse(await fs.readFile(configPath, "utf8"));
    assert.deepEqual(reinitialized.site.domains, ["site.example.com"]);
  } finally {
    await removeTempRepo(repo);
  }
});

test("initializer rejects a canonical domain outside Site domains", async () => {
  const repo = await createTempRepo();

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");

    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "Acme",
        "acme",
        "abc123",
        "production",
        "",
        "",
        "Acme",
        "acme",
        "example.com, www.example.com",
        "canonical.example.com",
        "",
      ]),
    });

    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /must be included in Site domains/);
  } finally {
    await removeTempRepo(repo);
  }
});

test("initializer accepts three-letter language codes", async () => {
  const repo = await createTempRepo();

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");

    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "Filipino Site",
        "filipino-site",
        "abc123",
        "production",
        "",
        "",
        "",
        "",
        "localhost",
        "",
        "",
        "fil-ph",
        "fil-ph:Filipino (Philippines), en-us:English (US)",
      ]),
    });

    assert.equal(result.code, 0, result.stderr);

    const config = JSON.parse(
      await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
    );

    assert.equal(config.site.defaultLocale, "fil-ph");
    assert.deepEqual(
      config.site.locales.map(({ code }) => code),
      ["fil-ph", "en-us"],
    );
  } finally {
    await removeTempRepo(repo);
  }
});

test("initializer rejects Site domains with ports", async () => {
  const repo = await createTempRepo();

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");

    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "",
        "",
        "abc123",
        "",
        "",
        "",
        "",
        "",
        "localhost:3000",
        "",
      ]),
    });

    assert.notEqual(result.code, 0);

    assert.match(result.stderr, /must not include a port/);
  } finally {
    await removeTempRepo(repo);
  }
});

test("rerunning the initializer reuses local values and preserves secrets", async () => {
  const repo = await createTempRepo();

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");

    const first = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "Acme",
        "acme",
        "abc123",
        "production",
        "http://localhost:3333",
        "http://localhost:3000",
        "Acme",
        "acme",
        "localhost",
        "",
        "",
        "en-us",
        "en-us:English, es-us:Spanish",
      ]),
    });

    assert.equal(first.code, 0, first.stderr);

    const webEnvPath = path.join(repo, "web", ".env.local");

    let env = await fs.readFile(webEnvPath, "utf8");

    env = env
      .replace("SANITY_API_READ_TOKEN=", "SANITY_API_READ_TOKEN=read-token")
      .replace("SANITY_API_WRITE_TOKEN=", "SANITY_API_WRITE_TOKEN=write-token")
      .replace(
        "SANITY_REVALIDATE_SECRET=",
        "SANITY_REVALIDATE_SECRET=revalidate-secret",
      )
      .replace(
        "POLL_VISITOR_SECRET=",
        "POLL_VISITOR_SECRET=fixture-visitor-secret-32-characters-minimum",
      )
      .replace(
        "POLL_ALLOWED_ORIGINS=",
        "POLL_ALLOWED_ORIGINS=http://localhost:3000,https://site.example.com",
      );

    await fs.writeFile(webEnvPath, env);
    const seedEnvPath = path.join(repo, ".env.local");
    const seedEnv = "# Keep this comment\nSANITY_API_SEED_TOKEN=seed-token\n";
    await fs.writeFile(seedEnvPath, seedEnv);
    await setPackageVersions(repo, ["1.2.3", "2.3.4", "3.4.5"]);

    const second = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(new Array(13).fill("")),
    });

    assert.equal(second.code, 0, second.stderr);

    assert.match(second.stdout, /Project name \[Acme\]/);
    await assertPackageVersions(repo, ["1.2.3", "2.3.4", "3.4.5"]);
    assert.doesNotMatch(
      second.stdout,
      /Initialized root, Web and Studio package versions/,
    );

    assert.match(second.stdout, /Sanity project ID \[abc123\]/);

    const devAfter = await fs.readFile(
      path.join(repo, "studio", ".env.development"),
      "utf8",
    );
    const prodAfter = await fs.readFile(
      path.join(repo, "studio", ".env.production"),
      "utf8",
    );
    assert.match(devAfter, /SANITY_STUDIO_PREVIEW_URL=http:\/\/localhost:3000/);
    assert.match(prodAfter, /^SANITY_STUDIO_PREVIEW_URL=$/m);
    const rewrittenStudioEnv = await fs.readFile(
      path.join(repo, "studio", ".env.local"),
      "utf8",
    );
    assert.doesNotMatch(rewrittenStudioEnv, /SANITY_STUDIO_PREVIEW_URL=/);

    const rewrittenEnv = await fs.readFile(webEnvPath, "utf8");

    assert.match(rewrittenEnv, /SANITY_API_READ_TOKEN=read-token/);

    assert.match(rewrittenEnv, /SANITY_API_WRITE_TOKEN=write-token/);

    assert.match(rewrittenEnv, /^SANITY_REVALIDATE_SECRET=revalidate-secret$/m);
    assert.match(
      rewrittenEnv,
      /^POLL_VISITOR_SECRET=fixture-visitor-secret-32-characters-minimum$/m,
    );
    assert.equal(
      (rewrittenEnv.match(/^POLL_VISITOR_SECRET=/gm) ?? []).length,
      1,
    );
    assert.match(
      rewrittenEnv,
      /^POLL_ALLOWED_ORIGINS=http:\/\/localhost:3000,https:\/\/site\.example\.com$/m,
    );
    assert.equal(
      (rewrittenEnv.match(/^POLL_ALLOWED_ORIGINS=/gm) ?? []).length,
      1,
    );
    assert.doesNotMatch(
      second.stdout + second.stderr,
      /revalidate-secret|fixture-visitor-secret/,
    );
    assert.doesNotMatch(rewrittenEnv, /SANITY_API_SEED_TOKEN=/);
    assert.equal(await fs.readFile(seedEnvPath, "utf8"), seedEnv);
    assert.doesNotMatch(second.stdout + second.stderr, /seed-token/);
  } finally {
    await removeTempRepo(repo);
  }
});

test("reinitialization updates owned dotenv keys without discarding integration settings", async () => {
  const repo = await createTempRepo();
  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    const first = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(["", "", "abc123", ...Array(10).fill("")]),
    });
    assert.equal(first.code, 0, first.stderr);

    const webPath = path.join(repo, "web", ".env.local");
    const studioPath = path.join(repo, "studio", ".env.local");
    const web = (await fs.readFile(webPath, "utf8"))
      .replace("NEXT_SANITY_PROJECT_ID=abc123", "NEXT_SANITY_PROJECT_ID=stale")
      .replace(/^NEXT_SANITY_DATASET=.*\n/m, "")
      .replace(/^POLL_VISITOR_SECRET=.*\n/m, "")
      .replace(/^POLL_ALLOWED_ORIGINS=.*\n/m, "")
      .concat(
        [
          "# Custom integrations configured by the developer",
          `FORM_WEBHOOK_DESTINATIONS='[{"id":"primary","url":"https://hooks.example.com"}]'`,
          "NEXT_SANITY_PROJECT_ID=duplicate-should-disappear",
          "",
        ].join("\n"),
      );
    const studio = (await fs.readFile(studioPath, "utf8")).concat(
      [
        "# Keep this custom Studio setting",
        "CUSTOM_STUDIO_SETTING=do-not-remove",
        "SANITY_STUDIO_PREVIEW_URL=http://localhost:3999",
        "SANITY_STUDIO_DATASET=duplicate-should-disappear",
        "",
      ].join("\n"),
    );
    await fs.writeFile(webPath, web);
    await fs.writeFile(studioPath, studio);

    const second = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(["", "", "xyz678", ...Array(10).fill("")]),
    });
    assert.equal(second.code, 0, second.stderr);

    const webAfter = await fs.readFile(webPath, "utf8");
    const studioAfter = await fs.readFile(studioPath, "utf8");
    assert.match(webAfter, /# Custom integrations configured by the developer/);
    assert.match(webAfter, /FORM_WEBHOOK_DESTINATIONS=.*hooks\.example\.com/);
    assert.match(webAfter, /^POLL_ALLOWED_ORIGINS=$/m);
    assert.match(webAfter, /^POLL_VISITOR_SECRET=$/m);
    assert.match(webAfter, /^NEXT_SANITY_DATASET=production$/m);
    assert.match(webAfter, /^NEXT_SANITY_PROJECT_ID=xyz678$/m);
    assert.equal(
      (webAfter.match(/^NEXT_SANITY_PROJECT_ID=/gm) ?? []).length,
      1,
    );
    assert.doesNotMatch(webAfter, /duplicate-should-disappear/);

    assert.match(studioAfter, /# Keep this custom Studio setting/);
    assert.match(studioAfter, /CUSTOM_STUDIO_SETTING=do-not-remove/);
    assert.match(studioAfter, /^SANITY_STUDIO_PROJECT_ID=xyz678$/m);
    assert.equal(
      (studioAfter.match(/^SANITY_STUDIO_DATASET=/gm) ?? []).length,
      1,
    );
    assert.doesNotMatch(studioAfter, /^SANITY_STUDIO_PREVIEW_URL=/m);
    assert.doesNotMatch(studioAfter, /duplicate-should-disappear/);

    // A subsequent rerun should be content-idempotent, including comments.
    const third = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(Array(13).fill("")),
    });
    assert.equal(third.code, 0, third.stderr);
    assert.equal(await fs.readFile(webPath, "utf8"), webAfter);
    assert.equal(await fs.readFile(studioPath, "utf8"), studioAfter);
  } finally {
    await removeTempRepo(repo);
  }
});

test("initializer rejects malformed locale shapes", async () => {
  const repo = await createTempRepo();

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");

    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "",
        "",
        "abc123",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "en-usa",
        "en-usa:English",
      ]),
    });

    assert.notEqual(result.code, 0);

    assert.match(result.stderr, /Use language-region format, e\.g\. en-us/);
  } finally {
    await removeTempRepo(repo);
  }
});

test("first initialization clears inherited visual baselines and rerun preserves new ones", async () => {
  const repo = await createTempRepo();
  const snapshots = path.join(
    repo,
    "web",
    "e2e",
    "__screenshots__",
    "chromium-desktop",
  );
  const screenshot = path.join(snapshots, "home.png");
  const note = path.join(snapshots, "README.md");
  const mobileScreenshot = path.join(
    repo,
    "web",
    "e2e",
    "__screenshots__",
    "chromium-mobile",
    "home.png",
  );

  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    await fs.mkdir(snapshots, { recursive: true });
    await fs.mkdir(path.dirname(mobileScreenshot), { recursive: true });
    await fs.writeFile(screenshot, "inherited demo screenshot");
    await fs.writeFile(mobileScreenshot, "inherited mobile screenshot");
    await fs.writeFile(note, "Snapshot directory information");

    const first = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(["", "", "abc123", ...new Array(10).fill("")]),
    });

    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /Removed inherited demo visual baselines/);
    assert.match(first.stdout, /pnpm proti:visual:init/);
    await assert.rejects(fs.access(screenshot), { code: "ENOENT" });
    await assert.rejects(fs.access(mobileScreenshot), { code: "ENOENT" });
    assert.equal(
      await fs.readFile(note, "utf8"),
      "Snapshot directory information",
    );
    assert.ok((await fs.stat(snapshots)).isDirectory());
    assert.ok((await fs.stat(path.dirname(mobileScreenshot))).isDirectory());

    await fs.mkdir(snapshots, { recursive: true });
    await fs.writeFile(screenshot, "new project screenshot");

    const second = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(new Array(13).fill("")),
    });

    assert.equal(second.code, 0, second.stderr);
    assert.doesNotMatch(
      second.stdout,
      /Removed inherited demo visual baselines/,
    );
    assert.equal(
      await fs.readFile(screenshot, "utf8"),
      "new project screenshot",
    );
  } finally {
    await removeTempRepo(repo);
  }
});

function gitIn(repo, ...args) {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

async function createStarterCloneFixture() {
  const repo = await createTempRepo();
  await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
  await setPackageVersions(repo, ["0.9.1", "0.9.1", "0.9.1"]);
  gitIn(repo, "init", "--quiet", "--initial-branch=main");
  gitIn(
    repo,
    "remote",
    "add",
    "origin",
    "git@github.com:example/proti-demo.git",
  );
  const screenshot = path.join(
    repo,
    "web/e2e/__screenshots__/chromium-mobile/home.png",
  );
  await fs.mkdir(path.dirname(screenshot), { recursive: true });
  await fs.writeFile(screenshot, "inherited screenshot");
  gitIn(repo, "add", "-A");
  gitIn(
    repo,
    "-c",
    "user.name=Proti Test",
    "-c",
    "user.email=proti@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "Existing starter history",
  );
  gitIn(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  return { repo, screenshot, commit: gitIn(repo, "rev-parse", "HEAD") };
}

const initialAnswers = ["", "", "abc123", ...new Array(10).fill("")];

test("accidental init in the original starter refuses before modifying any files or Git history", async () => {
  const { repo, screenshot, commit } = await createStarterCloneFixture();
  try {
    const packageBefore = await fs.readFile(
      path.join(repo, "package.json"),
      "utf8",
    );
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(initialAnswers),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /--new-project/);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(
      gitIn(repo, "remote", "get-url", "origin"),
      "git@github.com:example/proti-demo.git",
    );
    assert.equal(
      await fs.readFile(path.join(repo, "package.json"), "utf8"),
      packageBefore,
    );
    assert.equal(await fs.readFile(screenshot, "utf8"), "inherited screenshot");
    await assert.rejects(fs.access(path.join(repo, "proti.config.json")), {
      code: "ENOENT",
    });
    assert.equal(gitIn(repo, "status", "--porcelain"), "");
  } finally {
    await removeTempRepo(repo);
  }
});

test("maintained source repository refuses all initialization before any file or Git changes", async () => {
  const { repo, screenshot, commit } = await createStarterCloneFixture();
  try {
    gitIn(repo, "config", "--local", "proti.sourceRepository", "true");
    const packageBefore = await fs.readFile(
      path.join(repo, "package.json"),
      "utf8",
    );
    const beforeStatus = gitIn(repo, "status", "--porcelain");
    for (const args of [[], ["--new-project"]]) {
      const result = await runNode({
        cwd: repo,
        script: "scripts/proti-init.mjs",
        args,
        input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
      });
      assert.notEqual(result.code, 0);
      assert.match(result.stderr, /maintained Proti source repository/);
      assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
      assert.equal(
        gitIn(repo, "remote", "get-url", "origin"),
        "git@github.com:example/proti-demo.git",
      );
      assert.equal(
        await fs.readFile(path.join(repo, "package.json"), "utf8"),
        packageBefore,
      );
      assert.equal(
        await fs.readFile(screenshot, "utf8"),
        "inherited screenshot",
      );
      assert.equal(gitIn(repo, "status", "--porcelain"), beforeStatus);
      await assert.rejects(fs.access(path.join(repo, "proti.config.json")), {
        code: "ENOENT",
      });
    }
  } finally {
    await removeTempRepo(repo);
  }
});

test("--new-project requires exact typed acknowledgement before any changes", async () => {
  const { repo, commit } = await createStarterCloneFixture();
  try {
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["yes", ...initialAnswers]),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /not confirmed/);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(
      gitIn(repo, "remote", "get-url", "origin"),
      "git@github.com:example/proti-demo.git",
    );
    await assert.rejects(fs.access(path.join(repo, "proti.config.json")), {
      code: "ENOENT",
    });
  } finally {
    await removeTempRepo(repo);
  }
});

test("--new-project refuses dirty clones, including untracked files", async () => {
  const { repo, commit } = await createStarterCloneFixture();
  try {
    await fs.writeFile(path.join(repo, "new-file.txt"), "do not discard");
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /working tree contains changes/);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(
      await fs.readFile(path.join(repo, "new-file.txt"), "utf8"),
      "do not discard",
    );
    await assert.rejects(fs.access(path.join(repo, "proti.config.json")), {
      code: "ENOENT",
    });
  } finally {
    await removeTempRepo(repo);
  }
});

async function gitBackups(repo) {
  return (await fs.readdir(path.dirname(repo))).filter((entry) =>
    entry.startsWith(`${path.basename(repo)}-git-backup-`),
  );
}

test("--new-project refuses a clean clone containing local-only commits", async () => {
  const { repo } = await createStarterCloneFixture();
  try {
    gitIn(
      repo,
      "-c",
      "user.name=Proti Test",
      "-c",
      "user.email=proti@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "Unpushed local history",
    );
    const commit = gitIn(repo, "rev-parse", "HEAD");
    assert.equal(gitIn(repo, "status", "--porcelain"), "");
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /local-only Git history, stashes/);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(gitIn(repo, "remote"), "origin");
    assert.deepEqual(await gitBackups(repo), []);
    await assert.rejects(fs.access(path.join(repo, "proti.config.json")), {
      code: "ENOENT",
    });
  } finally {
    await removeTempRepo(repo);
  }
});

test("--new-project refuses a clean clone with a stash", async () => {
  const { repo } = await createStarterCloneFixture();
  try {
    await fs.appendFile(path.join(repo, "package.json"), "\n");
    gitIn(
      repo,
      "-c",
      "user.name=Proti Test",
      "-c",
      "user.email=proti@example.invalid",
      "stash",
      "push",
      "-m",
      "Local work",
    );
    const stash = gitIn(repo, "stash", "list");
    assert.ok(stash);
    assert.equal(gitIn(repo, "status", "--porcelain"), "");
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /local-only Git history, stashes/);
    assert.equal(gitIn(repo, "stash", "list"), stash);
    assert.equal(gitIn(repo, "remote"), "origin");
    assert.deepEqual(await gitBackups(repo), []);
  } finally {
    await removeTempRepo(repo);
  }
});

test("failed Git initialization restores the original metadata and removes the temporary backup", async () => {
  const { repo, commit } = await createStarterCloneFixture();
  const template = await fs.mkdtemp(
    path.join(path.dirname(repo), `${path.basename(repo)}-broken-template-`),
  );
  try {
    // Invalid template config forces git init to fail AFTER the metadata move.
    await fs.writeFile(path.join(template, "config"), "[broken\n");
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
      env: { GIT_TEMPLATE_DIR: template },
    });
    assert.notEqual(result.code, 0);
    assert.match(
      result.stderr,
      /Git initialization failed; original Git metadata restored/,
    );
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(
      gitIn(repo, "remote", "get-url", "origin"),
      "git@github.com:example/proti-demo.git",
    );
    assert.deepEqual(await gitBackups(repo), []);
  } finally {
    await removeTempRepo(template);
    await removeTempRepo(repo);
  }
});

test("explicit --new-project detaches a clean starter clone and clears inherited screenshots", async () => {
  const { repo, screenshot, commit } = await createStarterCloneFixture();
  const olderBackup = path.join(
    path.dirname(repo),
    `${path.basename(repo)}-git-backup-older`,
  );
  try {
    await fs.mkdir(olderBackup);
    await fs.writeFile(path.join(olderBackup, "keep"), "older backup");
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
    });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Initialized independent Git repository/);
    assert.match(result.stdout, /Removed inherited demo visual baselines/);
    assert.match(
      result.stdout,
      /Removed temporary original Git metadata backup/,
    );
    await assertPackageVersions(repo, ["0.0.1", "0.0.1", "0.0.1"]);
    assert.deepEqual(await gitBackups(repo), [path.basename(olderBackup)]);
    assert.equal(
      await fs.readFile(path.join(olderBackup, "keep"), "utf8"),
      "older backup",
    );
    assert.equal(gitIn(repo, "remote", "-v"), "");
    assert.equal(gitIn(repo, "rev-list", "--count", "--all"), "0");
    assert.equal(
      gitIn(repo, "config", "--local", "--get", "proti.initialized"),
      "true",
    );
    assert.notEqual(gitIn(repo, "rev-parse", "--git-dir"), "");
    await assert.rejects(fs.access(screenshot), { code: "ENOENT" });
    assert.ok(commit);
  } finally {
    await removeTempRepo(olderBackup);
    await removeTempRepo(repo);
  }
});

test("new project does not inherit the starter production Presentation URL", async () => {
  const { repo } = await createStarterCloneFixture();
  try {
    const configPath = path.join(repo, "proti.config.json");
    const prodEnvPath = path.join(repo, "studio", ".env.production");
    const inheritedUrl = "https://proti-demo-web.vercel.app";
    await fs.writeFile(
      configPath,
      JSON.stringify({ sanity: { productionPreviewUrl: inheritedUrl } }),
    );
    await fs.writeFile(
      prodEnvPath,
      `# Production Presentation URL\nSANITY_STUDIO_PREVIEW_URL=${inheritedUrl}\n`,
    );
    gitIn(repo, "add", "-f", "proti.config.json", "studio/.env.production");
    gitIn(
      repo,
      "-c",
      "user.name=Proti Test",
      "-c",
      "user.email=proti@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Starter production configuration",
    );
    gitIn(repo, "update-ref", "refs/remotes/origin/main", "HEAD");

    const answers = [...initialAnswers];
    answers[8] = "pilot.example.com";
    answers[9] = "pilot.example.com";
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...answers]),
    });

    assert.equal(result.code, 0, result.stderr);
    assert.match(
      result.stdout,
      /Production Web URL for Sanity Presentation \(optional; e\.g\. https:\/\/www\.example\.com; Enter to skip\):/,
    );
    const config = JSON.parse(await fs.readFile(configPath, "utf8"));
    assert.equal(config.sanity.productionPreviewUrl, "");
    assert.equal(config.site.canonicalDomain, "pilot.example.com");
    assert.match(
      await fs.readFile(prodEnvPath, "utf8"),
      /^SANITY_STUDIO_PREVIEW_URL=$/m,
    );
    assert.match(result.stdout, /pnpm proti:configure:production/);
  } finally {
    await removeTempRepo(repo);
  }
});

test("initializer refuses a tracked root dotenv before writing secrets or configuration", async () => {
  const repo = await createTempRepo();
  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    gitIn(repo, "init", "--quiet", "--initial-branch=main");
    const seedEnvPath = path.join(repo, ".env.local");
    const original = "UNRELATED_SETTING=example\n";
    await fs.writeFile(seedEnvPath, original);
    gitIn(repo, "add", "-f", ".env.local");

    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(initialAnswers),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /root \.env\.local is tracked by Git/);
    assert.equal(await fs.readFile(seedEnvPath, "utf8"), original);
    await assert.rejects(fs.access(path.join(repo, "proti.config.json")), {
      code: "ENOENT",
    });
  } finally {
    await removeTempRepo(repo);
  }
});

test("an existing custom repository retains its history, remotes, and screenshots", async () => {
  const { repo, screenshot, commit } = await createStarterCloneFixture();
  try {
    gitIn(
      repo,
      "remote",
      "set-url",
      "origin",
      "git@github.com:example/independent-project.git",
    );
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(initialAnswers),
    });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(
      gitIn(repo, "remote", "get-url", "origin"),
      "git@github.com:example/independent-project.git",
    );
    assert.equal(await fs.readFile(screenshot, "utf8"), "inherited screenshot");
    await assertPackageVersions(repo, ["0.9.1", "0.9.1", "0.9.1"]);
    const force = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
    });
    assert.notEqual(force.code, 0);
    assert.match(force.stderr, /already initialized/);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
  } finally {
    await removeTempRepo(repo);
  }
});

test("first initialization in an existing custom repository marks it without touching history", async () => {
  const { repo, commit } = await createStarterCloneFixture();
  try {
    gitIn(
      repo,
      "remote",
      "set-url",
      "origin",
      "git@github.com:example/custom-site.git",
    );
    const first = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput([
        "Custom Site",
        "custom-site",
        "abc123",
        "production",
        "",
        "",
        "",
        "",
        "example.org",
        "example.org",
        "",
        "",
        "",
      ]),
    });
    assert.equal(first.code, 0, first.stderr);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(
      gitIn(repo, "config", "--local", "--get", "proti.initialized"),
      "true",
    );
    const configPath = path.join(repo, "proti.config.json");
    const config = JSON.parse(await fs.readFile(configPath, "utf8"));
    assert.deepEqual(config.site.domains, ["example.org", "localhost"]);
    config.site.domains = ["example.org"];
    await fs.writeFile(configPath, JSON.stringify(config, null, 2) + "\n");
    const rerun = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(Array(13).fill("")),
    });
    assert.equal(rerun.code, 0, rerun.stderr);
    assert.deepEqual(
      JSON.parse(await fs.readFile(configPath, "utf8")).site.domains,
      ["example.org"],
    );
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
  } finally {
    await removeTempRepo(repo);
  }
});

test("refuses reset when starter clone has an unexpected push URL", async () => {
  const { repo, commit } = await createStarterCloneFixture();
  try {
    gitIn(
      repo,
      "remote",
      "set-url",
      "--push",
      "origin",
      "git@github.com:example/production-repo.git",
    );
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["RESET GIT HISTORY", ...initialAnswers]),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /unexpected Git remotes or push URL/);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
  } finally {
    await removeTempRepo(repo);
  }
});

test("existing initialized project preserves a manually added starter remote", async () => {
  const repo = await createTempRepo();
  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    const first = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(initialAnswers),
    });
    assert.equal(first.code, 0, first.stderr);
    gitIn(repo, "add", "-A");
    gitIn(
      repo,
      "-c",
      "user.name=Proti Test",
      "-c",
      "user.email=proti@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Project initialized",
    );
    gitIn(
      repo,
      "remote",
      "add",
      "origin",
      "git@github.com:example/proti-demo.git",
    );
    const commit = gitIn(repo, "rev-parse", "HEAD");
    const next = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(Array(13).fill("")),
    });
    assert.equal(next.code, 0, next.stderr);
    assert.equal(gitIn(repo, "rev-parse", "HEAD"), commit);
    assert.equal(
      gitIn(repo, "remote", "get-url", "origin"),
      "git@github.com:example/proti-demo.git",
    );
  } finally {
    await removeTempRepo(repo);
  }
});

test("reinitialization migrates old Studio preview URL out of .env.local and preserves App ID", async () => {
  const repo = await createTempRepo();
  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    await fs.writeFile(
      path.join(repo, "studio", ".env.local"),
      [
        "SANITY_STUDIO_PROJECT_ID=abc123",
        "SANITY_STUDIO_DATASET=production",
        "SANITY_STUDIO_APP_ID=existing-app-id",
        "SANITY_STUDIO_PREVIEW_URL=http://localhost:3000",
        "",
      ].join("\n"),
    );
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(["", "", "", ...Array(10).fill("")]),
    });
    assert.equal(result.code, 0, result.stderr);
    assert.match(
      await fs.readFile(path.join(repo, "studio", ".env.local"), "utf8"),
      /SANITY_STUDIO_APP_ID=existing-app-id/,
    );
    assert.doesNotMatch(
      await fs.readFile(path.join(repo, "studio", ".env.local"), "utf8"),
      /SANITY_STUDIO_PREVIEW_URL=/,
    );
    assert.match(
      await fs.readFile(path.join(repo, "studio", ".env.development"), "utf8"),
      /SANITY_STUDIO_PREVIEW_URL=http:\/\/localhost:3000/,
    );
  } finally {
    await removeTempRepo(repo);
  }
});

test("initializer rejects localhost as production Presentation URL", async () => {
  const repo = await createTempRepo();
  try {
    await copyScript(INIT_SCRIPT, repo, "proti-init.mjs");
    const input = [
      "",
      "",
      "abc123",
      "",
      "",
      "",
      "",
      "",
      "localhost",
      "",
      "http://localhost:3000",
    ];
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: scriptedInput(input),
    });
    assert.notEqual(result.code, 0);
    assert.match(
      result.stderr,
      /Production preview URL must be a public HTTPS origin/,
    );
  } finally {
    await removeTempRepo(repo);
  }
});
