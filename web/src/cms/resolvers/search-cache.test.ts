// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PUBLIC_SEARCH_DATASET_TAG,
  PUBLIC_SEARCH_SITE_LOOKUP_TAG,
} from "@/sanity/cache-tags";
import {
  SEARCH_CONTENT_QUERY,
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "@/sanity/queries/search";

const mocks = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  registrations: [] as Array<{ keyParts: string[]; options: unknown }>,
  draftMode: vi.fn(),
  published: vi.fn(),
  request: vi.fn(),
  verify: vi.fn(),
  plan: vi.fn(),
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

// Model Next's cache key and successful-result storage, not its actual TTL,
// distributed behavior or webhook propagation. Production smoke tests cover
// the real Next server. The real resolver and source-cache wrapper run here.
vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
  revalidateTag: mocks.revalidateTag,
  unstable_cache: <TArgs extends unknown[], TResult>(
    fetcher: (...args: TArgs) => Promise<TResult>,
    keyParts: string[],
    options: unknown,
  ) => {
    mocks.registrations.push({ keyParts, options });
    return async (...args: TArgs): Promise<TResult> => {
      const key = JSON.stringify([keyParts, args]);
      const cached = mocks.entries.get(key);
      if (cached !== undefined) return JSON.parse(cached) as TResult;
      const result = await fetcher(...args);
      // Every hit has fresh object identity, but the same source revision.
      mocks.entries.set(key, JSON.stringify(result));
      return result;
    };
  },
}));
vi.mock("next-sanity/webhook", () => ({ parseBody: mocks.verify }));
vi.mock("@/cms/revalidation/dependencies", () => ({
  resolveRevalidationPlan: mocks.plan,
}));
vi.mock("next/headers", () => ({ draftMode: mocks.draftMode }));
vi.mock("@/sanity/env", () => ({
  sanityProjectId: "test-project",
  sanityDataset: "test-dataset",
  sanityApiVersion: "2026-08-20",
}));
vi.mock("@/sanity/client", () => ({
  sanityClient: { fetch: mocks.published },
}));
vi.mock("@/sanity/fetch", () => ({ sanityFetch: mocks.request }));
vi.mock("@/cms/resolvers/image", () => ({ resolveSanityImagePreset: vi.fn() }));

import { POST as revalidate } from "@/app/api/revalidate/route";
import type {
  RevalidationDocumentSnapshot,
  SanityRevalidationPayload,
} from "@/cms/revalidation/types";
import { searchContent } from "./search";
import { SEARCH_DATASET_CACHE_SECONDS } from "@/sanity/queries/search-source";

const base = { siteId: "site-a", locale: "en-us", query: "nutrition" };
let publishedTitle: string;
let draftEnabled: boolean;

function source(
  query: string,
  params: { siteId: string; locale: string },
  title: string,
) {
  if (query === SEARCH_SITE_SETTINGS_QUERY) {
    return {
      _id: params.siteId,
      defaultLocale: "en-us",
      domains: ["example.com"],
    };
  }
  if (query === SEARCH_CONTENT_QUERY) {
    return [
      {
        _id: `${params.siteId}-${params.locale}`,
        _type: "page",
        title,
        locale: params.locale,
        slug: "nutrition",
        sections: [],
      },
    ];
  }
  if (query === SEARCH_TAXONOMY_QUERY) return [];
  throw new Error("Unexpected query");
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "0");
  mocks.entries.clear();
  vi.stubEnv("SANITY_REVALIDATE_SECRET", "test-secret");
  mocks.verify.mockReset().mockImplementation(async (request: Request) => ({
    isValidSignature: true,
    body: await request.json(),
  }));
  mocks.plan
    .mockReset()
    .mockImplementation(async (payload: SanityRevalidationPayload) => {
      const doc = payload.after ?? payload.before;
      return doc
        ? { documentId: doc._id, documentType: doc._type, paths: [] }
        : null;
    });
  mocks.revalidatePath.mockReset();
  mocks.revalidateTag.mockReset().mockImplementation((tag: string) => {
    // The only entries in this model belong to PUBLIC_SEARCH_DATASET_TAG.
    if (tag === PUBLIC_SEARCH_DATASET_TAG) mocks.entries.clear();
  });
  draftEnabled = false;
  mocks.draftMode
    .mockReset()
    .mockImplementation(async () => ({ isEnabled: draftEnabled }));
  publishedTitle = "Published nutrition";
  mocks.published
    .mockReset()
    .mockImplementation(async (query, params) =>
      source(query, params, publishedTitle),
    );
  mocks.request
    .mockReset()
    .mockImplementation(async (query, params, options) =>
      source(
        query,
        params,
        options.perspective === "published" || !draftEnabled
          ? publishedTitle
          : "Editorial nutrition",
      ),
    );
});

afterEach(() => vi.unstubAllEnvs());

describe("published Search dataset cache", () => {
  it("registers a versioned, project/dataset-scoped cache with a common tag and fallback revalidation interval", () => {
    expect(SEARCH_DATASET_CACHE_SECONDS).toBe(60);
    expect(mocks.registrations).toEqual([
      {
        keyParts: [
          "proti-public-search-source-v2",
          "test-project",
          "test-dataset",
          "2026-08-20",
        ],
        options: { tags: [PUBLIC_SEARCH_DATASET_TAG], revalidate: 60 },
      },
    ]);
  });

  it("reuses all three sources across different search terms, sorts and pages, without reusing the response", async () => {
    const first = await searchContent(base);
    const second = await searchContent({
      ...base,
      query: "missing",
      sort: "newest",
      page: 2,
    });
    const third = await searchContent({ ...base, query: "published" });
    expect(first.results[0]?.title).toBe(publishedTitle);
    expect(second.total).toBe(0);
    expect(third.total).toBe(1);
    expect(mocks.published).toHaveBeenCalledTimes(3);
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.entries.size).toBe(3);
    for (const query of [
      SEARCH_SITE_SETTINGS_QUERY,
      SEARCH_CONTENT_QUERY,
      SEARCH_TAXONOMY_QUERY,
    ]) {
      expect(mocks.published).toHaveBeenCalledWith(
        query,
        { siteId: base.siteId, locale: base.locale },
        { next: { revalidate: 0 } },
      );
    }
    // The three fills must not perform request API reads inside cache scope.
    expect(mocks.draftMode).toHaveBeenCalledTimes(3);
  });

  it("isolates Sites and canonical language-region locales", async () => {
    const first = await searchContent(base);
    const otherSite = await searchContent({ ...base, siteId: "site-b" });
    const otherLocale = await searchContent({ ...base, locale: "es-us" });
    expect(first.results[0]?.id).toBe("site-a-en-us");
    expect(otherSite.results[0]?.id).toBe("site-b-en-us");
    expect(otherLocale.results[0]?.id).toBe("site-a-es-us");
    expect(mocks.published).toHaveBeenCalledTimes(9);
    expect(mocks.entries.size).toBe(9);
  });

  it("bypasses the cache in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await searchContent(base);
    publishedTitle = "Updated nutrition";
    expect((await searchContent(base)).results[0]?.title).toBe(publishedTitle);
    expect(mocks.published).not.toHaveBeenCalled();
    expect(mocks.request).toHaveBeenCalledTimes(6);
    expect(mocks.entries.size).toBe(0);
  });

  it("keeps explicit public Search published during Draft Mode and never inserts those reads into the cache", async () => {
    await searchContent(base);
    draftEnabled = true;
    publishedTitle = "Fresh published nutrition";
    expect((await searchContent(base)).results[0]?.title).toBe(publishedTitle);
    for (const [, , options] of mocks.request.mock.calls) {
      expect(options).toEqual({ revalidate: 0, perspective: "published" });
    }
    expect(mocks.entries.size).toBe(3);
    draftEnabled = false;
    expect((await searchContent(base)).results[0]?.title).toBe(
      "Published nutrition",
    );
  });

  it("shares the published source cache across API and request-perspective lists", async () => {
    const first = await searchContent({ ...base, perspective: "request" });
    expect(first.results[0]?.title).toBe(publishedTitle);
    expect((await searchContent(base)).total).toBe(1);
    expect(
      (
        await searchContent({
          ...base,
          perspective: "request",
          query: "missing",
        })
      ).total,
    ).toBe(0);
    expect(mocks.published).toHaveBeenCalledTimes(3);
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.entries.size).toBe(3);
  });

  it("keeps authenticated editorial reads uncached and preserves public cache entries", async () => {
    await searchContent(base);
    draftEnabled = true;
    const editorial = await searchContent({ ...base, perspective: "request" });
    expect(editorial.results[0]?.title).toBe("Editorial nutrition");
    expect(
      mocks.request.mock.calls.every(
        (call) => call[2].perspective === undefined && call[2].revalidate === 0,
      ),
    ).toBe(true);
    expect(mocks.entries.size).toBe(3);
    draftEnabled = false;
    expect(
      (await searchContent({ ...base, perspective: "request" })).results[0]
        ?.title,
    ).toBe(publishedTitle);
    expect(mocks.published).toHaveBeenCalledTimes(3);
  });

  it("keeps request-perspective reads uncached in development and when request state is unavailable", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await searchContent({ ...base, perspective: "request" });
    vi.stubEnv("NODE_ENV", "production");
    mocks.draftMode.mockRejectedValue(new Error("No request store"));
    await searchContent({ ...base, perspective: "request" });
    expect(mocks.published).not.toHaveBeenCalled();
    expect(mocks.request).toHaveBeenCalledTimes(6);
    expect(
      mocks.request.mock.calls.every(
        (call) => call[2].perspective === undefined && call[2].revalidate === 0,
      ),
    ).toBe(true);
    expect(mocks.entries.size).toBe(0);
  });

  it("does not treat missing Draft Mode state as an explicitly published request", async () => {
    mocks.draftMode.mockResolvedValue({});
    await searchContent({ ...base, perspective: "request" });
    expect(mocks.published).not.toHaveBeenCalled();
    expect(mocks.request).toHaveBeenCalledTimes(3);
    expect(mocks.entries.size).toBe(0);
  });

  it("uses an uncached published read if the request store is unavailable", async () => {
    mocks.draftMode.mockRejectedValue(new Error("No request store"));
    expect((await searchContent(base)).total).toBe(1);
    expect(mocks.published).not.toHaveBeenCalled();
    expect(mocks.request).toHaveBeenCalledTimes(3);
    expect(mocks.entries.size).toBe(0);
  });

  it("does not touch request state or source data for empty public queries", async () => {
    expect((await searchContent({ ...base, query: "" })).total).toBe(0);
    expect(mocks.draftMode).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.published).not.toHaveBeenCalled();
  });

  it("does not store failed upstream reads as successful empty results", async () => {
    mocks.published.mockRejectedValueOnce(new Error("Upstream unavailable"));
    await expect(searchContent(base)).rejects.toThrow("Upstream unavailable");
    expect((await searchContent(base)).total).toBe(1);
    expect(mocks.published).toHaveBeenCalledTimes(4);
  });

  it("reports actual source callback executions without logging visitor terms or CMS contents", async () => {
    vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "1");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    await searchContent(base);
    await searchContent({ ...base, query: "visitor-private-term" });
    const records = log.mock.calls.map((call) => JSON.parse(String(call[1])));
    const refills = records.filter((entry) => entry.stage === "source-refill");
    expect(refills.map((entry) => entry.source).sort()).toEqual([
      "content",
      "site",
      "taxonomy",
    ]);
    const resolverRecords = records.filter(
      (entry) => entry.stage === "resolver",
    );
    expect(resolverRecords.every((entry) => entry.sourceCacheEligible)).toBe(
      true,
    );
    expect(resolverRecords.map((entry) => entry.preparedCacheStatus)).toEqual([
      "miss",
      "hit",
    ]);
    expect(JSON.stringify(records)).not.toMatch(
      /visitor-private-term|Published nutrition|site-a/,
    );
  });

  it("reuses preparation for concurrent requests after the source is warm, but not for Draft Mode", async () => {
    await searchContent(base);
    vi.stubEnv("PROTI_SEARCH_PERF_DEBUG", "1");
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const list = { ...base, respectSeoVisibility: false };
    const results = await Promise.all([
      searchContent(list),
      searchContent({ ...list, query: "missing" }),
      searchContent({ ...list, query: "published" }),
    ]);
    expect(results.map((result) => result.total)).toEqual([1, 0, 1]);
    draftEnabled = true;
    expect(
      (await searchContent({ ...list, perspective: "request" })).results[0]
        ?.title,
    ).toBe("Editorial nutrition");
    draftEnabled = false;
    expect((await searchContent(list)).results[0]?.title).toBe(publishedTitle);
    const records = log.mock.calls.map((call) => JSON.parse(String(call[1])));
    expect(
      records
        .filter((entry) => entry.stage === "resolver")
        .map((entry) => entry.preparedCacheStatus),
    ).toEqual(["miss", "hit", "hit", "bypass", "hit"]);
  });

  it("refreshes all sources after an authenticated webhook registers the dataset tag", async () => {
    expect((await searchContent(base)).results[0]?.title).toBe(
      "Published nutrition",
    );
    publishedTitle = "Updated nutrition";
    expect((await searchContent(base)).results[0]?.title).toBe(
      "Published nutrition",
    );
    const snapshot = { _id: "page-a", _type: "page" as const };
    expect((await deliver({ before: snapshot, after: snapshot })).status).toBe(
      200,
    );
    expect(mocks.revalidateTag).toHaveBeenCalledExactlyOnceWith(
      PUBLIC_SEARCH_DATASET_TAG,
      { expire: 0 },
    );
    expect((await searchContent(base)).results[0]?.title).toBe(publishedTitle);
    expect(mocks.published).toHaveBeenCalledTimes(6);
  });
});

function deliver(payload: SanityRevalidationPayload) {
  return revalidate(
    new NextRequest("http://localhost/api/revalidate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sanity-webhook-signature": "test-signature",
      },
      body: JSON.stringify(payload),
    }),
  );
}

// These tests connect the actual handler to the actual Search resolver through
// a modeled Next cache. The verifier and dependency planner are mocked; native
// signature verification and real route planning have separate suites. These
// tests do not reproduce Sanity indexing lag or provider-level cache races.
describe("published Search freshness across webhook events", () => {
  let exists: boolean;
  let visible: boolean;
  let ownerSite: string;
  let ownerLocale: string;
  let authorName: string;
  let taxonomyTitle: string;
  let taxonomyParentSlug: string;
  let sharedBody: string;
  let defaultIndexing: "index" | "noindex";

  const page: RevalidationDocumentSnapshot = {
    _id: "page-a",
    _type: "page",
    siteId: "site-a",
    locale: "en-us",
    slug: "nutrition",
  };
  const update = (type: RevalidationDocumentSnapshot["_type"], id: string) => {
    const snapshot = { _id: id, _type: type };
    return deliver({ before: snapshot, after: snapshot });
  };

  beforeEach(() => {
    exists = true;
    visible = true;
    ownerSite = "site-a";
    ownerLocale = "en-us";
    authorName = "Author original";
    taxonomyTitle = "Nutrition original";
    taxonomyParentSlug = "topics";
    sharedBody = "Shared original";
    defaultIndexing = "index";
    mocks.published.mockImplementation(async (query, params) => {
      const taxonomy = {
        _id: "taxonomy-a",
        title: taxonomyTitle,
        slug: "nutrition",
        parentId: "taxonomy-parent",
      };
      if (query === SEARCH_SITE_SETTINGS_QUERY) {
        return {
          ...(source(query, params, publishedTitle) as object),
          defaultIndexing,
        };
      }
      if (query === SEARCH_TAXONOMY_QUERY)
        return [
          taxonomy,
          { _id: "taxonomy-parent", title: "Topics", slug: taxonomyParentSlug },
        ];
      if (query === SEARCH_CONTENT_QUERY) {
        if (
          !exists ||
          params.siteId !== ownerSite ||
          params.locale !== ownerLocale
        )
          return [];
        return [
          {
            _id: page._id,
            _type: page._type,
            title: publishedTitle,
            locale: params.locale,
            slug: page.slug,
            seo: { indexing: visible ? "inherit" : "noindex" },
            author: { _id: "author-a", name: authorName },
            taxonomy: [taxonomy],
            sections: [
              {
                _type: "singletonReferenceBlock",
                singleton: {
                  _id: "singleton-a",
                  locale: params.locale,
                  component: { _type: "contentBlock", body: sharedBody },
                },
              },
            ],
          },
        ];
      }
      throw new Error("Unexpected query");
    });
  });

  it("refreshes a previously empty dataset on publish and removes a deleted document", async () => {
    exists = false;
    expect((await searchContent(base)).total).toBe(0);
    exists = true;
    expect((await searchContent(base)).total).toBe(0);
    expect((await deliver({ before: null, after: page })).status).toBe(200);
    expect((await searchContent(base)).total).toBe(1);
    exists = false;
    expect((await deliver({ before: page, after: null })).status).toBe(200);
    expect((await searchContent(base)).total).toBe(0);
  });

  it("refreshes document and inherited Site SEO visibility", async () => {
    expect((await searchContent(base)).total).toBe(1);
    visible = false;
    expect((await deliver({ before: page, after: page })).status).toBe(200);
    expect((await searchContent(base)).total).toBe(0);
    visible = true;
    expect((await deliver({ before: page, after: page })).status).toBe(200);
    expect((await searchContent(base)).total).toBe(1);
    defaultIndexing = "noindex";
    expect((await update("site", "site-a")).status).toBe(200);
    expect(mocks.revalidateTag).toHaveBeenCalledWith(
      PUBLIC_SEARCH_SITE_LOOKUP_TAG,
      { expire: 0 },
    );
    expect((await searchContent(base)).total).toBe(0);
  });

  it("shares the same cached sources while keeping list SEO policies independent through invalidation", async () => {
    const list = { ...base, perspective: "request" as const };
    expect((await searchContent(list)).total).toBe(1);
    visible = false;
    expect((await deliver({ before: page, after: page })).status).toBe(200);
    const editorial = await searchContent({
      ...list,
      respectSeoVisibility: false,
    });
    const seoAware = await searchContent({
      ...list,
      respectSeoVisibility: true,
    });
    const api = await searchContent(base);
    expect(editorial.total).toBe(1);
    expect(seoAware.total).toBe(0);
    expect(api.total).toBe(0);
    expect(mocks.published).toHaveBeenCalledTimes(6);
    expect(mocks.request).not.toHaveBeenCalled();
    visible = true;
    expect((await deliver({ before: page, after: page })).status).toBe(200);
    expect(
      (await searchContent({ ...list, respectSeoVisibility: true })).total,
    ).toBe(1);
  });

  it("refreshes referenced Author, Taxonomy and Singleton projections", async () => {
    expect((await searchContent(base)).results[0]?.author?.name).toBe(
      authorName,
    );
    authorName = "Author revised";
    expect((await update("author", "author-a")).status).toBe(200);
    expect((await searchContent(base)).results[0]?.author?.name).toBe(
      authorName,
    );
    taxonomyTitle = "Nutrition revised";
    expect((await update("taxonomy", "taxonomy-a")).status).toBe(200);
    expect((await searchContent(base)).results[0]?.taxonomy?.[0]?.title).toBe(
      taxonomyTitle,
    );
    expect(
      (await searchContent({ ...base, query: "shared original" })).total,
    ).toBe(1);
    sharedBody = "Shared revised";
    expect((await update("singleton", "singleton-a")).status).toBe(200);
    expect(
      (await searchContent({ ...base, query: "shared original" })).total,
    ).toBe(0);
    expect(
      (await searchContent({ ...base, query: "shared revised" })).total,
    ).toBe(1);
  });

  it("rebuilds if only one of the three source projections refills", async () => {
    function expire(query: string) {
      for (const key of mocks.entries.keys()) {
        const [, args] = JSON.parse(key);
        if (args[0] === query) mocks.entries.delete(key);
      }
    }

    expect((await searchContent(base)).results[0]?.taxonomy?.[0]?.path).toBe(
      "topics/nutrition",
    );
    taxonomyParentSlug = "updated-topics";
    expire(SEARCH_TAXONOMY_QUERY);
    expect((await searchContent(base)).results[0]?.taxonomy?.[0]?.path).toBe(
      "updated-topics/nutrition",
    );
    expect(mocks.published).toHaveBeenCalledTimes(4);

    defaultIndexing = "noindex";
    expire(SEARCH_SITE_SETTINGS_QUERY);
    expect((await searchContent(base)).total).toBe(0);
    expect(mocks.published).toHaveBeenCalledTimes(5);

    sharedBody = "New visible copy";
    expire(SEARCH_CONTENT_QUERY);
    const list = { ...base, respectSeoVisibility: false };
    expect(
      (await searchContent({ ...list, query: "shared original" })).total,
    ).toBe(0);
    expect(
      (await searchContent({ ...list, query: "new visible copy" })).total,
    ).toBe(1);
    expect(mocks.published).toHaveBeenCalledTimes(6);
  });

  it("keeps cached taxonomy metadata private from response consumers", async () => {
    const first = await searchContent(base);
    first.results[0]!.taxonomy![0]!.title = "Mutated response";
    first.results[0]!.taxonomy!.push({
      id: "fake",
      title: "Fake",
      path: "fake",
    });
    const second = await searchContent(base);
    expect(second.results[0]?.taxonomy).toEqual([
      { id: "taxonomy-a", title: taxonomyTitle, path: "topics/nutrition" },
    ]);
    expect(mocks.published).toHaveBeenCalledTimes(3);
  });

  it("invalidates both old and new Site/locale scopes after a move", async () => {
    const destination = { ...base, siteId: "site-b", locale: "es-us" };
    expect((await searchContent(base)).total).toBe(1);
    expect((await searchContent(destination)).total).toBe(0);
    ownerSite = destination.siteId;
    ownerLocale = destination.locale;
    expect(
      (
        await deliver({
          before: page,
          after: { ...page, siteId: ownerSite, locale: ownerLocale },
        })
      ).status,
    ).toBe(200);
    expect((await searchContent(base)).total).toBe(0);
    expect((await searchContent(destination)).total).toBe(1);
  });

  it("keeps public data cached when draft/version or unauthenticated events arrive", async () => {
    expect((await searchContent(base)).total).toBe(1);
    for (const _id of ["drafts.page-a", "versions.release-a.page-a"]) {
      expect(
        (await deliver({ before: null, after: { ...page, _id } })).status,
      ).toBe(400);
    }
    mocks.verify.mockResolvedValueOnce({
      isValidSignature: false,
      body: { after: page },
    });
    expect((await deliver({ after: page })).status).toBe(401);
    expect(mocks.plan).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect((await searchContent(base)).total).toBe(1);
    expect(mocks.published).toHaveBeenCalledTimes(3);
  });

  it("recovers after a failed dependency plan when the signed delivery is retried", async () => {
    expect((await searchContent(base)).results[0]?.title).toBe(publishedTitle);
    publishedTitle = "Updated nutrition";
    mocks.plan.mockRejectedValueOnce(new Error("private upstream failure"));
    expect((await deliver({ before: page, after: page })).status).toBe(500);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect((await searchContent(base)).results[0]?.title).toBe(
      "Published nutrition",
    );
    expect((await deliver({ before: page, after: page })).status).toBe(200);
    expect((await searchContent(base)).results[0]?.title).toBe(publishedTitle);
  });
});
