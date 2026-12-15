import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModalRegistryEntry } from "./ModalRegistryClient";
import type { BlockRendererContext } from "@/components/BlockRenderer";

const mocks = vi.hoisted(() => ({ getModals: vi.fn(), renderBlock: vi.fn() }));
vi.mock("@/sanity/queries/modal", () => ({ getModals: mocks.getModals }));
vi.mock("@/components/BlockRenderer", () => ({
  BlockRenderer: ({
    blocks,
    context,
  }: {
    blocks: unknown;
    context: BlockRendererContext;
  }) => {
    mocks.renderBlock(blocks, context);
    return <div data-body>{JSON.stringify(blocks)}</div>;
  },
}));
// Render every passed slot to model the RSC boundary's eager serialization.
vi.mock("./ModalRegistryClient", () => ({
  ModalRegistryClient: ({ modals }: { modals: ModalRegistryEntry[] }) => (
    <div>
      {modals.map((modal) => (
        <section key={modal.id} data-id={modal.id}>
          {modal.content}
        </section>
      ))}
    </div>
  ),
}));

import { ModalRegistry } from "./ModalRegistry";

const props = { siteId: "site-a", locale: "es-us" };
const modals = [
  {
    _id: "drafts.first",
    title: "First",
    content: [{ ctaGroup: { items: [{ modal: { _ref: "second" } }] } }],
  },
  {
    _id: "second",
    title: "Second",
    content: [{ _type: "formBlock", _key: "modal-form" }],
  },
  {
    _id: "unrelated",
    title: "Unrelated",
    content: [{ marker: "UNRELATED_BODY" }],
  },
];

beforeEach(() => {
  mocks.getModals.mockReset().mockResolvedValue(modals);
  mocks.renderBlock.mockClear();
});

describe("ModalRegistry server scope", () => {
  it("does not query or render any modal when no authored CTA is reachable", async () => {
    expect(await ModalRegistry({ ...props, requestedModalIds: [] })).toBeNull();
    expect(mocks.getModals).not.toHaveBeenCalled();
    expect(mocks.renderBlock).not.toHaveBeenCalled();
  });

  it("renders only reachable modal bodies and preserves the original form context", async () => {
    const tree = await ModalRegistry({
      ...props,
      requestedModalIds: ["first"],
    });
    const html = renderToStaticMarkup(tree);
    expect(html).toContain('data-id="first"');
    expect(html).toContain('data-id="second"');
    expect(html).toContain("modal-form");
    expect(html).not.toContain("UNRELATED_BODY");
    expect(mocks.getModals).toHaveBeenCalledExactlyOnceWith({
      ...props,
      visualEditing: false,
    });
    expect(mocks.renderBlock).toHaveBeenCalledTimes(2);
    expect(mocks.renderBlock).toHaveBeenCalledWith(modals[1].content, {
      ...props,
      visualEditing: false,
    });
  });

  it("returns nothing for missing or out-of-scope references", async () => {
    expect(
      await ModalRegistry({
        ...props,
        requestedModalIds: ["other-site-modal"],
      }),
    ).toBeNull();
    expect(mocks.renderBlock).not.toHaveBeenCalled();
  });

  it("retains all modal bodies in Visual Editing even with an empty scope", async () => {
    const html = renderToStaticMarkup(
      await ModalRegistry({
        ...props,
        visualEditing: true,
        requestedModalIds: [],
      }),
    );
    expect(html).toContain("UNRELATED_BODY");
    expect(mocks.getModals).toHaveBeenCalledExactlyOnceWith({
      ...props,
      visualEditing: true,
    });
    expect(mocks.renderBlock).toHaveBeenCalledTimes(3);
    expect(mocks.renderBlock).toHaveBeenCalledWith(modals[1].content, {
      ...props,
      visualEditing: true,
    });
  });

  it("preserves the full registry for custom callers without a known scope", async () => {
    const html = renderToStaticMarkup(await ModalRegistry(props));
    expect(html).toContain("UNRELATED_BODY");
    expect(mocks.renderBlock).toHaveBeenCalledTimes(3);
  });

  it("changes the React registry key when the available modal IDs or locale change", async () => {
    const first = await ModalRegistry({
      ...props,
      requestedModalIds: ["first"],
    });
    const same = await ModalRegistry({
      ...props,
      requestedModalIds: ["second", "first"],
    });
    const different = await ModalRegistry({
      ...props,
      requestedModalIds: ["second"],
    });
    const otherLocale = await ModalRegistry({
      ...props,
      locale: "en-us",
      requestedModalIds: ["first"],
    });
    expect(first?.key).toBeTruthy();
    expect(first?.key).toBe(same?.key);
    expect(first?.key).not.toBe(different?.key);
    expect(first?.key).not.toBe(otherLocale?.key);
  });
});
