// @vitest-environment node
import { writeFileSync } from "node:fs";
import { afterEach, it, expect, vi } from "vitest";
import type { SearchContentOptions } from "@/cms/types/search";
import {
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_CONTENT_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "@/sanity/queries/search";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/sanity/fetch", () => ({ sanityFetch: mocks.fetch }));
vi.mock("@/sanity/queries/search-source", () => ({
  canCachePublishedSearchSource: async () => false,
  readCachedPublishedSearchSource: () => {
    throw new Error("Unexpected cache read");
  },
}));
// Isolate resolver CPU and heap from the image URL builder and network.
vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImagePreset: () => undefined,
}));
import { searchContent } from "./search";

afterEach(() => vi.unstubAllEnvs());

function percentile(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.ceil(sorted.length * fraction) - 1] * 10) / 10;
}

type Timing = {
  indexMs: number;
  scopeMs: number;
  facetsMs: number;
  filtersMs: number;
  sortMs: number;
  totalMs: number;
};
const stages = [
  "indexMs",
  "scopeMs",
  "facetsMs",
  "filtersMs",
  "sortMs",
  "totalMs",
] as const;

// Explicitly opt in: synthetic scale is diagnostic, not a machine-dependent CI budget.
it.skipIf(process.env.PROTI_SEARCH_SCALE !== "1")(
  "profiles the real resolver over synthetic published datasets",
  async () => {
    vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "1");
    const taxonomy = Array.from({ length: 5 }, (_, i) => ({
      _id: `tax-${i}`,
      title: `Category ${i}`,
      slug: `category-${i}`,
    }));
    const site = {
      _id: "scale-site",
      defaultLocale: "en-us",
      domains: ["example.com"],
    };
    const base: SearchContentOptions = {
      siteId: site._id,
      locale: "en-us",
      query: "nutrition",
      pageSize: 12,
    };
    const report: unknown[] = [];
    let latest: Timing | undefined;
    const log = vi
      .spyOn(console, "info")
      .mockImplementation((label, message) => {
        if (label === "[Proti search perf]" && typeof message === "string") {
          const data = JSON.parse(message);
          if (data.stage === "resolver") latest = data;
        }
      });
    try {
      for (const size of [10, 100, 1000, 5000, 10000]) {
        const documents = Array.from({ length: size }, (_, i) => ({
          _id: `doc-${i}`,
          _type: i % 2 ? "blog" : "page",
          locale: "en-us",
          title: `Nutrition guide ${i}`,
          slug: `guide-${i}`,
          summary: "A practical guide to food, exercise, and daily habits.",
          publishedAt: new Date(Date.UTC(2025, 0, 1 + i)).toISOString(),
          seo: { indexing: i % 10 === 0 ? "noindex" : "index" },
          taxonomy: [taxonomy[i % taxonomy.length]],
          author: { _id: "author-a", name: "Synthetic Author" },
          sections: [
            {
              _type: "contentBlock",
              heading: "Nutrition and wellness",
              body: [
                {
                  _type: "block",
                  children: [
                    {
                      _type: "span",
                      text: `uniquetoken${i} ${"Practical nutrition and daily activity guidance. ".repeat(10)}`,
                    },
                  ],
                },
              ],
            },
          ],
        }));
        const sourceJsonBytes = Buffer.byteLength(
          JSON.stringify({ site, documents, taxonomy }),
        );
        // A real Next cache deserializes JSON and Sanity requires I/O. Deliberately
        // bypass both to measure the resolver against an already available dataset.
        mocks.fetch.mockImplementation(async (query: string) => {
          if (query === SEARCH_SITE_SETTINGS_QUERY) return site;
          if (query === SEARCH_CONTENT_QUERY) return documents;
          if (query === SEARCH_TAXONOMY_QUERY) return taxonomy;
          throw new Error("Unexpected source query");
        });
        const cases: Array<{
          name: string;
          options: SearchContentOptions;
          expected: number;
        }> = [
          { name: "broad", options: base, expected: size * 0.9 },
          {
            name: "selective",
            options: { ...base, query: `uniquetoken${size - 1}` },
            expected: 1,
          },
          {
            name: "filtered-newest-page2",
            options: { ...base, taxonomy: ["tax-1"], sort: "newest", page: 2 },
            expected: size / 5,
          },
          {
            name: "editorial-browse",
            options: {
              ...base,
              query: "",
              includeAllOnEmptyQuery: true,
              respectSeoVisibility: false,
              sort: "newest",
            },
            expected: size,
          },
        ];
        for (const scenario of cases) {
          const samples: Timing[] = [];
          const heapDeltas: number[] = [];
          for (let i = 0; i < 7; i++) {
            latest = undefined;
            const heapBefore = process.memoryUsage().heapUsed;
            const result = await searchContent(scenario.options);
            const heapDelta = process.memoryUsage().heapUsed - heapBefore;
            expect(result.total).toBe(scenario.expected);
            expect(result.page).toBe(
              Math.min(
                scenario.options.page ?? 1,
                Math.ceil(scenario.expected / 12),
              ),
            );
            expect(result.results.length).toBe(
              Math.min(12, scenario.expected - (result.page - 1) * 12),
            );
            if (!latest) throw new Error("Missing resolver timing");
            if (i >= 2) {
              samples.push(latest);
              heapDeltas.push(heapDelta);
            }
          }
          report.push({
            documents: size,
            sourceJsonBytes,
            scenario: scenario.name,
            matches: scenario.expected,
            p50Ms: Object.fromEntries(
              stages.map((stage) => [
                stage,
                percentile(
                  samples.map((sample) => sample[stage]),
                  0.5,
                ),
              ]),
            ),
            p95Ms: Object.fromEntries(
              stages.map((stage) => [
                stage,
                percentile(
                  samples.map((sample) => sample[stage]),
                  0.95,
                ),
              ]),
            ),
            heapDeltaBytes: {
              median: percentile(heapDeltas, 0.5),
              max: Math.max(...heapDeltas),
            },
          });
        }
      }
    } finally {
      log.mockRestore();
      mocks.fetch.mockReset();
    }
    const output = JSON.stringify(
      {
        benchmark: "proti-search-scale-v1",
        nodeVersion: process.version,
        warmups: 2,
        samples: 5,
        note: "Synthetic in-memory source projections; real resolver and visible text extraction, mocked I/O/image URLs. Index stage includes scoring and result mapping. Heap deltas are GC-sensitive net changes, not peak memory. Small-sample p95 is descriptive only.",
        cases: report,
      },
      null,
      2,
    );
    if (process.env.PROTI_SEARCH_SCALE_JSON_OUT)
      writeFileSync(process.env.PROTI_SEARCH_SCALE_JSON_OUT, `${output}\n`);
    console.log(output);
  },
  120_000,
);
