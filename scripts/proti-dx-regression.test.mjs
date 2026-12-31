/**
 * DX onboarding acceptance tests. All project initialization occurs in an
 * isolated OS temp directory; no Sanity or pnpm network access is required.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  copyScript,
  createTempRepo,
  removeTempRepo,
  runNode,
  scriptedInput,
} from "./test-helpers.mjs";

import { getTestTargets } from "../web/scripts/test-groups.mjs";

import { getSanityApiBaseUrl } from "./proti-sanity-api.mjs";
import {
  assertNoCanary,
  checkPublicResponses,
  scanPublicArtifacts,
  syntheticCredentials,
} from "./proti-secret-exposure.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

// Ensure a developer's exported credentials cannot influence our fake site.
// Removing the keys (rather than exporting empty strings) allows the normal
// local dotenv precedence to be exercised.
const isolatedEnv = Object.fromEntries(
  [
    "NEXT_SANITY_PROJECT_ID",
    "NEXT_SANITY_DATASET",
    "NEXT_SANITY_STUDIO_URL",
    "SANITY_STUDIO_PROJECT_ID",
    "SANITY_STUDIO_DATASET",
    "SANITY_STUDIO_PREVIEW_URL",
    "SANITY_API_READ_TOKEN",
    "SANITY_API_WRITE_TOKEN",
    "SANITY_API_SEED_TOKEN",
    "SANITY_REVALIDATE_SECRET",
    "PROTI_VISUAL_FIXTURES",
  ].map((name) => [name, undefined]),
);

const answers = scriptedInput([
  "DX Client", // project name
  "dx-client", // package slug
  "dx12345", // Sanity project ID
  "production", // dataset
  "http://localhost:3333", // Studio URL
  "", // development Presentation origin
  "", // initial Site name
  "", // Site key
  "localhost", // Site domains
  "", // canonical hostname
  "", // production Presentation origin (optional)
  "", // default locale
  "", // supported locales
]);

async function withInitializedSite(callback) {
  const repo = await createTempRepo();
  try {
    for (const file of [
      "proti-init.mjs",
      "proti-env-check.mjs",
      "proti-integration-readiness.mjs",
      "proti-verify.mjs",
      "proti-visual-fixtures.mjs",
    ]) {
      await copyScript(path.join(here, file), repo, file);
    }
    for (const relative of [
      "web/src/lib/security/request-host-core.mjs",
      "web/src/lib/security/content-security-policy-core.mjs",
      "web/src/lib/forms/webhook-url.mjs",
    ]) {
      await fs.mkdir(path.dirname(path.join(repo, relative)), {
        recursive: true,
      });
      await fs.copyFile(path.join(root, relative), path.join(repo, relative));
    }
    const initialization = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: answers,
      env: isolatedEnv,
    });
    assert.equal(initialization.code, 0, initialization.stderr);
    await callback(repo, initialization);
  } finally {
    await removeTempRepo(repo);
  }
}

function git(repo, ...args) {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
}

const preflight = (repo, args = [], env = {}) =>
  runNode({
    cwd: repo,
    script: "scripts/proti-env-check.mjs",
    args,
    env: { ...isolatedEnv, ...env },
  });

test("fresh independent initialization produces Web and Studio config that passes offline preflight", async () => {
  await withInitializedSite(async (repo) => {
    const config = JSON.parse(
      await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
    );
    assert.equal(config.projectName, "DX Client");
    assert.equal(config.sanity.projectId, "dx12345");
    assert.deepEqual(config.site.domains, ["localhost"]);
    assert.equal(
      git(repo, "config", "--local", "--get", "proti.initialized"),
      "true",
    );
    assert.equal(
      git(repo, "remote"),
      "",
      "New project must have no inherited remote",
    );

    const web = await preflight(repo, ["--target=web"]);
    const studio = await preflight(repo, ["--target=studio"]);
    const both = await preflight(repo);
    for (const result of [web, studio, both]) {
      assert.equal(result.code, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /0 error\(s\)/);
    }
    assert.equal(
      JSON.parse(await fs.readFile(path.join(repo, "web/package.json"), "utf8"))
        .name,
      "dx-client-web",
    );
    assert.equal(
      JSON.parse(
        await fs.readFile(path.join(repo, "studio/package.json"), "utf8"),
      ).name,
      "dx-client-studio",
    );
  });
});

test("an unchanged starter clone can detach its Git history only with explicit new-project confirmation", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "proti-dx-clone-"));
  const repo = path.join(sandbox, "client");
  try {
    for (const directory of ["", "scripts", "web", "studio"]) {
      await fs.mkdir(path.join(repo, directory), { recursive: true });
    }
    await copyScript(path.join(here, "proti-init.mjs"), repo, "proti-init.mjs");
    for (const directory of ["", "web", "studio"]) {
      await fs.writeFile(
        path.join(repo, directory, "package.json"),
        JSON.stringify({ name: "starter", private: true }),
      );
    }
    git(repo, "init", "-b", "main");
    git(repo, "config", "user.name", "Fixture Developer");
    git(repo, "config", "user.email", "fixture@example.invalid");
    git(repo, "add", ".");
    git(repo, "commit", "-m", "isolated starter fixture");
    git(
      repo,
      "remote",
      "add",
      "origin",
      "https://github.com/jchaiet/proti-demo.git",
    );
    git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
    const initialHead = git(repo, "rev-parse", "HEAD");

    const refusal = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: answers,
      env: isolatedEnv,
    });
    assert.notEqual(refusal.code, 0);
    assert.match(refusal.stderr, /--new-project/);
    assert.equal(git(repo, "rev-parse", "HEAD"), initialHead);
    assert.equal(
      git(repo, "remote", "get-url", "origin"),
      "https://github.com/jchaiet/proti-demo.git",
    );

    const incorrectConfirmation = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput(["I agree", ...answers.trimEnd().split("\n")]),
      env: isolatedEnv,
    });
    assert.notEqual(incorrectConfirmation.code, 0);
    assert.match(incorrectConfirmation.stderr, /not confirmed/);
    assert.equal(git(repo, "rev-parse", "HEAD"), initialHead);
    assert.equal(
      git(repo, "remote", "get-url", "origin"),
      "https://github.com/jchaiet/proti-demo.git",
    );

    const initialized = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      args: ["--new-project"],
      input: scriptedInput([
        "RESET GIT HISTORY",
        ...answers.trimEnd().split("\n"),
      ]),
      env: isolatedEnv,
    });
    assert.equal(initialized.code, 0, initialized.stderr);
    assert.equal(git(repo, "remote"), "");
    assert.equal(
      git(repo, "config", "--local", "--get", "proti.initialized"),
      "true",
    );
    assert.match(
      initialized.stdout,
      /Removed temporary original Git metadata backup/,
    );
    assert.ok(
      !(await fs.readdir(sandbox)).some((entry) =>
        entry.startsWith(`${path.basename(repo)}-git-backup-`),
      ),
    );
    assert.equal(
      JSON.parse(
        await fs.readFile(path.join(repo, "proti.config.json"), "utf8"),
      ).sanity.projectId,
      "dx12345",
    );
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test("config drift is rejected by the same preflight command used locally", async () => {
  await withInitializedSite(async (repo) => {
    const studioEnv = path.join(repo, "studio", ".env.local");
    await fs.appendFile(studioEnv, "\nSANITY_STUDIO_DATASET=other\n");
    const bad = await preflight(repo);
    assert.equal(bad.code, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /Sanity consistency/);
    assert.match(bad.stdout, /SANITY_STUDIO_DATASET/);
    assert.doesNotMatch(
      bad.stdout,
      /dx12345|other/,
      "Diagnostic should not print configuration values",
    );
  });
});

test("CI ignores local Web .env files but succeeds with exported variables", async () => {
  await withInitializedSite(async (repo) => {
    const withoutExports = await preflight(repo, ["--target=web", "--mode=ci"]);
    assert.equal(withoutExports.code, 1);
    assert.match(withoutExports.stdout, /NEXT_SANITY_PROJECT_ID — Missing/);

    const withExports = await preflight(repo, ["--target=web", "--mode=ci"], {
      NEXT_SANITY_PROJECT_ID: "dx12345",
      NEXT_SANITY_DATASET: "production",
      NEXT_SANITY_STUDIO_URL: "http://localhost:3333",
    });
    assert.equal(withExports.code, 0, withExports.stdout + withExports.stderr);
  });
});

test("production preflight refuses to expose visual fixture routes", async () => {
  await withInitializedSite(async (repo) => {
    const result = await preflight(
      repo,
      ["--target=web", "--mode=production"],
      {
        PROTI_VISUAL_FIXTURES: "1",
      },
    );
    assert.equal(result.code, 1);
    assert.match(
      result.stdout,
      /PROTI_VISUAL_FIXTURES=1 must not be deployed publicly/,
    );
  });
});

test("maintained-source protection stops a second initializer before changing any config or Git metadata", async () => {
  await withInitializedSite(async (repo) => {
    git(repo, "config", "--local", "proti.sourceRepository", "true");
    const files = ["proti.config.json", "web/.env.local", "studio/.env.local"];
    const before = await Promise.all(
      files.map((name) => fs.readFile(path.join(repo, name), "utf8")),
    );
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-init.mjs",
      input: answers,
      env: isolatedEnv,
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /maintained Proti source repository/);
    const after = await Promise.all(
      files.map((name) => fs.readFile(path.join(repo, name), "utf8")),
    );
    assert.deepEqual(after, before);
    assert.equal(
      git(repo, "config", "--local", "--get", "proti.sourceRepository"),
      "true",
    );
  });
});

test("verification dry-run succeeds without pnpm, writes, network requests or snapshot updates", async () => {
  await withInitializedSite(async (repo) => {
    const files = ["proti.config.json", "web/.env.local", "studio/.env.local"];
    const before = await Promise.all(
      files.map((name) => fs.readFile(path.join(repo, name), "utf8")),
    );
    const result = await runNode({
      cwd: repo,
      script: "scripts/proti-verify.mjs",
      args: ["all", "--dry-run"],
      env: { ...isolatedEnv, PATH: "/usr/bin:/bin" },
    });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /12 steps, dry-run/);
    assert.match(result.stdout, /pnpm proti:blocks:check/);
    assert.match(result.stdout, /PROTI_VISUAL_FIXTURES=1/);
    assert.doesNotMatch(result.stdout, /--update-snapshots/);
    const after = await Promise.all(
      files.map((name) => fs.readFile(path.join(repo, name), "utf8")),
    );
    assert.deepEqual(after, before);
    await assert.rejects(fs.stat(path.join(repo, "test-results")), {
      code: "ENOENT",
    });
  });
});

test("CI uses the pinned toolchain and Studio's tracked production Presentation URL", async () => {
  const workflow = await fs.readFile(
    path.join(root, ".github/workflows/ci.yml"),
    "utf8",
  );
  const performanceWorkflow = await fs.readFile(
    path.join(root, ".github/workflows/performance-budgets.yml"),
    "utf8",
  );
  const manifest = JSON.parse(
    await fs.readFile(path.join(root, "package.json"), "utf8"),
  );
  const nodeVersion = (
    await fs.readFile(path.join(root, ".nvmrc"), "utf8")
  ).trim();
  const pnpmVersion = manifest.packageManager?.match(
    /^pnpm@(\d+\.\d+\.\d+)$/,
  )?.[1];

  assert.ok(pnpmVersion, "Pin pnpm in package.json#packageManager");
  assert.match(nodeVersion, /^\d+\.\d+\.\d+$/);
  assert.equal(
    workflow.match(/^\s*PNPM_VERSION:\s*(\S+)\s*$/m)?.[1],
    pnpmVersion,
  );
  assert.equal(
    workflow.match(/^\s*NODE_VERSION:\s*(\S+)\s*$/m)?.[1],
    nodeVersion,
  );
  assert.ok(performanceWorkflow.includes(`version: ${pnpmVersion}`));
  assert.ok(performanceWorkflow.includes(`node-version: ${nodeVersion}`));
  assert.doesNotMatch(
    workflow,
    /^\s*SANITY_STUDIO_PREVIEW_URL:/m,
    "Do not override the tracked Studio production Presentation URL in CI",
  );
});

test("developer verification steps reference real scripts and Playwright specs", async () => {
  const { createPlan } = await import("./proti-verify.mjs");
  const rootPackage = JSON.parse(
    await fs.readFile(path.join(root, "package.json"), "utf8"),
  );
  const webPackage = JSON.parse(
    await fs.readFile(path.join(root, "web/package.json"), "utf8"),
  );
  const studioPackage = JSON.parse(
    await fs.readFile(path.join(root, "studio/package.json"), "utf8"),
  );
  for (const step of createPlan("all")) {
    const args = step.args;
    const app = args[0] === "--dir" ? args[1] : null;
    const scripts =
      app === "web"
        ? webPackage.scripts
        : app === "studio"
          ? studioPackage.scripts
          : rootPackage.scripts;
    const commandIndex = app ? 2 : 0;
    if (args[commandIndex] === "exec") {
      assert.equal(args[commandIndex + 1], "playwright");
      for (const spec of args.filter(
        (item) => item.startsWith("e2e/") && item.endsWith(".spec.ts"),
      )) {
        await fs.access(path.join(root, app, spec));
      }
    } else {
      assert.ok(
        scripts[args[commandIndex]],
        `Unknown ${app ?? "root"} command: ${args[commandIndex]}`,
      );
    }
  }
});

test("API boundary and revalidation shortcuts reference their regression suites", async () => {
  const { scripts } = JSON.parse(
    await fs.readFile(path.join(root, "web/package.json"), "utf8"),
  );
  const revalidation = [
    "src/sanity/fetch.test.ts",
    "src/lib/security/request-body.test.ts",
    "src/cms/revalidation/validation.test.ts",
    "src/cms/revalidation/diagnostics.test.ts",
    "src/cms/revalidation/route.test.ts",
    "src/cms/revalidation/dependencies.test.ts",
    "src/app/api/revalidate/route.test.ts",
  ];
  const boundaries = [
    "src/app/api/search/route.test.ts",
    "src/cms/resolvers/search.test.ts",
    "src/sanity/queries/site.search-cache.test.ts",
    "src/cms/mappers/blocks/document-list.test.ts",
    "src/lib/security/request-host.test.ts",
    "src/cms/resolvers/search-engine.test.ts",
    "src/app/robots.test.ts",
    "src/app/sitemap.test.ts",
    "src/app/[[...path]]/seo-output.integration.test.tsx",
    ...revalidation,
  ];

  for (const [name, required] of [
    ["test:revalidation", revalidation],
    ["test:api-boundaries", boundaries],
  ]) {
    const command = scripts[name];
    assert.equal(typeof command, "string", `Missing Web script: ${name}`);
    const group = name.slice("test:".length);
    assert.equal(command, `node scripts/test-groups.mjs ${group}`);
    const files = getTestTargets(group);
    assert.equal(
      new Set(files).size,
      files.length,
      `Duplicate suite in ${name}`,
    );
    for (const file of required) {
      assert.ok(files.includes(file), `Missing ${file} in ${name}`);
    }
    for (const file of files) {
      assert.match(file, /^src\/[^\s]+\.test\.tsx?$/);
      const resolved = path.resolve(root, "web", file);
      assert.ok(resolved.startsWith(path.join(root, "web", "src") + path.sep));
      await assert.doesNotReject(fs.access(resolved), `Missing suite: ${file}`);
    }
  }
});

function documentedEnvironmentVariables(inventory) {
  return new Set(
    [...inventory.matchAll(/^[ \t]*\|[ \t]*`([A-Z][A-Z0-9_]*)`[ \t]*\|/gm)].map(
      ([, name]) => name,
    ),
  );
}

test("environment inventory recognizes variable rows regardless of table alignment", () => {
  const inventory = [
    "| Variable | Exposure |",
    "| --- | --- |",
    "| `CI` | Public configuration |",
    "| `SANITY_API_READ_TOKEN`       | Secret |",
    "|   `PROTI_CSP_MODE`   | Public configuration |",
    "  |\t`NODE_ENV`\t| Public configuration |",
    "|`VERCEL`| Public configuration |",
    "| Other text | `NOT_A_VARIABLE_ROW` |",
    "A reference to `NOT_A_TABLE_ROW`.",
  ].join("\r\n");
  assert.deepEqual(
    [...documentedEnvironmentVariables(inventory)],
    ["CI", "SANITY_API_READ_TOKEN", "PROTI_CSP_MODE", "NODE_ENV", "VERCEL"],
  );
});

test("environment inventory covers literal application and tooling variable reads", async () => {
  const inventory = await fs.readFile(
    path.join(root, "docs/ENVIRONMENT_INVENTORY.md"),
    "utf8",
  );
  const documented = documentedEnvironmentVariables(inventory);
  const discovered = new Set();

  // Source only: do not inspect dotenv files, provider credentials, build output,
  // dependencies, or synthetic unit-test environment values.
  async function scan(relative) {
    const absolute = path.join(root, relative);
    const stat = await fs.stat(absolute);
    if (stat.isDirectory()) {
      for (const entry of await fs.readdir(absolute, { withFileTypes: true })) {
        if (
          entry.name.startsWith(".") ||
          [
            "node_modules",
            "dist",
            "build",
            "coverage",
            "test-results",
            "playwright-report",
            "__tests__",
          ].includes(entry.name)
        )
          continue;
        if (entry.isFile() || entry.isDirectory()) {
          await scan(path.join(relative, entry.name));
        }
      }
      return;
    }
    if (
      !/\.(?:[cm]?[jt]s|[jt]sx)$/.test(relative) ||
      /\.test\./.test(relative) ||
      relative.endsWith("test-helpers.mjs")
    )
      return;
    const source = await fs.readFile(absolute, "utf8");
    for (const [, name] of source.matchAll(
      /\bprocess\.env\.([A-Z][A-Z0-9_]*)\b/g,
    )) {
      discovered.add(name);
    }
  }
  for (const relative of [
    "web/src",
    "web/e2e",
    "web/scripts",
    "web/next.config.ts",
    "web/playwright.config.ts",
    "web/proxy.ts",
    "studio",
    "scripts",
  ])
    await scan(relative);

  // These consumers use an environment argument or a dynamic route key instead
  // of literal process.env reads. Keep them covered too.
  const csp = await fs.readFile(
    path.join(root, "web/src/lib/security/content-security-policy-core.mjs"),
    "utf8",
  );
  for (const [, name] of csp.matchAll(/\benv\.([A-Z][A-Z0-9_]*)\b/g))
    discovered.add(name);
  const routes = await fs.readFile(
    path.join(root, "web/e2e/helpers/routes.ts"),
    "utf8",
  );
  for (const [, name] of routes.matchAll(/envKey:\s*"([A-Z][A-Z0-9_]*)"/g))
    discovered.add(name);
  const performance = await fs.readFile(
    path.join(root, "web/scripts/performance-baseline.mjs"),
    "utf8",
  );
  for (const [, name] of performance.matchAll(/\b(PROTI_PERF_[A-Z_]+):/g))
    discovered.add(name);

  assert.ok(discovered.size > 0, "No environment reads discovered");
  assert.deepEqual(
    [...discovered].filter((name) => !documented.has(name)).sort(),
    [],
    "Document newly introduced environment variables in the inventory",
  );
});

test("primary developer guides have valid local Markdown link destinations", async () => {
  const activeGuides = (
    await fs.readdir(path.join(root, "docs"), { withFileTypes: true })
  )
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => `docs/${entry.name}`);
  for (const relative of [...activeGuides, "web/README.md"]) {
    const source = await fs.readFile(path.join(root, relative), "utf8");
    const links = [...source.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]+")?\)/g)];
    for (const [, url] of links) {
      if (/^(?:https?:|mailto:|#)/i.test(url)) continue;
      const target = decodeURIComponent(url.split("#")[0]);
      if (!target) continue;
      const resolved = path.resolve(root, path.dirname(relative), target);
      assert.ok(
        resolved.startsWith(root + path.sep),
        `Invalid local link in ${relative}: ${url}`,
      );
      assert.ok(
        resolved !== path.join(root, "docs/releases") &&
          !resolved.startsWith(path.join(root, "docs/releases") + path.sep),
        `Active guide depends on starter-only release history: ${relative}: ${url}`,
      );
      await assert.doesNotReject(
        fs.access(resolved),
        `Broken link in ${relative}: ${url}`,
      );
    }
  }
});

test("CLI API substitution rejects external destinations and real credentials", () => {
  const env = {
    NODE_ENV: "test",
    PROTI_SANITY_API_BASE_URL: "http://127.0.0.1:4321/",
  };
  assert.equal(
    getSanityApiBaseUrl("abc123", "real-credential", {}),
    "https://abc123.api.sanity.io",
  );
  assert.equal(
    getSanityApiBaseUrl("abc123", "proti-fixture-reader", env),
    "http://127.0.0.1:4321",
  );
  assert.equal(getSanityApiBaseUrl("abc123", "", env), "http://127.0.0.1:4321");
  assert.throws(
    () => getSanityApiBaseUrl("abc123", "real-credential", env),
    /synthetic fixture/,
  );
  assert.throws(
    () =>
      getSanityApiBaseUrl("abc123", "proti-fixture-reader", {
        ...env,
        NODE_ENV: "production",
      }),
    /only in test mode/,
  );
  for (const url of [
    "https://example.invalid",
    "http://localhost:1234",
    "http://127.0.0.1:99999",
    "http://127.0.0.1:1234/path",
    "http://127.0.0.1:1234?secret=x",
    "http://127.0.0.1:1234@external.invalid",
    "http://127.1:1234",
  ]) {
    assert.throws(
      () =>
        getSanityApiBaseUrl("abc123", "proti-fixture-reader", {
          ...env,
          PROTI_SANITY_API_BASE_URL: url,
        }),
      /loopback HTTP origin/,
    );
  }
  assert.throws(
    () => getSanityApiBaseUrl("external.invalid/", "real-credential", {}),
    /Invalid Sanity project ID/,
  );
});

test("credential-reading Web modules carry server-only guards", async () => {
  const sensitive = new Set(Object.keys(syntheticCredentials));
  let guarded = 0;
  async function scan(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await scan(file);
      else if (
        entry.isFile() &&
        /\.tsx?$/.test(file) &&
        !/\.test\./.test(file)
      ) {
        const source = await fs.readFile(file, "utf8");
        const names = [
          ...source.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]*)\b/g),
        ].map(([, name]) => name);
        if (names.some((name) => sensitive.has(name))) {
          assert.match(
            source,
            /^import ["']server-only["'];/m,
            `Missing server-only guard: ${path.relative(root, file)}`,
          );
          assert.doesNotMatch(
            source,
            /^\s*["']use client["'];/m,
            `Credential read in client component: ${path.relative(root, file)}`,
          );
          guarded++;
        }
      }
    }
  }
  await scan(path.join(root, "web/src"));
  assert.ok(
    guarded >= 7,
    "Credential scanner did not inspect the expected modules",
  );
  const preview = await fs.readFile(
    path.join(root, "web/src/components/Preview/PreviewTools.tsx"),
    "utf8",
  );
  assert.match(preview, /^import ["']server-only["'];/m);
});

test("public artifact audit detects synthetic credentials but ignores server implementation bundles", async () => {
  const repo = await createTempRepo();
  try {
    const web = path.join(repo, "web");
    await fs.mkdir(path.join(web, ".next/static"), { recursive: true });
    await fs.mkdir(path.join(web, ".next/server/app"), { recursive: true });
    await fs.writeFile(
      path.join(web, ".next/static/client.js"),
      "public javascript",
    );
    await fs.writeFile(
      path.join(web, ".next/server/app/page.js"),
      syntheticCredentials.SANITY_API_READ_TOKEN,
    );
    await fs.writeFile(
      path.join(web, ".next/server/app/page.rsc"),
      "published payload",
    );
    assert.deepEqual(await scanPublicArtifacts(web), {
      staticCount: 1,
      publicCount: 0,
      prerenderCount: 1,
    });
    await fs.writeFile(
      path.join(web, ".next/server/app/page.rsc"),
      syntheticCredentials.FORM_WEBHOOK_DESTINATIONS,
    );
    await assert.rejects(
      scanPublicArtifacts(web),
      /Synthetic credential marker found/,
    );
    await fs.writeFile(
      path.join(web, ".next/server/app/page.rsc"),
      "published payload",
    );
    await fs.writeFile(
      path.join(web, ".next/static/client.js"),
      syntheticCredentials.SANITY_API_WRITE_TOKEN,
    );
    await assert.rejects(
      scanPublicArtifacts(web),
      /Synthetic credential marker found/,
    );
    assert.doesNotThrow(() => assertNoCanary("public config", "test"));
  } finally {
    await removeTempRepo(repo);
  }
});

test("published response audit requires real HTML and RSC and detects synthetic credentials", async () => {
  const requests = [];
  const mock = async (url, options) => {
    requests.push([url.pathname, options.headers.RSC, url.search]);
    assert.equal(options.redirect, "manual");
    return new Response("public", {
      headers: {
        "content-type": options.headers.RSC ? "text/x-component" : "text/html",
      },
    });
  };
  await checkPublicResponses("http://localhost:3000", ["/", "/blog"], mock);
  assert.deepEqual(requests, [
    ["/", undefined, ""],
    ["/", "1", "?_rsc="],
    ["/blog", undefined, ""],
    ["/blog", "1", "?_rsc="],
  ]);
  await assert.rejects(
    checkPublicResponses("http://localhost:3000", ["//example.invalid"], mock),
    /local pathnames/,
  );
  await assert.rejects(
    checkPublicResponses(
      "http://localhost:3000",
      ["/"],
      async () =>
        new Response("public", { headers: { "content-type": "text/html" } }),
    ),
    /published RSC/,
  );
  await assert.rejects(
    checkPublicResponses(
      "http://localhost:3000",
      ["/"],
      async () =>
        new Response(syntheticCredentials.SANITY_API_READ_TOKEN, {
          headers: { "content-type": "text/html" },
        }),
    ),
    /published HTML response/,
  );
  await assert.rejects(
    checkPublicResponses(
      "http://localhost:3000",
      ["/"],
      async () =>
        new Response("public", {
          headers: {
            "content-type": "text/html",
            "x-example": syntheticCredentials.POLL_VISITOR_SECRET,
          },
        }),
    ),
    /public response header/,
  );
});

test("published response audit handles only a single same-page RSC key correction", async () => {
  const base = "http://localhost:3000";
  const calls = [];
  const html = () =>
    new Response("public", { headers: { "content-type": "text/html" } });
  const flight = () =>
    new Response("flight", { headers: { "content-type": "text/x-component" } });
  const redirect = (location, status = 307, body = "") =>
    new Response(body, { status, headers: { location } });
  await checkPublicResponses(base, ["/blog"], async (url, options) => {
    calls.push(url.href);
    if (!options.headers.RSC) return html();
    return url.searchParams.get("_rsc") === "abc123"
      ? flight()
      : redirect("/blog?_rsc=abc123");
  });
  assert.deepEqual(calls, [
    `${base}/blog`,
    `${base}/blog?_rsc=`,
    `${base}/blog?_rsc=abc123`,
  ]);
  for (const location of [
    "https://example.invalid/blog?_rsc=abc",
    "/other?_rsc=abc",
    "/blog?other=abc",
    "/blog?_rsc=abc&other=1",
    "/blog?_rsc=abc&_rsc=def",
    "/blog?_rsc=abc#fragment",
    "/blog?_rsc=",
  ]) {
    let requests = 0;
    await assert.rejects(
      checkPublicResponses(base, ["/blog"], async (url, options) => {
        requests++;
        return options.headers.RSC ? redirect(location) : html();
      }),
      /Unexpected published RSC redirect/,
    );
    assert.equal(requests, 2);
  }
  await assert.rejects(
    checkPublicResponses(base, ["/blog"], async (url, options) =>
      options.headers.RSC ? redirect("/blog?_rsc=abc", 302) : html(),
    ),
    /Unexpected published RSC redirect/,
  );
  await assert.rejects(
    checkPublicResponses(base, ["/blog"], async () =>
      redirect("/blog?_rsc=abc"),
    ),
    /Unexpected published HTML redirect/,
  );
  await assert.rejects(
    checkPublicResponses(base, ["/blog"], async (url, options) =>
      options.headers.RSC
        ? redirect(
            `/blog?_rsc=${url.searchParams.get("_rsc") === "abc" ? "def" : "abc"}`,
          )
        : html(),
    ),
    /Unexpected published RSC redirect/,
  );
  await assert.rejects(
    checkPublicResponses(base, ["/blog"], async (url, options) =>
      options.headers.RSC
        ? redirect(
            "/blog?_rsc=abc",
            307,
            syntheticCredentials.SANITY_API_READ_TOKEN,
          )
        : html(),
    ),
    /Synthetic credential marker found/,
  );
  await assert.rejects(
    checkPublicResponses(base, ["/blog"], async (url, options) =>
      options.headers.RSC
        ? redirect(`/blog?_rsc=${syntheticCredentials.SANITY_API_READ_TOKEN}`)
        : html(),
    ),
    /Synthetic credential marker found/,
  );
});

test("published response audit identifies transport stage without leaking exception text", async () => {
  const base = "http://localhost:3000";
  const failure = new TypeError(syntheticCredentials.SANITY_API_READ_TOKEN, {
    cause: { code: "ECONNRESET" },
  });
  await assert.rejects(
    checkPublicResponses(base, ["/"], async () => {
      throw failure;
    }),
    (error) => {
      assert.match(
        error.message,
        /Published HTML request failed \(ECONNRESET\)/,
      );
      assertNoCanary(error.message, "diagnostic");
      return true;
    },
  );
  await assert.rejects(
    checkPublicResponses(base, ["/"], async (url, options) => {
      if (options.headers.RSC) throw failure;
      return new Response("public", {
        headers: { "content-type": "text/html" },
      });
    }),
    /Published RSC request failed \(ECONNRESET\)/,
  );
  await assert.rejects(
    checkPublicResponses(
      base,
      ["/"],
      async () =>
        new Response("", { headers: { "content-type": "text/html" } }),
    ),
    /Expected a successful published HTML response/,
  );
});

test("environment templates cover documented app configuration without retired or provisioning values", async () => {
  const inventory = documentedEnvironmentVariables(
    await fs.readFile(path.join(root, "docs/ENVIRONMENT_INVENTORY.md"), "utf8"),
  );
  const web = await fs.readFile(path.join(root, "web/.env.example"), "utf8");
  const studio = await fs.readFile(
    path.join(root, "studio/.env.example"),
    "utf8",
  );
  const keys = (text) =>
    [...text.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(([, key]) => key);
  for (const key of [...keys(web), ...keys(studio)])
    assert.ok(inventory.has(key), `Undocumented template variable: ${key}`);
  for (const key of [
    "NEXT_SANITY_PROJECT_ID",
    "NEXT_SANITY_DATASET",
    "NEXT_SANITY_STUDIO_URL",
    "SANITY_API_READ_TOKEN",
    "SANITY_API_WRITE_TOKEN",
    "SANITY_REVALIDATE_SECRET",
    "POLL_VISITOR_SECRET",
    "POLL_ALLOWED_ORIGINS",
    "FORM_WEBHOOK_URL",
    "FORM_WEBHOOK_SECRET",
    "FORM_WEBHOOK_DESTINATIONS",
    "FORM_ALLOWED_ORIGINS",
    "PROTI_CSP_MODE",
    "PROTI_CSP_ALLOWED_ORIGINS",
  ])
    assert.ok(keys(web).includes(key), `Missing ${key}`);
  for (const key of [
    "SANITY_STUDIO_PROJECT_ID",
    "SANITY_STUDIO_DATASET",
    "SANITY_STUDIO_TITLE",
    "SANITY_STUDIO_APP_ID",
    "SANITY_STUDIO_FORM_WEBHOOK_DESTINATIONS",
  ])
    assert.ok(keys(studio).includes(key), `Missing ${key}`);
  for (const key of ["SANITY_API_SEED_TOKEN", "PROTI_SANITY_API_BASE_URL"])
    assert.ok(!keys(web).includes(key));
  const retired =
    /(?:FORM|POLL)_(?:UPSTASH_REDIS_REST_(?:URL|TOKEN)|RATE_LIMIT_SALT|TRUST_PROXY_HEADERS)|FORM_CLIENT_IP_HEADER/;
  assert.doesNotMatch(web, retired);
  assert.ok([...inventory].every((key) => !retired.test(key)));
  for (const key of Object.keys(syntheticCredentials))
    assert.doesNotMatch(key, retired);
  for (const area of ["forms", "polls"])
    for (const file of ["rate-limit.ts", "rate-limit.test.ts"])
      await assert.rejects(
        fs.access(path.join(root, "web/src/lib", area, file)),
        { code: "ENOENT" },
      );
  assert.ok(!keys(studio).includes("SANITY_STUDIO_PREVIEW_URL"));
  assert.match(web, /^POLL_VISITOR_SECRET=$/m);
  assert.match(web, /^PROTI_CSP_MODE=$/m);
});

test("abuse and security commands retain the real receiver and API regression coverage", async () => {
  const rootScripts = JSON.parse(
    await fs.readFile(path.join(root, "package.json"), "utf8"),
  ).scripts;
  const webScripts = JSON.parse(
    await fs.readFile(path.join(root, "web/package.json"), "utf8"),
  ).scripts;
  assert.equal(rootScripts["test:proti"], 'node --test "scripts/*.test.mjs"');
  await fs.access(path.join(root, "scripts/proti-test-webhook.test.mjs"));
  for (const command of ["test:proti:security", "test:proti:abuse"]) {
    assert.match(
      rootScripts[command],
      /scripts\/proti-test-webhook\.test\.mjs/,
    );
  }
  assert.match(rootScripts["test:proti:abuse"], /pnpm --dir web test:abuse/);
  assert.match(
    rootScripts["proti:forms:webhook"],
    /node --env-file=web\/\.env\.local scripts\/proti-test-webhook\.mjs/,
  );
  for (const target of [
    "src/lib/security/request-body.test.ts",
    "src/lib/security/rate-limit.test.ts",
    "src/app/api/forms/submit",
    "src/app/api/poll/vote",
    "src/app/api/search/route.test.ts",
    "src/app/api/csp-report/route.test.ts",
    "src/lib/forms",
    "src/lib/polls",
    "src/components/BlockRenderer/Form.test.tsx",
    "src/components/BlockRenderer/Form.conditional.test.tsx",
    "src/components/BlockRenderer/Poll.test.tsx",
  ]) {
    assert.ok(
      getTestTargets("abuse").includes(target),
      `Missing abuse regression target: ${target}`,
    );
  }
  assert.equal(webScripts["test:abuse"], "node scripts/test-groups.mjs abuse");
  assert.equal(
    webScripts["test:security"],
    "node scripts/test-groups.mjs security",
  );
  assert.ok(getTestTargets("security").includes("src/app/api/forms/submit"));
  await fs.access(
    path.join(root, "web/src/app/api/forms/submit/webhook.integration.test.ts"),
  );
});

test("cache shortcut retains its published, preview, invalidation and response-policy regression suites", async () => {
  const rootScripts = JSON.parse(
    await fs.readFile(path.join(root, "package.json"), "utf8"),
  ).scripts;
  const webScripts = JSON.parse(
    await fs.readFile(path.join(root, "web/package.json"), "utf8"),
  ).scripts;
  assert.equal(
    rootScripts["test:proti:cache"],
    "node --test web/scripts/published-performance-baseline.test.mjs && pnpm --dir web test:cache",
  );
  assert.equal(webScripts["test:cache"], "node scripts/test-groups.mjs cache");
  const files = getTestTargets("cache");
  assert.equal(new Set(files).size, files.length);
  for (const file of [
    "src/sanity/fetch.test.ts",
    "src/sanity/queries/site.search-cache.test.ts",
    "src/sanity/queries/page-url.test.ts",
    "src/cms/resolvers/request-memoization.test.ts",
    "src/cms/resolvers/search-cache.test.ts",
    "src/cms/resolvers/search.test.ts",
    "src/cms/resolvers/navigation.test.ts",
    "src/cms/resolvers/document-list.test.ts",
    "src/cms/mappers/blocks/document-list.test.ts",
    "src/cms/resolvers/redirect.test.ts",
    "src/cms/resolvers/search-engine.test.ts",
    "src/cms/resolvers/structured-data.test.ts",
    "src/app/api/search/route.test.ts",
    "src/app/api/revalidate/route.test.ts",
    "src/cms/revalidation/validation.test.ts",
    "src/cms/revalidation/diagnostics.test.ts",
    "src/cms/revalidation/route.test.ts",
    "src/cms/revalidation/dependencies.test.ts",
    "src/app/api/draft-mode/enable/route.test.ts",
    "src/app/robots.test.ts",
    "src/app/sitemap.test.ts",
    "src/app/[[...path]]/seo-output.integration.test.tsx",
  ]) {
    assert.ok(files.includes(file), `Missing cache regression target: ${file}`);
  }
  for (const file of files) {
    assert.match(file, /^src\/[^\s]+\.test\.tsx?$/);
    await fs.access(path.join(root, "web", file));
  }
});
