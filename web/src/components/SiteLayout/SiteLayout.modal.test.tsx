import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModalRegistryProps } from "@/components/ModalRegistry";

const mocks = vi.hoisted(() => ({ navigation: vi.fn(), registry: vi.fn() }));
vi.mock("@/cms/resolvers/navigation", () => ({
  resolveNavigation: mocks.navigation,
}));
vi.mock("@/cms/mappers/navigation", () => ({
  mapNavigationHeader: async () => null,
  mapNavigationFooter: async () => null,
}));
vi.mock("@/sanity/queries/site", () => ({
  resolveSiteLocales: async () => null,
}));
vi.mock("@/components/ModalRegistry", () => ({
  ModalRegistry: (props: ModalRegistryProps) => {
    mocks.registry(props);
    return null;
  },
}));
vi.mock("./SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("./SiteFooter", () => ({ SiteFooter: () => null }));

import { SiteLayout } from "./SiteLayout";

const base = { siteId: "site-a", locale: "en-us", children: <main>Page</main> };
const cta = (id: string) => ({ modal: { _ref: id }, actionType: "modal" });

beforeEach(() => {
  mocks.navigation.mockReset().mockResolvedValue(null);
  mocks.registry.mockClear();
});

describe("SiteLayout modal scope", () => {
  it("combines resolved navigation and nested authored page CTAs", async () => {
    mocks.navigation.mockResolvedValue({
      header: { utilityActions: [cta("nav")] },
    });
    renderToStaticMarkup(
      await SiteLayout({
        ...base,
        modalSources: [[{ ctaGroup: { items: [cta("page")] } }]],
      }),
    );
    const props = mocks.registry.mock.calls[0][0];
    expect(new Set(props.requestedModalIds)).toEqual(new Set(["page", "nav"]));
    expect(props).toMatchObject({
      siteId: "site-a",
      locale: "en-us",
      visualEditing: false,
    });
  });

  it("passes empty scope only when explicitly provided and navigation has no modal", async () => {
    renderToStaticMarkup(await SiteLayout({ ...base, modalSources: [] }));
    expect(mocks.registry.mock.calls[0][0].requestedModalIds).toEqual([]);
  });

  it("keeps custom callers and Visual Editing unscoped", async () => {
    renderToStaticMarkup(await SiteLayout(base));
    renderToStaticMarkup(
      await SiteLayout({ ...base, modalSources: [], visualEditing: true }),
    );
    expect(mocks.registry.mock.calls[0][0].requestedModalIds).toBeUndefined();
    expect(mocks.registry.mock.calls[1][0].requestedModalIds).toBeUndefined();
    expect(mocks.registry.mock.calls[1][0].visualEditing).toBe(true);
  });
});
