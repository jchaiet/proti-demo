#!/usr/bin/env node
/** Offline comparison of the existing bundle and HTTP audit reports. */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { assertNoStorePolicy } from "./published-performance-baseline.mjs";

const DEFAULT_BASELINE = new URL(
  "./baselines/frontend-3d3.json",
  import.meta.url,
);
const BUNDLE_FIELDS = [
  "transferBytes",
  "encodedBytes",
  "decodedBytes",
  "requests",
];
const HTTP_FIELDS = ["decodedHtmlBytes", "ttfbMs", "totalMs"];

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}
function number(value, label, min = 0) {
  requireThat(
    typeof value === "number" && Number.isFinite(value) && value >= min,
    `${label}: invalid or missing numeric value`,
  );
  return value;
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function matchSettings(report, reference, keys, label) {
  for (const key of keys) {
    requireThat(
      JSON.stringify(report[key]) === JSON.stringify(reference[key]),
      `${label}: incompatible ${key}; collect a comparable report or review a new baseline`,
    );
  }
}
function indexed(cases, key, label) {
  requireThat(Array.isArray(cases), `${label}: missing cases`);
  const map = new Map();
  for (const entry of cases) {
    requireThat(
      entry && typeof entry.path === "string",
      `${label}: invalid case`,
    );
    const id = key(entry);
    requireThat(!map.has(id), `${label}: duplicate case ${id}`);
    map.set(id, entry);
  }
  return map;
}

export function compareFrontend(baseline, bundle, http) {
  const sizeLimit = number(baseline.policy.sizeGrowthPercent, "size policy");
  const timingLimit = number(
    baseline.policy.timingGrowthPercent,
    "timing policy",
  );
  matchSettings(
    bundle,
    baseline.bundle,
    [
      "benchmark",
      "origin",
      "nodeVersion",
      "browserVersion",
      "profiles",
      "samplesPerCase",
      "settleMs",
    ],
    "Bundle",
  );
  matchSettings(
    http,
    baseline.http,
    [
      "benchmark",
      "origin",
      "nodeVersion",
      "samplesPerPath",
      "warmupPerPath",
      "delayMs",
      "requiredNoStore",
      "verifiedRsc",
    ],
    "HTTP",
  );
  requireThat(
    http.requiredNoStore === true && http.verifiedRsc === true,
    "HTTP: no-store and RSC verification are required",
  );
  const results = [];
  const add = (scope, metric, before, after, limit, advisory = false) => {
    number(before, `${scope} baseline ${metric}`, 1);
    number(after, `${scope} candidate ${metric}`, 1);
    const growth = ((after - before) / before) * 100;
    results.push({
      scope,
      metric,
      before,
      after,
      growthPercent: Number(growth.toFixed(2)),
      limitPercent: limit,
      status: growth > limit ? (advisory ? "warn" : "fail") : "pass",
    });
  };
  const bundleKey = (c) => `${c.profile} ${c.path}`;
  const bundleCases = indexed(bundle.cases, bundleKey, "Bundle");
  const pageCases = indexed(http.cases, (c) => c.path, "HTTP");
  for (const expected of baseline.bundle.cases) {
    const key = bundleKey(expected);
    const actual = bundleCases.get(key);
    requireThat(actual, `Missing bundle case: ${key}`);
    requireThat(
      Array.isArray(actual.samples) &&
        actual.samples.length === baseline.bundle.samplesPerCase,
      `${key}: wrong sample count`,
    );
    for (const sample of actual.samples) {
      requireThat(sample.status === 200, `${key}: expected HTTP 200`);
      requireThat(
        sample.zeroTransferRequests === 0,
        `${key}: cache/reuse prevents a clean transfer comparison`,
      );
      requireThat(
        Array.isArray(sample.unmatchedNextChunks) &&
          sample.unmatchedNextChunks.length === 0,
        `${key}: unmatched Next.js chunks`,
      );
      requireThat(
        Array.isArray(sample.thirdPartyScriptRequests) &&
          sample.thirdPartyScriptRequests.length === 0,
        `${key}: unexpected third-party scripts; review separately`,
      );
    }
    for (const field of BUNDLE_FIELDS) {
      const current = median(
        actual.samples.map((s) => number(s[field], `${key} ${field}`, 1)),
      );
      add(
        key,
        field,
        expected[field],
        current,
        sizeLimit,
        field === "requests",
      );
    }
  }
  for (const expected of baseline.http.cases) {
    const key = expected.path;
    const actual = pageCases.get(key);
    requireThat(actual, `Missing HTTP case: ${key}`);
    requireThat(
      Array.isArray(actual.samples) &&
        actual.samples.length === baseline.http.samplesPerPath &&
        Array.isArray(actual.warmup) &&
        actual.warmup.length === baseline.http.warmupPerPath,
      `${key}: wrong HTTP sample count`,
    );
    requireThat(
      actual.rsc?.status === 200,
      `${key}: missing successful RSC verification`,
    );
    for (const sample of [...actual.warmup, ...actual.samples, actual.rsc]) {
      requireThat(sample.status === 200, `${key}: expected HTTP 200`);
      assertNoStorePolicy(sample.cacheHeaders ?? {}, key);
    }
    for (const field of HTTP_FIELDS) {
      const current = median(
        actual.samples.map((s) => number(s[field], `${key} ${field}`, 1)),
      );
      const timing = field !== "decodedHtmlBytes";
      add(
        key,
        field,
        expected[field],
        current,
        timing ? timingLimit : sizeLimit,
        timing,
      );
    }
    add(
      key,
      "decodedRscBytes",
      expected.decodedRscBytes,
      actual.rsc.decodedRscBytes,
      sizeLimit,
    );
  }
  for (const type of ["js", "css"]) {
    for (const field of ["bytes", "gzip", "brotli"]) {
      add(
        "Complete build",
        `${type}.${field}`,
        baseline.bundle.build[type][field],
        bundle.build?.summary?.[type]?.[field],
        sizeLimit,
        true,
      );
    }
  }
  return {
    baseline: baseline.label,
    bundleCapturedAt: bundle.capturedAt,
    httpCapturedAt: http.capturedAt,
    results,
    failures: results.filter((r) => r.status === "fail").length,
    warnings: results.filter((r) => r.status === "warn").length,
    extraBundleCases: [...bundleCases.keys()].filter(
      (k) => !baseline.bundle.cases.some((c) => bundleKey(c) === k),
    ),
    extraHttpCases: [...pageCases.keys()].filter(
      (k) => !baseline.http.cases.some((c) => c.path === k),
    ),
  };
}

export function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i],
      value = args[i + 1];
    requireThat(
      ["--bundle", "--http", "--baseline", "--json-out"].includes(flag) &&
        value &&
        !value.startsWith("--") &&
        !Object.hasOwn(options, flag),
      `Invalid argument: ${flag}`,
    );
    options[flag] = value;
  }
  requireThat(
    options["--bundle"] && options["--http"],
    "Usage: node frontend-regression.mjs --bundle FILE --http FILE [--baseline FILE] [--json-out FILE]",
  );
  return options;
}
async function main() {
  const options = parseArgs(process.argv.slice(2));
  const read = async (path) => JSON.parse(await readFile(path, "utf8"));
  const result = compareFrontend(
    await read(options["--baseline"] ?? DEFAULT_BASELINE),
    await read(options["--bundle"]),
    await read(options["--http"]),
  );
  console.table(result.results);
  console.log(
    `${result.failures} size regression(s), ${result.warnings} advisory warning(s).`,
  );
  if (result.extraBundleCases.length || result.extraHttpCases.length)
    console.log(
      "Extra cases not gated:",
      result.extraBundleCases,
      result.extraHttpCases,
    );
  if (options["--json-out"]) {
    const output = resolve(options["--json-out"]);
    const inputs = [
      options["--bundle"],
      options["--http"],
      options["--baseline"] ?? DEFAULT_BASELINE.pathname,
    ].map((p) => resolve(p));
    requireThat(
      !inputs.includes(output),
      "Output must not overwrite an input report or baseline",
    );
    await writeFile(output, JSON.stringify(result, null, 2) + "\n", {
      flag: "wx",
    });
  }
  if (result.failures) process.exitCode = 1;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
