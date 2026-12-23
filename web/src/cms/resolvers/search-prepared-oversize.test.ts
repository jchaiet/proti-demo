// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  SEARCH_CONTENT_QUERY,
  SEARCH_SITE_SETTINGS_QUERY,
} from "@/sanity/queries/search";
import {
  makeDataset,
  makeScenarios,
  expectedResponse,
  validateResponse,
} from "./search-dataset-scale.fixtures";
import { searchContent } from "./search";

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("./search-prepared-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./search-prepared-cache")>()),
  // Small budget forces the streaming fallback without allocating a giant fixture.
  PREPARED_SEARCH_MAX_BYTES: 4096,
}));
vi.mock("@/sanity/fetch", () => ({
  sanityFetch: () => {
    throw new Error("Unexpected uncached source read");
  },
}));
vi.mock("@/sanity/queries/search-source", () => ({
  canCachePublishedSearchSource: async () => true,
  readCachedPublishedSearchSource: mocks.read,
}));
vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImagePreset: () => undefined,
}));

it("streams complete results after exhausting the prepared index budget", async () => {
  const source = makeDataset(100);
  mocks.read.mockImplementation(async (query: string) => ({
    data: JSON.parse(
      JSON.stringify(
        query === SEARCH_SITE_SETTINGS_QUERY
          ? source.site
          : query === SEARCH_CONTENT_QUERY
            ? source.documents
            : source.taxonomy,
      ),
    ),
    revision: "same-refill",
  }));
  vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    const scenario = makeScenarios(100)[0];
    const first = await searchContent(scenario.options);
    const second = await searchContent(scenario.options);
    validateResponse(first, scenario, expectedResponse(100, scenario));
    expect(second).toEqual(first);
    expect(
      log.mock.calls.map(
        (call) => JSON.parse(String(call[1])).preparedCacheStatus,
      ),
    ).toEqual(["oversize", "oversize"]);
  } finally {
    log.mockRestore();
    vi.unstubAllEnvs();
    mocks.read.mockReset();
  }
});
