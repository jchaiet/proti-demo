import { describe, expect, it, vi } from "vitest";
import type { CmsLink } from "@/cms/types";
import { mapCarouselBlock } from "./blocks/carousel";
import { mapGridBlock } from "./blocks/grid";
import { mapCta } from "./cta";

// Exercise the real shared resolver and all optional card/image mappers.
const { getPageUrlMock } = vi.hoisted(() => ({
  getPageUrlMock: vi.fn(async () => "/old-page"),
}));
vi.mock("@/sanity/queries/page-url", () => ({ getPageUrl: getPageUrlMock }));
vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImage: vi.fn(() => "https://example.test/image.webp"),
  resolveSanityImageDimensions: vi.fn(() => ({ width: 1200, height: 800 })),
  resolveSanityImageSrcSet: vi.fn(() => undefined),
}));
vi.mock("@/cms/resolvers/icon", () => ({ resolveIcon: vi.fn() }));
vi.mock("@/cms/mappers/section-heading", () => ({
  mapSectionHeading: () => ({}),
}));

const stale: CmsLink = {
  type: "none",
  internalPage: { _ref: "old-page" },
  externalUrl: "https://example.test/old",
  email: "old@example.test",
  phone: "123456789",
  anchor: "old",
  openInNewTab: true,
};
const active: CmsLink = { ...stale, type: "external" };

function cards(link: CmsLink) {
  return [
    { _key: "article", _type: "articleCard" as const, title: "Article", link },
    {
      _key: "resource",
      _type: "resourceCard" as const,
      title: "Resource",
      link,
    },
    {
      _key: "full",
      _type: "fullBleedCard" as const,
      title: "Full bleed",
      link,
    },
  ];
}

function expected(href: string | undefined) {
  return [
    { type: "article", article: { href } },
    { type: "resource", resource: { href } },
    { type: "fullBleed", fullBleed: { href } },
    { type: "image", href },
  ];
}

describe("shared optional LinkType mapping", () => {
  it.each([stale, active])(
    "maps carousel cards and images for $type",
    async (link) => {
      const result = await mapCarouselBlock({
        _key: "carousel",
        _type: "carouselBlock",
        items: [
          ...cards(link),
          { _key: "image", _type: "carouselImageItem", link },
        ],
      });
      expect(result.items).toMatchObject(
        expected(link.type === "none" ? undefined : link.externalUrl),
      );
      expect(getPageUrlMock).not.toHaveBeenCalled();
    },
  );

  it.each([stale, active])(
    "maps grid cards and images for $type",
    async (link) => {
      const result = await mapGridBlock({
        _key: "grid",
        _type: "gridBlock",
        items: [
          ...cards(link),
          { _key: "image", _type: "gridImageItem", link },
        ],
      });
      expect(result.items).toMatchObject(
        expected(link.type === "none" ? undefined : link.externalUrl),
      );
      expect(getPageUrlMock).not.toHaveBeenCalled();
    },
  );

  it("does not render an incomplete link-mode CTA", async () => {
    await expect(mapCta({ label: "Example", link: stale })).resolves.toBeNull();
  });
});
