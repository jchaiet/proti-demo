import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  SEARCH_CONTENT_QUERY,
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "@/sanity/queries/search";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), render: 0 }));

// Vitest runs outside the RSC dispatcher. Model one render's primitive-key
// lookup here to exercise the resolver wiring, not React's implementation.
vi.mock("react", async (importOriginal) => {
  const original = await importOriginal<typeof import("react")>();
  return {
    ...original,
    cache: (fn: (...args: unknown[]) => unknown) => {
      let render = -1;
      const entries = new Map<string, unknown>();
      return (...args: unknown[]) => {
        if (render !== mocks.render) {
          entries.clear();
          render = mocks.render;
        }
        // No object keys allowed: React compares arguments by identity.
        if (args.some((arg) => arg !== null && typeof arg === "object")) {
          throw new Error("Expected primitive memoization keys");
        }
        const key = JSON.stringify(args);
        if (!entries.has(key)) entries.set(key, fn(...args));
        return entries.get(key);
      };
    },
  };
});
vi.mock("@/sanity/fetch", () => ({ sanityFetch: mocks.fetch }));
vi.mock("@/sanity/queries/search-source", () => ({
  canCachePublishedSearchSource: vi.fn(async () => false),
  readCachedPublishedSearchSource: vi.fn(),
}));
vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImagePreset: vi.fn(),
  resolveSanityImageSrcSet: vi.fn(),
}));

import { getAuthorBySlug, getAuthorPage } from "./author";
import { getBlogBySlug } from "./blog";
import { getBlogTaxonomyPage } from "./blog-taxonomy";
import { searchContent } from "./search";

const lookup = { siteId: "site-a", locale: "en-us", slug: "nutrition" };
const taxonomyLookup = {
  siteId: lookup.siteId,
  locale: lookup.locale,
  segments: ["nutrition"],
};

beforeEach(() => {
  mocks.render++;
  mocks.fetch.mockReset();
});

describe("render-local resolver memoization", () => {
  it("shares Blog lookups by value, isolates Site, locale, slug and stega, and resets with the render", async () => {
    mocks.fetch.mockResolvedValue(null);
    await Promise.all([
      getBlogBySlug(lookup),
      getBlogBySlug({ ...lookup, visualEditing: false }),
    ]);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    await getBlogBySlug({ ...lookup, locale: "es-us" });
    await getBlogBySlug({ ...lookup, siteId: "site-b" });
    await getBlogBySlug({ ...lookup, slug: "other" });
    await getBlogBySlug({ ...lookup, visualEditing: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(5);
    expect(mocks.fetch).toHaveBeenLastCalledWith(expect.any(String), lookup, {
      visualEditing: true,
    });
    mocks.render++;
    await getBlogBySlug(lookup);
    expect(mocks.fetch).toHaveBeenCalledTimes(6);
  });

  it("reuses the Author record between metadata and profile rendering", async () => {
    mocks.fetch
      .mockResolvedValueOnce({
        _id: "author-a",
        name: "Author",
        slug: lookup.slug,
      })
      .mockResolvedValueOnce([]);
    const author = await getAuthorBySlug(lookup);
    const page = await getAuthorPage({ ...lookup });
    expect(page?.author).toBe(author);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch.mock.calls[1]?.[1]).toEqual({
      siteId: lookup.siteId,
      locale: lookup.locale,
      authorId: "author-a",
    });
  });

  it("shares equivalent Taxonomy segment arrays but not preview reads", async () => {
    mocks.fetch.mockImplementation(async (query: string) =>
      query.includes('_type == "taxonomy"')
        ? [{ _id: "tax-a", title: "Nutrition", slug: "nutrition" }]
        : [],
    );
    const [first, second] = await Promise.all([
      getBlogTaxonomyPage(taxonomyLookup),
      getBlogTaxonomyPage({ ...taxonomyLookup, segments: ["nutrition"] }),
    ]);
    expect(first?.taxonomy.path).toBe("nutrition");
    expect(first).toBe(second);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    await getBlogTaxonomyPage({ ...taxonomyLookup, visualEditing: true });
    expect(mocks.fetch).toHaveBeenCalledTimes(4);
  });

  it("shares Search source reads, but keeps per-list filters and perspective independent", async () => {
    mocks.fetch.mockImplementation(
      async (
        query: string,
        _params: unknown,
        options: { perspective?: string },
      ) => {
        if (query === SEARCH_SITE_SETTINGS_QUERY)
          return {
            _id: lookup.siteId,
            defaultLocale: lookup.locale,
            domains: ["example.com"],
          };
        if (query === SEARCH_TAXONOMY_QUERY) return [];
        if (query === SEARCH_CONTENT_QUERY)
          return [
            {
              _id: "page-a",
              _type: "page",
              title:
                options.perspective === "published"
                  ? "Nutrition"
                  : "Draft nutrition",
              slug: "nutrition",
              sections: [],
            },
          ];
        throw new Error("Unexpected query");
      },
    );
    const base = {
      siteId: lookup.siteId,
      locale: lookup.locale,
      perspective: "published" as const,
    };
    const [matches, empty] = await Promise.all([
      searchContent({ ...base, query: "nutrition" }),
      searchContent({ ...base, query: "missing" }),
    ]);
    expect(matches.total).toBe(1);
    expect(empty.total).toBe(0);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
    const draft = await searchContent({
      ...base,
      query: "nutrition",
      perspective: "request",
    });
    expect(draft.results[0]?.title).toBe("Draft nutrition");
    expect(mocks.fetch).toHaveBeenCalledTimes(6);
    expect(
      mocks.fetch.mock.calls
        .slice(0, 3)
        .every(
          (call) =>
            call[2].perspective === "published" && call[2].revalidate === 0,
        ),
    ).toBe(true);
    expect(
      mocks.fetch.mock.calls
        .slice(3)
        .every(
          (call) =>
            call[2].perspective === undefined && call[2].revalidate === 0,
        ),
    ).toBe(true);
    await searchContent({ ...base, locale: "es-us", query: "nutrition" });
    await searchContent({ ...base, siteId: "site-b", query: "nutrition" });
    expect(mocks.fetch).toHaveBeenCalledTimes(12);
    mocks.render++;
    await searchContent({ ...base, query: "nutrition" });
    expect(mocks.fetch).toHaveBeenCalledTimes(15);
  });
});

it.each([false, true])(
  "maps responsive Author article thumbnails outside preview (%s)",
  async (visualEditing) => {
    const { resolveSanityImagePreset, resolveSanityImageSrcSet } =
      await import("@/cms/resolvers/image");
    const imageUrl = "https://example.test/article-960.webp";
    const imageSrcSet = "https://example.test/article-320.webp 320w";
    const image = {
      asset: { _ref: "image-cover-1300x867-webp" },
      alt: "Cover",
    };
    vi.mocked(resolveSanityImagePreset).mockImplementation((source) =>
      source ? imageUrl : undefined,
    );
    vi.mocked(resolveSanityImageSrcSet).mockClear();
    vi.mocked(resolveSanityImageSrcSet).mockReturnValue(imageSrcSet);
    try {
      mocks.fetch
        .mockResolvedValueOnce({
          _id: "author-a",
          name: "Author",
          slug: lookup.slug,
        })
        .mockResolvedValueOnce([
          { _id: "blog-a", title: "Blog", slug: "blog", image },
        ]);
      const page = await getAuthorPage({ ...lookup, visualEditing });
      expect(page?.articles[0]).toMatchObject({ imageUrl, imageAlt: "Cover" });
      expect(page?.articles[0].imageSrcSet).toBe(
        visualEditing ? undefined : imageSrcSet,
      );
      expect(resolveSanityImageSrcSet).toHaveBeenCalledTimes(
        visualEditing ? 0 : 1,
      );
      expect(mocks.fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.mocked(resolveSanityImagePreset).mockReset();
      vi.mocked(resolveSanityImageSrcSet).mockReset();
    }
  },
);
