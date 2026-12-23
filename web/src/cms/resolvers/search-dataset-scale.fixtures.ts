// Test-only synthetic Sanity projections. No CMS clients or runtime imports.
import assert from "node:assert/strict";
import type { SearchContentOptions, SearchResponse } from "@/cms/types/search";

export const DATASET_SIZES = [100, 1000, 5000, 10000, 25000] as const;
export const PAGE_SIZE = 12;

const site = {
  _id: "synthetic-scale-site",
  defaultLocale: "en-us",
  domains: ["example.test"],
};
const taxonomy = [
  { _id: "topics", title: "Topics", slug: "topics" },
  { _id: "audiences", title: "Audiences", slug: "audiences" },
  ...Array.from({ length: 5 }, (_, i) => ({
    _id: `tax-${i}`,
    title: `Category ${i}`,
    slug: `category-${i}`,
    parentId: "topics",
  })),
  ...Array.from({ length: 4 }, (_, i) => ({
    _id: `audience-${i}`,
    title: `Audience ${i}`,
    slug: `audience-${i}`,
    parentId: "audiences",
  })),
];

const id = (i: number) => `doc-${String(i).padStart(5, "0")}`;
const dateRank = (i: number, size: number) => (i * 37) % size;
const topic = (i: number) => i % 5;
const audience = (i: number) => i % 4;
const visible = (i: number) => i % 10 !== 0;

export function makeDataset(size: number) {
  // A multiple of 100 makes selectivity repeatable; 37 is coprime to all
  // supported sizes, so shuffled dates are unique and exercise real sorting.
  assert.ok(
    DATASET_SIZES.some((value) => value === size),
    "Unsupported dataset size",
  );
  const documents = Array.from({ length: size }, (_, i) => ({
    _id: id(i),
    _type: i % 2 ? "blog" : "page",
    locale: site.defaultLocale,
    title: `Nutrition guide ${String(i).padStart(5, "0")}`,
    slug: `guide-${i}`,
    summary: "A practical guide to food, exercise and daily habits.",
    publishedAt: new Date(
      Date.UTC(2025, 0, 1 + dateRank(i, size)),
    ).toISOString(),
    seo: { indexing: visible(i) ? "index" : "noindex" },
    taxonomy: [taxonomy[2 + topic(i)], taxonomy[7 + audience(i)]],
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
                text: `needle${String(i).padStart(5, "0")}end ${audience(i) === 1 ? "mobility " : ""}${"Practical nutrition and daily activity guidance. ".repeat(5 + (i % 6))}`,
              },
            ],
          },
        ],
      },
      {
        _type: "accordionBlock",
        items: [{ title: "Daily habits", body: "Build healthy routines." }],
      },
    ],
  }));
  return { site, documents, taxonomy };
}

type Scenario = {
  name: string;
  options: SearchContentOptions;
  // Independent expectations derived from fixture indices, not resolver output.
  scope: (i: number) => boolean;
  visitor: (i: number) => boolean;
  titleOrder?: boolean;
};

export function makeScenarios(size: number): Scenario[] {
  const base: SearchContentOptions = {
    siteId: site._id,
    locale: site.defaultLocale,
    query: "nutrition",
    pageSize: PAGE_SIZE,
    perspective: "published",
  };
  const all = () => true;
  return [
    { name: "broad-relevance", options: base, scope: visible, visitor: all },
    {
      name: "selective-body",
      options: {
        ...base,
        query: `needle${String(size - 1).padStart(5, "0")}end`,
      },
      scope: (i) => i === size - 1,
      visitor: all,
    },
    {
      name: "multi-token",
      options: { ...base, query: "nutrition mobility" },
      scope: (i) => visible(i) && audience(i) === 1,
      visitor: all,
    },
    {
      name: "zero-result",
      options: { ...base, query: "zzsyntheticnomatchzz" },
      scope: () => false,
      visitor: all,
    },
    {
      name: "taxonomy-any",
      options: {
        ...base,
        taxonomy: ["tax-1", "audiences/audience-1"],
        taxonomyMatch: "any",
      },
      scope: visible,
      visitor: (i) => topic(i) === 1 || audience(i) === 1,
    },
    {
      name: "taxonomy-all",
      options: {
        ...base,
        taxonomy: ["tax-1", "audiences/audience-1"],
        taxonomyMatch: "all",
      },
      scope: visible,
      visitor: (i) => topic(i) === 1 && audience(i) === 1,
    },
    {
      name: "title-ascending",
      options: { ...base, sort: "title-asc" },
      scope: visible,
      visitor: all,
      titleOrder: true,
    },
    {
      name: "newest-deep-page",
      options: { ...base, sort: "newest", page: 500 },
      scope: visible,
      visitor: all,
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
      scope: all,
      visitor: all,
    },
    {
      name: "editorial-scoped-capped",
      options: {
        ...base,
        query: "",
        includeAllOnEmptyQuery: true,
        respectSeoVisibility: false,
        taxonomyScope: ["tax-2"],
        taxonomyGroups: [
          { taxonomy: ["audience-0", "audience-1"], taxonomyMatch: "any" },
        ],
        filters: ["blog"],
        maxResults: 100,
        sort: "newest",
        page: 2,
      },
      scope: (i) => topic(i) === 2,
      visitor: (i) => i % 2 === 1 && audience(i) === 1,
    },
  ];
}

export function expectedResponse(size: number, scenario: Scenario) {
  const scoped = Array.from({ length: size }, (_, i) => i).filter(
    scenario.scope,
  );
  const sorted = scoped
    .filter(scenario.visitor)
    .sort((a, b) =>
      scenario.titleOrder ? a - b : dateRank(b, size) - dateRank(a, size),
    );
  const limited = sorted.slice(0, scenario.options.maxResults ?? sorted.length);
  const total = limited.length;
  const totalPages = Math.ceil(total / PAGE_SIZE);
  const page = totalPages
    ? Math.min(scenario.options.page ?? 1, totalPages)
    : 1;
  const taxonomyCounts: Record<string, number> = {};
  for (const i of scoped) {
    for (const path of [
      `topics/category-${topic(i)}`,
      `audiences/audience-${audience(i)}`,
    ]) {
      taxonomyCounts[path] = (taxonomyCounts[path] ?? 0) + 1;
    }
  }
  return {
    total,
    totalPages,
    page,
    ids: limited.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(id),
    types: {
      page: scoped.filter((i) => i % 2 === 0).length,
      blog: scoped.filter((i) => i % 2 === 1).length,
    },
    taxonomy: taxonomyCounts,
  };
}

export function validateResponse(
  result: SearchResponse,
  scenario: Scenario,
  expected: ReturnType<typeof expectedResponse>,
) {
  const context = scenario.name;
  assert.equal(result.query, scenario.options.query, context);
  assert.equal(result.locale, site.defaultLocale, context);
  assert.equal(result.sort, scenario.options.sort ?? "relevance", context);
  assert.equal(result.pageSize, PAGE_SIZE, context);
  assert.equal(result.total, expected.total, context);
  assert.equal(result.totalPages, expected.totalPages, context);
  assert.equal(result.page, expected.page, context);
  assert.deepEqual(
    result.results.map((item) => item.id),
    expected.ids,
    context,
  );
  assert.deepEqual(
    Object.fromEntries(
      result.facets.types.map((item) => [item.value, item.count]),
    ),
    expected.types,
    context,
  );
  assert.deepEqual(
    Object.fromEntries(
      result.facets.taxonomy.map((item) => [item.value, item.count]),
    ),
    expected.taxonomy,
    context,
  );
  assert.equal(
    result.facets.taxonomy.length,
    Object.keys(expected.taxonomy).length,
    context,
  );
  assert.equal(
    new Set(result.results.map((item) => item.id)).size,
    result.results.length,
    context,
  );
}
