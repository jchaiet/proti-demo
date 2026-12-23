// @vitest-environment node
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import {
  SEARCH_CONTENT_QUERY,
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "@/sanity/queries/search";
import {
  DATASET_SIZES,
  expectedResponse,
  makeDataset,
  makeScenarios,
  validateResponse,
} from "./search-dataset-scale.fixtures";
import { searchContent } from "./search";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  eligible: true,
}));
vi.mock("@/sanity/fetch", () => ({
  sanityFetch: async (query: string) => (await mocks.read(query)).data,
}));
vi.mock("@/sanity/queries/search-source", () => ({
  canCachePublishedSearchSource: async () => mocks.eligible,
  readCachedPublishedSearchSource: (query: string) => mocks.read(query),
}));
vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImagePreset: (image: unknown) => {
    if (image) throw new Error("Unexpected synthetic image");
    return undefined;
  },
  resolveSanityImageSrcSet: () => {
    throw new Error("Unexpected responsive image generation");
  },
}));

afterEach(() => {
  mocks.read.mockReset();
  mocks.eligible = true;
  vi.unstubAllEnvs();
});

let revision = 0;

function installSource(size: number) {
  const source = makeDataset(size);
  const projections = new Map([
    [SEARCH_SITE_SETTINGS_QUERY, JSON.stringify(source.site)],
    [SEARCH_CONTENT_QUERY, JSON.stringify(source.documents)],
    [SEARCH_TAXONOMY_QUERY, JSON.stringify(source.taxonomy)],
  ]);
  // Model a persistent cache read: parse a fresh projection on every request.
  // A refill changes the revision, even if the new contents are identical.
  mocks.read.mockImplementation(async (query: string) => {
    const json = projections.get(query);
    if (json === undefined) throw new Error("Unexpected source query");
    return { data: JSON.parse(json), revision: `${revision}:${query.length}` };
  });
  revision++;
  return Array.from(projections.values()).reduce(
    (bytes, json) => bytes + Buffer.byteLength(json),
    0,
  );
}

const timingKeys = [
  "parallelFetchMs",
  "indexMs",
  "scopeMs",
  "facetsMs",
  "filtersMs",
  "sortMs",
  "totalMs",
] as const;
type Timing = Record<(typeof timingKeys)[number], number>;
type CacheStatus = "miss" | "hit" | "oversize" | "bypass";
type Sample = {
  stagesMs: Timing;
  wallMs: number;
  preparedCacheStatus: CacheStatus;
  heapBeforeBytes: number;
  heapAfterBytes: number;
};

function distribution(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.ceil(sorted.length * p) - 1];
  return {
    min: sorted[0],
    p50: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1],
  };
}

function summarize(samples: Sample[]) {
  return {
    wallMs: distribution(samples.map((sample) => sample.wallMs)),
    stagesMs: Object.fromEntries(
      timingKeys.map((key) => [
        key,
        distribution(samples.map((sample) => sample.stagesMs[key])),
      ]),
    ),
    cacheStatuses: samples.map((sample) => sample.preparedCacheStatus),
    samples,
  };
}

it("preserves full search responses across cold, warm and bypassed preparation", async () => {
  vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "1");
  installSource(100);
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  for (const scenario of makeScenarios(100)) {
    revision++;
    mocks.eligible = true;
    const cold = await searchContent(scenario.options);
    const warm = await searchContent(scenario.options);
    mocks.eligible = false;
    const bypass = await searchContent(scenario.options);
    validateResponse(cold, scenario, expectedResponse(100, scenario));
    expect(warm).toEqual(cold);
    expect(bypass).toEqual(cold);
  }
  const statuses = log.mock.calls.map(
    (call) => JSON.parse(String(call[1])).preparedCacheStatus,
  );
  expect(statuses).toEqual(
    makeScenarios(100).flatMap(() => ["miss", "hit", "bypass"]),
  );
});

it.skipIf(process.env.PROTI_SEARCH_PREPARED_SCALE !== "1")(
  "compares cold preparation and warm execution at each synthetic dataset size",
  async () => {
    vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "1");
    const warmups = 2;
    const samplesPerCase = 7;
    const cases: unknown[] = [];
    let latest:
      | { stagesMs: Timing; preparedCacheStatus: CacheStatus }
      | undefined;
    const log = vi
      .spyOn(console, "info")
      .mockImplementation((label, message) => {
        if (label !== "[Proti search perf]" || typeof message !== "string")
          return;
        const value = JSON.parse(message);
        if (value.stage !== "resolver") return;
        if (
          !timingKeys.every(
            (key) =>
              typeof value[key] === "number" &&
              Number.isFinite(value[key]) &&
              value[key] >= 0,
          )
        ) {
          throw new Error("Invalid resolver timing");
        }
        latest = {
          stagesMs: Object.fromEntries(
            timingKeys.map((key) => [key, value[key]]),
          ) as Timing,
          preparedCacheStatus: value.preparedCacheStatus,
        };
      });
    try {
      for (const size of DATASET_SIZES) {
        const sourceJsonBytes = installSource(size);
        for (const scenario of makeScenarios(size)) {
          const expected = expectedResponse(size, scenario);
          async function run() {
            latest = undefined;
            const heapBeforeBytes = process.memoryUsage().heapUsed;
            const start = performance.now();
            const result = await searchContent(scenario.options);
            const wallMs = Math.round((performance.now() - start) * 100) / 100;
            const heapAfterBytes = process.memoryUsage().heapUsed;
            // Read through a function because the profiling callback is invoked by
            // the resolver, not directly in this control flow.
            const timing = readLatest();
            if (!timing) throw new Error("Missing resolver timing");
            validateResponse(result, scenario, expected);
            return {
              result,
              sample: { ...timing, wallMs, heapBeforeBytes, heapAfterBytes },
            };
          }
          function readLatest() {
            return latest;
          }
          const cold: Sample[] = [];
          const warm: Sample[] = [];
          const bypass: Sample[] = [];
          for (let i = 0; i < warmups + samplesPerCase; i++) {
            revision++;
            // Rotate baseline order to reduce systematic GC/JIT ordering bias.
            const baseline = async () => {
              mocks.eligible = false;
              const value = await run();
              expect(value.sample.preparedCacheStatus).toBe("bypass");
              mocks.eligible = true;
              return value;
            };
            const before = i % 2 === 0 ? await baseline() : undefined;
            const first = await run();
            const second = await run();
            const uncached = before ?? (await baseline());
            expect(["miss", "oversize"]).toContain(
              first.sample.preparedCacheStatus,
            );
            // Report oversize as a distinct outcome, never as a warm hit.
            expect(second.sample.preparedCacheStatus).toBe(
              first.sample.preparedCacheStatus === "oversize"
                ? "oversize"
                : "hit",
            );
            expect(second.result).toEqual(first.result);
            expect(uncached.result).toEqual(first.result);
            if (i >= warmups) {
              cold.push(first.sample);
              warm.push(second.sample);
              bypass.push(uncached.sample);
            }
          }
          cases.push({
            documents: size,
            sourceJsonBytes,
            scenario: scenario.name,
            matches: expected.total,
            page: expected.page,
            returned: expected.ids.length,
            cold: summarize(cold),
            warm: summarize(warm),
            bypass: summarize(bypass),
          });
          mocks.read.mockClear();
        }
        mocks.read.mockReset();
        console.log(
          `Prepared Search dataset size ${size}: ${makeScenarios(size).length} cases complete.`,
        );
      }
    } finally {
      log.mockRestore();
      mocks.read.mockReset();
    }
    const output = JSON.stringify(
      {
        benchmark: "proti-search-prepared-scale-v1",
        capturedAt: new Date().toISOString(),
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        availableParallelism: availableParallelism(),
        datasetSizes: DATASET_SIZES,
        warmups,
        samplesPerCase,
        completed: true,
        note: "Same deterministic scenarios as B.1; fresh JSON parses of mocked source projections on every read, real resolver/prepared cache, no network. Cold changes source revisions; warm repeats the same revision; bypass streams without retaining. indexMs includes preparation (if any), matching and assembly. No production throughput or retained-memory claim. Heap snapshots are GC-sensitive; p95=max at seven samples.",
        cases,
      },
      null,
      2,
    );
    if (process.env.PROTI_SEARCH_PREPARED_SCALE_JSON_OUT) {
      writeFileSync(
        process.env.PROTI_SEARCH_PREPARED_SCALE_JSON_OUT,
        `${output}\n`,
        { flag: "wx" },
      );
    } else {
      console.log(output);
    }
    console.log(`Prepared Search benchmark completed: ${cases.length} cases.`);
  },
  600_000,
);
