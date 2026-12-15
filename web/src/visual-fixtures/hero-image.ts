import type { CmsBlock, CmsImage } from "@/cms/types";
import { fixtureText } from "./portable-text";

// Deterministic raster payloads, not tiny SVGs or external CMS requests.
// The existing opt-in resolver intentionally supplies no local srcset.
const leadingImage = {
  alt: "Leading raster landscape",
  visualFixture: {
    src: "/visual-fixtures/assets/hero-performance.webp",
    width: 1920,
    height: 1080,
  },
} satisfies CmsImage;
const followingImage = {
  alt: "Following raster landscape",
  visualFixture: {
    src: "/visual-fixtures/assets/content-performance.webp",
    width: 1200,
    height: 675,
  },
} satisfies CmsImage;

export const heroImageVisualBlocks = [
  {
    _type: "heroBlock",
    _key: "performance-hero-image",
    layout: "default",
    defaultMediaPosition: "above",
    hAlignment: "center",
    mediaType: "image",
    image: leadingImage,
    heading: {
      title: fixtureText("performance-hero-title", "Image delivery reference"),
    },
  },
  {
    _type: "contentBlock",
    _key: "performance-following-image",
    layout: "default",
    mediaType: "image",
    image: followingImage,
    heading: {
      title: fixtureText(
        "performance-content-title",
        "Following image content",
      ),
    },
  },
] satisfies CmsBlock[];
