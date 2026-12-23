#!/usr/bin/env node
/** Published-route JS inventory. No runtime changes, no source-map publication. */
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { analyzeAssets, summarizeAssets } from "./performance-assets.mjs";

const DEFAULT_STATIC = fileURLToPath(
  new URL("../.next/static/", import.meta.url),
);
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

export function parseArgs(args) {
  const options = {
    paths: [],
    profiles: ["desktop", "mobile"],
    samples: 3,
    settleMs: 2000,
    staticDir: DEFAULT_STATIC,
  };
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (
      ![
        "--base-url",
        "--path",
        "--profile",
        "--samples",
        "--settle-ms",
        "--static-dir",
        "--json-out",
      ].includes(flag)
    )
      throw new Error(`Unknown argument: ${flag}`);
    const value = args[++i];
    if (!value || value.startsWith("--"))
      throw new Error(`Missing value: ${flag}`);
    if (flag === "--path") options.paths.push(value);
    else if (flag === "--profile")
      options.profiles = value === "both" ? ["desktop", "mobile"] : [value];
    else if (flag === "--samples") options.samples = Number(value);
    else if (flag === "--settle-ms") options.settleMs = Number(value);
    else if (flag === "--base-url") options.baseUrl = value;
    else if (flag === "--static-dir") options.staticDir = resolve(value);
    else if (flag === "--json-out") options.jsonOut = resolve(value);
  }
  const base = new URL(options.baseUrl ?? "http://localhost:3000");
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  )
    throw new Error(
      "Base URL must be an HTTP(S) origin without credentials, path or query",
    );
  options.origin = base.origin;
  if (!options.paths.length) options.paths = ["/", "/search"];
  options.paths = [
    ...new Set(
      options.paths.map((path) => {
        if (
          !path.startsWith("/") ||
          path.startsWith("//") ||
          path.includes("\\") ||
          /[\u0000-\u0020]/.test(path)
        )
          throw new Error("Use explicit same-origin paths");
        const url = new URL(path, base);
        if (url.origin !== base.origin || url.hash)
          throw new Error("Use same-origin paths without fragments");
        return url.pathname + url.search;
      }),
    ),
  ];
  if (!options.profiles.every((p) => Object.hasOwn(profiles, p)))
    throw new Error("Profile must be desktop, mobile or both");
  if (
    !Number.isInteger(options.samples) ||
    options.samples < 1 ||
    options.samples > 10
  )
    throw new Error("Samples must be 1–10");
  if (
    !Number.isInteger(options.settleMs) ||
    options.settleMs < 0 ||
    options.settleMs > 10000
  )
    throw new Error("Settle time must be 0–10000 ms");
  return options;
}

export function isScriptResource(url, initiatorType) {
  return (
    initiatorType === "script" || /\.(?:m?js)$/i.test(new URL(url).pathname)
  );
}

export function summarizeResources(entries, origin, assets) {
  const byFile = new Map(),
    thirdParty = new Map();
  const staticAssets = new Map(
    assets
      .filter((a) => a.type === "js")
      .map((a) => ["/_next/static/" + a.file, a]),
  );
  for (const entry of entries) {
    const url = new URL(entry.name);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !isScriptResource(url.href, entry.initiatorType)
    )
      continue;
    if (url.origin !== origin) {
      thirdParty.set(url.origin, (thirdParty.get(url.origin) ?? 0) + 1);
      continue;
    }
    const chunk = byFile.get(url.pathname) ?? {
      file: url.pathname,
      requests: 0,
      transferBytes: 0,
      encodedBytes: 0,
      decodedBytes: 0,
      zeroTransferRequests: 0,
      buildAsset: staticAssets.get(url.pathname) ?? null,
    };
    chunk.requests++;
    chunk.transferBytes += entry.transferSize;
    chunk.encodedBytes += entry.encodedBodySize;
    chunk.decodedBytes += entry.decodedBodySize;
    if (!entry.transferSize) chunk.zeroTransferRequests++;
    byFile.set(url.pathname, chunk);
  }
  const chunks = [...byFile.values()].sort(
    (a, b) => b.transferBytes - a.transferBytes || a.file.localeCompare(b.file),
  );
  const total = (key) => chunks.reduce((sum, c) => sum + c[key], 0);
  return {
    requests: total("requests"),
    uniqueFiles: chunks.length,
    transferBytes: total("transferBytes"),
    encodedBytes: total("encodedBytes"),
    decodedBytes: total("decodedBytes"),
    zeroTransferRequests: total("zeroTransferRequests"),
    chunks,
    unmatchedNextChunks: chunks
      .filter((c) => c.file.startsWith("/_next/static/") && !c.buildAsset)
      .map((c) => c.file),
    thirdPartyScriptRequests: [...thirdParty]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([origin, requests]) => ({ origin, requests })),
  };
}

export function summarizeSamples(samples) {
  const median = (key) => {
    const v = samples.map((s) => s[key]).sort((a, b) => a - b);
    const mid = Math.floor(v.length / 2);
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  };
  return Object.fromEntries(
    [
      "requests",
      "uniqueFiles",
      "transferBytes",
      "encodedBytes",
      "decodedBytes",
      "zeroTransferRequests",
    ].map((key) => [key, median(key)]),
  );
}

export function summarizeOverlap(cases, profile) {
  const matching = cases.filter((c) => c.profile === profile);
  const routeSets = matching.map(
    (c) => new Set(c.samples.flatMap((s) => s.chunks.map((k) => k.file))),
  );
  const all = [...new Set(routeSets.flatMap((set) => [...set]))].sort();
  return {
    profile,
    paths: matching.map((c) => c.path),
    observedUnion: all,
    observedOnEveryRoute: all.filter((file) =>
      routeSets.every((s) => s.has(file)),
    ),
    onlyOnOneRoute: all
      .filter((file) => routeSets.filter((s) => s.has(file)).length === 1)
      .map((file) => ({
        file,
        path: matching[routeSets.findIndex((s) => s.has(file))].path,
      })),
  };
}

export async function captureRoute(browser, options, profile, path, assets) {
  const context = await browser.newContext({
    ...profiles[profile],
    serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    const scriptErrors = [];
    const isFirstPartyScript = (req) =>
      new URL(req.url()).origin === options.origin &&
      isScriptResource(req.url(), req.resourceType());
    page.on("requestfailed", (req) => {
      if (isFirstPartyScript(req))
        scriptErrors.push(new URL(req.url()).pathname);
    });
    page.on("response", (res) => {
      if (res.status() >= 400 && isFirstPartyScript(res.request()))
        scriptErrors.push(new URL(res.url()).pathname);
    });
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(10000);
      window.__protiBundleTimingOverflow = false;
      performance.addEventListener("resourcetimingbufferfull", () => {
        window.__protiBundleTimingOverflow = true;
      });
    });
    const url = new URL(path, options.origin).href;
    const response = await page.goto(url, {
      waitUntil: "load",
      timeout: 60000,
    });
    if (
      !response ||
      response.status() !== 200 ||
      response.url() !== url ||
      page.url() !== url ||
      !(response.headers()["content-type"] ?? "").includes("text/html")
    )
      throw new Error(
        `Expected HTTP 200 HTML without navigation redirect: ${path}`,
      );
    await page.waitForTimeout(options.settleMs);
    if (page.url() !== url)
      throw new Error(`Page navigated during sample: ${path}`);
    const data = await page.evaluate(() => ({
      overflow: window.__protiBundleTimingOverflow,
      entries: performance
        .getEntriesByType("resource")
        .map((e) => ({
          name: e.name,
          initiatorType: e.initiatorType,
          transferSize: e.transferSize,
          encodedBodySize: e.encodedBodySize,
          decodedBodySize: e.decodedBodySize,
        })),
    }));
    if (data.overflow)
      throw new Error(`Resource timing buffer overflow: ${path}`);
    if (scriptErrors.length)
      throw new Error(
        `First-party script failures on ${path}: ${[...new Set(scriptErrors)].join(", ")}`,
      );
    const result = summarizeResources(data.entries, options.origin, assets);
    if (!result.requests)
      throw new Error(`No first-party JS observed: ${path}`);
    if (result.unmatchedNextChunks.length)
      throw new Error(
        `Observed Next.js chunks absent from local build: ${result.unmatchedNextChunks.join(", ")}. Use the same build and server.`,
      );
    return { status: response.status(), ...result };
  } finally {
    await context.close();
  }
}

export async function runAudit(options, chromium) {
  const assets = await analyzeAssets(options.staticDir);
  if (!assets.some((a) => a.type === "js"))
    throw new Error("No build JS found. Build the application first.");
  const browser = await chromium.launch();
  try {
    const cases = [];
    for (const profile of options.profiles)
      for (const path of options.paths) {
        const samples = [];
        for (let i = 0; i < options.samples; i++)
          samples.push(
            await captureRoute(browser, options, profile, path, assets),
          );
        cases.push({
          path,
          profile,
          samples,
          median: summarizeSamples(samples),
        });
      }
    return {
      benchmark: "proti-route-bundle-v1",
      capturedAt: new Date().toISOString(),
      nodeVersion: process.version,
      browserVersion: browser.version(),
      origin: options.origin,
      profiles: options.profiles,
      samplesPerCase: options.samples,
      settleMs: options.settleMs,
      note: "Fresh anonymous Chromium contexts, load plus fixed observation window; service workers blocked. Resource Timing transfer includes headers; zero transfer can indicate cache/reuse. Build match is pathname only, not byte identity. Third-party counts only. No module attribution, code coverage, interaction, or browser CPU measurement. Overlap is observed across samples, not guaranteed shared runtime code.",
      build: { summary: summarizeAssets(assets), assets },
      cases,
      overlap: options.profiles.map((p) => summarizeOverlap(cases, p)),
    };
  } finally {
    await browser.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const { chromium } = await import("@playwright/test");
    const report = await runAudit(options, chromium);
    console.table(
      report.cases.map((c) => ({
        path: c.path,
        profile: c.profile,
        requests: c.median.requests,
        transferKiB: +(c.median.transferBytes / 1024).toFixed(1),
        decodedKiB: +(c.median.decodedBytes / 1024).toFixed(1),
      })),
    );
    if (options.jsonOut) {
      await writeFile(options.jsonOut, JSON.stringify(report, null, 2) + "\n");
      console.log(`Report: ${options.jsonOut}`);
    } else console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
