import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { MappedDocumentListBlock } from "@/cms/mappers/blocks";
import { BlogTaxonomyTemplate } from "./BlogTaxonomyTemplate";

const mocks = vi.hoisted(() => ({ documentList: vi.fn() }));
vi.mock("@/components/BlockRenderer/DocumentList", () => ({
  DocumentList: (props: MappedDocumentListBlock) => {
    mocks.documentList(props);
    return <div />;
  },
}));

it("forwards taxonomy card candidates while retaining fixed fallbacks", () => {
  const imageUrl = "https://example.test/card-960.webp";
  const imageSrcSet = "https://example.test/card-320.webp 320w";
  render(
    <BlogTaxonomyTemplate
      localePrefix="/es-us"
      page={{
        taxonomy: {
          _id: "topics",
          title: "Temas",
          slug: "topics",
          path: "topics",
        },
        blogs: [
          {
            _id: "one",
            slug: "one",
            title: "One",
            imageUrl,
            imageSrcSet,
            imageAlt: "Cover",
          },
          { _id: "two", slug: "two", title: "Two", imageUrl },
        ],
      }}
    />,
  );
  const mapped = mocks.documentList.mock.calls[0][0] as MappedDocumentListBlock;
  expect(mapped.props.documents[0]).toMatchObject({
    url: "/es-us/blog/one",
    thumbnail: imageUrl,
    thumbnailWidth: 960,
    thumbnailHeight: 540,
    thumbnailAlt: "Cover",
    cardProps: { imageSrcSet, imageSizes: "auto, 100vw" },
  });
  expect(mapped.props.documents[1].cardProps).toBeUndefined();
});
