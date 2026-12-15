import type { MetadataRoute } from "next";

import { headers } from "next/headers";

import { getRequestHost } from "@/lib/security/request-host";
import { buildSiteSitemap } from "@/cms/resolvers/search-engine";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const requestHeaders = await headers();

  return buildSiteSitemap(getRequestHost(requestHeaders) ?? "");
}
