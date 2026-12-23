import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const baseFetch = vi.fn();
  const rawFetch = vi.fn();
  const withConfig = vi.fn(() => ({
    fetch: rawFetch,
  }));
  const liveFetch = vi.fn();
  const draftMode = vi.fn();

  return {
    baseFetch,
    rawFetch,
    withConfig,
    liveFetch,
    draftMode,
  };
});

vi.mock("next/headers", () => ({
  draftMode: mocks.draftMode,
}));

vi.mock("@/sanity/client", () => ({
  sanityClient: {
    fetch: mocks.baseFetch,
    withConfig: mocks.withConfig,
  },
}));

vi.mock("./live", () => ({
  liveSanityFetch: mocks.liveFetch,
  SanityLive: vi.fn(() => null),
}));

import { sanityFetch } from "./fetch";

describe("sanityFetch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SANITY_API_READ_TOKEN", "viewer-token");
    vi.stubEnv("SANITY_API_WRITE_TOKEN", "poll-token");
    vi.stubEnv("SANITY_API_SEED_TOKEN", "provisioning-token");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("preserves the existing published client path outside Draft Mode", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: false });
    mocks.baseFetch.mockResolvedValue({ title: "Published" });

    const result = await sanityFetch<{ title: string }>("*[]", { id: "one" });

    expect(result).toEqual({ title: "Published" });
    expect(mocks.baseFetch).toHaveBeenCalledWith(
      "*[]",
      { id: "one" },
      {
        next: {
          revalidate: 300,
        },
      },
    );
    expect(mocks.withConfig).not.toHaveBeenCalled();
    expect(mocks.liveFetch).not.toHaveBeenCalled();
  });

  it("can explicitly bypass the published Data Cache", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: false });
    mocks.baseFetch.mockResolvedValue({ title: "Fresh" });

    await sanityFetch("*[]", {}, { revalidate: 0 });

    expect(mocks.baseFetch).toHaveBeenCalledWith(
      "*[]",
      {},
      {
        next: {
          revalidate: 0,
        },
      },
    );
  });

  it("honors explicit published revalidation overrides, including false", async () => {
    vi.stubEnv("NODE_ENV", "production");
    mocks.draftMode.mockResolvedValue({ isEnabled: false });
    mocks.baseFetch.mockResolvedValue(null);

    for (const revalidate of [15, false, 0] as const) {
      await sanityFetch("*[]", {}, { revalidate });
      expect(mocks.baseFetch).toHaveBeenLastCalledWith(
        "*[]",
        {},
        {
          next: { revalidate },
        },
      );
    }
  });

  it("bypasses the published Data Cache during local development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    mocks.draftMode.mockResolvedValue({ isEnabled: false });
    mocks.baseFetch.mockResolvedValue({ title: "Fresh local publish" });

    await sanityFetch("*[]", {}, { revalidate: false });

    expect(mocks.baseFetch).toHaveBeenCalledWith(
      "*[]",
      {},
      {
        next: {
          revalidate: 0,
        },
      },
    );
  });

  // First draft read in this suite: exercise a cold lazy module load with
  // multiple simultaneous callers, without preloading the mock.
  it("inherits Draft Mode for concurrent request-scoped reads without Stega", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: true });
    mocks.liveFetch.mockImplementation(
      async ({ query }: { query: string }) => ({
        data: { query },
      }),
    );

    const queries = ["site-query", "content-query", "taxonomy-query"];
    const params = { siteId: "site-proti", locale: "en-us" };
    const results = await Promise.all(
      queries.map((query) => sanityFetch(query, params, { revalidate: 0 })),
    );

    expect(mocks.draftMode).toHaveBeenCalledTimes(3);
    expect(mocks.baseFetch).not.toHaveBeenCalled();
    expect(mocks.liveFetch).toHaveBeenCalledTimes(3);
    for (const query of queries) {
      expect(mocks.liveFetch).toHaveBeenCalledWith({
        query,
        params,
        perspective: "drafts",
        stega: false,
      });
    }
    expect(results).toEqual(queries.map((query) => ({ query })));
  });

  it("uses Sanity Live with the drafts perspective during visual editing", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: true });
    mocks.liveFetch.mockResolvedValue({
      data: { title: "Draft" },
    });

    const result = await sanityFetch<{ title: string }>(
      "*[]",
      {},
      {
        visualEditing: true,
      },
    );

    expect(result).toEqual({ title: "Draft" });
    expect(mocks.baseFetch).not.toHaveBeenCalled();
    expect(mocks.withConfig).not.toHaveBeenCalled();
    expect(mocks.liveFetch).toHaveBeenCalledWith({
      query: "*[]",
      params: {},
      perspective: "drafts",
      stega: true,
    });
  });

  it("isolates concurrent published and editorial reads during Draft Mode", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: true });
    mocks.baseFetch.mockResolvedValue({ title: "Published" });
    mocks.liveFetch.mockResolvedValue({ data: { title: "Draft" } });

    const results = await Promise.all([
      sanityFetch(
        "published-query",
        {},
        {
          perspective: "published",
          revalidate: 0,
        },
      ),
      sanityFetch("editorial-query", {}, { revalidate: 0 }),
    ]);

    expect(results).toEqual([{ title: "Published" }, { title: "Draft" }]);
    expect(mocks.baseFetch).toHaveBeenCalledTimes(1);
    expect(mocks.baseFetch).toHaveBeenCalledWith(
      "published-query",
      {},
      {
        next: { revalidate: 0 },
      },
    );
    expect(mocks.liveFetch).toHaveBeenCalledTimes(1);
    expect(mocks.liveFetch).toHaveBeenCalledWith({
      query: "editorial-query",
      params: {},
      perspective: "drafts",
      stega: false,
    });
  });

  it("falls back to published reads when no Next.js request store is available", async () => {
    mocks.draftMode.mockRejectedValue(new Error("No request store"));
    mocks.baseFetch.mockResolvedValue({ title: "Published" });

    await expect(sanityFetch("*[]")).resolves.toEqual({ title: "Published" });
    expect(mocks.baseFetch).toHaveBeenCalledTimes(1);
    expect(mocks.liveFetch).not.toHaveBeenCalled();
  });

  it("keeps forced published reads on the normal client during Draft Mode", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: true });
    mocks.baseFetch.mockResolvedValue({ title: "Published" });

    const result = await sanityFetch<{ title: string }>(
      "*[]",
      {},
      {
        visualEditing: true,
        perspective: "published",
      },
    );

    expect(result).toEqual({ title: "Published" });
    expect(mocks.baseFetch).toHaveBeenCalledWith(
      "*[]",
      {},
      {
        next: {
          revalidate: 300,
        },
      },
    );
    expect(mocks.withConfig).not.toHaveBeenCalled();
    expect(mocks.liveFetch).not.toHaveBeenCalled();
  });

  it("keeps raw reads off Sanity Live", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: false });
    mocks.rawFetch.mockResolvedValue({ title: "Raw" });

    const result = await sanityFetch<{ title: string }>(
      "*[]",
      {},
      {
        perspective: "raw",
      },
    );

    expect(result).toEqual({ title: "Raw" });
    expect(mocks.baseFetch).not.toHaveBeenCalled();
    expect(mocks.liveFetch).not.toHaveBeenCalled();
    expect(mocks.withConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        perspective: "raw",
        useCdn: false,
        token: "viewer-token",
        stega: false,
      }),
    );
    expect(mocks.rawFetch).toHaveBeenCalledWith(
      "*[]",
      {},
      {
        next: {
          revalidate: false,
        },
      },
    );
  });

  it("bypasses the raw Data Cache during local development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    mocks.draftMode.mockResolvedValue({ isEnabled: false });
    mocks.rawFetch.mockResolvedValue({ title: "Fresh raw local data" });

    await sanityFetch("*[]", {}, { perspective: "raw" });

    expect(mocks.rawFetch).toHaveBeenCalledWith(
      "*[]",
      {},
      {
        next: {
          revalidate: 0,
        },
      },
    );
  });

  it("requires a Viewer token when Draft Mode is reading drafts", async () => {
    mocks.draftMode.mockResolvedValue({ isEnabled: true });
    vi.stubEnv("SANITY_API_READ_TOKEN", "");

    await expect(sanityFetch("*[]")).rejects.toThrow("SANITY_API_READ_TOKEN");
    expect(mocks.baseFetch).not.toHaveBeenCalled();
    expect(mocks.withConfig).not.toHaveBeenCalled();
    expect(mocks.liveFetch).not.toHaveBeenCalled();
  });
});
