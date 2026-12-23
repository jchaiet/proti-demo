import { cache } from "react";

import type { CmsImage } from "@/cms/types";

import type {
  SearchContentOptions,
  SearchContentType,
  SearchResponse,
  SearchResult,
  SearchSort,
  SearchTaxonomyItem,
  SearchTaxonomyMatch,
} from "@/cms/types/search";

import {
  resolveSanityImagePreset,
  resolveSanityImageSrcSet,
} from "@/cms/resolvers/image";
import { SANITY_RESPONSIVE_WIDTHS } from "@/cms/resolvers/image-widths";
import { CARD_IMAGE_PRESET_SIZE } from "@/cms/resolvers/image-presets";
import {
  getLocalePrefix,
  normalizePublicDomain,
  prefixPublicPath,
  publicUrlsMatch,
} from "@/lib/routing/public-url";
import { CONTENT_ROUTE_PREFIXES } from "@/lib/routing/route-shapes";
import { buildTaxonomySegments } from "@/lib/routing/taxonomy-segments";
import { extractVisibleText } from "@/cms/search/visible-text";
import {
  compareCustomSortValues,
  compareDates,
  parseCustomSort,
} from "@/cms/search/sort";
import {
  PREPARED_SEARCH_MAX_BYTES,
  PreparedSearchCache,
} from "./search-prepared-cache";

import { sanityFetch, type SanityFetchOptions } from "@/sanity/fetch";
import { cleanId } from "@/sanity/ids";
import {
  canCachePublishedSearchSource,
  readCachedPublishedSearchSource,
} from "@/sanity/queries/search-source";

import {
  SEARCH_CONTENT_QUERY,
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "@/sanity/queries/search";

type SearchIndexing = "inherit" | "index" | "noindex";

interface RawSeo {
  indexing?: SearchIndexing;
  canonicalUrl?: string;
}

interface RawAuthor {
  _id?: string;
  name?: string;
  jobTitle?: string;
}

interface RawTaxonomy {
  _id: string;
  title?: string;
  slug?: string;
  parentId?: string;
}

interface RawSearchDocument {
  _id: string;
  _type: SearchContentType;

  _updatedAt?: string;

  title?: string;
  locale?: string;

  seo?: RawSeo;

  /*
   * Page fields.
   */
  slug?: string;
  isHomepage?: boolean;
  parentId?: string;

  summary?: string;
  publishedAt?: string;

  image?: CmsImage;

  fileType?: string;
  fileSize?: string;

  author?: RawAuthor;

  taxonomy?: RawTaxonomy[];

  sections?: unknown[];
}

interface SearchSiteSettings {
  _id: string;

  name?: string;

  domains?: string[];
  canonicalDomain?: string;

  defaultLocale: string;

  defaultIndexing?: "index" | "noindex";
}

const SEARCH_TYPE_LABELS: Record<SearchContentType, string> = {
  page: "Pages",
  article: "Articles",
  blog: "Blog posts",
  news: "News",
  resource: "Resources",
};

const SEARCH_CONTENT_TYPES: SearchContentType[] = [
  "page",
  "article",
  "blog",
  "news",
  "resource",
];

/** Query-independent data for one eligible document. Never cache a score or
 * snippet: both depend on the current query. The source is read-only here.
 */
interface PreparedSearchDocument {
  // Positional reference into the exact versioned content projection. Do not
  // retain source documents, Portable Text graphs or images in the index.
  documentIndex: number;
  title: string;
  href: string;
  bodyText: string;
  normalizedBodyText: string;
  titleText: string;
  summaryText: string;
  authorText: string;
  taxonomyText: string;
  searchableText: string;
  resultTaxonomy: SearchTaxonomyItem[];
}

const preparedSearchCache = new PreparedSearchCache<
  readonly PreparedSearchDocument[] | "oversize"
>();

function estimatePreparedBytes(prepared: PreparedSearchDocument): number {
  // Count all strings at two bytes per code unit (including duplicates),
  // plus fixed per-record and taxonomy overhead. This estimates retention,
  // rather than claiming a precise JS heap size.
  return (
    512 +
    2 *
      (prepared.title.length +
        prepared.href.length +
        prepared.bodyText.length +
        prepared.normalizedBodyText.length +
        prepared.titleText.length +
        prepared.summaryText.length +
        prepared.authorText.length +
        prepared.taxonomyText.length +
        prepared.searchableText.length) +
    prepared.resultTaxonomy.reduce(
      (bytes, item) =>
        bytes +
        128 +
        2 * (item.id.length + item.title.length + item.path.length),
      0,
    )
  );
}

interface IndexedDocument {
  result: SearchResult;
  image?: CmsImage;
  score: number;
  filterValues: string[];
  sortDate?: string;
}

function normalizeText(value?: string): string {
  return (
    value?.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase() ??
    ""
  );
}

function tokenizeQuery(query: string): string[] {
  return normalizeText(query)
    .split(/[\s.,/#!$%^&*;:{}=\-_`~()?[\]"'<>|\\]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

// Preserve Search's existing first-domain and loopback-prefix policy.
// Sitemap/metadata use getSiteOrigin from public-url.ts instead.
function getSearchSiteOrigin(site: SearchSiteSettings): string | null {
  const domain = normalizePublicDomain(
    site.canonicalDomain ?? site.domains?.[0],
  );

  if (!domain) {
    return null;
  }

  const isLocal =
    domain.startsWith("localhost") ||
    domain.startsWith("127.0.0.1") ||
    domain.startsWith("[::1]");

  return `${isLocal ? "http" : "https"}://${domain}`;
}

function buildPagePath(
  page: RawSearchDocument,
  pagesById: Map<string, RawSearchDocument>,
): string | null {
  if (page.isHomepage) {
    return "/";
  }

  const segments: string[] = [];
  const visited = new Set<string>();

  let current: RawSearchDocument | undefined = page;

  while (current) {
    const id = cleanId(current._id);

    if (!id || visited.has(id)) {
      return null;
    }

    visited.add(id);

    if (!current.isHomepage) {
      if (!current.slug) {
        return null;
      }

      segments.unshift(current.slug);
    }

    const parentId = cleanId(current.parentId);

    if (!parentId) {
      break;
    }

    current = pagesById.get(parentId);

    if (!current) {
      return null;
    }
  }

  return `/${segments.join("/")}`;
}

function isIndexable(
  document: RawSearchDocument,
  site: SearchSiteSettings,
): boolean {
  const override = document.seo?.indexing;

  if (override === "index") {
    return true;
  }

  if (override === "noindex") {
    return false;
  }

  return (site.defaultIndexing ?? "index") === "index";
}

function isCanonicalPublicUrl({
  canonicalUrl,
  publicPath,
  origin,
}: {
  canonicalUrl?: string;
  publicPath: string;
  origin: string | null;
}): boolean {
  if (!canonicalUrl?.trim()) {
    return true;
  }

  if (!origin) {
    /*
     * Without a canonical origin we cannot safely prove
     * this URL is the canonical copy. Exclude it.
     */
    return false;
  }

  try {
    const current = new URL(publicPath, `${origin}/`);

    // Search resolves relative overrides against the document URL, unlike sitemap.
    const canonical = new URL(canonicalUrl, current);

    return publicUrlsMatch(canonical.toString(), current.toString());
  } catch {
    return false;
  }
}

function getSnippet(
  body: string,
  query: string,
  fallback?: string,
): string | undefined {
  const source = body.trim() || fallback?.trim();

  if (!source) {
    return undefined;
  }

  const normalizedSource = normalizeText(source);

  const normalizedQuery = normalizeText(query);

  let start = 0;

  if (normalizedQuery) {
    const matchIndex = normalizedSource.indexOf(normalizedQuery);

    if (matchIndex >= 0) {
      start = Math.max(0, matchIndex - 70);
    }
  }

  const maxLength = 220;

  let snippet = source.slice(start, start + maxLength);

  if (start > 0) {
    snippet = `…${snippet}`;
  }

  if (start + maxLength < source.length) {
    snippet = `${snippet}…`;
  }

  return snippet.trim();
}

function buildScore({
  query,
  tokens,

  title,
  summary,
  body,
  author,
  taxonomy,
}: {
  query: string;
  tokens: string[];

  title: string;
  summary: string;
  body: string;
  author: string;
  taxonomy: string;
}): number {
  const normalizedQuery = normalizeText(query);

  let score = 0;

  if (title === normalizedQuery) {
    score += 120;
  } else if (normalizedQuery && title.includes(normalizedQuery)) {
    score += 60;
  }

  if (normalizedQuery && summary.includes(normalizedQuery)) {
    score += 30;
  }

  if (normalizedQuery && author.includes(normalizedQuery)) {
    score += 20;
  }

  if (normalizedQuery && taxonomy.includes(normalizedQuery)) {
    score += 16;
  }

  if (normalizedQuery && body.includes(normalizedQuery)) {
    score += 12;
  }

  for (const token of tokens) {
    if (title.includes(token)) {
      score += 12;
    }

    if (summary.includes(token)) {
      score += 6;
    }

    if (author.includes(token)) {
      score += 4;
    }

    if (taxonomy.includes(token)) {
      score += 3;
    }

    if (body.includes(token)) {
      score += 2;
    }
  }

  return score;
}

function matchesQuery(searchableText: string, tokens: string[]): boolean {
  if (tokens.length === 0) {
    return false;
  }

  /*
   * Require every query token to be present somewhere in
   * visible content. The words do not need to be in the
   * same field.
   */
  return tokens.every((token) => searchableText.includes(token));
}

function matchesTaxonomy({
  resultTaxonomy,
  requested,
  mode,
}: {
  resultTaxonomy: SearchTaxonomyItem[];

  requested: string[];

  mode: SearchTaxonomyMatch;
}): boolean {
  if (requested.length === 0) {
    return true;
  }

  const values = new Set(
    resultTaxonomy.flatMap((item) => [
      normalizeText(item.id),
      normalizeText(item.path),
    ]),
  );

  const normalizedRequested = requested.map(normalizeText).filter(Boolean);

  if (mode === "all") {
    return normalizedRequested.every((value) => values.has(value));
  }

  return normalizedRequested.some((value) => values.has(value));
}

function buildFacets(
  items: IndexedDocument[],
  visibleTypes: SearchContentType[],
): SearchResponse["facets"] {
  const typeCounts = Object.fromEntries(
    SEARCH_CONTENT_TYPES.map((type) => [type, 0]),
  ) as Record<SearchContentType, number>;

  const taxonomyCounts = new Map<
    string,
    {
      label: string;
      count: number;
    }
  >();

  for (const item of items) {
    typeCounts[item.result.type] += 1;

    for (const taxonomyItem of item.result.taxonomy ?? []) {
      const existing = taxonomyCounts.get(taxonomyItem.path);

      if (existing) {
        existing.count += 1;
      } else {
        taxonomyCounts.set(taxonomyItem.path, {
          label: taxonomyItem.title,
          count: 1,
        });
      }
    }
  }

  return {
    types: visibleTypes.map((type) => ({
      value: type,
      label: SEARCH_TYPE_LABELS[type],
      count: typeCounts[type],
    })),

    taxonomy: Array.from(taxonomyCounts.entries())
      .map(([value, item]) => ({
        value,
        label: item.label,
        count: item.count,
      }))
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, {
          sensitivity: "base",
        }),
      ),
  };
}

function sortResults(
  items: IndexedDocument[],
  sort: SearchSort,
): IndexedDocument[] {
  const sorted = [...items];
  const customSort = parseCustomSort(sort);

  if (customSort) {
    const field =
      customSort.field === "content-type"
        ? "type"
        : customSort.field === "file-type"
          ? "fileType"
          : customSort.field;

    return sorted.sort((a, b) =>
      compareCustomSortValues(a.result[field], b.result[field], customSort),
    );
  }

  switch (sort) {
    case "newest":
      return sorted.sort((a, b) => compareDates(a.sortDate, b.sortDate));

    case "oldest":
      // Preserve legacy standard-sort ordering, including missing dates.
      return sorted.sort((a, b) => -compareDates(a.sortDate, b.sortDate));

    case "title-asc":
      return sorted.sort((a, b) =>
        a.result.title.localeCompare(b.result.title, undefined, {
          sensitivity: "base",
        }),
      );

    case "title-desc":
      return sorted.sort((a, b) =>
        b.result.title.localeCompare(a.result.title, undefined, {
          sensitivity: "base",
        }),
      );

    case "relevance":
    default:
      return sorted.sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }

        return compareDates(a.sortDate, b.sortDate);
      });
  }
}

/**
 * Stream query-independent preparation for the current source snapshot and
 * visibility policy. Uncached and oversize requests can remain streaming.
 */
function* prepareSearchDocuments({
  documents,
  site,
  taxonomyDocuments,
  locale,
  respectSeoVisibility,
}: {
  documents: RawSearchDocument[];
  site: SearchSiteSettings;
  taxonomyDocuments: RawTaxonomy[];
  locale: string;
  respectSeoVisibility: boolean;
}): Generator<PreparedSearchDocument> {
  const origin = getSearchSiteOrigin(site);
  const localePrefix = getLocalePrefix(locale, site.defaultLocale);
  const pagesById = new Map(
    documents
      .filter((document) => document._type === "page")
      .map((document) => [cleanId(document._id), document]),
  );
  const taxonomyById = new Map(
    taxonomyDocuments.map((item) => [cleanId(item._id), item]),
  );

  for (const [documentIndex, document] of documents.entries()) {
    if (
      !document.title ||
      (respectSeoVisibility && !isIndexable(document, site))
    ) {
      continue;
    }

    let href: string | null = null;

    if (document._type === "page") {
      const pagePath = buildPagePath(document, pagesById);

      if (!pagePath) {
        continue;
      }

      href = prefixPublicPath(pagePath, localePrefix);
    } else {
      if (!document.slug) {
        continue;
      }

      const routePrefix = CONTENT_ROUTE_PREFIXES[document._type];

      href = prefixPublicPath(`/${routePrefix}/${document.slug}`, localePrefix);
    }

    if (
      respectSeoVisibility &&
      !isCanonicalPublicUrl({
        canonicalUrl: document.seo?.canonicalUrl,

        publicPath: href,

        origin,
      })
    ) {
      continue;
    }

    const bodyText = extractVisibleText(document.sections);

    const normalizedBodyText = normalizeText(bodyText);

    const titleText = normalizeText(document.title);

    const summaryText = normalizeText(document.summary);

    const authorText = normalizeText(document.author?.name);

    const resultTaxonomy = (document.taxonomy ?? [])
      .map((item): SearchTaxonomyItem | null => {
        const path = buildTaxonomySegments(item, taxonomyById)?.join("/");

        if (!path || !item.title) {
          return null;
        }

        return {
          id: cleanId(item._id),

          title: item.title,

          path,
        };
      })
      .filter((item): item is SearchTaxonomyItem => item !== null);

    const taxonomyText = normalizeText(
      resultTaxonomy.map((item) => item.title).join(" "),
    );

    const searchableText = normalizeText(
      [
        document.title,
        document.summary,
        document.author?.name,
        resultTaxonomy.map((item) => item.title).join(" "),
        bodyText,
      ]
        .filter(Boolean)
        .join(" "),
    );

    yield {
      documentIndex,
      title: document.title,
      href,
      bodyText,
      normalizedBodyText,
      titleText,
      summaryText,
      authorText,
      taxonomyText,
      searchableText,
      resultTaxonomy,
    };
  }
}

/** Match, score and assemble a fresh result for this query only. */
function matchPreparedSearchDocument(
  prepared: PreparedSearchDocument,
  document: RawSearchDocument,
  query: string,
  tokens: string[],
  includeResponsiveImages: boolean | undefined,
): IndexedDocument | null {
  const {
    title,
    href,
    bodyText,
    normalizedBodyText,
    titleText,
    summaryText,
    authorText,
    taxonomyText,
    searchableText,
    resultTaxonomy,
  } = prepared;

  if (tokens.length > 0 && !matchesQuery(searchableText, tokens)) {
    return null;
  }

  const score = buildScore({
    query,
    tokens,

    title: titleText,

    summary: summaryText,

    body: normalizedBodyText,

    author: authorText,

    taxonomy: taxonomyText,
  });

  const description = document.summary?.trim() || getSnippet(bodyText, query);

  const imageUrl = resolveSanityImagePreset(document.image, "card");

  const result: SearchResult = {
    id: cleanId(document._id),

    type: document._type,

    title,

    description,

    href,

    imageUrl,
    ...(document.image?.asset?._ref && imageUrl
      ? {
          imageWidth: CARD_IMAGE_PRESET_SIZE.width,
          imageHeight: CARD_IMAGE_PRESET_SIZE.height,
        }
      : {}),

    imageAlt: document.image?.alt ?? "",

    date: document.publishedAt ?? document._updatedAt,

    fileType: document.fileType,
    fileSize: document.fileSize,

    author: document.author
      ? {
          id: cleanId(document.author._id),

          name: document.author.name ?? "",

          jobTitle: document.author.jobTitle,
        }
      : undefined,

    taxonomy: resultTaxonomy.length > 0 ? resultTaxonomy : undefined,
  };

  return {
    result,
    ...(includeResponsiveImages ? { image: document.image } : {}),
    score,

    filterValues: [
      document._type,
      document.fileType,
      document.fileSize,
      ...resultTaxonomy.flatMap((item) => [item.id, item.title, item.path]),
    ]
      .map((value) => normalizeText(value))
      .filter(Boolean),

    sortDate: document.publishedAt ?? document._updatedAt,
  };
}

// Preserve render-local memoization, including the perspective and cache
// eligibility in the key. Eligible callers use the same published source key;
// uncached request-perspective reads still inherit authenticated Draft Mode.
type SearchPerspective = NonNullable<SearchContentOptions["perspective"]>;

function searchSourceOptions(
  perspective: SearchPerspective,
): SanityFetchOptions {
  return {
    revalidate: 0,
    ...(perspective === "request" ? {} : { perspective: "published" }),
  };
}

const readSearchSource = cache(
  async <T>(
    query: string,
    siteId: string,
    locale: string,
    perspective: SearchPerspective,
    usePersistentCache: boolean,
  ): Promise<{ data: T; revision: string | null }> => {
    if (usePersistentCache) {
      return readCachedPublishedSearchSource<T>(query, siteId, locale);
    }
    return {
      data: await sanityFetch<T>(
        query,
        { siteId, locale },
        searchSourceOptions(perspective),
      ),
      revision: null,
    };
  },
);

export async function searchContent(
  options: SearchContentOptions,
): Promise<SearchResponse> {
  const query = options.query.trim().slice(0, 200);

  // Temporary, opt-in profiling for Batch 3B. No query text or content is logged.
  const searchPerfEnabled = process.env.PROTI_SEARCH_PERF_DEBUG === "1";
  const searchPerfStart = searchPerfEnabled ? performance.now() : 0;
  const searchFetchMs: Record<string, number> = {};
  const elapsedMs = (start: number) =>
    Math.round((performance.now() - start) * 10) / 10;

  async function measureSanityFetch<T>(
    name: "site" | "content" | "taxonomy",
    operation: () => Promise<T>,
  ): Promise<T> {
    if (!searchPerfEnabled) return operation();

    const start = performance.now();
    try {
      return await operation();
    } finally {
      searchFetchMs[name] = elapsedMs(start);
    }
  }

  const page = Math.max(1, options.page ?? 1);

  const pageSize = Math.min(1000, Math.max(1, options.pageSize ?? 12));

  const sort = options.sort ?? "relevance";

  const types = options.types?.length
    ? Array.from(new Set(options.types))
    : (["page", "blog"] satisfies SearchContentType[]);

  const taxonomy = Array.from(
    new Set(
      (options.taxonomy ?? []).map((value) => value.trim()).filter(Boolean),
    ),
  );

  const taxonomyMatch = options.taxonomyMatch ?? "any";

  // Independent visitor Taxonomy groups are combined with AND. Each group
  // determines whether its selected terms use ANY or ALL matching.
  // Ignore empty groups so an unselected group does not affect results.
  const taxonomyGroups = (options.taxonomyGroups ?? [])
    .map((group) => ({
      taxonomy: Array.from(
        new Set(group.taxonomy.map((value) => value.trim()).filter(Boolean)),
      ),
      taxonomyMatch: group.taxonomyMatch,
    }))
    .filter((group) => group.taxonomy.length > 0);

  const taxonomyScope = Array.from(
    new Set(
      (options.taxonomyScope ?? [])
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  );

  const taxonomyScopeMatch = options.taxonomyScopeMatch ?? "any";

  const filters = Array.from(
    new Set(
      (options.filters ?? [])
        .map((value) => normalizeText(value))
        .filter(Boolean),
    ),
  );

  const respectSeoVisibility = options.respectSeoVisibility ?? true;

  if (!query && !options.includeAllOnEmptyQuery) {
    return {
      query,
      locale: options.locale,

      page,
      pageSize,

      total: 0,
      totalPages: 0,

      sort,

      filters: {
        types,
        taxonomy,
        taxonomyMatch,
      },

      facets: {
        types: types.map((type) => ({
          value: type,
          label: SEARCH_TYPE_LABELS[type],
          count: 0,
        })),
        taxonomy: [],
      },

      results: [],
    };
  }

  const perspective = options.perspective ?? "published";
  const { siteId, locale } = options;
  const usePersistentCache = await canCachePublishedSearchSource(perspective);
  const sourcePerspective = usePersistentCache ? "published" : perspective;
  const fetchStart = searchPerfEnabled ? performance.now() : 0;
  const [siteSource, contentSource, taxonomySource] = await Promise.all([
    measureSanityFetch("site", () =>
      readSearchSource<SearchSiteSettings | null>(
        SEARCH_SITE_SETTINGS_QUERY,
        siteId,
        locale,
        sourcePerspective,
        usePersistentCache,
      ),
    ),
    measureSanityFetch("content", () =>
      readSearchSource<RawSearchDocument[]>(
        SEARCH_CONTENT_QUERY,
        siteId,
        locale,
        sourcePerspective,
        usePersistentCache,
      ),
    ),
    measureSanityFetch("taxonomy", () =>
      readSearchSource<RawTaxonomy[]>(
        SEARCH_TAXONOMY_QUERY,
        siteId,
        locale,
        sourcePerspective,
        usePersistentCache,
      ),
    ),
  ]);

  const parallelFetchMs = searchPerfEnabled ? elapsedMs(fetchStart) : 0;
  const { data: site } = siteSource;
  const { data: documents } = contentSource;
  const { data: taxonomyDocuments } = taxonomySource;

  if (!site) {
    return {
      query,
      locale: options.locale,

      page,
      pageSize,

      total: 0,
      totalPages: 0,

      sort,

      filters: {
        types,
        taxonomy,
        taxonomyMatch,
      },

      facets: {
        types: types.map((type) => ({
          value: type,
          label: SEARCH_TYPE_LABELS[type],
          count: 0,
        })),
        taxonomy: [],
      },

      results: [],
    };
  }

  const tokens = tokenizeQuery(query);

  const indexStart = searchPerfEnabled ? performance.now() : 0;
  // Source reads always happen first. A hit requires every source revision to
  // agree, so a webhook/TTL refill of even one source invalidates preparation.
  // Project/dataset/API version and published perspective are already isolated
  // by the source cache; UUIDs are unique per fill, not per document or Site.
  const revisions = [
    siteSource.revision,
    contentSource.revision,
    taxonomySource.revision,
  ];
  const revision =
    usePersistentCache &&
    revisions.every((value) => typeof value === "string" && value.length > 0)
      ? JSON.stringify(revisions)
      : null;
  const preparedKey = JSON.stringify([siteId, locale, respectSeoVisibility]);
  const entry = revision
    ? preparedSearchCache.read(preparedKey, revision)
    : undefined;
  const cached = entry === "oversize" ? undefined : entry;
  let preparedCacheStatus =
    entry === "oversize"
      ? "oversize"
      : cached
        ? "hit"
        : revision
          ? "miss"
          : "bypass";
  let candidate: PreparedSearchDocument[] | undefined =
    revision && entry === undefined ? [] : undefined;
  const cacheEntryOverhead =
    256 + 2 * (preparedKey.length + (revision?.length ?? 0));
  let estimatedBytes = cacheEntryOverhead;
  const indexed: IndexedDocument[] = [];

  for (const prepared of cached ??
    prepareSearchDocuments({
      documents,
      site,
      taxonomyDocuments,
      locale,
      respectSeoVisibility,
    })) {
    if (candidate) {
      estimatedBytes += estimatePreparedBytes(prepared);
      if (estimatedBytes > PREPARED_SEARCH_MAX_BYTES) {
        // Release the partial candidate and continue without caching; never
        // truncate search results or retain an unbounded preparation array.
        candidate = undefined;
        preparedCacheStatus = "oversize";
      } else {
        candidate.push(prepared);
      }
    }
    const matched = matchPreparedSearchDocument(
      prepared,
      documents[prepared.documentIndex],
      query,
      tokens,
      options.includeResponsiveImages,
    );
    if (matched) indexed.push(matched);
  }

  // No await between the lookup, preparation and store: overlapping requests
  // in one process with the same source revisions can reuse a completed index.
  if (revision && candidate) {
    preparedSearchCache.write(preparedKey, revision, candidate, estimatedBytes);
  } else if (
    revision &&
    entry === undefined &&
    preparedCacheStatus === "oversize"
  ) {
    // Remember only the oversize decision for this revision, not its content.
    // Subsequent reads can stream immediately without building another candidate.
    preparedSearchCache.write(
      preparedKey,
      revision,
      "oversize",
      cacheEntryOverhead,
    );
  }

  /*
   * Authored Taxonomy scope is applied before visitor filters. This keeps a
   * Dynamic Document List inside its configured content boundary while still
   * allowing visitors to filter that scoped set independently.
   */
  const indexMs = searchPerfEnabled ? elapsedMs(indexStart) : 0;
  const scopeStart = searchPerfEnabled ? performance.now() : 0;
  const scoped = indexed.filter((item) => {
    if (!types.includes(item.result.type)) {
      return false;
    }

    return matchesTaxonomy({
      resultTaxonomy: item.result.taxonomy ?? [],

      requested: taxonomyScope,

      mode: taxonomyScopeMatch,
    });
  });

  /*
   * Facets are calculated from every query-matching document inside the
   * authored scope before the currently selected visitor filters are applied.
   */
  const scopeMs = searchPerfEnabled ? elapsedMs(scopeStart) : 0;
  const facetsStart = searchPerfEnabled ? performance.now() : 0;
  const facets = buildFacets(scoped, types);
  const facetsMs = searchPerfEnabled ? elapsedMs(facetsStart) : 0;

  const filtersStart = searchPerfEnabled ? performance.now() : 0;
  const filtered = scoped.filter((item) => {
    if (
      filters.length > 0 &&
      !filters.some((filter) => item.filterValues.includes(filter))
    ) {
      return false;
    }

    const resultTaxonomy = item.result.taxonomy ?? [];

    if (
      !matchesTaxonomy({
        resultTaxonomy,
        requested: taxonomy,
        mode: taxonomyMatch,
      })
    ) {
      return false;
    }

    return taxonomyGroups.every((group) =>
      matchesTaxonomy({
        resultTaxonomy,
        requested: group.taxonomy,
        mode: group.taxonomyMatch,
      }),
    );
  });

  const filtersMs = searchPerfEnabled ? elapsedMs(filtersStart) : 0;
  const sortStart = searchPerfEnabled ? performance.now() : 0;
  const sorted = sortResults(filtered, sort);
  const sortMs = searchPerfEnabled ? elapsedMs(sortStart) : 0;

  const maxResults = options.maxResults
    ? Math.min(Math.max(options.maxResults, 1), 1000)
    : undefined;

  const limited = maxResults ? sorted.slice(0, maxResults) : sorted;

  const total = limited.length;

  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

  const safePage = totalPages === 0 ? 1 : Math.min(page, totalPages);

  const start = (safePage - 1) * pageSize;

  const results = limited.slice(start, start + pageSize).map((item) => {
    // Never expose the cached taxonomy objects to a response consumer.
    const result = item.result.taxonomy
      ? {
          ...item.result,
          taxonomy: item.result.taxonomy.map((entry) => ({ ...entry })),
        }
      : item.result;

    // Keep candidate generation out of the full matching/indexing loop.
    // Document Lists and existing callers retain their fixed URL contract.
    if (
      !options.includeResponsiveImages ||
      !item.result.imageUrl ||
      !item.image?.asset?._ref
    ) {
      return result;
    }

    const imageSrcSet = resolveSanityImageSrcSet(
      item.image,
      SANITY_RESPONSIVE_WIDTHS.standard,
      {
        aspectRatio:
          CARD_IMAGE_PRESET_SIZE.width / CARD_IMAGE_PRESET_SIZE.height,
      },
    );

    return imageSrcSet ? { ...result, imageSrcSet } : result;
  });

  if (searchPerfEnabled) {
    console.info(
      "[Proti search perf]",
      JSON.stringify({
        stage: "resolver",
        queryIsEmpty: query.length === 0,
        // These are observed waits, not necessarily upstream network requests.
        sourceCacheEligible: usePersistentCache,
        preparedCacheStatus,
        perspective,
        respectSeoVisibility,
        explicitNoindexDocuments: documents.filter(
          (document) => document.seo?.indexing === "noindex",
        ).length,
        nonIndexableDocuments: documents.filter(
          (document) => !isIndexable(document, site),
        ).length,
        fetchMs: searchFetchMs,
        parallelFetchMs,
        indexMs,
        scopeMs,
        facetsMs,
        filtersMs,
        sortMs,
        totalMs: elapsedMs(searchPerfStart),
        fetchedDocuments: documents.length,
        fetchedTaxonomy: taxonomyDocuments.length,
        queryMatches: indexed.length,
        scopedMatches: scoped.length,
        filteredMatches: filtered.length,
        returned: results.length,
      }),
    );
  }

  return {
    query,
    locale: options.locale,

    page: safePage,

    pageSize,

    total,
    totalPages,

    sort,

    filters: {
      types,
      taxonomy,
      taxonomyMatch,
    },

    facets,

    results,
  };
}
