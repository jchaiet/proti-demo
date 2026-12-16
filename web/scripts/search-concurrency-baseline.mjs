#!/usr/bin/env node
/** Bounded, read-only local Search API benchmark. Requires the 3F.1 scripts. */
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { distribution } from "./published-concurrency-baseline.mjs";
import { assertNoStorePolicy } from "./published-performance-baseline.mjs";

const LEVELS = [1, 5, 10];
const PAUSE_MS = 1000;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 4 * 1024 * 1024;
const PAGE_SIZE = 12;
const round = (n) => Math.round(n * 10) / 10;
const USAGE = `Usage: node web/scripts/search-concurrency-baseline.mjs
  --base-url http://localhost:3000 --locale en-us --term first --second-term widget
  [--missing-term proti-benchmark-no-match-7f3a] [--samples 20] [--json-out PATH]
Loopback HTTP only. GET /api/search only. Public terms, no credentials or redirects.
Samples per stage: 12, 16 or 20 (default 20). Concurrency: 1, 5, 10.
Four preflight requests; repeated and mixed workloads; maximum 124 requests.
Stops on errors including 429; no retries; output must not already exist.`;

export function parseArguments(args) {
  const allowed = new Set([
    "base-url",
    "locale",
    "term",
    "second-term",
    "missing-term",
    "samples",
    "json-out",
  ]);
  const values = {};
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const key = flag.slice(2);
    if (
      !flag.startsWith("--") ||
      !allowed.has(key) ||
      Object.hasOwn(values, key)
    )
      throw new Error(`Unknown or repeated option: ${flag}`);
    const value = args[++i];
    if (!value || value.startsWith("--"))
      throw new Error(`Missing value for ${flag}`);
    values[key] = value;
  }
  if (!values["base-url"]) throw new Error("--base-url is required");
  const base = new URL(values["base-url"]);
  if (
    base.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  )
    throw new Error("Use a loopback HTTP origin only");
  const locale = values.locale;
  if (!locale || !/^[a-z]{2,3}-[a-z]{2}$/.test(locale))
    throw new Error("Supply a canonical --locale, e.g. en-us");
  const term = values.term?.trim();
  const second = values["second-term"]?.trim();
  const missing = (
    values["missing-term"] ?? "proti-benchmark-no-match-7f3a"
  ).trim();
  const terms = [term, second, `${term} ${second}`, missing];
  if (
    terms.some(
      (t) => !t || t.length > 200 || /[\u0000-\u001f\u007f]/.test(t),
    ) ||
    new Set(terms.map((t) => t.toLowerCase())).size !== 4
  )
    throw new Error(
      "Supply distinct nonempty public terms, including combined query, of at most 200 characters",
    );
  const sampleText = values.samples ?? "20";
  if (!["12", "16", "20"].includes(sampleText))
    throw new Error("--samples must be 12, 16 or 20");
  const queries = [
    "primary",
    "secondary",
    "multi-token",
    "expected-no-match",
  ].map((label, i) => ({ label, term: terms[i] }));
  return {
    origin: base.origin,
    locale,
    queries,
    samples: Number(sampleText),
    jsonOut: values["json-out"],
  };
}

export function validatePayload(payload, query, locale) {
  const nonnegative = (n) => Number.isSafeInteger(n) && n >= 0;
  if (
    !payload ||
    payload.query !== query ||
    payload.locale !== locale ||
    payload.page !== 1 ||
    payload.pageSize !== PAGE_SIZE ||
    payload.sort !== "relevance" ||
    !nonnegative(payload.total) ||
    payload.totalPages !== Math.ceil(payload.total / PAGE_SIZE) ||
    !Array.isArray(payload.results) ||
    payload.results.length !== Math.min(payload.total, PAGE_SIZE) ||
    !Array.isArray(payload.facets?.types) ||
    !Array.isArray(payload.facets?.taxonomy) ||
    !Array.isArray(payload.filters?.types) ||
    payload.filters.types.length !== 2 ||
    !["page", "blog"].every((t) => payload.filters.types.includes(t)) ||
    !Array.isArray(payload.filters.taxonomy) ||
    payload.filters.taxonomy.length !== 0 ||
    payload.filters.taxonomyMatch !== "any" ||
    payload.results.some(
      (r) =>
        !r ||
        typeof r.id !== "string" ||
        !r.id ||
        !["page", "blog"].includes(r.type) ||
        typeof r.title !== "string" ||
        typeof r.href !== "string" ||
        !r.href,
    )
  )
    throw new Error("Search response contract mismatch");
  return {
    locale: payload.locale,
    total: payload.total,
    totalPages: payload.totalPages,
    page: payload.page,
    returned: payload.results.length,
  };
}

export async function measureSearch(
  origin,
  locale,
  query,
  timeoutMs = TIMEOUT_MS,
) {
  const url = new URL("/api/search", origin);
  url.search = new URLSearchParams({
    q: query.term,
    locale,
    page: "1",
    pageSize: String(PAGE_SIZE),
    sort: "relevance",
  }).toString();
  const start = performance.now();
  const signal = AbortSignal.timeout(timeoutMs);
  let status = null,
    ttfbMs = null,
    decodedJsonBytes = 0,
    cacheHeaders = null,
    retryAfter = null,
    search = null;
  const result = (error = null) => ({
    label: query.label,
    ok: error === null,
    error,
    status,
    ttfbMs,
    totalMs: performance.now() - start,
    decodedJsonBytes,
    cacheHeaders,
    retryAfter,
    search,
  });
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "omit",
      redirect: "manual",
      signal,
    });
    ttfbMs = performance.now() - start;
    status = response.status;
    cacheHeaders = Object.fromEntries(
      ["cache-control", "cdn-cache-control", "vercel-cdn-cache-control"].map(
        (name) => [name, response.headers.get(name)],
      ),
    );
    retryAfter = response.headers.get("retry-after");
    // Only store numeric retry seconds, not arbitrary response text.
    retryAfter =
      retryAfter && /^\d{1,9}$/.test(retryAfter) ? Number(retryAfter) : null;
    let error = null;
    if (status !== 200) error = "http-status";
    else if (
      !/^application\/json(?:\s*;|$)/i.test(
        response.headers.get("content-type") ?? "",
      )
    )
      error = "content-type";
    else {
      try {
        assertNoStorePolicy(cacheHeaders, "/api/search");
      } catch {
        error = "cache-policy";
      }
    }
    if (error) {
      await response.body?.cancel();
      return result(error);
    }
    const chunks = [];
    if (response.body)
      for await (const chunk of response.body) {
        decodedJsonBytes += chunk.byteLength;
        if (decodedJsonBytes > MAX_BYTES) return result("body-limit");
        chunks.push(Buffer.from(chunk));
      }
    let payload;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return result("invalid-json");
    }
    try {
      search = validatePayload(payload, query.term, locale);
    } catch {
      return result("search-contract");
    }
    return result();
  } catch {
    return result(signal.aborted ? "timeout" : "network-or-body");
  }
}

export async function runStage(request, queries, concurrency, planned) {
  let next = 0,
    stopped = false;
  const samples = [];
  const start = performance.now();
  async function worker() {
    while (!stopped && next < planned) {
      const index = next++;
      const sample = await request(queries[index % queries.length]);
      if (!sample.ok) stopped = true;
      samples.push({ id: index + 1, ...sample });
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const elapsed = performance.now() - start;
  const successes = samples.filter((s) => s.ok);
  const statuses = {},
    errors = {};
  for (const s of samples) {
    const key = String(s.status ?? "no-response");
    statuses[key] = (statuses[key] ?? 0) + 1;
    if (!s.ok) errors[s.error] = (errors[s.error] ?? 0) + 1;
  }
  const stats = (entries) => ({
    succeeded: entries.length,
    ttfbMs: distribution(entries.map((s) => s.ttfbMs)),
    totalMs: distribution(entries.map((s) => s.totalMs)),
    decodedJsonBytes: distribution(entries.map((s) => s.decodedJsonBytes)),
    resultTotals: [...new Set(entries.map((s) => s.search.total))].sort(
      (a, b) => a - b,
    ),
  });
  return {
    concurrency,
    planned,
    attempted: samples.length,
    failed: samples.length - successes.length,
    skipped: planned - samples.length,
    elapsedMs: round(elapsed),
    successfulRps: round((successes.length * 1000) / Math.max(elapsed, 0.001)),
    statuses,
    errors,
    ...stats(successes),
    byQuery: Object.fromEntries(
      queries.map((q) => [
        q.label,
        stats(successes.filter((s) => s.label === q.label)),
      ]),
    ),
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
  { request = measureSearch, pause = delay } = {},
) {
  const preflight = [],
    cases = [],
    warnings = [];
  const call = (q) => request(options.origin, options.locale, q);
  let stopped = false;
  for (const q of options.queries) {
    const sample = await call(q);
    preflight.push(sample);
    if (!sample.ok) {
      stopped = true;
      break;
    }
    if (
      q.label === "expected-no-match"
        ? sample.search.total !== 0
        : sample.search.total === 0
    )
      warnings.push(
        `${q.label}: result count differs from expected workload coverage (${sample.search.total})`,
      );
  }
  if (!stopped)
    for (const [name, queries] of [
      ["repeated", [options.queries[0]]],
      ["mixed", options.queries],
    ]) {
      const entry = { name, stages: [] };
      cases.push(entry);
      for (const concurrency of LEVELS) {
        await pause(PAUSE_MS);
        const stage = await runStage(
          call,
          queries,
          concurrency,
          options.samples,
        );
        entry.stages.push(stage);
        for (const q of queries) {
          const expected = preflight.find((s) => s.label === q.label).search
            .total;
          if (stage.byQuery[q.label].resultTotals.some((n) => n !== expected))
            warnings.push(
              `${name}/${concurrency}/${q.label}: result count changed from preflight; check content/cache stability`,
            );
        }
        if (stage.failed) {
          stopped = true;
          break;
        }
      }
      if (stopped) break;
    }
  return {
    benchmark: "proti-search-concurrency-v1",
    capturedAt: new Date().toISOString(),
    nodeVersion: process.version,
    origin: options.origin,
    locale: options.locale,
    queryLabels: options.queries.map((q) => q.label),
    pageSize: PAGE_SIZE,
    concurrencyLevels: LEVELS,
    samplesPerStage: options.samples,
    plannedRequests:
      options.queries.length + 2 * LEVELS.length * options.samples,
    pauseMs: PAUSE_MS,
    timeoutMs: TIMEOUT_MS,
    completed: !stopped,
    preflight,
    cases,
    warnings,
    note: "Loopback GETs, no retries, writes, cache clearing or credentials. Query labels/counts only; no returned documents. Mixed terms repeat; not a unique-query or cold-cache test. Percentiles from successful samples; p99 is maximum here. No production capacity or upstream-call claim.",
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "-h"].includes(args[0]))
    return console.log(USAGE);
  const options = parseArguments(args);
  const out = options.jsonOut ? await open(options.jsonOut, "wx") : null;
  try {
    const report = await collect(options);
    console.table(
      report.cases.flatMap((c) =>
        c.stages.map((s) => ({
          workload: c.name,
          concurrency: s.concurrency,
          attempted: s.attempted,
          failed: s.failed,
          rps: s.successfulRps,
          medianMs: s.totalMs?.median,
          p95Ms: s.totalMs?.p95,
          p99Ms: s.totalMs?.p99,
        })),
      ),
    );
    for (const warning of report.warnings) console.warn(warning);
    if (out) {
      await out.writeFile(JSON.stringify(report, null, 2) + "\n");
      console.log(`Saved ${options.jsonOut}`);
    }
    if (!report.completed) {
      console.error(
        "Stopped after a failed response; inspect report. No retries.",
      );
      process.exitCode = 1;
    }
    console.log(report.note);
  } finally {
    await out?.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error(`Search concurrency baseline failed: ${error.message}`);
    process.exitCode = 1;
  });
