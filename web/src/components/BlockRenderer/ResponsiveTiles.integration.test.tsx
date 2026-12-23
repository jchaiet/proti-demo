import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GridBlock } from "mino-ui/blocks/GridBlock";
import { CarouselBlock } from "mino-ui/blocks/CarouselBlock";

import { getLazyImageSizes } from "@/cms/mappers/responsive-image-sizes";

const imageSrc = "https://cdn.example.test/image?w=1200";
const imageSrcSet =
  "https://cdn.example.test/image?w=480 480w, https://cdn.example.test/image?w=1200 1200w";
const dimensions = { width: 1200, height: 675 };
const image = {
  imageSrc,
  imageSrcSet,
  imageSizes: getLazyImageSizes(imageSrcSet, dimensions),
  imageWidth: dimensions.width,
  imageHeight: dimensions.height,
  imageAlt: "Responsive tile",
};
const tile = { id: "tile", type: "image" as const, ...image };
const card = {
  id: "card",
  type: "fullBleed" as const,
  fullBleed: { ...image, title: "Responsive card" },
};

// Do not mock Mino: auto sizing is only appropriate if the actual image
// forwards srcSet/sizes, retains dimensions and is lazy loaded.
describe("Mino responsive tile rendering (real package)", () => {
  it.each([
    ["Grid image", () => <GridBlock cols={2} items={[tile]} />],
    ["Grid Full Bleed", () => <GridBlock cols={2} items={[card]} />],
    ["Carousel image", () => <CarouselBlock items={[tile]} />],
    ["Carousel Full Bleed", () => <CarouselBlock items={[card]} />],
  ] as const)(
    "forwards the lazy image sizing contract for %s",
    (_name, element) => {
      const html = renderToStaticMarkup(element());
      const document = new DOMParser().parseFromString(html, "text/html");
      const images = document.querySelectorAll('img[alt="Responsive tile"]');
      expect(images.length).toBeGreaterThan(0);
      for (const img of images) {
        expect(img.getAttribute("srcset")).toBe(imageSrcSet);
        expect(img.getAttribute("sizes")).toBe("auto, 100vw");
        expect(img.getAttribute("width")).toBe("1200");
        expect(img.getAttribute("height")).toBe("675");
        expect(img.getAttribute("loading")).toBe("lazy");
        expect(img.getAttribute("fetchpriority")).not.toBe("high");
      }
    },
  );
});
