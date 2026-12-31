import { describe, expect, it } from "vitest";
import { buildPublicPagePath } from "./page-path";

const site = {
  defaultLocale: "en-us",
  locales: [{ code: "en-us" }, { code: "es-us" }],
};

describe("public Page paths", () => {
  const pathFor = (slugs: string[], locale = "en-us") => {
    const nodes = slugs.map((slug, index) => ({
      _id: String(index),
      slug,
      locale,
      parentId: index > 0 ? String(index - 1) : undefined,
    }));
    const byId = new Map(nodes.map((node) => [node._id, node]));
    return buildPublicPagePath(nodes[nodes.length - 1], byId, locale, site);
  };

  it.each([
    [["blog"], "/blog"],
    [["authors"], "/authors"],
    [["search"], "/search"],
    [["blog", "article"], null],
    [["blog/article"], null],
    [["blog", "category", "article"], null],
    [["authors", "jane"], null],
    [["authors", "jane", "details"], "/authors/jane/details"],
    [["products", "blog"], "/products/blog"],
    [["en-us"], null],
    [["es-us", "products"], null],
  ] as const)("checks route precedence for %j", (slugs, expected) => {
    expect(pathFor([...slugs])).toBe(expected);
  });

  it("retains a locale-like root segment inside a prefixed locale", () => {
    expect(pathFor(["en-us"], "es-us")).toBe("/en-us");
  });

  it("rejects a cross-locale parent", () => {
    const parent = { _id: "parent", slug: "products", locale: "es-us" };
    const child = {
      _id: "child",
      slug: "widget",
      locale: "en-us",
      parentId: "parent",
    };
    expect(
      buildPublicPagePath(child, new Map([["parent", parent]]), "en-us", site),
    ).toBeNull();
  });
});
