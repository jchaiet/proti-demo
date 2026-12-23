/** Shared focused Vitest selectors. Full test:run still discovers all Web tests. */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = fileURLToPath(new URL("../", import.meta.url));
const unique = (...groups) => [...new Set(groups.flat())];

const searchCore = [
  "src/app/api/search/route.test.ts",
  "src/cms/resolvers/search.test.ts",
  "src/cms/resolvers/search-cache.test.ts",
];
const preparedSearch = [
  "src/cms/resolvers/search-prepared-cache.test.ts",
  "src/cms/resolvers/search-prepared-oversize.test.ts",
  "src/cms/resolvers/search-prepared-scale.test.ts",
];
const searchSite = "src/sanity/queries/site.search-cache.test.ts";
const listMapper = "src/cms/mappers/blocks/document-list.test.ts";
const searchEngine = "src/cms/resolvers/search-engine.test.ts";
const seoOutput = "src/app/[[...path]]/seo-output.integration.test.tsx";
const seoRoutes = [
  "src/app/robots.test.ts",
  "src/app/sitemap.test.ts",
  seoOutput,
];
const revalidation = [
  "src/sanity/fetch.test.ts",
  "src/lib/security/request-body.test.ts",
  "src/cms/revalidation/validation.test.ts",
  "src/cms/revalidation/diagnostics.test.ts",
  "src/cms/revalidation/route.test.ts",
  "src/cms/revalidation/dependencies.test.ts",
  "src/app/api/revalidate/route.test.ts",
];
const apiBoundaries = unique(
  searchCore,
  searchSite,
  listMapper,
  "src/lib/security/request-host.test.ts",
  searchEngine,
  seoRoutes,
  revalidation,
);
const abuse = [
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
];

const groups = {
  routing: [
    "src/lib/routing/locale.test.ts",
    "src/cms/resolvers/translation.test.ts",
    "src/components/HtmlLanguageSync/HtmlLanguageSync.test.tsx",
    "src/components/SiteLayout/HeaderUtilities/HeaderUtilities.test.tsx",
  ],
  search: unique(
    "src/cms/search",
    searchCore,
    preparedSearch,
    searchSite,
    "src/cms/resolvers/search-dataset-scale.test.ts",
    "src/cms/resolvers/search-scale.test.ts",
    "src/sanity/queries/search.test.ts",
    listMapper,
    "src/components/BlockRenderer/DocumentList.responsive-image.integration.test.tsx",
    "src/components/Blog/BlogHero.test.tsx",
  ),
  "document-list": [
    "src/sanity/queries/documentList.test.ts",
    listMapper,
    "src/cms/resolvers/document-list.test.ts",
    "src/components/BlockRenderer/DocumentList.test.tsx",
    "src/components/BlockRenderer/DocumentList.integration.test.tsx",
    "src/components/BlockRenderer/DocumentList.responsive-image.integration.test.tsx",
  ],
  seo: unique(
    "src/sanity/queries/search-engine.test.ts",
    "src/cms/resolvers/seo.test.ts",
    "src/cms/resolvers/structured-data.test.ts",
    "src/cms/resolvers/structured-data-breadcrumbs.test.ts",
    searchEngine,
    seoRoutes,
  ),
  "seo-output": [seoOutput],
  revalidation,
  "api-boundaries": apiBoundaries,
  security: unique(
    apiBoundaries,
    abuse,
    "src/lib/security/content-security-policy.test.ts",
    "src/lib/security/security-headers.test.ts",
    "src/app/api/draft-mode",
  ),
  abuse,
  cache: unique(
    revalidation,
    searchSite,
    "src/sanity/queries/page-url.test.ts",
    "src/cms/resolvers/request-memoization.test.ts",
    searchCore,
    preparedSearch,
    "src/cms/resolvers/navigation.test.ts",
    "src/cms/resolvers/document-list.test.ts",
    listMapper,
    "src/cms/resolvers/redirect.test.ts",
    searchEngine,
    "src/cms/resolvers/structured-data.test.ts",
    "src/app/api/draft-mode/enable/route.test.ts",
    seoRoutes,
  ),
};

export function getTestTargets(name) {
  if (!Object.hasOwn(groups, name)) {
    throw new Error(`Unknown Web test group: ${name ?? "(none)"}`);
  }
  return [...groups[name]];
}

/** Invoke the locally installed Vitest binary directly; never install or use a shell. */
export function runTestGroup(
  [name, ...extra],
  { spawn = spawnSync, error = console.error } = {},
) {
  let targets;
  try {
    targets = getTestTargets(name);
  } catch (cause) {
    error(cause.message);
    return 2;
  }
  const result = spawn(
    process.execPath,
    [
      path.join(webRoot, "node_modules/vitest/vitest.mjs"),
      "run",
      ...targets,
      ...extra,
    ],
    { cwd: webRoot, stdio: "inherit" },
  );
  if (result.error) {
    error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = runTestGroup(process.argv.slice(2));
}
