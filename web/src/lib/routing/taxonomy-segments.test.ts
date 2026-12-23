import { describe, expect, it } from "vitest";
import { buildTaxonomySegments } from "./taxonomy-segments";

type Node = { _id: string; slug?: string; parentId?: string };
const root = { _id: "root", slug: "topics" };
const child = { _id: "drafts.child", slug: "health", parentId: "drafts.root" };

describe("shared strict taxonomy traversal", () => {
  it("resolves root and nested slugs using clean draft IDs", () => {
    const nodes = new Map<string, Node>([
      ["root", root],
      ["child", child],
    ]);
    expect(buildTaxonomySegments(root, nodes)).toEqual(["topics"]);
    expect(buildTaxonomySegments(child, nodes)).toEqual(["topics", "health"]);
  });

  it("rejects missing parents, blank IDs and missing slugs", () => {
    expect(buildTaxonomySegments(child, new Map<string, Node>())).toBeNull();
    expect(
      buildTaxonomySegments({ _id: "", slug: "bad" }, new Map<string, Node>()),
    ).toBeNull();
    expect(
      buildTaxonomySegments({ _id: "no-slug" }, new Map<string, Node>()),
    ).toBeNull();
    expect(
      buildTaxonomySegments(
        child,
        new Map<string, Node>([["root", { _id: "root" }]]),
      ),
    ).toBeNull();
  });

  it("rejects cycles even when IDs use different draft prefixes", () => {
    const loop = { ...root, parentId: "child" };
    const nodes = new Map<string, Node>([
      ["root", loop],
      ["child", child],
    ]);
    expect(buildTaxonomySegments(child, nodes)).toBeNull();
  });
});
