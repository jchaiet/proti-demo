import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Use the real policy implementation with fresh counters for each test.
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, limitApiRequest: vi.fn(actual.createApiRateLimiter()) };
});
import {
  API_RATE_POLICIES,
  createApiRateLimiter,
  limitApiRequest,
} from "@/lib/security/rate-limit";

vi.mock("@/cms/resolvers/search", () => ({ searchContent: vi.fn() }));
vi.mock("@/sanity/queries/site", () => ({ resolveSearchSiteByHost: vi.fn() }));

import { searchContent } from "@/cms/resolvers/search";
import { resolveSearchSiteByHost } from "@/sanity/queries/site";
import { dynamic, GET } from "./route";

const search = vi.mocked(searchContent);
const resolveSite = vi.mocked(resolveSearchSiteByHost);

function request(searchParams: string): NextRequest {
  return new NextRequest(`https://proti.test/api/search?${searchParams}`, {
    headers: { host: "proti.test" },
  });
}

beforeEach(() => {
  vi.mocked(limitApiRequest).mockImplementation(createApiRateLimiter());
  vi.clearAllMocks();
  resolveSite.mockResolvedValue({
    _id: "site-1",
    defaultLocale: "en-us",
    locales: [{ code: "en-us" }],
  } as Awaited<ReturnType<typeof resolveSearchSiteByHost>>);
  search.mockResolvedValue({
    query: "",
    locale: "en-us",
    page: 1,
    pageSize: 12,
    total: 0,
    totalPages: 0,
    sort: "relevance",
    filters: {
      types: ["page", "blog"],
      taxonomy: [],
      taxonomyMatch: "any",
    },
    facets: { types: [], taxonomy: [] },
    results: [],
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("public search input limits", () => {
  it("rejects queries longer than 200 characters", async () => {
    expect((await GET(request(`q=${"a".repeat(201)}`))).status).toBe(400);
    expect(search).not.toHaveBeenCalled();
  });

  it("rejects large page numbers before running GROQ", async () => {
    expect((await GET(request("page=501"))).status).toBe(400);
    expect(search).not.toHaveBeenCalled();
  });

  it("rejects excessive taxonomy filters", async () => {
    const query = Array.from({ length: 26 }, (_, i) => `taxonomy=id-${i}`).join(
      "&",
    );
    expect((await GET(request(query))).status).toBe(400);
    expect(search).not.toHaveBeenCalled();
  });

  it("rejects an oversized querystring", async () => {
    expect((await GET(request(`unrelated=${"a".repeat(4100)}`))).status).toBe(
      414,
    );
    expect(resolveSite).not.toHaveBeenCalled();
  });

  it("resolves the actual request host and leaves API responses uncached", async () => {
    const response = await GET(request("q=first"));

    expect(response.status).toBe(200);
    expect(dynamic).toBe("auto");
    expect(resolveSite).toHaveBeenCalledWith("proti.test");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        siteId: "site-1",
        locale: "en-us",
        perspective: "published",
      }),
    );
  });

  it("never accepts a draft perspective from public URL parameters or cookies", async () => {
    const req = new NextRequest(
      "https://proti.test/api/search?q=health&perspective=drafts&preview=true",
      { headers: { host: "proti.test", cookie: "__prerender_bypass=test" } },
    );

    expect((await GET(req)).status).toBe(200);
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ perspective: "published" }),
    );
  });

  it("still rejects unsupported locales before fetching search content", async () => {
    const response = await GET(request("q=first&locale=us-es"));

    expect(response.status).toBe(400);
    expect(search).not.toHaveBeenCalled();
  });

  it("preserves valid search and existing page-size bounds", async () => {
    expect((await GET(request("q=health&page=500&pageSize=500"))).status).toBe(
      200,
    );
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        query: "health",
        page: 500,
        pageSize: 50,
      }),
    );
  });
});

describe("public Search parameter behavior", () => {
  it("preserves defaults for missing parameters", async () => {
    expect((await GET(request(""))).status).toBe(200);

    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        query: "",
        page: 1,
        pageSize: 12,
        types: ["page", "blog"],
        taxonomy: [],
        taxonomyMatch: "any",
        sort: "relevance",
      }),
    );
  });

  it("trims queries and deduplicates repeated public filters", async () => {
    const response = await GET(
      request(
        "q=%20nutrition%20&page=2&pageSize=20&type=blog,blog&pageSize=20&taxonomy=food,health&taxonomy=wellness,food&taxonomyMatch=all&sort=newest",
      ),
    );

    expect(response.status).toBe(200);
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        query: "nutrition",
        page: 2,
        pageSize: 20,
        types: ["blog"],
        taxonomy: ["food", "health", "wellness"],
        taxonomyMatch: "all",
        sort: "newest",
      }),
    );
  });

  it("retains fallbacks and page-size limits for invalid values", async () => {
    const response = await GET(
      request("page=-3&pageSize=999&type=unknown&taxonomyMatch=nope&sort=nope"),
    );

    expect(response.status).toBe(200);
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
        pageSize: 50,
        types: ["page", "blog"],
        taxonomyMatch: "any",
        sort: "relevance",
      }),
    );
  });

  it.each([
    "custom:date:asc",
    "custom:date:desc",
    "custom:title:asc",
    "custom:title:desc",
    "custom:content-type:asc",
    "custom:content-type:desc",
    "custom:file-type:asc",
    "custom:file-type:desc",
  ])(
    "does not expose internal custom sorts through the public API (%s)",
    async (sort) => {
      const response = await GET(
        request(`q=nutrition&sort=${encodeURIComponent(sort)}`),
      );
      expect(response.status).toBe(200);
      expect(search).toHaveBeenCalledWith(
        expect.objectContaining({
          sort: "relevance",
          perspective: "published",
        }),
      );
    },
  );

  it("does not expose editorial-only types through the public API", async () => {
    expect(
      (await GET(request("type=blog,article,news,resource,blog"))).status,
    ).toBe(200);

    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ types: ["blog"] }),
    );
  });
});

describe("public Search Host boundary", () => {
  it("cannot use a forwarded host to select a different Site", async () => {
    const req = new NextRequest("https://proti.test/api/search?q=health", {
      headers: { host: "PROTI.TEST.:443", "x-forwarded-host": "other.test" },
    });
    expect((await GET(req)).status).toBe(200);
    expect(resolveSite).toHaveBeenCalledWith("proti.test:443");
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        siteId: "site-1",
        perspective: "published",
      }),
    );
  });

  it.each([null, "proti.test/path", "proti.test, other.test"])(
    "rejects missing or malformed Host %s before Site or content lookup",
    async (host) => {
      const headers = new Headers({ "x-forwarded-host": "proti.test" });
      if (host !== null) headers.set("host", host);
      const req = new NextRequest("https://proti.test/api/search?q=health", {
        headers,
      });
      expect((await GET(req)).status).toBe(400);
      expect(resolveSite).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
    },
  );

  it("keeps Search Site and default locale scoped to each request Host", async () => {
    resolveSite.mockImplementation(
      async (host) =>
        ({
          _id: host === "other.test" ? "site-2" : "site-1",
          defaultLocale: host === "other.test" ? "es-us" : "en-us",
          locales: [{ code: host === "other.test" ? "es-us" : "en-us" }],
        }) as Awaited<ReturnType<typeof resolveSearchSiteByHost>>,
    );

    for (const [host, forwarded] of [
      ["proti.test", "other.test"],
      ["other.test", "proti.test"],
    ]) {
      const req = new NextRequest(`https://${host}/api/search`, {
        headers: { host, "x-forwarded-host": forwarded },
      });
      expect((await GET(req)).status).toBe(200);
    }
    expect(search).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        siteId: "site-1",
        locale: "en-us",
        perspective: "published",
      }),
    );
    expect(search).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        siteId: "site-2",
        locale: "es-us",
        perspective: "published",
      }),
    );
  });

  it("returns 404 for an unconfigured Host without falling back to another Site", async () => {
    resolveSite.mockResolvedValue(null);
    const req = new NextRequest("https://unknown.test/api/search?q=health", {
      headers: { host: "unknown.test", "x-forwarded-host": "proti.test" },
    });
    expect((await GET(req)).status).toBe(404);
    expect(resolveSite).toHaveBeenCalledWith("unknown.test");
    expect(search).not.toHaveBeenCalled();
  });

  it("rejects excessive search requests before site resolution or search queries", async () => {
    vi.stubEnv("VERCEL", "1");
    const req = new NextRequest("https://proti.test/api/search?q=health", {
      headers: { host: "proti.test", "x-vercel-forwarded-for": "192.0.2.1" },
    });
    for (let i = 0; i < API_RATE_POLICIES.search.perClient; i++)
      expect(limitApiRequest("search", req)).toBeNull();
    const response = await GET(req);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBeTruthy();
    expect(resolveSite).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
  });
});
