import { describe, expect, it } from "vitest";
import { REVALIDATION_DOCUMENT_TYPES } from "./types";
import { parseRevalidationPayload } from "./validation";

const page = { _id: "page-a", _type: "page", slug: "old", siteId: "site-a" };

describe("parseRevalidationPayload", () => {
  it.each(REVALIDATION_DOCUMENT_TYPES)(
    "accepts a published %s creation",
    (_type) => {
      const after = { _id: "document-a", _type };
      expect(parseRevalidationPayload({ before: null, after })).toEqual({
        before: null,
        after,
      });
    },
  );

  it("preserves old and new routing fields for updates and deletions", () => {
    const after = {
      ...page,
      slug: "new",
      parentId: "page-parent",
      locale: "es-us",
    };
    expect(parseRevalidationPayload({ before: page, after })).toEqual({
      before: page,
      after,
    });
    expect(parseRevalidationPayload({ before: page, after: null })).toEqual({
      before: page,
      after: null,
    });
  });

  it("normalizes nullable fields returned by GROQ without changing meaningful values", () => {
    const after = {
      _id: "site-a",
      _type: "site",
      slug: null,
      siteId: "site-a",
      isHomepage: false,
      locales: [{ code: "en-us" }, { code: null }],
      taxonomyIds: ["taxonomy-a", null],
      defaultLocale: "en-us",
      unused: "ignored",
    };
    expect(parseRevalidationPayload({ before: null, after })).toEqual({
      before: null,
      after: {
        _id: "site-a",
        _type: "site",
        siteId: "site-a",
        isHomepage: false,
        locales: [{ code: "en-us" }, {}],
        taxonomyIds: ["taxonomy-a"],
        defaultLocale: "en-us",
      },
    });
  });

  it.each(["drafts.page-a", "versions.release-a.page-a", " page-a", "page-a "])(
    "rejects non-published or malformed document ID %s in either snapshot",
    (_id) => {
      const snapshot = { ...page, _id };
      expect(
        parseRevalidationPayload({ before: null, after: snapshot }),
      ).toBeNull();
      expect(
        parseRevalidationPayload({ before: snapshot, after: null }),
      ).toBeNull();
      expect(
        parseRevalidationPayload({ before: snapshot, after: snapshot }),
      ).toBeNull();
    },
  );

  it.each(
    [
      null,
      [],
      {},
      { before: null, after: null },
      { after: "page-a" },
      { after: { ...page, _id: " " } },
      { after: { ...page, _type: "unrecognized" } },
      { after: { ...page, slug: { current: "unexpected" } } },
      { after: { ...page, parentId: 1 } },
      { after: { ...page, isHomepage: "false" } },
      { after: { ...page, locales: [null] } },
      { after: { ...page, locales: [{ code: 2 }] } },
      { after: { ...page, taxonomyIds: "taxonomy-a" } },
      { after: { ...page, taxonomyIds: [123] } },
      { before: { ...page, _id: "other" }, after: page },
      { before: { ...page, _type: "blog" }, after: page },
      { before: {}, after: page },
    ].map((payload) => ({ payload })),
  )("rejects malformed payload $payload", ({ payload }) => {
    expect(parseRevalidationPayload(payload)).toBeNull();
  });
});
