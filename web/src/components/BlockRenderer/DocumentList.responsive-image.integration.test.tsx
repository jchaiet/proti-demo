import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DocumentListBlock } from "mino-ui/blocks/DocumentListBlock";
import type { DocumentItem } from "mino-ui/blocks/DocumentListBlock";

import { mapSearchResponsiveCardProps } from "@/cms/mappers/document-list-responsive-image";

const imageUrl = "https://cdn.example.com/card-960.jpg";
const imageSrcSet =
  "https://cdn.example.com/card-320.jpg 320w, https://cdn.example.com/card-768.jpg 768w";

function makeDocument(
  cardType: "article" | "resource",
  responsive: boolean,
): DocumentItem {
  return {
    id: cardType,
    cardType,
    title: "Responsive result",
    url: "/result",
    thumbnail: imageUrl,
    thumbnailAlt: "Result cover",
    thumbnailWidth: 960,
    thumbnailHeight: 540,
    cardProps: mapSearchResponsiveCardProps({
      imageUrl,
      imageSrcSet: responsive ? imageSrcSet : undefined,
    }),
  };
}

describe("Mino DocumentList responsive image forwarding (real package)", () => {
  it.each(["article", "resource"] as const)(
    "passes responsive props to the actual %s image, not the card wrapper",
    (cardType) => {
      const { container } = render(
        <DocumentListBlock documents={[makeDocument(cardType, true)]} />,
      );
      const img = screen.getByAltText("Result cover");
      expect(img.tagName).toBe("IMG");
      expect(img.getAttribute("src")).toBe(imageUrl);
      expect(img.getAttribute("srcset")).toBe(imageSrcSet);
      expect(img.getAttribute("sizes")).toBe("auto, 100vw");
      expect(img.getAttribute("width")).toBe("960");
      expect(img.getAttribute("height")).toBe("540");
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");
      expect(img.getAttribute("fetchpriority")).not.toBe("high");
      expect(container.querySelectorAll("img[srcset]")).toHaveLength(1);
      expect(container.querySelector("[imagesrcset], [imagesizes]")).toBeNull();
    },
  );

  it.each(["article", "resource"] as const)(
    "retains fixed-image fallback for %s cards without candidates",
    (cardType) => {
      render(<DocumentListBlock documents={[makeDocument(cardType, false)]} />);
      const img = screen.getByAltText("Result cover");
      expect(img.getAttribute("src")).toBe(imageUrl);
      expect(img.hasAttribute("srcset")).toBe(false);
      expect(img.hasAttribute("sizes")).toBe(false);
      expect(img.getAttribute("loading")).toBe("lazy");
    },
  );
});
