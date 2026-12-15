import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { withConfig, defineEnable, enable } = vi.hoisted(() => ({
  withConfig: vi.fn(),
  defineEnable: vi.fn(),
  enable: vi.fn(),
}));
vi.mock("@/sanity/client", () => ({ sanityClient: { withConfig } }));
vi.mock("next-sanity/draft-mode", () => ({
  defineEnableDraftMode: defineEnable,
}));

import { GET } from "./route";

const request = () => new Request("https://example.test/api/draft-mode/enable");

describe("Draft Mode enable boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SANITY_API_READ_TOKEN", "  synthetic-viewer  ");
    withConfig.mockReturnValue({});
    defineEnable.mockReturnValue({ GET: enable });
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, "", "   "])(
    "fails closed with a missing preview token (%s)",
    async (token) => {
      vi.stubEnv("SANITY_API_READ_TOKEN", token);
      const response = await GET(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(withConfig).not.toHaveBeenCalled();
      expect(defineEnable).not.toHaveBeenCalled();
    },
  );

  it("delegates authentication to Sanity using only the trimmed read token", async () => {
    vi.stubEnv("SANITY_API_WRITE_TOKEN", "synthetic-writer");
    const response = new Response("Invalid secret", { status: 401 });
    enable.mockResolvedValue(response);
    const incoming = request();
    expect(await GET(incoming)).toBe(response);
    expect(withConfig).toHaveBeenCalledWith({ token: "synthetic-viewer" });
    expect(defineEnable).toHaveBeenCalledWith({ client: {} });
    expect(enable).toHaveBeenCalledWith(incoming);
  });

  it("preserves the SDK redirect control flow", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    enable.mockRejectedValue(redirect);
    await expect(GET(request())).rejects.toBe(redirect);
  });
});
