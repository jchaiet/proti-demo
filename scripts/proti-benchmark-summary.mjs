#!/usr/bin/env node

/**
 * Summarize Proti's paired prepared-search scale benchmark.
 * Usage: node scripts/proti-benchmark-summary.mjs <report.json> > summary.md
 *
 * Supported schema: proti-search-prepared-scale-v1.
 * Reads only; emits Markdown to stdout. Never changes the input file.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { createHash } from "node:crypto";

const VARIANTS = ["cold", "warm", "bypass"];
const CACHE_STATUSES = new Set(["miss", "hit", "bypass", "oversize"]);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    min: sorted[0],
    p50: median(sorted),
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    max: sorted.at(-1),
  };
}

function counts(values) {
  const result = new Map();
  for (const value of values) result.set(value, (result.get(value) ?? 0) + 1);
  return result;
}

function formatCounts(values) {
  return [...counts(values)]
    .map(([key, count]) => `${key}:${count}`)
    .join(", ");
}

function fmt(number) {
  return number.toFixed(2);
}

function reduction(candidate, baseline) {
  return baseline === 0 ? null : (1 - candidate / baseline) * 100;
}

function pct(number) {
  return number === null ? "n/a" : `${number.toFixed(1)}%`;
}

function cell(value) {
  return String(value)
    .replace(/[\r\n]+/g, " ")
    .replaceAll("|", "\\|");
}

function summaryLine(values) {
  return `| ${values.map(cell).join(" | ")} |`;
}

function validate(report) {
  requireValue(
    report?.benchmark === "proti-search-prepared-scale-v1",
    "Unsupported benchmark schema; expected proti-search-prepared-scale-v1.",
  );
  requireValue(
    report.completed === true,
    "Report is not marked completed; refusing to summarize it as a completed run.",
  );
  requireValue(
    Number.isInteger(report.samplesPerCase) && report.samplesPerCase > 0,
    "Invalid samplesPerCase.",
  );
  requireValue(
    Array.isArray(report.datasetSizes) &&
      report.datasetSizes.length > 0 &&
      report.datasetSizes.every((size) => Number.isInteger(size) && size > 0) &&
      new Set(report.datasetSizes).size === report.datasetSizes.length,
    "Invalid datasetSizes.",
  );
  requireValue(
    Array.isArray(report.cases) && report.cases.length > 0,
    "Missing cases.",
  );
  const keys = new Set();
  const scenarioSets = new Map(
    report.datasetSizes.map((size) => [size, new Set()]),
  );
  const result = report.cases.map((entry, index) => {
    const label = `case ${index + 1}`;
    requireValue(
      scenarioSets.has(entry.documents) &&
        typeof entry.scenario === "string" &&
        entry.scenario.length > 0,
      `${label}: invalid dataset or scenario.`,
    );
    const key = JSON.stringify([entry.documents, entry.scenario]);
    requireValue(!keys.has(key), `${label}: duplicate dataset/scenario.`);
    keys.add(key);
    scenarioSets.get(entry.documents).add(entry.scenario);
    for (const name of ["sourceJsonBytes", "matches", "page", "returned"]) {
      requireValue(
        Number.isInteger(entry[name]) && entry[name] >= 0,
        `${label}: invalid ${name}.`,
      );
    }
    const variants = {};
    for (const variant of VARIANTS) {
      const source = entry[variant];
      const prefix = `${label} (${entry.documents}/${entry.scenario}/${variant})`;
      requireValue(
        Array.isArray(source?.samples) &&
          source.samples.length === report.samplesPerCase,
        `${prefix}: incorrect sample count.`,
      );
      const status = source.samples.map((sample) => sample.preparedCacheStatus);
      requireValue(
        status.every((value) => CACHE_STATUSES.has(value)),
        `${prefix}: unknown cache status.`,
      );
      requireValue(
        Array.isArray(source.cacheStatuses) &&
          source.cacheStatuses.length === status.length &&
          source.cacheStatuses.every((value, i) => value === status[i]),
        `${prefix}: cacheStatuses disagree with raw samples.`,
      );
      const stages = Object.keys(source.samples[0].stagesMs ?? {}).sort();
      requireValue(stages.includes("indexMs"), `${prefix}: missing indexMs.`);
      for (const sample of source.samples) {
        requireValue(
          isNumber(sample.wallMs) &&
            isNumber(sample.heapBeforeBytes) &&
            isNumber(sample.heapAfterBytes),
          `${prefix}: invalid timing or heap value.`,
        );
        requireValue(
          JSON.stringify(Object.keys(sample.stagesMs ?? {}).sort()) ===
            JSON.stringify(stages) &&
            stages.every((stage) => isNumber(sample.stagesMs[stage])),
          `${prefix}: invalid stage timings.`,
        );
      }
      const wall = stats(source.samples.map((sample) => sample.wallMs));
      const stagesMs = Object.fromEntries(
        stages.map((stage) => [
          stage,
          stats(source.samples.map((sample) => sample.stagesMs[stage])),
        ]),
      );
      // Check the supplied wall summaries against raw observations, allowing rounding.
      for (const stat of Object.keys(wall)) {
        requireValue(
          isNumber(source.wallMs?.[stat]) &&
            Math.abs(source.wallMs[stat] - wall[stat]) <= 0.011,
          `${prefix}: reported ${stat} does not match raw wall samples.`,
        );
      }
      variants[variant] = { wall, stagesMs, status };
    }
    return { ...entry, variants };
  });
  const expectedScenarios = [
    ...scenarioSets.get(report.datasetSizes[0]),
  ].sort();
  requireValue(
    expectedScenarios.length > 0 &&
      [...scenarioSets.values()].every(
        (set) =>
          JSON.stringify([...set].sort()) === JSON.stringify(expectedScenarios),
      ),
    "Missing or inconsistent scenarios between dataset sizes.",
  );
  return result;
}

function render(report, cases, inputPath, raw) {
  const lines = [
    "# Proti — Prepared Search Scale Benchmark Summary",
    "",
    `- Source: ${basename(inputPath)}`,
    `- SHA-256: ${createHash("sha256").update(raw).digest("hex")}`,
    `- Benchmark: ${report.benchmark}; captured: ${report.capturedAt ?? "unknown"}`,
    `- Environment: Node ${report.nodeVersion ?? "unknown"}, ${report.platform ?? "unknown"}/${report.arch ?? "unknown"}, parallelism ${report.availableParallelism ?? "unknown"}`,
    `- Report completed: ${report.completed}; cases: ${cases.length}; variants per case: 3; samples per variant: ${report.samplesPerCase}; total measured samples: ${cases.length * 3 * report.samplesPerCase}; warmups: ${report.warmups ?? "unknown"}`,
    `- Dataset sizes: ${report.datasetSizes.join(", ")}`,
    `- Methodology from source: ${report.note ?? "Not provided."}`,
    "",
    "## Validation and interpretation",
    "",
    "- Validated unique dataset/scenario pairs, identical scenario coverage across sizes, expected sample counts, finite timings, cache-status arrays and wall summary consistency.",
    "- Completion indicates the benchmark finished; the JSON has no independent per-response equality flags or response bodies. Do not infer response parity from this summary alone; use the actual test pass/fail evidence separately.",
    "- All timings below are recomputed from raw samples: p50 is median, p95 is nearest rank, and max is the largest sample. With fewer than 20 samples, nearest-rank p95 equals max.",
    "- Dataset aggregates are medians of per-scenario medians (not pooled latency percentiles). Positive reduction means lower latency than bypass. Compare only paired variants in this report.",
    "- This is a synthetic no-network benchmark; no production throughput, retained-heap or freshness guarantee. Heap snapshots are GC-sensitive.",
    "",
    "## Dataset summary",
    "",
    "| Docs | Cases | Cold p50 ms | Warm p50 ms | Bypass p50 ms | Warm reduction % | Cold reduction % | Warm statuses | Cold statuses | Bypass statuses |",
    "|---:|---:|---:|---:|---:|---:|---:|---|---|---|",
  ];
  for (const size of report.datasetSizes) {
    const group = cases.filter((item) => item.documents === size);
    const values = VARIANTS.map((variant) =>
      median(group.map((item) => item.variants[variant].wall.p50)),
    );
    const [cold, warm, bypass] = values;
    lines.push(
      summaryLine([
        size,
        group.length,
        fmt(cold),
        fmt(warm),
        fmt(bypass),
        pct(reduction(warm, bypass)),
        pct(reduction(cold, bypass)),
        ...["warm", "cold", "bypass"].map((variant) =>
          formatCounts(group.flatMap((item) => item.variants[variant].status)),
        ),
      ]),
    );
  }
  lines.push(
    "",
    "## Hit-only comparison",
    "",
    "| Docs | Hit cases | Warm p50 ms | Matched bypass p50 ms | Warm reduction % |",
    "|---:|---:|---:|---:|---:|",
  );
  for (const size of report.datasetSizes) {
    const group = cases.filter(
      (item) =>
        item.documents === size &&
        item.variants.warm.status.every((value) => value === "hit"),
    );
    if (!group.length) {
      lines.push(summaryLine([size, 0, "n/a", "n/a", "n/a"]));
      continue;
    }
    const warm = median(group.map((item) => item.variants.warm.wall.p50));
    const bypass = median(group.map((item) => item.variants.bypass.wall.p50));
    lines.push(
      summaryLine([
        size,
        group.length,
        fmt(warm),
        fmt(bypass),
        pct(reduction(warm, bypass)),
      ]),
    );
  }
  lines.push(
    "",
    "## All paired scenarios",
    "",
    `Wall timings are p50/p95 (ms); n = ${report.samplesPerCase} per variant.${report.samplesPerCase < 20 ? " For this report p95 is also max." : ""} Index timing is p50 (ms) and includes preparation when applicable, matching and assembly. Status counts are from measured samples.`,
    "",
    "| Docs | Scenario | Source bytes | Matches/page/returned | Cold wall | Warm wall | Bypass wall | Warm reduction % | Index p50 C/W/B | Cold status | Warm status | Bypass status |",
    "|---:|---|---:|---|---|---|---|---:|---|---|---|---|",
  );
  for (const item of cases) {
    const { variants } = item;
    const wall = (variant) =>
      `${fmt(variants[variant].wall.p50)}/${fmt(variants[variant].wall.p95)}`;
    lines.push(
      summaryLine([
        item.documents,
        item.scenario,
        item.sourceJsonBytes,
        `${item.matches}/${item.page}/${item.returned}`,
        ...VARIANTS.map(wall),
        pct(reduction(variants.warm.wall.p50, variants.bypass.wall.p50)),
        VARIANTS.map((variant) =>
          fmt(variants[variant].stagesMs.indexMs.p50),
        ).join("/"),
        ...VARIANTS.map((variant) => formatCounts(variants[variant].status)),
      ]),
    );
  }

  const oversize = cases.filter((item) =>
    VARIANTS.some((variant) =>
      item.variants[variant].status.includes("oversize"),
    ),
  );
  const anomalies = cases.flatMap((item) =>
    VARIANTS.flatMap((variant) => {
      const expected =
        variant === "bypass"
          ? new Set(["bypass"])
          : variant === "cold"
            ? new Set(["miss", "oversize"])
            : new Set(["hit", "oversize"]);
      const unexpected = item.variants[variant].status.some(
        (status) => !expected.has(status),
      );
      return unexpected
        ? [
            `${item.documents}/${item.scenario}/${variant}: ${formatCounts(item.variants[variant].status)}`,
          ]
        : [];
    }),
  );
  const comparisons = cases.map((item) => ({
    label: `${item.documents}/${item.scenario}`,
    warmP50: reduction(
      item.variants.warm.wall.p50,
      item.variants.bypass.wall.p50,
    ),
    warmP95: reduction(
      item.variants.warm.wall.p95,
      item.variants.bypass.wall.p95,
    ),
    coldP50: reduction(
      item.variants.cold.wall.p50,
      item.variants.bypass.wall.p50,
    ),
  }));
  lines.push(
    "",
    "## Observations and anomalies",
    "",
    `- Cache status outside conventional cold=miss/oversize, warm=hit/oversize, bypass=bypass: ${anomalies.length ? anomalies.join("; ") : "none"}.`,
    `- Oversize cases (${oversize.length}): ${oversize.map((item) => `${item.documents}/${item.scenario}`).join("; ") || "none"}.`,
  );
  for (const [key, label] of [
    ["warmP50", "Warm p50"],
    ["warmP95", "Warm p95"],
    ["coldP50", "Cold p50"],
  ]) {
    const slower = comparisons
      .filter((item) => item[key] !== null && item[key] < 0)
      .sort((a, b) => a[key] - b[key]);
    lines.push(
      `- ${label} slower than paired bypass: ${slower.length}/${cases.length}${
        slower.length
          ? `; worst five: ${slower
              .slice(0, 5)
              .map((item) => `${item.label} (${pct(item[key])} reduction)`)
              .join("; ")}`
          : ""
      }.`,
    );
  }
  lines.push(
    "",
    "## Stage timing rollup",
    "",
    "Median of scenario p50s in milliseconds. Values ordered cold/warm/bypass. No stage timings are summed.",
    "",
    "| Docs | Stage | C/W/B p50 ms |",
    "|---:|---|---|",
  );
  const stages = Object.keys(cases[0].variants.cold.stagesMs);
  for (const size of report.datasetSizes) {
    const group = cases.filter((item) => item.documents === size);
    for (const stage of stages) {
      if (
        group.every((item) =>
          VARIANTS.every((variant) => item.variants[variant].stagesMs[stage]),
        )
      ) {
        lines.push(
          summaryLine([
            size,
            stage,
            VARIANTS.map((variant) =>
              fmt(
                median(
                  group.map(
                    (item) => item.variants[variant].stagesMs[stage].p50,
                  ),
                ),
              ),
            ).join("/"),
          ]),
        );
      }
    }
  }
  lines.push(
    "",
    "## Next gate",
    "",
    "Review actual project test pass/fail separately. If correctness and paired comparisons are acceptable, evaluate representative HTTP Search in B.3 before claiming deployment or production capacity.",
    "",
  );
  return lines.join("\n");
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(
      "Usage: node scripts/proti-benchmark-summary.mjs <report.json> > summary.md",
    );
  } else {
    requireValue(
      args.length === 1,
      "Usage: node scripts/proti-benchmark-summary.mjs <report.json> > summary.md",
    );
    const raw = readFileSync(args[0]);
    const report = JSON.parse(raw.toString("utf8"));
    const cases = validate(report);
    process.stdout.write(render(report, cases, args[0], raw));
  }
} catch (error) {
  console.error(`Benchmark summary failed: ${error.message}`);
  process.exitCode = 1;
}
