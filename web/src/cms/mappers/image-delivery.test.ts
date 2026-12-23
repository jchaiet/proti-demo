import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CmsTabsBlock,
  CmsFormBlock,
  CmsContentBlock,
  CmsGridBlock,
  CmsArticleCard,
  CmsResourceCard,
  CmsFullBleedCard,
  CmsCarouselBlock,
} from "@/cms/types";

const mocks = vi.hoisted(() => ({
  resolveSanityImage: vi.fn((_image: unknown, options?: { width?: number }) =>
    options?.width
      ? `https://cdn.example.test/image?w=${options.width}`
      : undefined,
  ),
  resolveSanityImageDimensions: vi.fn(
    (
      image: { asset?: { _ref?: string } } | null | undefined,
      options?: { aspectRatio?: number },
    ) => {
      if (!image?.asset?._ref) return undefined;
      const width = 1000;
      return {
        width,
        height: options?.aspectRatio
          ? Math.round(width / options.aspectRatio)
          : 750,
      };
    },
  ),
  resolveSanityImageSrcSet: vi.fn(
    (): string | undefined => "https://cdn.example.test/image?w=480 480w",
  ),
  resolveLink: vi.fn(async () => undefined),
  mapCtaGroup: vi.fn(async () => ({ ctas: [], ctaGroupProps: undefined })),
  mapSectionHeading: vi.fn(() => ({})),
}));
vi.mock("@/cms/resolvers/image", () => ({
  resolveSanityImage: mocks.resolveSanityImage,
  resolveSanityImageSrcSet: mocks.resolveSanityImageSrcSet,
  resolveSanityImageDimensions: mocks.resolveSanityImageDimensions,
}));
vi.mock("@/cms/resolvers/link", () => ({ resolveLink: mocks.resolveLink }));
vi.mock("@/cms/mappers/cta-group", () => ({ mapCtaGroup: mocks.mapCtaGroup }));
vi.mock("@/cms/mappers/section-heading", () => ({
  mapSectionHeading: mocks.mapSectionHeading,
}));
vi.mock("@/components/CmsRichText", () => ({ CmsRichText: () => null }));

import { mapTabsBlock } from "./blocks/tabs";
import { mapFormBlock } from "./blocks/form";
import { mapContentBlock } from "./blocks/content";
import { mapGridBlock } from "./blocks/grid";
import { mapCarouselBlock } from "./blocks/carousel";
import { mapArticleCard } from "./cards/article";
import { mapResourceCard } from "./cards/resource";
import { mapFullBleedCard } from "./cards/fullBleed";

const image = {
  _type: "image" as const,
  asset: { _ref: "image-demo-1300x865-webp", _type: "reference" as const },
  crop: { top: 0.15, bottom: 0.05, left: 0.1, right: 0 },
  hotspot: { x: 0.45, y: 0.5, width: 0.8, height: 0.8 },
  alt: "City",
};
function asCms<T>(value: Record<string, unknown>): T {
  return value as unknown as T;
}

beforeEach(() => {
  mocks.resolveSanityImage.mockClear();
  mocks.resolveSanityImageSrcSet.mockClear();
});

describe("responsive image requests from CMS", () => {
  it("bounds Tabs and Form image URLs and emits responsive candidates", async () => {
    const tabs = await mapTabsBlock(
      asCms<CmsTabsBlock>({
        items: [{ _key: "one", label: "One", mediaType: "image", image }],
      }),
    );
    expect(tabs.items?.[0].imageSrc).toContain("w=1200");
    expect(tabs.items?.[0].imageSrcSet).toContain("480w");
    expect(tabs.items?.[0].imageSizes).toBe("(max-width: 767px) 100vw, 50vw");
    expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledWith(
      image,
      [320, 480, 640, 768, 960, 1200],
    );
    const form = mapFormBlock(asCms<CmsFormBlock>({ _key: "f", image }));
    expect(form.imageSrc).toContain("w=1200");
    expect(form.imageSrcSet).toContain("480w");
    expect(form.imageSizes).toBe("auto, 100vw");
    expect(form.imageWidth).toBe(1000);
    expect(form.imageHeight).toBe(750);
    expect(mocks.resolveSanityImage).toHaveBeenCalledWith(image, {
      width: 1200,
    });
  });

  it("uses the shared 768px candidate for full-width Content images", async () => {
    const content = await mapContentBlock(
      asCms<CmsContentBlock>({ mediaType: "image", image, imageSize: "full" }),
    );
    expect(content.imageSizes).toBe(
      "(max-width: 767px) 100vw, (max-width: 1100px) 80vw, 800px",
    );
    expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledWith(
      image,
      [160, 240, 320, 480, 640, 768, 960, 1200, 1600],
      {},
    );
  });

  it("retains a square hotspot crop for circular Content images", async () => {
    const content = await mapContentBlock(
      asCms<CmsContentBlock>({
        mediaType: "image",
        image,
        imageSize: "sm",
        imageShape: "circle",
      }),
    );
    expect(content.imageSrc).toContain("w=320");
    expect(content.imageSizes).toBe("160px");
    expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledWith(
      image,
      [160, 240, 320],
      { aspectRatio: 1 },
    );
  });

  it("uses automatic Grid tile and side-media sizing", async () => {
    const grid = await mapGridBlock(
      asCms<CmsGridBlock>({
        cols: 2,
        sideImage: image,
        items: [{ _key: "g", _type: "gridImageItem", image }],
      }),
    );
    expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledWith(
      image,
      [320, 480, 640, 768, 960, 1200],
    );
    expect(grid.items?.[0].imageSizes).toBe("auto, 100vw");
    expect(grid.imageSizes).toBe("auto, 100vw");
    expect(grid.items?.[0].imageSrcSet).toContain("480w");
    expect(grid.imageSrcSet).toContain("480w");
    expect(grid.imageWidth).toBe(1000);
    expect(grid.imageHeight).toBe(750);
    expect(grid.items?.[0].imageWidth).toBe(1000);
    expect(grid.items?.[0].imageHeight).toBe(750);
  });

  it("passes responsive sources to Carousel image items", async () => {
    const carousel = await mapCarouselBlock(
      asCms<CmsCarouselBlock>({
        items: [{ _key: "c", _type: "carouselImageItem", image }],
      }),
    );
    expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledWith(
      image,
      [320, 480, 640, 768, 960, 1200],
    );
    expect(carousel.items?.[0].imageSrcSet).toContain("480w");
    expect(carousel.items?.[0].imageSizes).toBe("auto, 100vw");
    expect(carousel.items?.[0].imageWidth).toBe(1000);
    expect(carousel.items?.[0].imageHeight).toBe(750);
    expect(mocks.resolveSanityImageDimensions).toHaveBeenCalledWith(image);
  });

  it("adds image srcSet to the three card families", async () => {
    const article = await mapArticleCard(
      asCms<CmsArticleCard>({ title: "Article", image }),
    );
    const resource = await mapResourceCard(
      asCms<CmsResourceCard>({ title: "Resource", image }),
    );
    const fullBleed = await mapFullBleedCard(
      asCms<CmsFullBleedCard>({ title: "Full", image }),
    );
    expect(article.imageSrcSet).toContain("480w");
    expect(resource.imageSrcSet).toContain("480w");
    expect(article.imageSizes).toBe("auto, 100vw");
    expect(resource.imageSizes).toBe("auto, 100vw");
    expect(fullBleed?.imageSrcSet).toContain("480w");
    expect(fullBleed?.imageSizes).toBe("auto, 100vw");
  });

  it.each([1, 2, 4, 12])(
    "keeps Grid sizing independent of %i columns",
    async (cols) => {
      const grid = await mapGridBlock(
        asCms<CmsGridBlock>({
          cols,
          blockLayout: "split",
          items: [{ _key: "g", _type: "gridImageItem", image }],
        }),
      );
      expect(grid.items?.[0].imageSizes).toBe("auto, 100vw");
      expect(grid.cols).toBe(cols);
    },
  );

  it.each([1, 3, 5])(
    "keeps Carousel sizing independent of %i slides per page",
    async (itemsPerPage) => {
      const carousel = await mapCarouselBlock(
        asCms<CmsCarouselBlock>({
          itemsPerPage,
          itemsPerRow: itemsPerPage,
          layout: "split-35-65",
          mobilePeek: false,
          items: [{ _key: "c", _type: "carouselImageItem", image }],
        }),
      );
      expect(carousel.items?.[0].imageSizes).toBe("auto, 100vw");
      expect(carousel.carouselProps?.itemsPerPage).toBe(itemsPerPage);
    },
  );

  it("falls back to explicit sizing without dimensions", async () => {
    const unknownImage = { alt: "Unknown dimensions" };
    // The mocked URL and srcSet resolvers still supply candidates, but the
    // dimensions resolver deliberately returns undefined for this input.
    const grid = await mapGridBlock(
      asCms<CmsGridBlock>({
        items: [{ _key: "g", _type: "gridImageItem", image: unknownImage }],
      }),
    );
    const carousel = await mapCarouselBlock(
      asCms<CmsCarouselBlock>({
        items: [{ _key: "c", _type: "carouselImageItem", image: unknownImage }],
      }),
    );
    const fullBleed = await mapFullBleedCard(
      asCms<CmsFullBleedCard>({ image: unknownImage }),
    );
    expect(grid.items?.[0].imageSizes).toBe("100vw");
    expect(carousel.items?.[0].imageSizes).toBe("100vw");
    expect(fullBleed?.imageSizes).toBe("100vw");
  });

  it("omits sizes for fixed Grid, Carousel and Full Bleed images", async () => {
    // Grid resolves its item candidates before its side-image candidates.
    mocks.resolveSanityImageSrcSet.mockReturnValueOnce(undefined);
    const grid = await mapGridBlock(
      asCms<CmsGridBlock>({
        items: [{ _key: "g", _type: "gridImageItem", image }],
      }),
    );
    mocks.resolveSanityImageSrcSet.mockReturnValueOnce(undefined);
    const carousel = await mapCarouselBlock(
      asCms<CmsCarouselBlock>({
        items: [{ _key: "c", _type: "carouselImageItem", image }],
      }),
    );
    mocks.resolveSanityImageSrcSet.mockReturnValueOnce(undefined);
    const fullBleed = await mapFullBleedCard(
      asCms<CmsFullBleedCard>({ image }),
    );
    expect(grid.items?.[0].imageSizes).toBeUndefined();
    expect(carousel.items?.[0].imageSizes).toBeUndefined();
    expect(fullBleed?.imageSizes).toBeUndefined();
  });

  it.each(["default", "split", "split-35-65"] as const)(
    "uses auto sizing only for lazy %s Content images",
    async (layout) => {
      const block = asCms<CmsContentBlock>({
        mediaType: "image",
        image,
        layout,
      });
      const eager = await mapContentBlock(block, "eager");
      const lazy = await mapContentBlock(block, "lazy");
      expect(eager.imageSizes).toBe(
        "(max-width: 767px) 100vw, (max-width: 1100px) 80vw, 800px",
      );
      expect(lazy.imageSizes).toBe(`auto, ${eager.imageSizes}`);
      expect(lazy.imageSrcSet).toBe(eager.imageSrcSet);
      expect(lazy.imageWidth).toBe(1000);
      expect(lazy.imageHeight).toBe(750);
    },
  );

  it("retains bounded circular Content sizing and crop for lazy images", async () => {
    const content = await mapContentBlock(
      asCms<CmsContentBlock>({
        mediaType: "image",
        image,
        imageSize: "sm",
        imageShape: "circle",
      }),
      "lazy",
    );
    expect(content.imageSizes).toBe("auto, 160px");
    expect(content.imageWidth).toBe(content.imageHeight);
    expect(mocks.resolveSanityImageSrcSet).toHaveBeenCalledWith(
      image,
      [160, 240, 320],
      { aspectRatio: 1 },
    );
  });

  it("preserves explicit fallbacks for images without dimensions", async () => {
    const unknownImage = { alt: "Unknown dimensions" };
    const content = await mapContentBlock(
      asCms<CmsContentBlock>({
        mediaType: "image",
        image: unknownImage,
        imageSize: "md",
      }),
      "lazy",
    );
    const form = mapFormBlock(asCms<CmsFormBlock>({ image: unknownImage }));
    const grid = await mapGridBlock(
      asCms<CmsGridBlock>({ sideImage: unknownImage }),
    );
    expect(content.imageSizes).toBe("240px");
    expect(form.imageSizes).toBe("100vw");
    expect(grid.imageSizes).toBe("100vw");
  });

  it("omits sizes for fixed Content, Form, Grid side and Tabs images", async () => {
    mocks.resolveSanityImageSrcSet.mockReturnValueOnce(undefined);
    const content = await mapContentBlock(
      asCms<CmsContentBlock>({
        mediaType: "image",
        image,
      }),
      "lazy",
    );
    mocks.resolveSanityImageSrcSet.mockReturnValueOnce(undefined);
    const form = mapFormBlock(asCms<CmsFormBlock>({ image }));
    mocks.resolveSanityImageSrcSet.mockReturnValueOnce(undefined);
    const grid = await mapGridBlock(asCms<CmsGridBlock>({ sideImage: image }));
    mocks.resolveSanityImageSrcSet.mockReturnValueOnce(undefined);
    const tabs = await mapTabsBlock(
      asCms<CmsTabsBlock>({
        items: [{ _key: "one", label: "One", mediaType: "image", image }],
      }),
    );
    expect(content.imageSizes).toBeUndefined();
    expect(form.imageSizes).toBeUndefined();
    expect(grid.imageSizes).toBeUndefined();
    expect(tabs.items?.[0].imageSizes).toBeUndefined();
  });

  it("does not attach image candidates to video Content or Tabs items", async () => {
    const content = await mapContentBlock(
      asCms<CmsContentBlock>({
        mediaType: "video",
        image,
        videoUrl: "/video.mp4",
      }),
      "lazy",
    );
    const tabs = await mapTabsBlock(
      asCms<CmsTabsBlock>({
        items: [{ _key: "one", label: "One", mediaType: "video", image }],
      }),
    );
    expect(content.imageSrcSet).toBeUndefined();
    expect(content.imageSizes).toBeUndefined();
    expect(tabs.items?.[0].imageSrcSet).toBeUndefined();
    expect(tabs.items?.[0].imageSizes).toBeUndefined();
  });
});
