import { describe, expect, it } from "vitest";

import { cleanId } from "./ids";

describe("cleanId", () => {
  it("normalizes draft IDs without changing other document identity", () => {
    expect(cleanId("page-1")).toBe("page-1");
    expect(cleanId("drafts.page-1")).toBe("page-1");
    expect(cleanId("drafts.drafts.page-1")).toBe("drafts.page-1");
    expect(cleanId("versions.release.page-1")).toBe("versions.release.page-1");
    expect(cleanId("page.drafts.1")).toBe("page.drafts.1");
  });

  it("returns an empty string for missing or empty IDs", () => {
    expect(cleanId()).toBe("");
    expect(cleanId("")).toBe("");
    expect(cleanId("drafts.")).toBe("");
  });
});
