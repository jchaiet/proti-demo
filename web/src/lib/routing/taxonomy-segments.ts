import { cleanId } from "@/sanity/ids";

type TaxonomyPathNode = {
  _id: string;
  slug?: string;
  parentId?: string;
};

export function buildTaxonomySegments(
  taxonomy: TaxonomyPathNode,
  taxonomyById: ReadonlyMap<string, TaxonomyPathNode>,
): string[] | null {
  const segments: string[] = [];
  const visited = new Set<string>();

  let current: TaxonomyPathNode | undefined = taxonomy;

  while (current) {
    const id = cleanId(current._id);

    if (!id || visited.has(id) || !current.slug) return null;

    visited.add(id);
    segments.unshift(current.slug);

    const parentId = cleanId(current.parentId);
    if (!parentId) break;

    current = taxonomyById.get(parentId);
    if (!current) return null;
  }

  return segments;
}
