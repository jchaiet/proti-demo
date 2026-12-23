import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const { disable } = vi.hoisted(() => ({ disable: vi.fn() }));
vi.mock("next/headers", () => ({ draftMode: async () => ({ disable }) }));
import { GET } from "./route";

describe("Draft Mode disable boundary", () => {
  it("clears Draft Mode and ignores caller-provided destinations", async () => {
    const response = await GET(
      new NextRequest(
        "https://example.test/api/draft-mode/disable?redirect=https://other.test",
      ),
    );
    expect(disable).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://example.test/");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});
