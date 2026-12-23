import type {
  DocumentItem,
  DocumentListBlockProps,
  FilterGroup,
  FilterOption,
  SortOption,
} from "mino-ui/blocks/DocumentListBlock";

import type {
  CmsDocumentListBlock,
  CmsDocumentListTaxonomyMatchLogic,
} from "@/cms/types";

import { mapSectionHeading } from "@/cms/mappers/section-heading";

import { resolveDynamicDocumentList } from "@/cms/resolvers/document-list";
import { searchContent } from "@/cms/resolvers/search";
import {
  parsePositiveInt,
  searchParamRecordToUrlSearchParams,
  type SearchParamRecord,
} from "@/cms/search/params";

import { siteLocaleToLanguageTag } from "@/lib/routing/locale";
import { getAppMessages } from "@/i18n/messages";

import {
  getDynamicTaxonomyIds,
  getSelectedFilter,
  hasActiveSelection,
  mapFilterOptions,
  mapSortOptions,
  mapTaxonomyFilterGroups,
  normalizeControlValue,
  normalizeSortValue,
  paginateDocuments,
  parseAllowedSelection,
  resolveListingSort,
  resolveRequestedSort,
  type MappedTaxonomyFilterGroup,
} from "./document-list-controls";
import {
  mapManualDocumentListItems,
  mapSearchResult,
} from "./document-list-items";

export type DocumentListMappedProps = Omit<
  DocumentListBlockProps,
  | "searchQuery"
  | "selectedFilter"
  | "selectedSort"
  | "onSearchChange"
  | "onFilterChange"
  | "onSortChange"
  | "currentPage"
  | "totalPages"
  | "totalResults"
  | "onPageChange"
  | "isLoading"
>;

export interface ServerDocumentListState {
  searchQuery: string;

  selectedFilter: string | string[];

  /** Legacy singular Taxonomy selection. */
  selectedTaxonomy: string | string[];

  selectedTaxonomyGroups?: Record<string, string | string[]>;

  selectedSort: string;

  currentPage: number;
  totalPages: number;
  totalResults: number;
}

export interface MappedDocumentListBlock {
  props: DocumentListMappedProps;

  sourceMode: "manual" | "dynamic";

  enableSearch: boolean;

  enableSorting: boolean;

  enablePagination: boolean;

  itemsPerPage: number;

  serverState?: ServerDocumentListState;
}

export interface DocumentListMapperContext {
  siteId: string;
  locale: string;
  localePrefix?: string;
  visualEditing?: boolean;

  searchParams?: SearchParamRecord;
}

function hasActiveServerFilters(
  state: ServerDocumentListState | undefined,
): boolean {
  if (!state) {
    return false;
  }

  if (
    hasActiveSelection(state.selectedFilter) ||
    hasActiveSelection(state.selectedTaxonomy)
  ) {
    return true;
  }

  return Object.values(state.selectedTaxonomyGroups ?? {}).some((value) =>
    hasActiveSelection(value),
  );
}

async function resolveServerDocumentList({
  block,
  context,
  filterOptions,
  taxonomyFilterGroups,
  sortOptions,
  itemsPerPage,
  enablePagination,
}: {
  block: CmsDocumentListBlock;
  context: DocumentListMapperContext;
  filterOptions: FilterOption[];
  taxonomyFilterGroups: MappedTaxonomyFilterGroup[];
  sortOptions: SortOption[];
  itemsPerPage: number;
  enablePagination: boolean;
}): Promise<{
  documents: DocumentItem[];
  state: ServerDocumentListState;
}> {
  const params = searchParamRecordToUrlSearchParams(context.searchParams);

  const query =
    block.enableSearch === false ? "" : (params.get("q")?.trim() ?? "");

  const filterLogic = block.filterLogic ?? "radio";

  const filterValues = parseAllowedSelection(
    params,
    "filter",
    filterOptions,
    filterLogic,
  );

  const selectedTaxonomyGroups: Record<string, string | string[]> = {};
  const activeTaxonomyGroups: {
    taxonomy: string[];
    taxonomyMatch: CmsDocumentListTaxonomyMatchLogic;
  }[] = [];

  for (const group of taxonomyFilterGroups) {
    const values = parseAllowedSelection(
      params,
      group.paramName,
      group.options,
      group.logic,
    );

    selectedTaxonomyGroups[group.id] = getSelectedFilter(group.logic, values);

    if (values.length > 0) {
      activeTaxonomyGroups.push({
        taxonomy: values,
        taxonomyMatch: group.matchLogic,
      });
    }
  }

  const legacyTaxonomyGroup = taxonomyFilterGroups.find(
    (group) => group.id === "taxonomy",
  );

  const legacyTaxonomyValues = legacyTaxonomyGroup
    ? (() => {
        const selected = selectedTaxonomyGroups[legacyTaxonomyGroup.id];
        return (Array.isArray(selected) ? selected : [selected])
          .map(normalizeControlValue)
          .filter((value) => value && value !== "all");
      })()
    : [];

  const selectedTaxonomy = legacyTaxonomyGroup
    ? (selectedTaxonomyGroups[legacyTaxonomyGroup.id] ?? [])
    : [];

  const requestedPage = enablePagination
    ? parsePositiveInt(params.get("page"), 1)
    : 1;

  const contentTypes = block.dynamicContentTypes ?? [];

  const requiresSearchQuery =
    block.requireSearchQuery === true &&
    (block.enableSearch !== false || block.enableFilters === true);

  const hasActiveFilters =
    filterValues.some((value) => value && value !== "all") ||
    activeTaxonomyGroups.some((group) => group.taxonomy.length > 0);

  const makeState = ({
    searchQuery,
    selectedSort,
    currentPage = 1,
    totalPages = 1,
    totalResults = 0,
  }: {
    searchQuery: string;
    selectedSort: string;
    currentPage?: number;
    totalPages?: number;
    totalResults?: number;
  }): ServerDocumentListState => ({
    searchQuery,
    selectedFilter: getSelectedFilter(filterLogic, filterValues),
    selectedTaxonomy,
    selectedTaxonomyGroups,
    selectedSort,
    currentPage,
    totalPages,
    totalResults,
  });

  if (requiresSearchQuery && !query && !hasActiveFilters) {
    const selectedSort = resolveRequestedSort({
      block,
      query,
      params,
      sortOptions,
    });

    return {
      documents: [],
      state: makeState({
        searchQuery: "",
        selectedSort,
      }),
    };
  }

  if (contentTypes.length === 0) {
    const selectedSort = query
      ? resolveRequestedSort({ block, query, params, sortOptions })
      : resolveListingSort({ block, params, sortOptions });

    return {
      documents: [],
      state: makeState({
        searchQuery: query,
        selectedSort,
      }),
    };
  }

  const taxonomyIds = getDynamicTaxonomyIds(block);
  const dynamicLimit = Math.min(Math.max(block.dynamicLimit ?? 50, 1), 200);
  const includesPages = contentTypes.includes("page");
  const respectSeoVisibility = block.respectSeoVisibility === true;
  if (process.env.PROTI_SEARCH_PERF_DEBUG === "1") {
    console.info(
      "[Proti search perf]",
      JSON.stringify({
        stage: "document-list-policy",
        locale: context.locale,
        authoredRespectSeoVisibility: block.respectSeoVisibility ?? null,
        respectSeoVisibility,
      }),
    );
  }
  const requestedSort = normalizeSortValue(params.get("sort") ?? undefined);
  const requiresSearchSort =
    requestedSort === "relevance" ||
    requestedSort?.startsWith("custom:") === true;

  /*
   * Any active visitor search uses the full Search resolver so matching is not
   * limited to the initial Dynamic result window. Page listings also use the
   * Search resolver even before a query so nested Page URLs can be assembled
   * from their parent hierarchy instead of assuming every Page is top-level.
   * Taxonomy filter groups and custom/relevance visitor sorts also require the
   * Search resolver because their behavior is richer than the lightweight
   * listing query. SEO-aware lists must also use the Search resolver even
   * when browsing without a query, so eligibility is applied before limits.
   */
  if (
    query ||
    hasActiveFilters ||
    includesPages ||
    respectSeoVisibility ||
    taxonomyFilterGroups.length > 0 ||
    requiresSearchSort
  ) {
    const sort = resolveRequestedSort({
      block,
      query,
      params,
      sortOptions,
    });

    const usesLegacyTaxonomy = Boolean(legacyTaxonomyGroup);

    // Published browsing lists use the same post-pagination candidates as Search.
    // The public API and visual editing retain their existing contracts.
    const includeResponsiveImages = !context.visualEditing;

    const response = await searchContent({
      // Editorial lists preserve authenticated Draft Mode, unlike public Search.
      perspective: "request",
      siteId: context.siteId,
      locale: context.locale,

      query,
      includeAllOnEmptyQuery: !query,
      ...(includeResponsiveImages ? { includeResponsiveImages: true } : {}),

      page: requestedPage,
      pageSize: enablePagination ? itemsPerPage : 1000,

      types: contentTypes,

      taxonomy: usesLegacyTaxonomy ? legacyTaxonomyValues : [],
      taxonomyMatch: legacyTaxonomyGroup?.matchLogic ?? "any",
      taxonomyGroups: usesLegacyTaxonomy ? undefined : activeTaxonomyGroups,

      taxonomyScope: taxonomyIds,
      taxonomyScopeMatch: block.dynamicTaxonomyMatchLogic ?? "any",

      sort,
      filters: filterValues,

      /*
       * Editorial listings include otherwise eligible content by default.
       * Dedicated Search lists can opt into the same SEO eligibility rules
       * as the public Search API.
       */
      respectSeoVisibility,

      maxResults: query || hasActiveFilters ? undefined : dynamicLimit,
    });

    return {
      documents: response.results.map((result) =>
        mapSearchResult(result, includeResponsiveImages),
      ),

      state: makeState({
        searchQuery: response.query,
        selectedSort: response.sort,
        currentPage: response.page,
        totalPages: Math.max(1, response.totalPages),
        totalResults: response.total,
      }),
    };
  }

  const listingSort = resolveListingSort({
    block,
    params,
    sortOptions,
  });

  const listingDocuments = await resolveDynamicDocumentList({
    siteId: context.siteId,
    locale: context.locale,
    localePrefix: context.localePrefix,
    contentTypes,
    taxonomyIds,
    taxonomyMatchLogic: block.dynamicTaxonomyMatchLogic ?? "any",
    sort: listingSort,
    limit: dynamicLimit,
    visualEditing: context.visualEditing,
    includeResponsiveImages: !context.visualEditing,
  });

  // Active visitor filters always take the Search path above.
  const paginated = paginateDocuments({
    documents: listingDocuments,
    requestedPage,
    itemsPerPage,
    enablePagination,
  });

  return {
    documents: paginated.documents,
    state: makeState({
      searchQuery: "",
      selectedSort: listingSort,
      currentPage: paginated.currentPage,
      totalPages: paginated.totalPages,
      totalResults: paginated.totalResults,
    }),
  };
}

export async function mapDocumentListBlock(
  block: CmsDocumentListBlock,
  context: DocumentListMapperContext,
): Promise<MappedDocumentListBlock> {
  const sourceMode = block.sourceMode ?? "manual";

  const heading = mapSectionHeading(block.heading);

  const filterOptions = mapFilterOptions(block);

  const taxonomyFilterGroups = mapTaxonomyFilterGroups(block);

  const filterGroups: FilterGroup[] =
    sourceMode === "dynamic"
      ? [
          ...(filterOptions.length > 0
            ? [
                {
                  id: "content",
                  title: block.filterTitle ?? "Categories",
                  options: filterOptions,
                  logic: block.filterLogic ?? "radio",
                } satisfies FilterGroup,
              ]
            : []),
          ...taxonomyFilterGroups.map(
            (group) =>
              ({
                id: group.id,
                title: group.title,
                options: group.options,
                logic: group.logic,
              }) satisfies FilterGroup,
          ),
        ]
      : [];

  const documentListMessages = getAppMessages(context.locale).documentList;

  const { sortOptions: sortOptionLabels, ...documentListLabels } =
    documentListMessages;

  const sortOptions = mapSortOptions(block, sortOptionLabels);

  const enableSearch = block.enableSearch ?? true;

  const enableSorting = block.enableSorting ?? false;

  const enablePagination = block.enablePagination ?? true;

  const itemsPerPage = Math.max(1, block.itemsPerPage ?? 9);

  let documents: DocumentItem[];

  let serverState: ServerDocumentListState | undefined;

  if (sourceMode === "dynamic") {
    const resolved = await resolveServerDocumentList({
      block,
      context,
      filterOptions,
      taxonomyFilterGroups,
      sortOptions,
      itemsPerPage,
      enablePagination,
    });

    documents = resolved.documents;
    serverState = resolved.state;
  } else {
    documents = await mapManualDocumentListItems(
      block.documents,
      !context.visualEditing,
    );
  }

  return {
    props: {
      ...heading,

      documents,

      labels: documentListLabels,

      dateLocale: siteLocaleToLanguageTag(context.locale),

      alignment: block.alignment ?? "left",

      gridCols: block.gridCols ?? 3,

      filterOptions,

      filterGroups,

      filterTitle: block.filterTitle ?? "Categories",

      filterLogic: block.filterLogic ?? "radio",

      sortOptions,

      searchPlaceholder: block.searchPlaceholder ?? "Search documents...",

      emptyStateText:
        sourceMode === "dynamic" &&
        block.requireSearchQuery === true &&
        !serverState?.searchQuery &&
        !hasActiveServerFilters(serverState)
          ? (block.initialStateText ??
            "Enter a search term or select a filter to begin.")
          : (block.emptyStateText ??
            "No documents found matching your criteria."),
    },

    sourceMode,

    enableSearch,

    enableSorting,

    enablePagination,

    itemsPerPage,

    serverState,
  };
}
