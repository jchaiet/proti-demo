import "server-only";

import { randomUUID } from "node:crypto";

import { unstable_cache } from "next/cache";
import { draftMode } from "next/headers";

import { PUBLIC_SEARCH_DATASET_TAG } from "@/sanity/cache-tags";
import { sanityClient } from "@/sanity/client";
import { sanityApiVersion, sanityDataset, sanityProjectId } from "@/sanity/env";

import {
  SEARCH_CONTENT_QUERY,
  SEARCH_SITE_SETTINGS_QUERY,
  SEARCH_TAXONOMY_QUERY,
} from "./search";

export const SEARCH_DATASET_CACHE_SECONDS = 60;

const sourceLabels = new Map([
  [SEARCH_SITE_SETTINGS_QUERY, "site"],
  [SEARCH_CONTENT_QUERY, "content"],
  [SEARCH_TAXONOMY_QUERY, "taxonomy"],
]);

/** Check request state outside the persistent cache scope. Fail closed if
 * there is no request store or Draft Mode is active. Both caller perspectives
 * are safe to share the tokenless published sources outside Draft Mode.
 */
export async function canCachePublishedSearchSource(
  perspective: "published" | "request",
): Promise<boolean> {
  if (
    (perspective !== "published" && perspective !== "request") ||
    process.env.NODE_ENV !== "production"
  ) {
    return false;
  }
  try {
    return (await draftMode()).isEnabled === false;
  } catch {
    return false;
  }
}

export interface PublishedSearchSourceSnapshot<T> {
  data: T;
  revision: string;
}

// The query argument is one of three internal GROQ constants, never visitor
// input. Include it in the cache key so projection edits cannot reuse old data.
// Use the tokenless published client directly: no request APIs or nested
// persistent fetch cache inside unstable_cache. The outer cache owns freshness.
const cachedSource = unstable_cache(
  async (
    query: string,
    siteId: string,
    locale: string,
  ): Promise<PublishedSearchSourceSnapshot<unknown>> => {
    const debug = process.env.PROTI_SEARCH_PERF_DEBUG === "1";
    const start = debug ? performance.now() : 0;
    const data = await sanityClient.fetch(
      query,
      { siteId, locale },
      {
        next: { revalidate: 0 },
      },
    );
    if (debug) {
      console.info(
        "[Proti search perf]",
        JSON.stringify({
          stage: "source-refill",
          source: sourceLabels.get(query),
          durationMs: Math.round((performance.now() - start) * 10) / 10,
        }),
      );
    }
    // The revision is created on refill, not read. It travels with the exact
    // projection through Data Cache serialization, including dereferenced
    // content whose changes might not update the parent document's _updatedAt.
    return { data, revision: randomUUID() };
  },
  [
    "proti-public-search-source-v2",
    sanityProjectId,
    sanityDataset,
    sanityApiVersion,
  ],
  {
    tags: [PUBLIC_SEARCH_DATASET_TAG],
    revalidate: SEARCH_DATASET_CACHE_SECONDS,
  },
);

/** Internal published-only source read; caller must check eligibility first. */
export async function readCachedPublishedSearchSource<T>(
  query: string,
  siteId: string,
  locale: string,
): Promise<PublishedSearchSourceSnapshot<T>> {
  return (await cachedSource(
    query,
    siteId,
    locale,
  )) as PublishedSearchSourceSnapshot<T>;
}
