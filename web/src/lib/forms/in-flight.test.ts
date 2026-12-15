import { describe, expect, it } from "vitest";
import { createFormSubmissionGuard } from "./in-flight";

const scope = {
  siteId: "site",
  locale: "en-us",
  formKey: "contact",
  blockKey: "block",
};
const id = "0123456789abcdef0123456789abcdef";

describe("process-local Form attempt guard", () => {
  it("rejects overlapping attempts but not different scoped forms", () => {
    const acquire = createFormSubmissionGuard();
    const first = acquire(scope, id);
    expect(first.status).toBe("acquired");
    expect(acquire(scope, id)).toEqual({ status: "duplicate" });
    for (const name of Object.keys(scope) as (keyof typeof scope)[]) {
      expect(acquire({ ...scope, [name]: "other" }, id).status).toBe(
        "acquired",
      );
    }
    expect(acquire(scope, "another").status).toBe("acquired");
  });

  it("bounds memory and releases capacity without evicting live attempts", () => {
    const acquire = createFormSubmissionGuard(1);
    const first = acquire(scope, id);
    if (first.status !== "acquired") throw new Error("expected acquisition");
    expect(acquire(scope, "another")).toEqual({ status: "busy" });
    expect(acquire(scope, id)).toEqual({ status: "duplicate" });
    first.release();
    const next = acquire(scope, id);
    expect(next.status).toBe("acquired");
    first.release();
    expect(acquire(scope, id)).toEqual({ status: "duplicate" });
    if (next.status === "acquired") next.release();
    expect(acquire(scope, "another").status).toBe("acquired");
  });

  it("counts legacy requests toward capacity without deduplicating unrelated submissions", () => {
    const acquire = createFormSubmissionGuard(2);
    const first = acquire(scope);
    const second = acquire(scope);
    expect(first.status).toBe("acquired");
    expect(second.status).toBe("acquired");
    expect(acquire(scope, id)).toEqual({ status: "busy" });
    if (first.status === "acquired") first.release();
    expect(acquire(scope, id).status).toBe("acquired");
  });
});
