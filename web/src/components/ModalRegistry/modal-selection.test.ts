import { describe, expect, it } from "vitest";
import { collectModalIds, selectReachableModals } from "./modal-selection";

const cta = (id: string) => ({ actionType: "modal", modal: { _ref: id } });
const modal = (_id: string, ...content: unknown[]) => ({ _id, content });

describe("route modal selection", () => {
  it("discovers modern and legacy CTA groups, tabs, singletons and navigation", () => {
    const sources = [
      { sections: [{ ctaGroup: { items: [cta("hero"), cta("hero")] } }] },
      { tabs: [{ ctas: [cta("drafts.tab")] }] },
      { singleton: { component: { ctaGroup: { items: [cta("singleton")] } } } },
      { header: { utilityActions: [cta("navigation")] } },
      { ctas: [cta("legacy")] },
    ];
    expect(new Set(collectModalIds(sources))).toEqual(
      new Set(["hero", "tab", "singleton", "navigation", "legacy"]),
    );
  });

  it("ignores unrelated references and malformed modal IDs", () => {
    expect(
      collectModalIds([
        { link: { _ref: "page" } },
        { asset: { _ref: "image" } },
        { modal: { _ref: null } },
        { modal: { _ref: 123 } },
        { modal: { _ref: "drafts." } },
        { modal: "not-a-reference" },
        null,
        "plain text",
      ]),
    ).toEqual([]);
  });

  it("handles repeated and cyclic source objects and keeps inactive references conservatively", () => {
    const source: Record<string, unknown> = {
      actionType: "link",
      modal: { _ref: "old" },
    };
    source.self = source;
    expect(collectModalIds([source, source])).toEqual(["old"]);
  });

  it("keeps only reachable modals including transitive targets and cycles in CMS order", () => {
    const modals = [
      modal("unrelated"),
      modal("third", cta("first")),
      modal("drafts.first", cta("second"), cta("missing")),
      modal("second", cta("third")),
      modal("navigation"),
    ];
    expect(
      selectReachableModals(modals, ["first", "navigation", "first"]),
    ).toEqual([modals[1], modals[2], modals[3], modals[4]]);
  });

  it("preserves the full registry only for an unspecified scope", () => {
    const modals = [modal("one"), modal("two")];
    expect(selectReachableModals(modals)).toEqual(modals);
    expect(selectReachableModals(modals, [])).toEqual([]);
    expect(selectReachableModals(modals, ["missing"])).toEqual([]);
    expect(selectReachableModals(modals, ["drafts.two"])).toEqual([modals[1]]);
  });
});
