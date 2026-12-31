import { beforeEach, expect, it, vi } from "vitest";

import type { SanityFetchOptions } from "@/sanity/fetch";
import type { SearchContentOptions } from "@/cms/types/search";
import {
  SEARCH_CONTENT_QUERY,
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "@/sanity/queries/search";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  resolveSanityImagePreset: vi.fn(),
  resolveSanityImageSrcSet: vi.fn(),
}));

vi.mock("@/sanity/fetch", () => ({ sanityFetch: mocks.fetch }));
vi.mock("@/sanity/queries/search-source", () => ({
  canCachePublishedSearchSource: vi.fn(async () => false),
  readCachedPublishedSearchSource: vi.fn(),
}));

vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImagePreset: mocks.resolveSanityImagePreset,
  resolveSanityImageSrcSet: mocks.resolveSanityImageSrcSet,
}));

import { searchContent } from "./search";

type MockSite = {
  _id: string;
  domains: string[];
  canonicalDomain?: string;
  defaultLocale: string;
  locales?: Array<{ code?: string }>;
  defaultIndexing?: "index" | "noindex";
};

type MockDocument = Record<string, unknown>;
type MockTaxonomy = Record<string, unknown>;

const site: MockSite = {
  _id: "site-proti",
  domains: ["www.example.com", "example.com"],
  canonicalDomain: "example.com",
  defaultLocale: "en-us",
  defaultIndexing: "index",
};

let documents: MockDocument[] = [];
let taxonomy: MockTaxonomy[] = [];
let draftDocuments: MockDocument[] = [];
let draftModeEnabled = false;

function installFetchMock(currentSite: MockSite | null = site) {
  mocks.fetch.mockImplementation(
    async (
      query: string,
      _params: Record<string, unknown>,
      options: SanityFetchOptions = {},
    ) => {
      // Model the fetch boundary here; fetch.test.ts covers real Draft Mode
      // detection and the switch between the published and Live clients.
      switch (query) {
        case SEARCH_SITE_SETTINGS_QUERY:
          return currentSite;
        case SEARCH_CONTENT_QUERY:
          return draftModeEnabled && options.perspective !== "published"
            ? draftDocuments
            : documents;
        case SEARCH_TAXONOMY_QUERY:
          return taxonomy;
        default:
          throw new Error(`Unexpected Search query: ${query.slice(0, 80)}`);
      }
    },
  );
}

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.resolveSanityImagePreset.mockReset();
  mocks.resolveSanityImageSrcSet.mockReset();
  mocks.resolveSanityImagePreset.mockImplementation(
    (_image: unknown, preset: string) => `resolved-${preset}-image`,
  );

  documents = [];
  taxonomy = [];
  draftDocuments = [];
  draftModeEnabled = false;
  installFetchMock();
});

const perspectiveOptions = {
  siteId: "site-proti",
  locale: "en-us",
  query: "nutrition",
} as const;

const publishedPage = {
  _id: "page-published",
  _type: "page",
  title: "Nutrition published",
  locale: "en-us",
  slug: "nutrition",
  sections: [],
};

const draftPage = {
  ...publishedPage,
  _id: "page-draft-only",
  title: "Nutrition draft only",
  slug: "draft-nutrition",
};

function expectSearchFetchOptions(options: SanityFetchOptions) {
  expect(mocks.fetch).toHaveBeenCalledTimes(3);
  for (const query of [
    SEARCH_SITE_SETTINGS_QUERY,
    SEARCH_CONTENT_QUERY,
    SEARCH_TAXONOMY_QUERY,
  ]) {
    expect(mocks.fetch).toHaveBeenCalledWith(
      query,
      { siteId: "site-proti", locale: "en-us" },
      options,
    );
  }
}

it.each([undefined, "published"] as const)(
  "forces published Search reads even with a draft-aware fetch boundary (perspective %s)",
  async (perspective) => {
    documents = [publishedPage];
    draftDocuments = [draftPage];
    draftModeEnabled = true;

    const response = await searchContent({
      ...perspectiveOptions,
      perspective,
    });

    expectSearchFetchOptions({ revalidate: 0, perspective: "published" });
    expect(response.results.map((result) => result.id)).toEqual([
      publishedPage._id,
    ]);
  },
);

it("lets editorial Document Lists request inherited perspective for all reads", async () => {
  documents = [publishedPage];
  draftDocuments = [draftPage];
  draftModeEnabled = true;

  const response = await searchContent({
    ...perspectiveOptions,
    perspective: "request",
  });

  expectSearchFetchOptions({ revalidate: 0 });
  expect(response.results.map((result) => result.id)).toEqual([draftPage._id]);
});

it("does not force a draft perspective for editorial Document Lists outside preview", async () => {
  documents = [publishedPage];
  draftDocuments = [draftPage];

  const response = await searchContent({
    ...perspectiveOptions,
    perspective: "request",
  });

  expectSearchFetchOptions({ revalidate: 0 });
  expect(response.results.map((result) => result.id)).toEqual([
    publishedPage._id,
  ]);
});

it("does not query Sanity for a blank search term", async () => {
  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "   ",
  });

  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(response.total).toBe(0);
  expect(response.results).toEqual([]);
});

it("passes Site and locale into every Search data query", async () => {
  documents = [
    {
      _id: "page-1",
      _type: "page",
      title: "Nutrition",
      locale: "es-us",
      slug: "nutrition",
      sections: [],
    },
  ];

  await searchContent({
    siteId: "site-proti",
    locale: "es-us",
    query: "nutrition",
  });

  expect(mocks.fetch).toHaveBeenCalledTimes(3);

  for (const [, params, fetchOptions] of mocks.fetch.mock.calls) {
    expect(params).toMatchObject({
      siteId: "site-proti",
      locale: "es-us",
    });

    expect(fetchOptions).toEqual({
      revalidate: 0,
      perspective: "published",
    });
  }
});

it("matches visible content rendered through a referenced Singleton", async () => {
  documents = [
    {
      _id: "page-singleton",
      _type: "page",
      title: "Shared promotion",
      locale: "en-us",
      slug: "shared-promotion",
      sections: [
        {
          _type: "singletonReferenceBlock",
          singleton: {
            _id: "singleton-global-cta",
            title: "Global CTA",
            key: "global-cta",
            locale: "en-us",
            component: {
              _type: "contentBlock",
              body: "Schedule your nutrition consultation today.",
            },
          },
        },
      ],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "consultation",
  });

  expect(response.results.map((result) => result.id)).toEqual([
    "page-singleton",
  ]);
});

it("matches visible body content but rejects a term that exists only in href/script/code data", async () => {
  documents = [
    {
      _id: "page-visible",
      _type: "page",
      title: "Healthy Living",
      locale: "en-us",
      slug: "healthy-living",
      sections: [
        {
          _type: "block",
          children: [
            {
              _type: "span",
              text: "Nutrition supports long-term health.",
            },
          ],
        },
      ],
    },
    {
      _id: "page-hidden",
      _type: "page",
      title: "Unrelated Article",
      locale: "en-us",
      slug: "unrelated",
      sections: [
        {
          title: "Completely different visible content",
          href: "https://nutrition.example.com",
          script: "nutrition",
          code: "nutrition",
        },
      ],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
  });

  expect(response.results.map((result) => result.id)).toEqual(["page-visible"]);
});

it("builds default-locale Page and Blog URLs without a locale prefix", async () => {
  documents = [
    {
      _id: "page-parent",
      _type: "page",
      title: "Products",
      locale: "en-us",
      slug: "products",
      sections: [],
    },
    {
      _id: "page-child",
      _type: "page",
      title: "Nutrition Widget",
      locale: "en-us",
      slug: "widget",
      parentId: "page-parent",
      sections: [],
    },
    {
      _id: "blog-1",
      _type: "blog",
      title: "Nutrition Basics",
      locale: "en-us",
      slug: "nutrition-basics",
      summary: "Nutrition overview",
      publishedAt: "2026-09-08T16:44:40Z",
      sections: [],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
  });

  expect(response.results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "page-child",
        href: "/products/widget",
      }),
      expect.objectContaining({
        id: "blog-1",
        href: "/blog/nutrition-basics",
      }),
    ]),
  );
});

it("adds the active non-default locale prefix to result URLs", async () => {
  documents = [
    {
      _id: "page-es",
      _type: "page",
      title: "Nutrición",
      locale: "es-us",
      slug: "nutricion",
      sections: [],
    },
    {
      _id: "blog-es",
      _type: "blog",
      title: "Nutrición Básica",
      locale: "es-us",
      slug: "nutricion-basica",
      summary: "Guía de nutrición",
      sections: [],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "es-us",
    query: "nutrición",
  });

  expect(response.results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "page-es",
        href: "/es-us/nutricion",
      }),
      expect.objectContaining({
        id: "blog-es",
        href: "/es-us/blog/nutricion-basica",
      }),
    ]),
  );
});

it("excludes noindex documents", async () => {
  documents = [
    {
      _id: "page-index",
      _type: "page",
      title: "Nutrition Public",
      locale: "en-us",
      slug: "nutrition-public",
      sections: [],
      seo: {
        indexing: "index",
      },
    },
    {
      _id: "page-noindex",
      _type: "page",
      title: "Nutrition Private",
      locale: "en-us",
      slug: "nutrition-private",
      sections: [],
      seo: {
        indexing: "noindex",
      },
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
  });

  expect(response.results.map((result) => result.id)).toEqual(["page-index"]);
});

it("can include noindex content for an editorial Dynamic Document List", async () => {
  documents = [
    {
      _id: "page-noindex",
      _type: "page",
      title: "Nutrition Internal",
      locale: "en-us",
      slug: "nutrition-internal",
      sections: [],
      seo: {
        indexing: "noindex",
      },
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
    types: ["page"],
    respectSeoVisibility: false,
  });

  expect(response.results.map((result) => result.id)).toEqual(["page-noindex"]);
});

it("can return a capped initial Page listing without a search term", async () => {
  documents = [
    {
      _id: "page-a",
      _type: "page",
      title: "Alpha",
      locale: "en-us",
      slug: "alpha",
      sections: [],
    },
    {
      _id: "page-b",
      _type: "page",
      title: "Beta",
      locale: "en-us",
      slug: "beta",
      sections: [],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "",
    includeAllOnEmptyQuery: true,
    types: ["page"],
    sort: "title-asc",
    maxResults: 1,
    respectSeoVisibility: false,
  });

  expect(response.total).toBe(1);
  expect(response.results.map((result) => result.id)).toEqual(["page-a"]);
});

it("excludes a result whose authored canonical points somewhere else", async () => {
  documents = [
    {
      _id: "page-canonical",
      _type: "page",
      title: "Nutrition Canonical",
      locale: "en-us",
      slug: "nutrition",
      sections: [],
      seo: {
        canonicalUrl: "https://example.com/different-page",
      },
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
  });

  expect(response.results).toEqual([]);
});

it("keeps a matching canonical URL even when trailing-slash style differs", async () => {
  documents = [
    {
      _id: "page-canonical",
      _type: "page",
      title: "Nutrition Canonical",
      locale: "en-us",
      slug: "nutrition",
      sections: [],
      seo: {
        canonicalUrl: "https://example.com/nutrition/",
      },
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
  });

  expect(response.results).toHaveLength(1);
  expect(response.results[0]?.href).toBe("/nutrition");
});

it("ranks an exact title match above weaker visible-body matches", async () => {
  documents = [
    {
      _id: "page-body",
      _type: "page",
      title: "Healthy Food",
      locale: "en-us",
      slug: "healthy-food",
      sections: [
        {
          body: "Nutrition appears only in the body.",
        },
      ],
    },
    {
      _id: "page-exact",
      _type: "page",
      title: "Nutrition",
      locale: "en-us",
      slug: "nutrition",
      sections: [],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
    sort: "relevance",
  });

  expect(response.results.map((result) => result.id)).toEqual([
    "page-exact",
    "page-body",
  ]);
});

it("returns localized Author job title, localized Taxonomy, and hotspot-aware Blog image mapping", async () => {
  taxonomy = [
    {
      _id: "taxonomy-health",
      title: "Salud",
      slug: "salud",
    },
    {
      _id: "taxonomy-nutrition",
      title: "Nutrición",
      slug: "nutricion",
      parentId: "taxonomy-health",
    },
  ];

  const image = {
    asset: {
      _type: "reference",
      _ref: "image-abc",
    },
    crop: {
      _type: "sanity.imageCrop",
      top: 0.1,
      bottom: 0,
      left: 0,
      right: 0,
    },
    hotspot: {
      _type: "sanity.imageHotspot",
      x: 0.3,
      y: 0.5,
      width: 0.4,
      height: 0.4,
    },
    alt: "Healthy food",
  };

  documents = [
    {
      _id: "blog-es",
      _type: "blog",
      title: "Nutrición para todos",
      locale: "es-us",
      slug: "nutricion-para-todos",
      summary: "Una guía de nutrición.",
      publishedAt: "2026-09-08T16:44:40Z",
      image,
      author: {
        _id: "author-1",
        name: "María López",
        jobTitle: "Dietista registrada",
      },
      taxonomy: [
        {
          _id: "taxonomy-nutrition",
          title: "Nutrición",
          slug: "nutricion",
          parentId: "taxonomy-health",
        },
      ],
      sections: [],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "es-us",
    query: "nutrición",
  });

  expect(mocks.resolveSanityImagePreset).toHaveBeenCalledWith(image, "card");

  expect(response.results[0]).toMatchObject({
    id: "blog-es",
    href: "/es-us/blog/nutricion-para-todos",
    imageUrl: "resolved-card-image",
    imageAlt: "Healthy food",
    imageWidth: 960,
    imageHeight: 540,
    author: {
      id: "author-1",
      name: "María López",
      jobTitle: "Dietista registrada",
    },
    taxonomy: [
      {
        id: "taxonomy-nutrition",
        title: "Nutrición",
        path: "salud/nutricion",
      },
    ],
  });

  expect(response.facets.taxonomy).toEqual([
    {
      value: "salud/nutricion",
      label: "Nutrición",
      count: 1,
    },
  ]);
});

it("supports taxonomy any/all filtering using Taxonomy IDs or paths", async () => {
  taxonomy = [
    {
      _id: "taxonomy-food",
      title: "Food",
      slug: "food",
    },
    {
      _id: "taxonomy-nutrition",
      title: "Nutrition",
      slug: "nutrition",
    },
  ];

  documents = [
    {
      _id: "blog-both",
      _type: "blog",
      title: "Nutrition Food Guide",
      locale: "en-us",
      slug: "both",
      summary: "Nutrition and food",
      taxonomy: [
        {
          _id: "taxonomy-food",
          title: "Food",
          slug: "food",
        },
        {
          _id: "taxonomy-nutrition",
          title: "Nutrition",
          slug: "nutrition",
        },
      ],
      sections: [],
    },
    {
      _id: "blog-one",
      _type: "blog",
      title: "Nutrition Guide",
      locale: "en-us",
      slug: "one",
      summary: "Nutrition only",
      taxonomy: [
        {
          _id: "taxonomy-nutrition",
          title: "Nutrition",
          slug: "nutrition",
        },
      ],
      sections: [],
    },
  ];

  const anyResponse = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
    taxonomy: ["food", "nutrition"],
    taxonomyMatch: "any",
  });

  expect(anyResponse.results.map((result) => result.id).sort()).toEqual([
    "blog-both",
    "blog-one",
  ]);

  const allResponse = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
    taxonomy: ["food", "nutrition"],
    taxonomyMatch: "all",
  });

  expect(allResponse.results.map((result) => result.id)).toEqual(["blog-both"]);

  const idResponse = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
    taxonomy: ["taxonomy-nutrition"],
    taxonomyMatch: "any",
  });

  expect(idResponse.results).toHaveLength(2);
});

it("filters independent Category terms (Article and Video) in dynamic Document Lists", async () => {
  taxonomy = [
    { _id: "taxonomy-article", title: "Article", slug: "article" },
    { _id: "taxonomy-video", title: "Video", slug: "video" },
  ];

  documents = [
    {
      _id: "blog-article-one",
      _type: "blog",
      title: "First article",
      locale: "en-us",
      slug: "first-article",
      taxonomy: [
        { _id: "taxonomy-article", title: "Article", slug: "article" },
      ],
      sections: [],
    },
    {
      _id: "blog-article-two",
      _type: "blog",
      title: "Second article",
      locale: "en-us",
      slug: "second-article",
      taxonomy: [
        { _id: "taxonomy-article", title: "Article", slug: "article" },
      ],
      sections: [],
    },
    {
      _id: "blog-video",
      _type: "blog",
      title: "Video guide",
      locale: "en-us",
      slug: "video-guide",
      taxonomy: [{ _id: "taxonomy-video", title: "Video", slug: "video" }],
      sections: [],
    },
  ];

  const baseOptions = {
    siteId: "site-proti",
    locale: "en-us",
    query: "",
    includeAllOnEmptyQuery: true,
    types: ["blog" as const],
    sort: "title-asc" as const,
  };

  const all = await searchContent(baseOptions);
  expect(all.total).toBe(3);

  const articles = await searchContent({
    ...baseOptions,
    taxonomyGroups: [{ taxonomy: ["taxonomy-article"], taxonomyMatch: "any" }],
  });
  expect(articles.total).toBe(2);
  expect(articles.results.map(({ id }) => id)).toEqual([
    "blog-article-one",
    "blog-article-two",
  ]);

  const videos = await searchContent({
    ...baseOptions,
    taxonomyGroups: [{ taxonomy: ["taxonomy-video"], taxonomyMatch: "any" }],
  });
  expect(videos.total).toBe(1);
  expect(videos.results.map(({ id }) => id)).toEqual(["blog-video"]);

  const both = await searchContent({
    ...baseOptions,
    taxonomyGroups: [
      {
        taxonomy: ["taxonomy-article", "taxonomy-video"],
        taxonomyMatch: "any",
      },
    ],
  });
  expect(both.total).toBe(3);
});

it("combines separate Taxonomy filter groups with AND and respects ALL within a group", async () => {
  taxonomy = [
    { _id: "taxonomy-article", title: "Article", slug: "article" },
    { _id: "taxonomy-video", title: "Video", slug: "video" },
    { _id: "taxonomy-health", title: "Health", slug: "health" },
    { _id: "taxonomy-nutrition", title: "Nutrition", slug: "nutrition" },
  ];

  const term = (id: string, title: string, slug: string) => ({
    _id: id,
    title,
    slug,
  });

  documents = [
    {
      _id: "blog-article-health-nutrition",
      _type: "blog",
      title: "Article with both topics",
      locale: "en-us",
      slug: "article-both",
      taxonomy: [
        term("taxonomy-article", "Article", "article"),
        term("taxonomy-health", "Health", "health"),
        term("taxonomy-nutrition", "Nutrition", "nutrition"),
      ],
      sections: [],
    },
    {
      _id: "blog-video-health-nutrition",
      _type: "blog",
      title: "Video with both topics",
      locale: "en-us",
      slug: "video-both",
      taxonomy: [
        term("taxonomy-video", "Video", "video"),
        term("taxonomy-health", "Health", "health"),
        term("taxonomy-nutrition", "Nutrition", "nutrition"),
      ],
      sections: [],
    },
    {
      _id: "blog-article-health",
      _type: "blog",
      title: "Article with one topic",
      locale: "en-us",
      slug: "article-health",
      taxonomy: [
        term("taxonomy-article", "Article", "article"),
        term("taxonomy-health", "Health", "health"),
      ],
      sections: [],
    },
  ];

  const baseOptions = {
    siteId: "site-proti",
    locale: "en-us",
    query: "",
    includeAllOnEmptyQuery: true,
    types: ["blog" as const],
  };

  const response = await searchContent({
    ...baseOptions,
    taxonomyGroups: [
      { taxonomy: ["taxonomy-article"], taxonomyMatch: "any" },
      {
        taxonomy: ["taxonomy-health", "taxonomy-nutrition"],
        taxonomyMatch: "all",
      },
    ],
  });

  expect(response.total).toBe(1);
  expect(response.results.map(({ id }) => id)).toEqual([
    "blog-article-health-nutrition",
  ]);

  // Empty groups do not narrow the results, but active groups still do.
  const withEmptyGroup = await searchContent({
    ...baseOptions,
    taxonomyGroups: [
      { taxonomy: [], taxonomyMatch: "any" },
      { taxonomy: ["taxonomy-video"], taxonomyMatch: "any" },
    ],
  });
  expect(withEmptyGroup.results.map(({ id }) => id)).toEqual([
    "blog-video-health-nutrition",
  ]);

  // Existing legacy Taxonomy filtering remains independently enforced.
  const withLegacyFilter = await searchContent({
    ...baseOptions,
    taxonomy: ["taxonomy-health"],
    taxonomyMatch: "any",
    taxonomyGroups: [{ taxonomy: ["taxonomy-video"], taxonomyMatch: "any" }],
  });
  expect(withLegacyFilter.results.map(({ id }) => id)).toEqual([
    "blog-video-health-nutrition",
  ]);
});

it("combines authored Taxonomy scope with visitor Taxonomy filters", async () => {
  taxonomy = [
    {
      _id: "taxonomy-health",
      title: "Health",
      slug: "health",
    },
    {
      _id: "taxonomy-nutrition",
      title: "Nutrition",
      slug: "nutrition",
    },
    {
      _id: "taxonomy-fitness",
      title: "Fitness",
      slug: "fitness",
    },
  ];

  documents = [
    {
      _id: "blog-health-nutrition",
      _type: "blog",
      title: "Nutrition Health Guide",
      locale: "en-us",
      slug: "nutrition-health",
      summary: "Nutrition and health",
      taxonomy: [
        {
          _id: "taxonomy-health",
          title: "Health",
          slug: "health",
        },
        {
          _id: "taxonomy-nutrition",
          title: "Nutrition",
          slug: "nutrition",
        },
      ],
      sections: [],
    },
    {
      _id: "blog-fitness",
      _type: "blog",
      title: "Fitness Guide",
      locale: "en-us",
      slug: "fitness",
      summary: "Fitness",
      taxonomy: [
        {
          _id: "taxonomy-fitness",
          title: "Fitness",
          slug: "fitness",
        },
      ],
      sections: [],
    },
  ];

  const response = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "",
    includeAllOnEmptyQuery: true,
    types: ["blog"],
    taxonomyScope: ["taxonomy-health"],
    taxonomyScopeMatch: "any",
    taxonomy: ["taxonomy-nutrition"],
    taxonomyMatch: "any",
  });

  expect(response.results.map((result) => result.id)).toEqual([
    "blog-health-nutrition",
  ]);
});

it("sorts newest/oldest using raw ISO timestamps and paginates safely", async () => {
  documents = [
    {
      _id: "blog-old",
      _type: "blog",
      title: "Nutrition Old",
      locale: "en-us",
      slug: "old",
      summary: "Nutrition",
      publishedAt: "2026-08-01T12:00:00Z",
      sections: [],
    },
    {
      _id: "blog-new",
      _type: "blog",
      title: "Nutrition New",
      locale: "en-us",
      slug: "new",
      summary: "Nutrition",
      publishedAt: "2026-09-01T12:00:00Z",
      sections: [],
    },
  ];

  const newest = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
    sort: "newest",
    pageSize: 1,
    page: 1,
  });

  expect(newest.results[0]?.id).toBe("blog-new");
  expect(newest.total).toBe(2);
  expect(newest.totalPages).toBe(2);

  const oldest = await searchContent({
    siteId: "site-proti",
    locale: "en-us",
    query: "nutrition",
    sort: "oldest",
  });

  expect(oldest.results.map((result) => result.id)).toEqual([
    "blog-old",
    "blog-new",
  ]);
});

const responsiveImage = {
  asset: { _type: "reference", _ref: "image-example-1300x865-webp" },
  crop: { top: 0.1, bottom: 0.1, left: 0.05, right: 0 },
  hotspot: { x: 0.4, y: 0.5, width: 0.8, height: 0.8 },
  alt: "Nutrition image",
};

function responsiveSearchDocuments() {
  return [
    {
      ...publishedPage,
      _id: "page-a",
      title: "Nutrition A",
      slug: "nutrition-a",
      image: responsiveImage,
    },
    {
      ...publishedPage,
      _id: "page-b",
      title: "Nutrition B",
      slug: "nutrition-b",
      image: { ...responsiveImage, alt: "Other image" },
    },
    {
      ...publishedPage,
      _id: "page-c",
      title: "Nutrition C",
      slug: "nutrition-c",
    },
  ];
}

it("retains the default Search and editorial listing image contract", async () => {
  documents = responsiveSearchDocuments();
  const response = await searchContent({
    ...perspectiveOptions,
    sort: "title-asc",
  });
  expect(response.results[0]).toMatchObject({
    imageUrl: "resolved-card-image",
    imageWidth: 960,
    imageHeight: 540,
  });
  expect(response.results[0]).not.toHaveProperty("imageSrcSet");
  expect(mocks.resolveSanityImageSrcSet).not.toHaveBeenCalled();
});

it("generates responsive candidates only for the selected results page", async () => {
  documents = responsiveSearchDocuments();
  mocks.resolveSanityImageSrcSet.mockReturnValue(
    "https://cdn.example.com/image?w=320 320w",
  );
  const response = await searchContent({
    ...perspectiveOptions,
    includeResponsiveImages: true,
    sort: "title-asc",
    page: 2,
    pageSize: 1,
  });
  expect(response.total).toBe(3);
  expect(response.results).toHaveLength(1);
  expect(response.results[0]).toMatchObject({
    id: "page-b",
    imageUrl: "resolved-card-image",
    imageAlt: "Other image",
    imageWidth: 960,
    imageHeight: 540,
    imageSrcSet: "https://cdn.example.com/image?w=320 320w",
  });
  expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledTimes(1);
  expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledWith(
    { ...responsiveImage, alt: "Other image" },
    [320, 480, 640, 768, 960, 1200],
    { aspectRatio: 16 / 9 },
  );
});

it("does not emit responsive candidates without an image asset", async () => {
  documents = [responsiveSearchDocuments()[2]];
  const response = await searchContent({
    ...perspectiveOptions,
    includeResponsiveImages: true,
  });
  expect(response.results).toHaveLength(1);
  expect(response.results[0]).not.toHaveProperty("imageSrcSet");
  expect(mocks.resolveSanityImageSrcSet).not.toHaveBeenCalled();
});

it("preserves the fallback if no responsive candidates are available", async () => {
  documents = [responsiveSearchDocuments()[0]];
  mocks.resolveSanityImageSrcSet.mockReturnValue(undefined);
  const response = await searchContent({
    ...perspectiveOptions,
    includeResponsiveImages: true,
  });
  expect(response.results[0]).toMatchObject({
    imageUrl: "resolved-card-image",
  });
  expect(response.results[0]).not.toHaveProperty("imageSrcSet");
});

it("keeps snippets and ranking query-specific when the source is reused", async () => {
  const longBody = `Alpha ${"neutral content ".repeat(25)}Omega`;
  documents = [
    {
      ...publishedPage,
      _id: "page-alpha",
      title: "Alpha",
      slug: "alpha",
      sections: [{ _type: "contentBlock", body: longBody }],
    },
    {
      ...publishedPage,
      _id: "page-omega",
      title: "Omega",
      slug: "omega",
      sections: [{ _type: "contentBlock", body: longBody }],
    },
  ];
  const original = structuredClone(documents);
  const alpha = await searchContent({ ...perspectiveOptions, query: "alpha" });
  const omega = await searchContent({ ...perspectiveOptions, query: "omega" });
  expect(alpha.results.map(({ id }) => id)).toEqual([
    "page-alpha",
    "page-omega",
  ]);
  expect(omega.results.map(({ id }) => id)).toEqual([
    "page-omega",
    "page-alpha",
  ]);
  const alphaSnippet = alpha.results[0].description;
  const omegaSnippet = omega.results[1].description;
  expect(alphaSnippet).toContain("Alpha");
  expect(alphaSnippet).not.toContain("Omega");
  expect(omegaSnippet).toContain("Omega");
  expect(omegaSnippet).not.toContain("Alpha");
  expect(documents).toEqual(original);
});

it("prepares the current visibility policy for each Search or editorial request", async () => {
  documents = [
    { ...publishedPage, _id: "page-public" },
    {
      ...publishedPage,
      _id: "page-noindex",
      slug: "noindex",
      seo: { indexing: "noindex" },
    },
    {
      ...publishedPage,
      _id: "page-canonical",
      slug: "canonical",
      seo: { canonicalUrl: "https://example.com/other" },
    },
  ];
  const publicResults = await searchContent(perspectiveOptions);
  const editorialResults = await searchContent({
    ...perspectiveOptions,
    query: "",
    includeAllOnEmptyQuery: true,
    respectSeoVisibility: false,
  });
  const publicAgain = await searchContent(perspectiveOptions);
  expect(publicResults.results.map(({ id }) => id)).toEqual(["page-public"]);
  expect(editorialResults.results.map(({ id }) => id)).toEqual([
    "page-public",
    "page-noindex",
    "page-canonical",
  ]);
  expect(publicAgain).toEqual(publicResults);
});

it("does not prepare images for documents that fail query matching", async () => {
  documents = [
    responsiveSearchDocuments()[0],
    { ...responsiveSearchDocuments()[1], title: "Unrelated" },
  ];
  const response = await searchContent({
    ...perspectiveOptions,
    includeResponsiveImages: true,
  });
  expect(response.results.map(({ id }) => id)).toEqual(["page-a"]);
  expect(mocks.resolveSanityImagePreset).toHaveBeenCalledTimes(1);
  expect(mocks.resolveSanityImagePreset).toHaveBeenCalledWith(
    responsiveImage,
    "card",
  );
  expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledTimes(1);
});

it.each([
  { canonicalUrl: "#section", included: true },
  { canonicalUrl: "nutrition/", included: true },
  { canonicalUrl: "/health/nutrition", included: true },
  {
    canonicalUrl: "https://example.com/health/nutrition/#section",
    included: true,
  },
  {
    canonicalUrl: "https://example.com/health/nutrition?other=1",
    included: false,
  },
  { canonicalUrl: "https://other.example/health/nutrition", included: false },
  { canonicalUrl: "https://[", included: false },
])(
  "preserves Search's document-relative canonical policy ($canonicalUrl)",
  async ({ canonicalUrl, included }) => {
    documents = [
      { _id: "parent", _type: "page", title: "Health", slug: "health" },
      { ...publishedPage, parentId: "parent", seo: { canonicalUrl } },
    ];
    const response = await searchContent(perspectiveOptions);
    expect(response.results.map((result) => result.href)).toEqual(
      included ? ["/health/nutrition"] : [],
    );
  },
);

it("uses SEO's first valid domain when the canonical domain is blank", async () => {
  installFetchMock({ ...site, canonicalDomain: " ", domains: ["example.com"] });
  documents = [
    {
      ...publishedPage,
      seo: { canonicalUrl: "https://example.com/nutrition" },
    },
    { ...publishedPage, _id: "no-override", slug: "other" },
  ];
  const response = await searchContent(perspectiveOptions);
  expect(response.results.map((result) => result.href)).toEqual([
    "/nutrition",
    "/other",
  ]);
});

it("excludes Pages beneath a homepage, with a missing parent, or in a cycle", async () => {
  documents = [
    {
      _id: "home",
      _type: "page",
      title: "Home",
      isHomepage: true,
      locale: "en-us",
    },
    { ...publishedPage, parentId: "home" },
    { ...publishedPage, _id: "missing", slug: "missing", parentId: "absent" },
    { ...publishedPage, _id: "cycle", slug: "cycle", parentId: "drafts.cycle" },
  ];
  const response = await searchContent(perspectiveOptions);
  expect(response.results).toEqual([]);
});

it("keeps HTTPS self-canonicals for localhost-prefixed public hostnames", async () => {
  installFetchMock({
    ...site,
    domains: ["localhost.example.com"],
    canonicalDomain: "localhost.example.com",
  });
  documents = [
    {
      ...publishedPage,
      seo: { canonicalUrl: "https://localhost.example.com/nutrition" },
    },
  ];
  const response = await searchContent(perspectiveOptions);
  expect(response.results.map(({ id }) => id)).toEqual([publishedPage._id]);
});

it("excludes reserved Blog and Author Page routes from Search and editorial lists", async () => {
  documents = [
    { ...publishedPage, _id: "blog-root", title: "Blog", slug: "blog" },
    { ...publishedPage, _id: "author-root", title: "Authors", slug: "authors" },
    { ...publishedPage, _id: "blog-child", parentId: "blog-root" },
    { ...publishedPage, _id: "blog-grandchild", parentId: "blog-child" },
    { ...publishedPage, _id: "author-child", parentId: "author-root" },
    { ...publishedPage, _id: "search-page", title: "Search", slug: "search" },
  ];
  const options = {
    ...perspectiveOptions,
    query: "",
    includeAllOnEmptyQuery: true,
    types: ["page"] as const,
  };
  for (const respectSeoVisibility of [true, false]) {
    const response = await searchContent({
      ...options,
      types: [...options.types],
      respectSeoVisibility,
    });
    expect(response.results.map(({ href }) => href).sort()).toEqual([
      "/authors",
      "/blog",
      "/search",
    ]);
  }
});

it("excludes a default-locale Page whose root segment is a configured locale", async () => {
  installFetchMock({
    ...site,
    locales: [{ code: "en-us" }, { code: "es-us" }],
  });
  documents = [{ ...publishedPage, slug: "es-us" }];
  expect((await searchContent(perspectiveOptions)).results).toEqual([]);
});

const customSortCases = [
  { sort: "custom:date:asc", expected: ["a", "t", "z", "b", "m"] },
  { sort: "custom:date:desc", expected: ["z", "t", "a", "b", "m"] },
  { sort: "custom:title:asc", expected: ["a", "b", "m", "t", "z"] },
  { sort: "custom:title:desc", expected: ["z", "t", "m", "b", "a"] },
  { sort: "custom:content-type:asc", expected: ["b", "a", "m", "t", "z"] },
  { sort: "custom:content-type:desc", expected: ["z", "t", "m", "a", "b"] },
  { sort: "custom:file-type:asc", expected: ["a", "m", "z", "t", "b"] },
  { sort: "custom:file-type:desc", expected: ["b", "z", "t", "m", "a"] },
] as const;

function customSortDocuments(): MockDocument[] {
  return [
    {
      _id: "z",
      _type: "resource",
      title: "Zulu",
      publishedAt: "2026-03-01",
      fileType: "PDF",
    },
    {
      _id: "a",
      _type: "blog",
      title: "alpha",
      publishedAt: "2026-01-01",
    },
    {
      _id: "b",
      _type: "article",
      title: "Bravo",
      publishedAt: "invalid",
      fileType: "ZIP",
    },
    { _id: "m", _type: "news", title: "Mike", fileType: "DOC" },
    {
      _id: "t",
      _type: "page",
      title: "Tango",
      _updatedAt: "2026-02-01",
      fileType: "pdf",
    },
  ].map((document) => ({
    ...document,
    slug: document._id,
    locale: "en-us",
    sections: [{ _type: "contentBlock", body: "nutrition" }],
  }));
}

const customSortOptions = {
  siteId: "site-proti",
  locale: "en-us",
  types: ["page", "article", "blog", "news", "resource"],
  includeAllOnEmptyQuery: true,
  perspective: "request",
  respectSeoVisibility: false,
  pageSize: 2,
} satisfies Omit<SearchContentOptions, "query">;

it.each(customSortCases)(
  "sorts $sort across the entire eligible result set before pagination for browse and query",
  async ({ sort, expected }) => {
    documents = customSortDocuments();

    for (const query of ["", "nutrition"]) {
      const ids: string[] = [];
      for (const page of [1, 2, 3]) {
        const response = await searchContent({
          ...customSortOptions,
          query,
          sort,
          page,
        });

        expect(response.sort).toBe(sort);
        expect(response.total).toBe(5);
        expect(response.totalPages).toBe(3);
        ids.push(...response.results.map((result) => result.id));
      }
      expect(ids).toEqual(expected);
    }
  },
);

it("applies custom ordering before the authored result limit and page clamp", async () => {
  documents = customSortDocuments();

  const response = await searchContent({
    ...customSortOptions,
    query: "",
    sort: "custom:title:asc",
    maxResults: 3,
    page: 99,
  });

  expect(response.total).toBe(3);
  expect(response.totalPages).toBe(2);
  expect(response.page).toBe(2);
  expect(response.results.map((result) => result.id)).toEqual(["m"]);
});

it("preserves the standard oldest policy for invalid and missing dates", async () => {
  documents = customSortDocuments();

  const response = await searchContent({
    ...customSortOptions,
    query: "",
    sort: "oldest",
    pageSize: 10,
  });

  expect(response.results.map((result) => result.id)).toEqual([
    "b",
    "m",
    "a",
    "t",
    "z",
  ]);
});
