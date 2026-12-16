// @vitest-environment node
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { afterEach, it, vi } from "vitest";
import {
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_CONTENT_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "@/sanity/queries/search";
import {
  DATASET_SIZES,
  makeDataset,
  makeScenarios,
  expectedResponse,
  validateResponse,
} from "./search-dataset-scale.fixtures";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/sanity/fetch", () => ({ sanityFetch: mocks.fetch }));
vi.mock("@/sanity/queries/search-source", () => ({
  canCachePublishedSearchSource: async () => false,
  readCachedPublishedSearchSource: () => {
    throw new Error("Unexpected persistent cache read");
  },
}));
// Text-only projections: exclude image URL generation from the benchmark.
vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImagePreset: (image: unknown) => {
    if (image) throw new Error("Unexpected synthetic image");
    return undefined;
  },
  resolveSanityImageSrcSet: () => {
    throw new Error("Unexpected responsive image generation");
  },
}));
import { searchContent } from "./search";

afterEach(() => {
  mocks.fetch.mockReset();
  vi.unstubAllEnvs();
});

function installSource(source: ReturnType<typeof makeDataset>) {
  mocks.fetch.mockReset();
  mocks.fetch.mockImplementation(async (query: string) => {
    if (query === SEARCH_SITE_SETTINGS_QUERY) return source.site;
    if (query === SEARCH_CONTENT_QUERY) return source.documents;
    if (query === SEARCH_TAXONOMY_QUERY) return source.taxonomy;
    throw new Error("Unexpected Search source query");
  });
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
type TimingKey = (typeof timingKeys)[number];
type Timing = Record<TimingKey, number>;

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

it("validates the synthetic Search scenarios against the real resolver", async () => {
  vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "0");
  installSource(makeDataset(100));
  for (const scenario of makeScenarios(100)) {
    validateResponse(
      await searchContent(scenario.options),
      scenario,
      expectedResponse(100, scenario),
    );
  }
});

// No machine-specific timing assertions or large datasets in ordinary CI.
it.skipIf(process.env.PROTI_SEARCH_DATASET_SCALE !== "1")(
  "profiles the actual Search resolver from 100 to 25,000 documents",
  async () => {
    vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "1");
    const warmups = 2;
    const samplesPerCase = 7;
    const cases: unknown[] = [];
    let latest: Timing | undefined;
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
        latest = Object.fromEntries(
          timingKeys.map((key) => [key, value[key]]),
        ) as Timing;
      });
    try {
      for (const size of DATASET_SIZES) {
        const source = makeDataset(size);
        const sourceJsonBytes = Buffer.byteLength(JSON.stringify(source));
        installSource(source);
        for (const scenario of makeScenarios(size)) {
          const expected = expectedResponse(size, scenario);
          const samples: Array<{
            stagesMs: Timing;
            wallMs: number;
            heapBeforeBytes: number;
            heapAfterBytes: number;
          }> = [];
          for (let i = 0; i < warmups + samplesPerCase; i++) {
            latest = undefined;
            const heapBeforeBytes = process.memoryUsage().heapUsed;
            const start = performance.now();
            const result = await searchContent(scenario.options);
            const wallMs = Math.round((performance.now() - start) * 100) / 100;
            const heapAfterBytes = process.memoryUsage().heapUsed;
            if (!latest) throw new Error("Missing resolver timing");
            validateResponse(result, scenario, expected);
            if (i >= warmups)
              samples.push({
                stagesMs: latest,
                wallMs,
                heapBeforeBytes,
                heapAfterBytes,
              });
          }
          cases.push({
            documents: size,
            sourceJsonBytes,
            scenario: scenario.name,
            matches: expected.total,
            page: expected.page,
            returned: expected.ids.length,
            wallMs: distribution(samples.map((sample) => sample.wallMs)),
            stagesMs: Object.fromEntries(
              timingKeys.map((key) => [
                key,
                distribution(samples.map((sample) => sample.stagesMs[key])),
              ]),
            ),
            heapDeltaBytes: distribution(
              samples.map(
                (sample) => sample.heapAfterBytes - sample.heapBeforeBytes,
              ),
            ),
            samples,
          });
          // Keep the mock call history bounded and avoid retaining old sources.
          mocks.fetch.mockClear();
        }
        mocks.fetch.mockReset();
        console.log(
          `Search dataset size ${size}: ${makeScenarios(size).length} cases complete.`,
        );
      }
    } finally {
      log.mockRestore();
      mocks.fetch.mockReset();
    }
    const output = JSON.stringify(
      {
        benchmark: "proti-search-dataset-scale-v2",
        capturedAt: new Date().toISOString(),
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        availableParallelism: availableParallelism(),
        datasetSizes: DATASET_SIZES,
        warmups,
        samplesPerCase,
        completed: true,
        note: "Sequential real resolver, deterministic text-only projections, mocked source/cache/image boundaries. Timings include profiling overhead; validation and fixture generation excluded. p95 equals max at seven samples. Heap snapshots/deltas are GC-sensitive, not peak or retained memory. JSON bytes are source serialization size, not wire bytes. No network, CMS writes, API or concurrency claims.",
        cases,
      },
      null,
      2,
    );
    if (process.env.PROTI_SEARCH_DATASET_SCALE_JSON_OUT) {
      writeFileSync(
        process.env.PROTI_SEARCH_DATASET_SCALE_JSON_OUT,
        `${output}\n`,
        { flag: "wx" },
      );
    }
    console.log(`Search dataset benchmark completed: ${cases.length} cases.`);
    if (!process.env.PROTI_SEARCH_DATASET_SCALE_JSON_OUT) console.log(output);
  },
  600_000,
);
