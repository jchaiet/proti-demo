import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import nextConfig from "../../../next.config";

describe("Next.js baseline security headers", () => {
  beforeEach(() => {
    vi.stubEnv("PROTI_CSP_MODE", undefined);
    vi.stubEnv("NODE_ENV", "production");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("disables the Next.js framework disclosure header", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("applies the baseline to all application routes, including APIs", async () => {
    const rules = await nextConfig.headers?.();
    const baseline = rules?.find((rule) => rule.source === "/:path*");

    expect(baseline).toBeDefined();
    expect(baseline?.has).toBeUndefined();
    expect(baseline?.missing).toBeUndefined();
    expect(baseline?.headers).toEqual(
      expect.arrayContaining([
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=()",
        },
      ]),
    );
  });

  it("adds private no-store and no-referrer specifically to Draft Mode endpoints", async () => {
    const rules = await nextConfig.headers?.();
    const preview = rules?.find(
      (rule) => rule.source === "/api/draft-mode/:path*",
    );
    expect(preview?.headers).toEqual([
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
    ]);
  });

  it.each([
    [undefined, "content-security-policy"],
    ["", "content-security-policy"],
    [" \t", "content-security-policy"],
    ["enforce", "content-security-policy"],
    ["report-only", "content-security-policy-report-only"],
  ] as const)(
    "adds exactly one expected policy for mode %s",
    async (mode, expectedKey) => {
      vi.stubEnv("PROTI_CSP_MODE", mode);
      const rules = await nextConfig.headers?.();
      const headers = rules?.flatMap((rule) => rule.headers) ?? [];
      const policies = headers.filter((header) =>
        [
          "content-security-policy",
          "content-security-policy-report-only",
        ].includes(header.key.toLowerCase()),
      );
      expect(policies).toHaveLength(1);
      expect(policies[0].key.toLowerCase()).toBe(expectedKey);
      expect(policies[0].value).toContain("object-src 'none'");
      expect(policies[0].value).toContain("frame-ancestors 'self'");
      expect(policies[0].value).toContain("report-uri /api/csp-report");
      expect(policies[0].value).not.toContain("unsafe-eval");
      expect(headers).toEqual(
        expect.arrayContaining([
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ]),
      );
    },
  );

  it("defaults to report-only in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const rules = await nextConfig.headers?.();
    const headers = rules?.flatMap((rule) => rule.headers) ?? [];
    expect(
      headers.find(
        (header) => header.key === "Content-Security-Policy-Report-Only",
      )?.value,
    ).toContain("'unsafe-eval'");
    expect(
      headers.some((header) => header.key === "Content-Security-Policy"),
    ).toBe(false);
  });

  it("rejects invalid configuration rather than dropping CSP", async () => {
    vi.stubEnv("PROTI_CSP_MODE", "off");
    await expect(nextConfig.headers?.()).rejects.toThrow(
      "Invalid PROTI_CSP_MODE",
    );
  });

  it("does not introduce global framing or cross-origin isolation headers", async () => {
    const rules = await nextConfig.headers?.();
    const keys = rules?.flatMap((rule) =>
      rule.headers.map((header) => header.key.toLowerCase()),
    );

    expect(keys).toBeDefined();
    for (const key of [
      "x-frame-options",
      "cross-origin-opener-policy",
      "cross-origin-embedder-policy",
      "cross-origin-resource-policy",
      "strict-transport-security",
    ]) {
      expect(keys).not.toContain(key);
    }
  });
});
