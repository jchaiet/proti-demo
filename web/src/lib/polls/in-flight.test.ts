import { describe, expect, it } from "vitest";
import { createPollVoteGuard } from "./in-flight";

describe("process-local poll capacity", () => {
  it("rejects duplicates and excess work and safely releases a slot", () => {
    const acquire = createPollVoteGuard(2);
    const first = acquire("receipt-a");
    expect(first.status).toBe("acquired");
    expect(acquire("receipt-a")).toEqual({ status: "duplicate" });
    const legacy = acquire();
    expect(legacy.status).toBe("acquired");
    expect(acquire("receipt-b")).toEqual({ status: "busy" });
    if (first.status !== "acquired") throw new Error("guard not acquired");
    first.release();
    const next = acquire("receipt-a");
    expect(next.status).toBe("acquired");
    first.release();
    expect(acquire("receipt-a")).toEqual({ status: "duplicate" });
  });
});
