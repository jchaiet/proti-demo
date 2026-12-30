import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { checkIntegrationReadiness } from "./proti-integration-readiness.mjs";
import { visualBaselinePaths } from "./proti-visual-fixtures.mjs";

import {
  getSanityApiBaseUrl,
  SanityApiConfigurationError,
} from "./proti-sanity-api.mjs";

const ROOT = process.cwd();
const API_VERSION = "2026-08-21";

const results = [];

function pass(label, detail = "") {
  results.push({ level: "pass", label, detail });
}

function warn(label, detail = "") {
  results.push({ level: "warn", label, detail });
}

function fail(label, detail = "") {
  results.push({ level: "fail", label, detail });
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJson(filePath) {
  try {
    return {
      ok: true,
      value: JSON.parse(await fs.readFile(filePath, "utf8")),
    };
  } catch (error) {
    return {
      ok: false,
      error,
    };
  }
}

function parseEnv(source) {
  const values = {};

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) {
      continue;
    }

    const index = line.indexOf("=");

    if (index < 0) {
      continue;
    }

    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    values[key] = value;
  }

  return values;
}

async function readEnv(filePath) {
  try {
    return {
      ok: true,
      value: parseEnv(await fs.readFile(filePath, "utf8")),
    };
  } catch (error) {
    return {
      ok: false,
      error,
    };
  }
}

function normalizeList(values) {
  return [...values].map(String).sort();
}

function arraysEqual(left, right) {
  const a = normalizeList(left);
  const b = normalizeList(right);

  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function normalizeDomain(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.$/, "");
}

function normalizeLocales(locales) {
  return (Array.isArray(locales) ? locales : [])
    .map(({ code, label }) => `${code}:${label ?? ""}`)
    .sort();
}

function validateConfig(config) {
  let valid = true;

  const requiredStrings = [
    ["projectName", config.projectName],
    ["packageName", config.packageName],
    ["sanity.projectId", config.sanity?.projectId],
    ["sanity.dataset", config.sanity?.dataset],
    ["sanity.studioUrl", config.sanity?.studioUrl],
    ["sanity.previewUrl", config.sanity?.previewUrl],
    ["site.name", config.site?.name],
    ["site.key", config.site?.key],
    ["site.canonicalDomain", config.site?.canonicalDomain],
    ["site.defaultLocale", config.site?.defaultLocale],
  ];

  for (const [field, value] of requiredStrings) {
    if (typeof value !== "string" || value.trim() === "") {
      fail("Project configuration", `Missing ${field} in proti.config.json.`);

      valid = false;
    }
  }

  if (
    !Array.isArray(config.site?.domains) ||
    config.site.domains.length === 0
  ) {
    fail(
      "Project configuration",
      "site.domains must contain at least one domain.",
    );

    valid = false;
  }

  if (
    Array.isArray(config.site?.domains) &&
    config.site.domains.length > 0 &&
    typeof config.site?.canonicalDomain === "string" &&
    config.site.canonicalDomain.trim() &&
    !config.site.domains.some(
      (domain) =>
        normalizeDomain(domain) ===
        normalizeDomain(config.site.canonicalDomain),
    )
  ) {
    fail(
      "Project configuration",
      "site.canonicalDomain must be one of site.domains.",
    );

    valid = false;
  }

  if (
    !Array.isArray(config.site?.locales) ||
    config.site.locales.length === 0
  ) {
    fail(
      "Project configuration",
      "site.locales must contain at least one locale.",
    );

    valid = false;
  } else {
    for (const locale of config.site.locales) {
      if (
        typeof locale?.code !== "string" ||
        !/^[a-z]{2,3}-[a-z]{2}$/.test(locale.code)
      ) {
        fail(
          "Project configuration",
          `Invalid locale code "${locale?.code ?? ""}". Use language-region format, e.g. en-us.`,
        );

        valid = false;
      }
    }

    if (
      !config.site.locales.some(
        ({ code }) => code === config.site.defaultLocale,
      )
    ) {
      fail(
        "Project configuration",
        `Default locale "${config.site.defaultLocale}" is not included in site.locales.`,
      );

      valid = false;
    }
  }

  if (valid) {
    pass("Project configuration", "proti.config.json is valid.");
  }

  return valid;
}

function checkEnvValue({ label, actual, expected }) {
  if (actual === expected) {
    pass(label, expected);

    return;
  }

  fail(label, `Expected "${expected}", found "${actual ?? ""}".`);
}

async function checkPackageName(relativePath, expectedName, label) {
  const filePath = path.join(ROOT, relativePath, "package.json");

  const packageResult = await readJson(filePath);

  if (!packageResult.ok) {
    fail(label, `Unable to read ${path.relative(ROOT, filePath)}.`);

    return;
  }

  if (packageResult.value.name !== expectedName) {
    fail(
      label,
      `Expected "${expectedName}", found "${packageResult.value.name ?? ""}".`,
    );

    return;
  }

  pass(label, expectedName);
}

async function checkSanitySite({ config, webEnv }) {
  const projectId = config.sanity.projectId;
  const dataset = config.sanity.dataset;
  const documentId = `site-${config.site.key}`;

  const token =
    process.env.SANITY_API_READ_TOKEN?.trim() ||
    webEnv.SANITY_API_READ_TOKEN?.trim() ||
    "";

  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    const url = `${getSanityApiBaseUrl(projectId, token)}/v${API_VERSION}/data/query/${dataset}?perspective=published`;
    response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers,
      body: JSON.stringify({
        query: `*[_type == "site" && _id == $id][0]{
          _id,
          name,
          key,
          domains,
          canonicalDomain,
          defaultLocale,
          locales[]{code, label},
          "defaultHomepage": *[
            _type == "page" &&
            site._ref == ^._id &&
            locale == ^.defaultLocale &&
            isHomepage == true
          ][0]{
            _id,
            "sectionCount": count(coalesce(sections, []))
          }
        }`,
        params: {
          id: documentId,
        },
      }),
    });
  } catch (error) {
    fail(
      "Sanity connectivity",
      error instanceof SanityApiConfigurationError
        ? error.message
        : "Unable to reach the Sanity API.",
    );

    return;
  }

  if (!response.ok) {
    if (response.status === 401) {
      fail(
        "Sanity connectivity",
        token
          ? "Authentication failed. Check SANITY_API_READ_TOKEN."
          : "Anonymous read failed. Check dataset visibility or configure a Viewer token.",
      );

      return;
    }

    if (response.status === 403) {
      fail(
        "Sanity connectivity",
        token
          ? "The configured read token cannot read this dataset."
          : "Anonymous access cannot read this dataset. Check dataset visibility or configure a Viewer token.",
      );

      return;
    }

    fail(
      "Sanity connectivity",
      `Sanity returned ${response.status}. Upstream response details omitted.`,
    );

    return;
  }

  pass("Sanity connectivity", `${projectId}/${dataset}`);

  const payload = await response.json();
  const site = payload.result;

  if (!site) {
    fail(
      "Sanity Site",
      `"${documentId}" was not found. Run "pnpm proti:seed".`,
    );

    return;
  }

  pass("Sanity Site", documentId);

  if (site.name !== config.site.name) {
    warn(
      "Site name",
      `Sanity has "${site.name}", config has "${config.site.name}".`,
    );
  } else {
    pass("Site name", site.name);
  }

  if (site.key !== config.site.key) {
    fail(
      "Site key",
      `Sanity has "${site.key}", config has "${config.site.key}".`,
    );
  } else {
    pass("Site key", site.key);
  }

  if (arraysEqual(site.domains ?? [], config.site.domains)) {
    pass("Site domains", normalizeList(config.site.domains).join(", "));
  } else {
    warn(
      "Site domains",
      `Sanity: ${normalizeList(site.domains ?? []).join(", ") || "(none)"}; config: ${normalizeList(config.site.domains).join(", ")}.`,
    );
  }

  // CI uses localhost, regardless of the configured Presentation origin.
  // Check the actual published domains, not just the local configuration.
  if (Array.isArray(site.domains) && site.domains.includes("localhost")) {
    pass("Smoke Site domain", "Published Site includes localhost.");
  } else {
    warn(
      "Smoke Site domain",
      'Published Site Routing > Domains must include "localhost" (hostname only) for default CI smoke tests. Keep the production canonical domain unchanged and publish the Site.',
    );
  }

  if (!site.defaultHomepage?._id) {
    warn(
      "Smoke homepage",
      'No published homepage for this Site and its default locale. Run "pnpm proti:seed --starter-content" or publish a Page with Routing > Homepage enabled and the correct Site and Locale before smoke tests.',
    );
  } else if (site.defaultHomepage.sectionCount === 0) {
    warn(
      "Smoke homepage",
      "Published homepage has no Page Content. In Studio, add a Content block with a visible title and publish; reseeding does not modify an existing homepage.",
    );
  } else {
    pass("Smoke homepage", `Published homepage for ${site.defaultLocale}.`);
  }

  if (
    normalizeDomain(site.canonicalDomain) ===
    normalizeDomain(config.site.canonicalDomain)
  ) {
    pass("Canonical domain", config.site.canonicalDomain);
  } else {
    fail(
      "Canonical domain",
      `Sanity has "${site.canonicalDomain ?? ""}", config has "${config.site.canonicalDomain}".`,
    );
  }

  if (site.defaultLocale === config.site.defaultLocale) {
    pass("Default locale", config.site.defaultLocale);
  } else {
    warn(
      "Default locale",
      `Sanity: "${site.defaultLocale ?? ""}"; config: "${config.site.defaultLocale}".`,
    );
  }

  const sanityLocales = normalizeLocales(site.locales);
  const configLocales = normalizeLocales(config.site.locales);

  if (arraysEqual(sanityLocales, configLocales)) {
    pass(
      "Supported locales",
      config.site.locales.map(({ code }) => code).join(", "),
    );
  } else {
    warn(
      "Supported locales",
      `Sanity: ${sanityLocales.join(", ") || "(none)"}; config: ${configLocales.join(", ")}.`,
    );
  }
}

function runGit(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 10_000,
  }).trim();
}

async function checkGitRepository() {
  let gitRoot;

  try {
    gitRoot = runGit(["rev-parse", "--show-toplevel"]);
  } catch (error) {
    if (error?.code === "ENOENT") {
      fail(
        "Git repository",
        "Git is not installed or is not available on PATH.",
      );
    } else {
      fail(
        "Git repository",
        'No Git repository found. Run "pnpm proti:init" in your new project.',
      );
    }

    return;
  }

  // A directory within another project is not an independent Git repository.
  const [projectRoot, repositoryRoot] = await Promise.all([
    fs.realpath(ROOT),
    fs.realpath(gitRoot),
  ]);

  if (repositoryRoot !== projectRoot) {
    fail(
      "Git repository",
      `Repository root is "${gitRoot}", not the current project. Initialize Git inside this project.`,
    );

    return;
  }

  pass("Git repository", "Initialized in this project (commits optional).");

  let remotes;

  try {
    remotes = runGit(["remote", "-v"]);
  } catch {
    fail("Git independence", "Unable to inspect Git remotes.");
    return;
  }

  // The maintained Proti source repo is allowed to retain its origin.
  // This local-only marker is not transferred when creating a Git clone.
  let sourceRepository = false;
  try {
    sourceRepository =
      runGit(["config", "--local", "--get", "proti.sourceRepository"]) ===
      "true";
  } catch {
    // An absent marker is normal for independently initialized projects.
  }

  if (sourceRepository) {
    pass(
      "Git independence",
      "Maintained Proti source repository; existing Git remotes intentionally preserved.",
    );
    return;
  }

  // Examine both fetch and push URLs, and every remote name (not just origin).
  const inherited = remotes
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.match(/^(\S+)\s+(\S+)\s+\((?:fetch|push)\)$/))
    .filter(Boolean)
    .filter((match) => /(?:^|[/:])proti-demo(?:\.git)?\/?$/i.test(match[2]));

  if (inherited.length > 0) {
    const names = [...new Set(inherited.map((match) => match[1]))];

    fail(
      "Git independence",
      `Inherited proti-demo remote detected (${names.join(", ")}). If this is the maintained original repository, run "git config --local proti.sourceRepository true". If this is a new starter clone, run "pnpm proti:init --new-project" and confirm. Do not remove the original repository's remote.`,
    );

    return;
  }

  pass(
    "Git independence",
    remotes
      ? "No inherited proti-demo remote; custom remotes are allowed."
      : "No remote configured (ready for your own repository).",
  );
}

// The two mode-specific files contain public URLs, not credentials. They must
// reach CI/Studio hosting; many templates accidentally ignore all .env* files.
async function checkStudioModeFilesTracked() {
  for (const relative of [
    "studio/.env.development",
    "studio/.env.production",
  ]) {
    if (!(await fileExists(path.join(ROOT, relative)))) continue;
    let ignored = false;
    try {
      execFileSync("git", ["check-ignore", "-q", "--", relative], {
        cwd: ROOT,
        stdio: "ignore",
        timeout: 10_000,
      });
      ignored = true;
    } catch {
      // Exit 1 normally means not ignored; Git may also be unavailable.
    }
    if (ignored) {
      warn(
        "Studio mode environment tracking",
        `${relative} is ignored by Git. Explicitly allow this non-secret URL file so it reaches CI and deployed Studio builds.`,
      );
    }
  }
}

async function checkVisualBaselines() {
  const expected = visualBaselinePaths();
  const missing = [];
  for (const relative of expected) {
    if (!(await fileExists(path.join(ROOT, relative)))) {
      missing.push(relative);
    }
  }

  if (missing.length > 0) {
    const examples = missing.slice(0, 4).join(", ");
    const affectedProjects = [
      ...new Set(missing.map((file) => file.split("/")[3])),
    ].join(", ");
    warn(
      "Visual baselines",
      `Missing ${missing.length} of ${expected.length} deterministic fixture screenshots` +
        ` across ${affectedProjects} (e.g. ${examples}). Run "pnpm proti:visual:init" for a clean project` +
        ` or "pnpm proti:visual:init --force" to intentionally regenerate existing baselines. Review and commit the PNGs.`,
    );
  } else {
    pass(
      "Visual baselines",
      `All ${expected.length} deterministic Chromium desktop/mobile fixture screenshots exist.`,
    );
  }
}

function printResults() {
  console.log("\nProti setup check\n");

  for (const result of results) {
    const symbol =
      result.level === "pass" ? "✓" : result.level === "warn" ? "!" : "✗";

    console.log(
      `${symbol} ${result.label}${result.detail ? ` — ${result.detail}` : ""}`,
    );
  }

  const failures = results.filter(({ level }) => level === "fail").length;

  const warnings = results.filter(({ level }) => level === "warn").length;

  console.log("");

  if (failures > 0) {
    console.log(
      `Proti setup has ${failures} problem${failures === 1 ? "" : "s"}${warnings ? ` and ${warnings} warning${warnings === 1 ? "" : "s"}` : ""}.`,
    );

    process.exitCode = 1;

    return;
  }

  if (warnings > 0) {
    console.log(
      `Proti is ready with ${warnings} warning${warnings === 1 ? "" : "s"}.`,
    );

    return;
  }

  console.log("Proti is ready.");
}

await checkGitRepository();

const configPath = path.join(ROOT, "proti.config.json");

if (!(await fileExists(configPath))) {
  fail(
    "Project configuration",
    'proti.config.json is missing. Run "pnpm proti:init".',
  );

  printResults();
} else {
  const configResult = await readJson(configPath);

  if (!configResult.ok) {
    fail("Project configuration", "proti.config.json is not valid JSON.");

    printResults();
  } else {
    const config = configResult.value;
    const configValid = validateConfig(config);

    const webEnvPath = path.join(ROOT, "web", ".env.local");

    const studioEnvPath = path.join(ROOT, "studio", ".env.local");

    const webEnvResult = await readEnv(webEnvPath);

    const studioEnvResult = await readEnv(studioEnvPath);

    const webEnv = webEnvResult.ok ? webEnvResult.value : {};

    const studioEnv = studioEnvResult.ok ? studioEnvResult.value : {};

    if (!webEnvResult.ok) {
      fail(
        "Web environment",
        'web/.env.local is missing. Run "pnpm proti:init".',
      );
    } else {
      pass("Web environment", "web/.env.local");
    }

    if (!studioEnvResult.ok) {
      fail(
        "Studio environment",
        'studio/.env.local is missing. Run "pnpm proti:init".',
      );
    } else {
      pass("Studio environment", "studio/.env.local");
    }

    if (configValid && webEnvResult.ok) {
      checkEnvValue({
        label: "Web Sanity project",
        actual: webEnv.NEXT_SANITY_PROJECT_ID,
        expected: config.sanity.projectId,
      });

      checkEnvValue({
        label: "Web Sanity dataset",
        actual: webEnv.NEXT_SANITY_DATASET,
        expected: config.sanity.dataset,
      });

      checkEnvValue({
        label: "Studio URL",
        actual: webEnv.NEXT_SANITY_STUDIO_URL,
        expected: config.sanity.studioUrl,
      });

      if (
        process.env.SANITY_API_READ_TOKEN?.trim() ||
        webEnv.SANITY_API_READ_TOKEN?.trim()
      ) {
        pass("Read token", "Configured.");
      } else {
        warn(
          "Read token",
          "SANITY_API_READ_TOKEN is not set; Draft Mode/Visual Editing may not work.",
        );
      }

      if (
        process.env.SANITY_API_WRITE_TOKEN?.trim() ||
        webEnv.SANITY_API_WRITE_TOKEN?.trim()
      ) {
        pass("Write token", "Configured.");
      } else {
        warn(
          "Write token",
          "SANITY_API_WRITE_TOKEN is not set; Poll voting is unavailable. Seeding can use a separate CLI-only SANITY_API_SEED_TOKEN.",
        );
      }

      if (webEnv.SANITY_REVALIDATE_SECRET) {
        pass("Revalidation secret", "Configured.");
      } else {
        warn(
          "Revalidation secret",
          "SANITY_REVALIDATE_SECRET is not set; revalidation webhook verification will not work.",
        );
      }
    }

    // Offline integration readiness is shared with proti:env:check.
    if (webEnvResult.ok) {
      for (const item of checkIntegrationReadiness(webEnv, process.env)) {
        results.push(item);
      }
    }

    if (configValid && studioEnvResult.ok) {
      checkEnvValue({
        label: "Studio Sanity project",
        actual: studioEnv.SANITY_STUDIO_PROJECT_ID,
        expected: config.sanity.projectId,
      });

      checkEnvValue({
        label: "Studio Sanity dataset",
        actual: studioEnv.SANITY_STUDIO_DATASET,
        expected: config.sanity.dataset,
      });

      checkEnvValue({
        label: "Studio title",
        actual: studioEnv.SANITY_STUDIO_TITLE,
        expected: config.projectName,
      });

      if (studioEnv.SANITY_STUDIO_PREVIEW_URL) {
        warn(
          "Legacy Studio preview URL",
          "Remove SANITY_STUDIO_PREVIEW_URL from studio/.env.local; use .env.development and .env.production instead.",
        );
      }
    }

    if (configValid) {
      const devPath = path.join(ROOT, "studio", ".env.development");
      const prodPath = path.join(ROOT, "studio", ".env.production");
      const devResult = await readEnv(devPath);
      const prodResult = await readEnv(prodPath);
      const expectedDev = config.sanity.previewUrl;
      const expectedProd = config.sanity.productionPreviewUrl || "";
      // This is a common cause of Playwright 404s: CI connects to
      // localhost, but Site routing only knows the production hostname.
      try {
        const developmentHost = new URL(expectedDev).hostname.toLowerCase();
        if (
          developmentHost === "localhost" &&
          !config.site.domains.some(
            (domain) => normalizeDomain(domain) === "localhost",
          )
        ) {
          warn(
            "Development hostname",
            'Site domains do not include "localhost". Add it in proti.config.json and your published Sanity Site Routing settings so local Web and CI can resolve pages.',
          );
        }
      } catch {
        // Existing development URL validation reports invalid or absent URLs.
      }
      if (
        process.env.CI &&
        process.env.SANITY_STUDIO_PREVIEW_URL &&
        expectedProd &&
        process.env.SANITY_STUDIO_PREVIEW_URL !== expectedProd
      ) {
        warn(
          "CI Studio preview override",
          `SANITY_STUDIO_PREVIEW_URL is set to "${process.env.SANITY_STUDIO_PREVIEW_URL}" in CI and overrides studio/.env.production. Remove the hardcoded value from the Studio CI job.`,
        );
      }

      if (!devResult.ok) {
        warn(
          "Development preview URL",
          'studio/.env.development is missing. Rerun "pnpm proti:init".',
        );
      } else if (devResult.value.SANITY_STUDIO_PREVIEW_URL === expectedDev) {
        pass("Development preview URL", expectedDev);
      } else {
        fail(
          "Development preview URL",
          `Expected "${expectedDev}", found "${devResult.value.SANITY_STUDIO_PREVIEW_URL ?? ""}".`,
        );
      }

      if (!prodResult.ok) {
        warn(
          "Production preview URL",
          'studio/.env.production is missing. Run "pnpm proti:configure:production".',
        );
      } else if (!expectedProd) {
        warn(
          "Production preview URL",
          'Not configured. After deploying Web, run "pnpm proti:configure:production".',
        );
      } else if (prodResult.value.SANITY_STUDIO_PREVIEW_URL !== expectedProd) {
        fail(
          "Production preview URL",
          `Expected "${expectedProd}", found "${prodResult.value.SANITY_STUDIO_PREVIEW_URL ?? ""}".`,
        );
      } else {
        try {
          const url = new URL(expectedProd);
          if (
            url.protocol !== "https:" ||
            ["localhost", "127.0.0.1"].includes(url.hostname)
          ) {
            fail(
              "Production preview URL",
              "Production URL must be a public HTTPS origin.",
            );
          } else {
            pass("Production preview URL", expectedProd);
          }
          const domain = url.hostname.toLowerCase();
          if (
            !config.site.domains.some(
              (item) => normalizeDomain(item) === domain,
            )
          ) {
            warn(
              "Production domain",
              `"${domain}" is not listed in site.domains. Update config and the published Sanity Site document.`,
            );
          }
        } catch {
          fail(
            "Production preview URL",
            "Invalid production URL in proti.config.json.",
          );
        }
      }
    }

    if (configValid) {
      await checkPackageName("", config.packageName, "Root package");

      await checkPackageName("web", `${config.packageName}-web`, "Web package");

      await checkPackageName(
        "studio",
        `${config.packageName}-studio`,
        "Studio package",
      );

      await checkSanitySite({
        config,
        webEnv,
      });
    }

    await checkVisualBaselines();
    await checkStudioModeFilesTracked();

    printResults();
  }
}
