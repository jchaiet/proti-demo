import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContentBlock } from "mino-ui/blocks/ContentBlock";
import { FormBlock } from "mino-ui/blocks/FormBlock";
import { GridBlock } from "mino-ui/blocks/GridBlock";
import { TabsBlock } from "mino-ui/blocks/TabsBlock";

const image = {
  imageSrc: "https://cdn.example.test/image?w=1200",
  imageSrcSet:
    "https://cdn.example.test/image?w=480 480w, https://cdn.example.test/image?w=1200 1200w",
  imageWidth: 1200,
  imageHeight: 675,
  imageAlt: "Responsive side media",
};
const explicit = "(max-width: 767px) 100vw, 50vw";
const auto = "auto, 100vw";

function findImage(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const img = doc.querySelector('img[alt="Responsive side media"]');
  expect(img).not.toBeNull();
  expect(img?.getAttribute("srcset")).toBe(image.imageSrcSet);
  return img!;
}

// The real package must forward the complete native auto-sizing contract.
describe("Mino responsive block media (real package)", () => {
  it.each([
    [
      "Content",
      () => (
        <ContentBlock
          {...image}
          title="Content"
          layout="split"
          imageSizes={auto}
          imageLoading="lazy"
        />
      ),
    ],
    [
      "Grid side",
      () => (
        <GridBlock
          {...image}
          blockLayout="stacked"
          gridPosition="right"
          cols={2}
          items={[
            {
              id: "tile",
              type: "image",
              imageSrc: "/tile.svg",
            },
          ]}
          imageSizes={auto}
        />
      ),
    ],
    [
      "Form side",
      () => (
        <FormBlock
          {...image}
          title="Form"
          layout="split"
          fields={[
            {
              fieldType: "input",
              name: "email",
              label: "Email",
              type: "email",
            },
          ]}
          onSubmit={async () => {}}
          imageSizes={auto}
        />
      ),
    ],
  ] as const)("preserves lazy image metadata for %s", (_name, element) => {
    const img = findImage(renderToStaticMarkup(element()));
    expect(img.getAttribute("sizes")).toBe(auto);
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("width")).toBe("1200");
    expect(img.getAttribute("height")).toBe("675");
    expect(img.getAttribute("fetchpriority")).not.toBe("high");
  });

  it("preserves explicit sizing and high priority for eager Content", () => {
    const img = findImage(
      renderToStaticMarkup(
        <ContentBlock
          {...image}
          title="Content"
          imageSizes={explicit}
          imageLoading="eager"
          imageFetchPriority="high"
        />,
      ),
    );
    expect(img.getAttribute("sizes")).toBe(explicit);
    expect(img.getAttribute("loading")).toBe("eager");
    expect(img.getAttribute("fetchpriority")).toBe("high");
  });

  it("retains responsive sources and explicit sizing for an active Tabs item", () => {
    const img = findImage(
      renderToStaticMarkup(
        <TabsBlock
          variant="horizontal"
          defaultActiveId="one"
          items={[
            {
              id: "one",
              label: "One",
              imageSrc: image.imageSrc,
              imageSrcSet: image.imageSrcSet,
              imageAlt: image.imageAlt,
              imageSizes: explicit,
            },
          ]}
        />,
      ),
    );
    expect(img.getAttribute("sizes")).toBe(explicit);
  });
});
