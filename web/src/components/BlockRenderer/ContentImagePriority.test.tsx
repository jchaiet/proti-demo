import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { CmsBlock } from "@/cms/types";

const mocks = vi.hoisted(() => ({
  mapContentBlock: vi.fn(async () => ({ imageSrc: "/content.webp" })),
  mapHeroBlock: vi.fn(
    async (): Promise<{ imageSrc?: string }> => ({ imageSrc: "/hero.webp" }),
  ),
}));

vi.mock("@/cms/mappers/blocks", () => ({
  mapAccordionBlock: vi.fn(),
  mapCarouselBlock: vi.fn(),
  mapContentBlock: mocks.mapContentBlock,
  mapDocumentListBlock: vi.fn(),
  mapFormBlock: vi.fn(),
  mapGridBlock: vi.fn(),
  mapHeroBlock: mocks.mapHeroBlock,
  mapNoticeBlock: vi.fn(),
  mapMetricsBlock: vi.fn(),
  mapPollBlock: vi.fn(),
  mapRichTextBlock: vi.fn(),
  mapTabsBlock: vi.fn(),
}));

vi.mock("./Content", () => ({ Content: () => null }));
vi.mock("./Accordion", () => ({ Accordion: () => null }));
vi.mock("./Carousel", () => ({ Carousel: () => null }));
vi.mock("./DocumentListLazy", () => ({ DocumentListLazy: () => null }));
vi.mock("./FormLazy", () => ({ FormLazy: () => null }));
vi.mock("./Grid", () => ({ Grid: () => null }));
vi.mock("./Hero", () => ({ Hero: () => null }));
vi.mock("./PollLazy", () => ({ PollLazy: () => null }));
vi.mock("./Notice", () => ({ Notice: () => null }));
vi.mock("./Metrics", () => ({ Metrics: () => null }));
vi.mock("./RichText", () => ({ RichText: () => null }));
vi.mock("./Tabs", () => ({ Tabs: () => null }));

import { BlockRenderer } from "./index";

type ImageProps = {
  imageLoading?: "eager" | "lazy";
  imageFetchPriority?: "high" | "auto";
};
type WrappedContent = ReactElement<{ children: ReactElement<ImageProps> }>;
type Result = ReactElement<{ children: WrappedContent[] }>;

const blocks = [
  { _type: "contentBlock", _key: "first" },
  { _type: "contentBlock", _key: "second" },
] as CmsBlock[];
const context = { siteId: "site", locale: "en-us" };

describe("Content image LCP priority", () => {
  it("loads only a first visible Content image eagerly", async () => {
    const tree = (await BlockRenderer({
      blocks,
      context,
    })) as unknown as Result;
    const items = tree.props.children;
    expect(items[0].props.children.props.imageLoading).toBe("eager");
    expect(items[0].props.children.props.imageFetchPriority).toBe("high");
    expect(items[1].props.children.props.imageLoading).toBe("lazy");
    expect(items[1].props.children.props.imageFetchPriority).toBe("auto");
    expect(mocks.mapContentBlock).toHaveBeenCalledWith(blocks[0], "eager");
    expect(mocks.mapContentBlock).toHaveBeenCalledWith(blocks[1], "lazy");
  });

  it("does not prioritize Content after a Blog hero", async () => {
    const tree = (await BlockRenderer({
      blocks: [blocks[0]],
      context: { ...context, priorityHeroImage: false },
    })) as unknown as Result;
    expect(tree.props.children[0].props.children.props.imageLoading).toBe(
      "lazy",
    );
    expect(tree.props.children[0].props.children.props.imageFetchPriority).toBe(
      "auto",
    );
    expect(mocks.mapContentBlock).toHaveBeenCalledWith(blocks[0], "lazy");
  });
});

const hero = { _type: "heroBlock", _key: "hero" } satisfies CmsBlock;
const priority = (tree: Result, index: number) =>
  tree.props.children[index].props.children.props;

describe("Shared Hero and Content image priority", () => {
  it("gives a leading Hero the only high-priority image", async () => {
    const tree = (await BlockRenderer({
      blocks: [hero, blocks[0], { ...hero, _key: "later" }],
      context,
    })) as unknown as Result;
    expect(priority(tree, 0)).toMatchObject({
      imageLoading: "eager",
      imageFetchPriority: "high",
    });
    expect(priority(tree, 1)).toMatchObject({
      imageLoading: "lazy",
      imageFetchPriority: "auto",
    });
    expect(priority(tree, 2)).toMatchObject({
      imageLoading: "lazy",
      imageFetchPriority: "auto",
    });
  });

  it("does not assign high priority to an image-less Hero or promote later content", async () => {
    mocks.mapHeroBlock.mockResolvedValueOnce({});
    const tree = (await BlockRenderer({
      blocks: [hero, blocks[0]],
      context,
    })) as unknown as Result;
    expect(priority(tree, 0).imageFetchPriority).toBe("auto");
    expect(priority(tree, 1)).toMatchObject({
      imageLoading: "lazy",
      imageFetchPriority: "auto",
    });
  });

  it("honors an earlier image owner for a leading Hero", async () => {
    const tree = (await BlockRenderer({
      blocks: [hero],
      context: { ...context, priorityHeroImage: false },
    })) as unknown as Result;
    expect(priority(tree, 0)).toMatchObject({
      imageLoading: "lazy",
      imageFetchPriority: "auto",
    });
  });

  it("preserves the priority flag through leading and subsequent singleton references", async () => {
    const singleton = {
      _type: "singletonReferenceBlock",
      _key: "singleton",
      singleton: { _id: "shared", component: hero },
    } satisfies CmsBlock;
    type RecursiveTree = ReactElement<{
      children: ReactElement<Parameters<typeof BlockRenderer>[0]>[];
    }>;
    for (const [sections, allowed, index] of [
      [[singleton], true, 0],
      [[blocks[0], singleton], false, 1],
    ] as const) {
      const outer = (await BlockRenderer({
        blocks: [...sections],
        context,
      })) as unknown as RecursiveTree;
      const props = outer.props.children[index].props;
      expect(props.context.priorityHeroImage).toBe(allowed);
      const nested = (await BlockRenderer(props)) as unknown as Result;
      expect(priority(nested, 0).imageFetchPriority).toBe(
        allowed ? "high" : "auto",
      );
    }
  });
});
