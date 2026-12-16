#!/usr/bin/env node
/** Bounded, local-only, read-only HTTP benchmark. No browser or CMS writes. */
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import {
  assertNoStorePolicy,
  parseArguments as parsePublishedArguments,
} from "./published-performance-baseline.mjs";

const LEVELS = [1, 5, 10];
const WARMUP = 2;
const PAUSE_MS = 1000;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 32 * 1024 * 1024;
const CACHE_HEADERS = [
  "cache-control",
  "cdn-cache-control",
  "vercel-cdn-cache-control",
  "age",
  "x-nextjs-cache",
  "x-vercel-cache",
];
const USAGE = `Usage: node web/scripts/published-concurrency-baseline.mjs
  --base-url http://localhost:3000 --path / [--path /search ...]
  [--samples 20] [--json-out PATH]
Only loopback HTTP origins; 1–4 canonical public HTML paths.
Fixed stages: 1, 5, 10 concurrent GETs; 10–30 measured requests per stage.
Two preflight/warmup requests per path; no redirects, credentials, API calls or writes.
Stops scheduling on any failed response; saves partial results and exits nonzero.`;

export function parseArguments(args) {
  const forwarded = [];
  let samples = 20;
  let seenSamples = false;
  for (let i = 0; i < args.length; i++) {
    const name = args[i];
    if (!["--base-url", "--path", "--samples", "--json-out"].includes(name))
      throw new Error(`Unknown option: ${name}`);
    const value = args[++i];
    if (!value || value.startsWith("--"))
      throw new Error(`Missing value for ${name}`);
    if (name === "--samples") {
      if (
        seenSamples ||
        !/^\d+$/.test(value) ||
        Number(value) < 10 ||
        Number(value) > 30
      )
        throw new Error(
          "--samples must be supplied at most once and be an integer from 10 to 30",
        );
      seenSamples = true;
      samples = Number(value);
    } else forwarded.push(name, value);
  }
  const { origin, paths, jsonOut } = parsePublishedArguments(forwarded);
  const base = new URL(origin);
  if (
    base.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
  )
    throw new Error("Use a loopback HTTP origin only");
  if (paths.length > 4) throw new Error("Provide at most four paths");
  // Keep this first baseline limited to ordinary public slug routes. No encoded
  // paths, file extensions or internal/preview/admin routes.
  for (const path of paths) {
    if (
      !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/.test(path) ||
      /(?:^|\/)(?:api|_next|visual-fixtures|preview|draft-mode|studio|admin)(?:\/|$)/i.test(
        path,
      )
    )
      throw new Error(`Not a supported public page pathname: ${path}`);
  }
  return { origin, paths, samples, jsonOut };
}

const round = (n) => Math.round(n * 10) / 10;
export function distribution(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    min: round(sorted[0]),
    median: round(
      sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    ),
    p95: round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
    p99: round(sorted[Math.ceil(sorted.length * 0.99) - 1]),
    max: round(sorted.at(-1)),
  };
}

export async function measurePage(origin, path, timeoutMs = TIMEOUT_MS) {
  const start = performance.now();
  const signal = AbortSignal.timeout(timeoutMs);
  let status = null;
  let ttfbMs = null;
  let decodedHtmlBytes = 0;
  let cacheHeaders = null;
  let retryAfter = null;
  const result = (error = null) => ({
    ok: error === null,
    error,
    status,
    ttfbMs,
    totalMs: performance.now() - start,
    decodedHtmlBytes,
    cacheHeaders,
    retryAfter,
  });
  try {
    const response = await fetch(new URL(path, origin), {
      method: "GET",
      headers: { Accept: "text/html" },
      credentials: "omit",
      redirect: "manual",
      signal,
    });
    ttfbMs = performance.now() - start;
    status = response.status;
    cacheHeaders = Object.fromEntries(
      CACHE_HEADERS.map((name) => [name, response.headers.get(name)]),
    );
    const retry = response.headers.get("retry-after");
    if (retry && /^\d{1,9}$/.test(retry)) retryAfter = Number(retry);
    let error = null;
    if (status !== 200) error = "http-status";
    else if (
      !/^text\/html(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")
    )
      error = "content-type";
    else {
      try {
        assertNoStorePolicy(cacheHeaders, path);
      } catch {
        error = "cache-policy";
      }
    }
    if (error) {
      await response.body?.cancel();
      return result(error);
    }
    if (response.body) {
      for await (const chunk of response.body) {
        decodedHtmlBytes += chunk.byteLength;
        if (decodedHtmlBytes > MAX_BYTES) return result("body-limit");
      }
    }
    return result(decodedHtmlBytes ? null : "empty-body");
  } catch {
    return result(signal.aborted ? "timeout" : "network-or-body");
  }
}

/** Fixed work, closed loop: one in-flight request per worker. */
export async function runStage(request, concurrency, planned) {
  let next = 0;
  let stopped = false;
  const samples = [];
  const start = performance.now();
  async function worker() {
    while (!stopped && next < planned) {
      const id = ++next;
      const sample = await request();
      if (!sample.ok) stopped = true;
      samples.push({ id, ...sample });
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const elapsedMs = performance.now() - start;
  const successes = samples.filter((s) => s.ok);
  const failed = samples.length - successes.length;
  const statuses = {};
  const errors = {};
  for (const sample of samples) {
    const key = String(sample.status ?? "no-response");
    statuses[key] = (statuses[key] ?? 0) + 1;
    if (!sample.ok) errors[sample.error] = (errors[sample.error] ?? 0) + 1;
  }
  return {
    concurrency,
    planned,
    attempted: samples.length,
    succeeded: successes.length,
    failed,
    skipped: planned - samples.length,
    elapsedMs: round(elapsedMs),
    attemptedRps: round((samples.length * 1000) / Math.max(elapsedMs, 0.001)),
    successfulRps: round(
      (successes.length * 1000) / Math.max(elapsedMs, 0.001),
    ),
    errorPercent: round((100 * failed) / Math.max(samples.length, 1)),
    statuses,
    errors,
    ttfbMs: distribution(successes.map((s) => s.ttfbMs)),
    totalMs: distribution(successes.map((s) => s.totalMs)),
    decodedHtmlBytes: distribution(successes.map((s) => s.decodedHtmlBytes)),
    samples: samples
      .sort((a, b) => a.id - b.id)
      .map((s) => ({
        ...s,
        ttfbMs: s.ttfbMs === null ? null : round(s.ttfbMs),
        totalMs: round(s.totalMs),
      })),
  };
}

export async function collect(
  options,
  { request = measurePage, pause = delay } = {},
) {
  const cases = [];
  let stopped = false;
  for (const path of options.paths) {
    const entry = { path, warmup: [], stages: [] };
    cases.push(entry);
    const call = () => request(options.origin, path);
    for (let i = 0; i < WARMUP; i++) {
      const sample = await call();
      entry.warmup.push(sample);
      if (!sample.ok) {
        stopped = true;
        break;
      }
    }
    if (stopped) break;
    for (const concurrency of LEVELS) {
      await pause(PAUSE_MS);
      const stage = await runStage(call, concurrency, options.samples);
      entry.stages.push(stage);
      if (stage.failed) {
        stopped = true;
        break;
      }
    }
    if (stopped) break;
  }
  return {
    benchmark: "proti-published-concurrency-v1",
    capturedAt: new Date().toISOString(),
    nodeVersion: process.version,
    origin: options.origin,
    paths: options.paths,
    concurrencyLevels: LEVELS,
    samplesPerStage: options.samples,
    warmupPerPath: WARMUP,
    pauseMs: PAUSE_MS,
    timeoutMs: TIMEOUT_MS,
    requiredNoStore: true,
    completed: !stopped,
    cases,
    note: "Loopback closed-loop HTTP GETs; no browser, retries, cache clearing or writes. Warmup does not guarantee warm/cold cache. Percentiles describe successful samples only; at 20 samples p99 is the maximum. RPS excludes warmup and stage pauses. Decoded HTML is not wire transfer. Client and server share hardware; no production capacity or SLO claim.",
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "-h"].includes(args[0]))
    return console.log(USAGE);
  const options = parseArguments(args);
  // Refuse to overwrite an existing report before sending any requests.
  const output = options.jsonOut ? await open(options.jsonOut, "wx") : null;
  try {
    const report = await collect(options);
    console.table(
      report.cases.flatMap(({ path, stages }) =>
        stages.map((s) => ({
          path,
          concurrency: s.concurrency,
          attempted: s.attempted,
          failed: s.failed,
          rps: s.successfulRps,
          ttfbP95Ms: s.ttfbMs?.p95,
          medianMs: s.totalMs?.median,
          p95Ms: s.totalMs?.p95,
          p99Ms: s.totalMs?.p99,
        })),
      ),
    );
    if (output) {
      await output.writeFile(JSON.stringify(report, null, 2) + "\n");
      console.log(`Saved ${options.jsonOut}`);
    }
    if (!report.completed) {
      console.error(
        "Stopped after a failed request; inspect warmup/stage samples. No automatic retries.",
      );
      process.exitCode = 1;
    }
    console.log(report.note);
  } finally {
    await output?.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(`Concurrency baseline failed: ${error.message}`);
    process.exitCode = 1;
  });
}
