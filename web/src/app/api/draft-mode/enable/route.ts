import "server-only";

import { defineEnableDraftMode } from "next-sanity/draft-mode";

import { sanityClient } from "@/sanity/client";

export async function GET(request: Request): Promise<Response> {
  const token = process.env.SANITY_API_READ_TOKEN?.trim();
  if (!token) {
    return new Response("Preview is temporarily unavailable.", {
      status: 503,
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }

  // Keep the SDK's validation, cookie handling and Next.js redirect control
  // flow intact. Do not catch redirect exceptions or replace its responses.
  const { GET: enable } = defineEnableDraftMode({
    client: sanityClient.withConfig({ token }),
  });
  return enable(request);
}
