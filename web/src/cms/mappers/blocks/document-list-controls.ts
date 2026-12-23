import type {
  DocumentItem,
  FilterOption,
  SortOption,
} from "mino-ui/blocks/DocumentListBlock";

import type {
  CmsDocumentListBlock,
  CmsDocumentListDynamicSort,
  CmsDocumentListTaxonomyMatchLogic,
} from "@/cms/types";
import type { SearchSort } from "@/cms/types/search";
import { parseCustomSort } from "@/cms/search/sort";
import type { DocumentListSortLabels } from "@/i18n/types";
import { cleanId } from "@/sanity/ids";

const VALID_LISTING_SORTS = new Set<CmsDocumentListDynamicSort>([
  "newest",
  "oldest",
  "title-asc",
  "title-desc",
]);

function isListingSort(value: SearchSort): value is CmsDocumentListDynamicSort {
  return VALID_LISTING_SORTS.has(value as CmsDocumentListDynamicSort);
}

export function normalizeControlValue(value?: string): string {
  return value?.trim().toLocaleLowerCase() ?? "";
}

export function mapFilterOptions(block: CmsDocumentListBlock): FilterOption[] {
  if (!block.enableFilters || !block.filterOptions?.length) {
    return [];
  }

  return block.filterOptions
    .map((option) => ({
      label: option.label?.trim() ?? "",
      value: normalizeControlValue(option.value),
    }))
    .filter((option) => Boolean(option.label) && Boolean(option.value));
}

export function normalizeSortValue(value?: string): SearchSort | null {
  const normalized = normalizeControlValue(value);

  switch (normalized) {
    case "relevance":
      return "relevance";

    case "newest":
    case "date-desc":
    case "newest-first":
      return "newest";

    case "oldest":
    case "date-asc":
    case "oldest-first":
      return "oldest";

    case "title-asc":
    case "a-z":
      return "title-asc";

    case "title-desc":
    case "z-a":
      return "title-desc";

    default: {
      const custom = parseCustomSort(normalized);
      return custom ? `custom:${custom.field}:${custom.direction}` : null;
    }
  }
}

function makeCustomSortValue(
  field?: string,
  direction?: string,
): SearchSort | null {
  const normalizedField = normalizeControlValue(field);
  const normalizedDirection = normalizeControlValue(direction);

  return normalizeSortValue(`custom:${normalizedField}:${normalizedDirection}`);
}

function dedupeSortOptions(options: SortOption[]): SortOption[] {
  const seen = new Set<string>();

  return options.filter((option) => {
    if (!option.value || seen.has(option.value)) {
      return false;
    }

    seen.add(option.value);
    return true;
  });
}

function mapStandardSortOption(
  value: string | undefined,
  labels: DocumentListSortLabels,
): SortOption[] {
  const normalized = normalizeSortValue(value);

  if (!normalized || normalized.startsWith("custom:")) {
    return [];
  }

  return [
    {
      label: labels[normalized as keyof DocumentListSortLabels],
      value: normalized,
    },
  ];
}

export function mapSortOptions(
  block: CmsDocumentListBlock,
  labels: DocumentListSortLabels,
): SortOption[] {
  if (!block.enableSorting) {
    return [];
  }

  const usesModernSortConfiguration =
    Array.isArray(block.standardSortOptions) ||
    Array.isArray(block.customSortOptions);

  if (usesModernSortConfiguration) {
    const standard = (block.standardSortOptions ?? []).flatMap((value) =>
      mapStandardSortOption(value, labels),
    );

    const custom = (block.customSortOptions ?? []).flatMap((option) => {
      const label = option.label?.trim() ?? "";
      const value = makeCustomSortValue(option.field, option.direction);

      if (!label || !value) {
        return [];
      }

      return [
        {
          label,
          value,
        },
      ];
    });

    return dedupeSortOptions([...standard, ...custom]);
  }

  if (!block.sortOptions?.length) {
    return [];
  }

  return dedupeSortOptions(
    block.sortOptions.flatMap((option) =>
      mapStandardSortOption(option.value, labels),
    ),
  );
}

export type MappedTaxonomyFilterGroup = {
  id: string;
  paramName: string;
  title: string;
  options: FilterOption[];
  logic: "radio" | "checkbox";
  matchLogic: CmsDocumentListTaxonomyMatchLogic;
};

function mapTaxonomyTerms(
  terms: CmsDocumentListBlock["filterTaxonomy"],
): FilterOption[] {
  if (!terms?.length) {
    return [];
  }

  return terms.flatMap((term) => {
    const value = cleanId(term._ref ?? term._id);
    const label = term.title?.trim() ?? "";

    if (
      !value ||
      !label ||
      term.kind === "group" ||
      term.includeInFilters === false
    ) {
      return [];
    }

    return [
      {
        label,
        value,
      },
    ];
  });
}

function sanitizeFilterGroupKey(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "");
}

export function mapTaxonomyFilterGroups(
  block: CmsDocumentListBlock,
): MappedTaxonomyFilterGroup[] {
  if (!block.enableFilters || block.sourceMode !== "dynamic") {
    return [];
  }

  if (Array.isArray(block.taxonomyFilterGroups)) {
    return block.taxonomyFilterGroups.flatMap((group, index) => {
      const title = group.title?.trim() ?? "";
      const options = mapTaxonomyTerms(group.taxonomy);
      const key = sanitizeFilterGroupKey(group._key ?? String(index + 1));

      if (!title || options.length === 0 || !key) {
        return [];
      }

      const logic = group.logic === "radio" ? "radio" : "checkbox";

      return [
        {
          id: `taxonomy:${key}`,
          paramName: `taxonomy.${key}`,
          title,
          options,
          logic,
          matchLogic:
            logic === "checkbox" && group.matchLogic === "all" ? "all" : "any",
        },
      ];
    });
  }

  const legacyOptions = mapTaxonomyTerms(block.filterTaxonomy);

  if (legacyOptions.length === 0) {
    return [];
  }

  return [
    {
      id: "taxonomy",
      paramName: "taxonomy",
      title: block.taxonomyFilterTitle ?? "Topics",
      options: legacyOptions,
      logic: block.taxonomyFilterLogic ?? "checkbox",
      matchLogic: block.taxonomyFilterMatchLogic ?? "any",
    },
  ];
}

export function getDynamicTaxonomyIds(block: CmsDocumentListBlock): string[] {
  if (!block.dynamicTaxonomy?.length) {
    return [];
  }

  return block.dynamicTaxonomy
    .filter((term) => term.kind !== "group")
    .map((term) => cleanId(term._ref ?? term._id))
    .filter(Boolean);
}

function parseParamValues(params: URLSearchParams, key: string): string[] {
  return Array.from(
    new Set(
      params
        .getAll(key)
        .flatMap((value) => value.split(","))
        .map(normalizeControlValue)
        .filter(Boolean),
    ),
  );
}

export function parseAllowedSelection(
  params: URLSearchParams,
  key: string,
  options: FilterOption[],
  logic: "radio" | "checkbox",
): string[] {
  if (!options.length) return [];

  const allowedValues = new Set(
    options.map((option) => normalizeControlValue(option.value)),
  );
  const values = parseParamValues(params, key).filter((value) =>
    allowedValues.has(value),
  );

  return logic === "radio" ? values.slice(0, 1) : values;
}

export function getSelectedFilter(
  filterLogic: "radio" | "checkbox",
  filterValues: string[],
): string | string[] {
  if (filterLogic === "checkbox") {
    return filterValues;
  }

  return filterValues[0] ?? "all";
}

export function hasActiveSelection(
  value: string | string[] | undefined,
): boolean {
  const values = Array.isArray(value) ? value : [value];

  return values.some((item) => {
    const normalized = normalizeControlValue(item);

    return Boolean(normalized && normalized !== "all");
  });
}

function getConfiguredRequestedSort(
  block: CmsDocumentListBlock,
  params: URLSearchParams,
  sortOptions: SortOption[],
): SearchSort | null {
  const requested = normalizeSortValue(params.get("sort") ?? undefined);

  return block.enableSorting &&
    requested &&
    sortOptions.some((option) => option.value === requested)
    ? requested
    : null;
}

export function resolveRequestedSort({
  block,
  query,
  params,
  sortOptions,
}: {
  block: CmsDocumentListBlock;
  query: string;
  params: URLSearchParams;
  sortOptions: SortOption[];
}): SearchSort {
  const requested = getConfiguredRequestedSort(block, params, sortOptions);
  if (requested) return requested;

  if (query && block.enableSorting) {
    const relevanceOption = sortOptions.find(
      (option) => option.value === "relevance",
    );

    if (relevanceOption) {
      return "relevance";
    }

    const configuredDefault = sortOptions[0]?.value;

    const normalizedDefault = normalizeSortValue(configuredDefault);

    if (normalizedDefault) {
      return normalizedDefault;
    }
  }

  if (query) {
    return "relevance";
  }

  return block.dynamicSort ?? "newest";
}

export function resolveListingSort({
  block,
  params,
  sortOptions,
}: {
  block: CmsDocumentListBlock;
  params: URLSearchParams;
  sortOptions: SortOption[];
}): CmsDocumentListDynamicSort {
  const requested = getConfiguredRequestedSort(block, params, sortOptions);

  if (requested && isListingSort(requested)) {
    return requested;
  }

  return block.dynamicSort ?? "newest";
}

export function paginateDocuments({
  documents,
  requestedPage,
  itemsPerPage,
  enablePagination,
}: {
  documents: DocumentItem[];
  requestedPage: number;
  itemsPerPage: number;
  enablePagination: boolean;
}): {
  documents: DocumentItem[];
  currentPage: number;
  totalPages: number;
  totalResults: number;
} {
  const totalResults = documents.length;

  if (!enablePagination) {
    return {
      documents,
      currentPage: 1,
      totalPages: 1,
      totalResults,
    };
  }

  const totalPages = Math.max(1, Math.ceil(totalResults / itemsPerPage));
  const currentPage = Math.min(Math.max(requestedPage, 1), totalPages);
  const start = (currentPage - 1) * itemsPerPage;

  return {
    documents: documents.slice(start, start + itemsPerPage),
    currentPage,
    totalPages,
    totalResults,
  };
}
