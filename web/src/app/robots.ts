import type { MetadataRoute } from "next";

import { headers } from "next/headers";

import { getRequestHost } from "@/lib/security/request-host";
import { buildRobotsConfig } from "@/cms/resolvers/search-engine";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const requestHeaders = await headers();

  return buildRobotsConfig(getRequestHost(requestHeaders) ?? "");
}
