import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/sanity/client", () => ({
  sanityClient: {
    config: () => ({ projectId: "fixture123", dataset: "production" }),
  },
}));

import {
  resolveSanityImage,
  resolveSanityImageDimensions,
  resolveSanityImageSrcSet,
} from "@/cms/resolvers/image";
import { heroImageVisualBlocks } from "./hero-image";

const images = heroImageVisualBlocks.map((block) => block.image);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Raster Hero fixture assets", () => {
  it("resolves distinct local raster URLs and intrinsic dimensions only when opted in", () => {
    vi.stubEnv("PROTI_VISUAL_FIXTURES", "1");
    expect(images.map((image) => resolveSanityImage(image))).toEqual([
      "/visual-fixtures/assets/hero-performance.webp",
      "/visual-fixtures/assets/content-performance.webp",
    ]);
    expect(images.map((image) => resolveSanityImageDimensions(image))).toEqual([
      { width: 1920, height: 1080 },
      { width: 1200, height: 675 },
    ]);
    expect(images.map((image) => resolveSanityImageSrcSet(image))).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("does not resolve fixture-only images in normal public mode", () => {
    vi.stubEnv("PROTI_VISUAL_FIXTURES", "0");
    for (const image of images) {
      expect(resolveSanityImage(image)).toBeUndefined();
      expect(resolveSanityImageDimensions(image)).toBeUndefined();
      expect(resolveSanityImageSrcSet(image)).toBeUndefined();
    }
  });
});
