import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  getCspHeader,
  resolveCspMode,
} from "./content-security-policy";

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split("; ").map((part) => {
      const [name, ...sources] = part.split(" ");
      return [name, sources];
    }),
  );
}

describe("Content Security Policy", () => {
  it("builds a static policy with restricted default, object, base and form directives", () => {
    const policy = buildContentSecurityPolicy();
    expect(policy).not.toMatch(/[\r\n]/);
    expect(directives(policy)).toMatchObject({
      "default-src": ["'self'"],
      "script-src": ["'self'", "'unsafe-inline'"],
      "style-src": ["'self'", "'unsafe-inline'"],
      "object-src": ["'none'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"],
      "frame-ancestors": ["'self'"],
      "img-src": ["'self'", "data:", "blob:", "https://cdn.sanity.io"],
    });
    expect(policy).not.toContain("unsafe-eval");
    expect(directives(policy)["report-uri"]).toEqual(["/api/csp-report"]);
    expect(policy).not.toContain("report-to");
  });

  it("uses the configured Sanity project and exact Studio origin", () => {
    const result = directives(
      buildContentSecurityPolicy({
        projectId: "abc123",
        studioUrl: "https://Studio.example:443/",
      }),
    );
    expect(result["connect-src"]).toEqual([
      "'self'",
      "https://abc123.api.sanity.io",
      "https://abc123.apicdn.sanity.io",
    ]);
    expect(result["frame-ancestors"]).toEqual([
      "'self'",
      "https://studio.example",
    ]);
    expect(result["frame-src"]).toEqual(["'self'"]);
  });

  it("allows development debugging and loopback HMR without leaking them into production", () => {
    const dev = directives(buildContentSecurityPolicy({ development: true }));
    expect(dev["script-src"]).toContain("'unsafe-eval'");
    expect(dev["connect-src"]).toContain("ws://localhost:*");
    expect(dev["frame-ancestors"]).toContain("http://localhost:3333");
    const prod = directives(
      buildContentSecurityPolicy({ studioUrl: "http://localhost:3333" }),
    );
    expect(prod["frame-ancestors"]).toContain("http://localhost:3333");
    expect(prod["script-src"]).not.toContain("'unsafe-eval'");
    expect(prod["connect-src"]).not.toContain("ws://localhost:*");
  });

  it("extends only selected directives and deduplicates normalized origins", () => {
    const result = directives(
      buildContentSecurityPolicy({
        studioUrl: "https://studio.example",
        allowedOrigins: JSON.stringify({
          "media-src": ["https://video.example", "https://VIDEO.example:443/"],
          "frame-ancestors": [
            "https://studio.example",
            "http://127.0.0.1:3333",
          ],
          "font-src": ["https://fonts.example"],
        }),
      }),
    );
    expect(result["media-src"]).toEqual([
      "'self'",
      "blob:",
      "https://cdn.sanity.io",
      "https://video.example",
    ]);
    expect(result["frame-ancestors"]).toEqual([
      "'self'",
      "https://studio.example",
      "http://127.0.0.1:3333",
    ]);
    expect(result["font-src"]).toEqual(["'self'", "https://fonts.example"]);
    expect(result["script-src"]).not.toContain("https://video.example");
  });

  it.each([
    "not-json",
    "null",
    "[]",
    '{"script-src":"https://example.com"}',
    '{"default-src":["https://example.com"]}',
    '{"__proto__":[]}',
    '{"form-action":["https://example.com"]}',
    '{"object-src":[]}',
    ...[
      "*",
      "https:",
      "data:",
      "'unsafe-eval'",
      "https://*.example.com",
      "https://example.com/path",
      "https://user:secret@example.com",
      "https://example.com?q=1",
      "https://example.com#fragment",
      "https://example.com; script-src *",
      "https://example.com\\other",
      "https://example.com\r\nX-Injected: 1",
      "https://example.com\n",
      "https://[::1]",
      "http://example.com",
      "https://example.com:65536",
      "https://example..com",
      "https://example.com,https://other.example",
      "https://0x7f000001",
      "http://localhost:3333",
      123,
      null,
    ].map((origin) => JSON.stringify({ "script-src": [origin] })),
  ])(
    "rejects malformed or unsafe extension configuration (%s)",
    (allowedOrigins) => {
      expect(() => buildContentSecurityPolicy({ allowedOrigins })).toThrow(
        "Invalid PROTI_CSP_ALLOWED_ORIGINS",
      );
    },
  );

  it("rejects invalid Studio/project configuration without echoing supplied values", () => {
    expect(() =>
      buildContentSecurityPolicy({
        studioUrl: "https://user:private-token@example.com",
      }),
    ).toThrow(/^Invalid NEXT_SANITY_STUDIO_URL for CSP/);
    expect(() =>
      buildContentSecurityPolicy({ projectId: "abc; script-src *" }),
    ).toThrow("Invalid NEXT_SANITY_PROJECT_ID for CSP.");
    expect(() =>
      buildContentSecurityPolicy({ allowedOrigins: "x".repeat(4097) }),
    ).toThrow("Invalid PROTI_CSP_ALLOWED_ORIGINS");
  });

  it.each([
    ["production", undefined, "enforce"],
    ["production", "", "enforce"],
    ["production", " \t", "enforce"],
    ["development", "", "report-only"],
    ["development", " \t", "report-only"],
    ["development", undefined, "report-only"],
    ["test", undefined, "report-only"],
    [undefined, undefined, "report-only"],
    ["production", "report-only", "report-only"],
    ["production", "enforce", "enforce"],
    ["development", "enforce", "enforce"],
    ["development", "report-only", "report-only"],
  ] as const)(
    "selects the expected mode for NODE_ENV=%s and PROTI_CSP_MODE=%s",
    (nodeEnv, mode, expected) => {
      const env = { NODE_ENV: nodeEnv, PROTI_CSP_MODE: mode };
      expect(resolveCspMode(env)).toBe(expected);
      expect(getCspHeader(env).key).toBe(
        expected === "enforce"
          ? "Content-Security-Policy"
          : "Content-Security-Policy-Report-Only",
      );
    },
  );

  it.each([
    "off",
    "false",
    "ENFORCE",
    " enforce",
    "report-only; script-src *",
    "private-token",
  ])("rejects an invalid mode without echoing its value (%s)", (mode) => {
    expect(() => getCspHeader({ PROTI_CSP_MODE: mode })).toThrow(
      /^Invalid PROTI_CSP_MODE: expected report-only or enforce\.$/,
    );
  });

  it("preserves the identical production policy, Studio allowances and report destination in both modes", () => {
    const env = {
      NODE_ENV: "production",
      NEXT_SANITY_PROJECT_ID: "abc123",
      NEXT_SANITY_STUDIO_URL: "https://studio.example",
      PROTI_CSP_ALLOWED_ORIGINS:
        '{"frame-ancestors":["http://localhost:3333"]}',
    };
    const enforced = getCspHeader(env);
    const report = getCspHeader({ ...env, PROTI_CSP_MODE: "report-only" });
    expect(enforced.key).toBe("Content-Security-Policy");
    expect(report.key).toBe("Content-Security-Policy-Report-Only");
    expect(enforced.value).toBe(report.value);
    expect(directives(enforced.value)["frame-ancestors"]).toEqual([
      "'self'",
      "https://studio.example",
      "http://localhost:3333",
    ]);
    expect(directives(enforced.value)["report-uri"]).toEqual([
      "/api/csp-report",
    ]);
    expect(enforced.value).toContain("https://abc123.api.sanity.io");
    expect(enforced.value).not.toContain("unsafe-eval");
    expect(enforced.value).not.toContain("ws://localhost:*");
  });

  it("does not confuse an explicit development enforcement mode with production allowances", () => {
    const header = getCspHeader({
      NODE_ENV: "development",
      PROTI_CSP_MODE: "enforce",
    });
    expect(header.key).toBe("Content-Security-Policy");
    expect(header.value).toContain("'unsafe-eval'");
    expect(header.value).toContain("ws://localhost:*");
  });
});
