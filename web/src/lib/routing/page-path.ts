import { cleanId } from "@/sanity/ids";
import { segmentsToPath } from "./locale";
import { isReservedPageRoute } from "./route-shapes";

type PagePathNode = {
  _id: string;
  locale?: string;
  slug?: string;
  isHomepage?: boolean;
  parentId?: string;
};

type SiteRouteLocales = {
  defaultLocale: string;
  locales?: Array<{ code?: string }>;
};

/** Reconstruct only Page Builder paths that the public router can serve. */
export function buildPublicPagePath(
  page: PagePathNode,
  pagesById: ReadonlyMap<string, PagePathNode>,
  locale: string,
  site: SiteRouteLocales,
): string | null {
  if (page.isHomepage) return "/";

  const segments: string[] = [];
  const visited = new Set<string>();
  let current: PagePathNode | undefined = page;

  while (current) {
    const id = cleanId(current._id);
    if (
      !id ||
      visited.has(id) ||
      current.isHomepage ||
      !current.slug ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(current.slug) ||
      (current.locale !== undefined && current.locale !== locale)
    ) {
      return null;
    }

    visited.add(id);
    segments.unshift(current.slug);

    const parentId = cleanId(current.parentId);
    if (!parentId) break;
    current = pagesById.get(parentId);
    if (!current) return null;
  }

  // The router consumes a leading configured locale on unprefixed routes.
  // A non-default locale's own prefix is already consumed, so its Page's
  // first segment may legitimately match another locale code.
  const first = segments[0];
  const shadowedByLocale =
    locale === site.defaultLocale &&
    (first === site.defaultLocale ||
      site.locales?.some(({ code }) => code === first));

  if (isReservedPageRoute(segments) || shadowedByLocale) return null;

  return segmentsToPath(segments);
}
