#!/usr/bin/env node
/** Read-only, sequential published-page HTTP measurements. No cookies or CMS writes. */
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";

const USAGE = `Usage: node web/scripts/published-performance-baseline.mjs
  --base-url http://localhost:3000 --path / [--path /published-page ...]
  [--samples 5] [--warmup 1] [--delay-ms 250] [--json-out PATH]
  [--require-no-store] [--verify-rsc]
Use only your own local or authorized published website. No queries, redirects,
credentials, preview, API or fixture routes. Output paths must not already exist.`;

export function parseArguments(args) {
  const values = new Map();
  const paths = [];
  let requireNoStore = false;
  let verifyRsc = false;
  for (let i = 0; i < args.length; i++) {
    const name = args[i];
    if (name === "--require-no-store") {
      if (requireNoStore) throw new Error(`Duplicate option: ${name}`);
      requireNoStore = true;
      continue;
    }
    if (name === "--verify-rsc") {
      if (verifyRsc) throw new Error(`Duplicate option: ${name}`);
      verifyRsc = true;
      continue;
    }
    const value = args[++i];
    if (!value || value.startsWith("--"))
      throw new Error(`Missing value for ${name}`);
    if (name === "--path") paths.push(value);
    else {
      if (
        ![
          "--base-url",
          "--samples",
          "--warmup",
          "--delay-ms",
          "--json-out",
        ].includes(name)
      ) {
        throw new Error(`Unknown option: ${name}`);
      }
      if (values.has(name)) throw new Error(`Duplicate option: ${name}`);
      values.set(name, value);
    }
  }
  if (!values.has("--base-url")) throw new Error("--base-url is required");
  const base = new URL(values.get("--base-url"));
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  ) {
    throw new Error(
      "--base-url must be an HTTP(S) origin without credentials, path or query",
    );
  }
  if (paths.length < 1 || paths.length > 10)
    throw new Error("Provide 1–10 --path arguments");
  const normalized = paths.map((path) => {
    if (
      !path.startsWith("/") ||
      path.startsWith("//") ||
      /[\\?#\s\x00-\x1f\x7f]/.test(path) ||
      /%(?:2f|5c|2e)/i.test(path)
    ) {
      throw new Error(
        "Each --path must be a canonical public pathname without query or fragment",
      );
    }
    const url = new URL(path, base);
    if (
      url.origin !== base.origin ||
      url.pathname !== path ||
      /^\/(?:api|visual-fixtures|_next)(?:\/|$)/i.test(path)
    ) {
      throw new Error(
        "Use a canonical published page path, not an API, fixture or asset",
      );
    }
    return url.pathname;
  });
  if (new Set(normalized).size !== normalized.length)
    throw new Error("Duplicate --path");
  const integer = (name, fallback, min, max) => {
    const value = values.get(name);
    if (value === undefined) return fallback;
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
      throw new Error(`${name} must be an integer from ${min} to ${max}`);
    }
    return Number(value);
  };
  if (verifyRsc && !requireNoStore)
    throw new Error("--verify-rsc requires --require-no-store");
  return {
    origin: base.origin,
    paths: normalized,
    samples: integer("--samples", 5, 1, 10),
    warmup: integer("--warmup", 1, 0, 3),
    delayMs: integer("--delay-ms", 250, 100, 5000),
    jsonOut: values.get("--json-out"),
    ...(requireNoStore ? { requireNoStore: true } : {}),
    ...(verifyRsc ? { verifyRsc: true } : {}),
  };
}

const round = (n) => Math.round(n * 10) / 10;
const MAX_HTML_BYTES = 32 * 1024 * 1024;
const CACHE_HEADERS = [
  "cache-control",
  "age",
  "x-nextjs-cache",
  "x-vercel-cache",
  "content-encoding",
  "vary",
  "cdn-cache-control",
  "vercel-cdn-cache-control",
];

/** Conservative release check, not a generic HTTP cache parser. Reject
 * quoted/ambiguous policies and explicit shared-cache directives. Targeted
 * CDN headers, when visible, must also prohibit storage. An ingress may
 * consume these headers, so passing is not proof of CDN isolation. */
export function assertNoStorePolicy(cacheHeaders, path) {
  const safe = (value) => {
    if (typeof value !== "string" || /["\\]/.test(value)) return false;
    const directives = value
      .split(",")
      .map((item) => item.trim().toLowerCase());
    return (
      directives.includes("no-store") &&
      !directives.some((item) => /^(?:public|s-maxage)(?:\s*=|$)/.test(item))
    );
  };
  if (!safe(cacheHeaders["cache-control"])) {
    throw new Error(
      `${path}: expected an unambiguous no-store Cache-Control policy`,
    );
  }
  for (const name of ["cdn-cache-control", "vercel-cdn-cache-control"]) {
    if (cacheHeaders[name] != null && !safe(cacheHeaders[name])) {
      throw new Error(
        `${path}: unexpected ${name} policy; review shared caching`,
      );
    }
  }
}

export async function measurePage(origin, path) {
  const start = performance.now();
  const response = await fetch(new URL(path, origin), {
    method: "GET",
    headers: { Accept: "text/html" },
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  const headerTime = performance.now();
  if (
    response.status !== 200 ||
    !/^text\/html(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")
  ) {
    await response.body?.cancel();
    throw new Error(
      `${path}: expected HTTP 200 HTML, received ${response.status}; check the canonical path, Site host and rate limits`,
    );
  }
  let bytes = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > MAX_HTML_BYTES)
        throw new Error(`${path}: HTML exceeded the 32 MiB measurement limit`);
    }
  }
  if (!bytes) throw new Error(`${path}: empty HTML response`);
  return {
    status: response.status,
    ttfbMs: round(headerTime - start),
    totalMs: round(performance.now() - start),
    decodedHtmlBytes: bytes,
    cacheHeaders: Object.fromEntries(
      CACHE_HEADERS.map((name) => [name, response.headers.get(name)]),
    ),
  };
}

// A header-only Flight request can receive one framework-generated 307 to
// correct its _rsc key. Never follow an arbitrary route or origin redirect.
function rscCorrection(response, current) {
  if (response.status !== 307) return null;
  const location = response.headers.get("location");
  if (!location) return null;
  let target;
  try {
    target = new URL(location, current);
  } catch {
    return null;
  }
  const params = [...target.searchParams];
  if (
    target.origin !== current.origin ||
    target.pathname !== current.pathname ||
    target.username ||
    target.password ||
    target.hash ||
    target.href === current.href ||
    params.length !== 1 ||
    params[0][0] !== "_rsc" ||
    !/^[A-Za-z0-9_-]{0,128}$/.test(params[0][1])
  )
    return null;
  return target;
}

/** Single anonymous RSC policy probe; kept separate from HTML timing samples. */
export async function verifyRscPolicy(origin, path) {
  let url = new URL(path, origin);
  url.searchParams.set("_rsc", "");
  const signal = AbortSignal.timeout(30_000);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      headers: { RSC: "1" },
      redirect: "manual",
      signal,
    });
    const correction = attempt === 0 ? rscCorrection(response, url) : null;
    if (correction) {
      await response.body?.cancel();
      url = correction;
      continue;
    }
    if (
      response.status !== 200 ||
      !/^text\/x-component(?:\s*;|$)/i.test(
        response.headers.get("content-type") ?? "",
      )
    ) {
      await response.body?.cancel();
      throw new Error(
        `${path}: expected HTTP 200 RSC, received ${response.status}; check canonical route and Next.js compatibility`,
      );
    }
    const cacheHeaders = Object.fromEntries(
      CACHE_HEADERS.map((name) => [name, response.headers.get(name)]),
    );
    try {
      assertNoStorePolicy(cacheHeaders, `${path} (RSC)`);
    } catch (error) {
      await response.body?.cancel();
      throw error;
    }
    let bytes = 0;
    if (response.body) {
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > MAX_HTML_BYTES)
          throw new Error(`${path}: RSC exceeded the 32 MiB measurement limit`);
      }
    }
    if (!bytes) throw new Error(`${path}: empty RSC response`);
    return {
      status: response.status,
      decodedRscBytes: bytes,
      cacheHeaders,
      corrected: attempt === 1,
    };
  }
}

export function summarize(samples) {
  if (!samples.length) throw new Error("No samples");
  const stats = (key) => {
    const sorted = samples.map((item) => item[key]).sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return {
      median: round(
        sorted.length % 2
          ? sorted[middle]
          : (sorted[middle - 1] + sorted[middle]) / 2,
      ),
      p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    };
  };
  return {
    ttfbMs: stats("ttfbMs"),
    totalMs: stats("totalMs"),
    decodedHtmlBytes: stats("decodedHtmlBytes"),
  };
}

export async function collect(options) {
  const cases = [];
  for (const path of options.paths) {
    const warmup = [];
    const samples = [];
    for (let i = 0; i < options.warmup + options.samples; i++) {
      const result = await measurePage(options.origin, path);
      if (options.requireNoStore)
        assertNoStorePolicy(result.cacheHeaders, path);
      (i < options.warmup ? warmup : samples).push(result);
      if (i + 1 < options.warmup + options.samples)
        await delay(options.delayMs);
    }
    const rsc = options.verifyRsc
      ? await verifyRscPolicy(options.origin, path)
      : undefined;
    cases.push({
      path,
      warmup,
      samples,
      summary: summarize(samples),
      ...(rsc ? { rsc } : {}),
    });
    await delay(options.delayMs);
  }
  return {
    benchmark: "proti-published-http-v1",
    capturedAt: new Date().toISOString(),
    nodeVersion: process.version,
    origin: options.origin,
    samplesPerPath: options.samples,
    warmupPerPath: options.warmup,
    delayMs: options.delayMs,
    ...(options.requireNoStore ? { requiredNoStore: true } : {}),
    ...(options.verifyRsc ? { verifiedRsc: true } : {}),
    note: "Sequential client-observed HTTP timings; decoded HTML bytes are not wire transfer bytes. Warmup is not a guaranteed cold cache. Small-sample p95 is descriptive only.",
    cases,
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) return console.log(USAGE);
  const options = parseArguments(args);
  const report = await collect(options);
  console.table(
    report.cases.map(({ path, summary }) => ({
      path,
      ttfbMedianMs: summary.ttfbMs.median,
      ttfbP95Ms: summary.ttfbMs.p95,
      totalMedianMs: summary.totalMs.median,
      totalP95Ms: summary.totalMs.p95,
      decodedHtmlBytesMedian: summary.decodedHtmlBytes.median,
    })),
  );
  if (options.jsonOut) {
    await writeFile(options.jsonOut, JSON.stringify(report, null, 2) + "\n", {
      flag: "wx",
    });
    console.log(`Saved ${options.jsonOut}`);
  }
  if (options.requireNoStore)
    console.log(
      "All sampled HTML responses passed the no-store policy check (visible headers only).",
    );
  if (options.verifyRsc)
    console.log(
      "All sampled RSC responses passed the no-store policy check (visible headers only).",
    );
  console.log(report.note);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(`Published baseline failed: ${error.message}`);
    process.exitCode = 1;
  });
}
