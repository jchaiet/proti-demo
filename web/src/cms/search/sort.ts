import type {
  SearchCustomSortField,
  SearchSortDirection,
} from "@/cms/types/search";

/** Invalid or missing dates sort last in either direction for manual/custom sorts. */
export const compareDates = (
  first?: string,
  second?: string,
  direction: SearchSortDirection = "desc",
): number => {
  const firstTime = first ? Date.parse(first) : Number.NaN;

  const secondTime = second ? Date.parse(second) : Number.NaN;

  const firstValid = Number.isFinite(firstTime);

  const secondValid = Number.isFinite(secondTime);

  if (!firstValid && !secondValid) {
    return 0;
  }

  if (!firstValid) {
    return 1;
  }

  if (!secondValid) {
    return -1;
  }

  return direction === "asc" ? firstTime - secondTime : secondTime - firstTime;
};

export const parseCustomSort = (
  value: string,
): {
  field: SearchCustomSortField;
  direction: SearchSortDirection;
} | null => {
  const match = value.match(
    /^custom:(date|title|content-type|file-type):(asc|desc)$/,
  );

  if (!match) {
    return null;
  }

  return {
    field: match[1] as SearchCustomSortField,
    direction: match[2] as SearchSortDirection,
  };
};

const compareStrings = (
  first?: string,
  second?: string,
  direction: SearchSortDirection = "asc",
): number => {
  const comparison = (first ?? "").localeCompare(second ?? "", undefined, {
    sensitivity: "base",
  });

  return direction === "asc" ? comparison : -comparison;
};

/** Both callers select their own field (SearchResult.type vs DocumentItem.contentType). */
export function compareCustomSortValues(
  first: string | undefined,
  second: string | undefined,
  sort: NonNullable<ReturnType<typeof parseCustomSort>>,
): number {
  return sort.field === "date"
    ? compareDates(first, second, sort.direction)
    : compareStrings(first, second, sort.direction);
}
