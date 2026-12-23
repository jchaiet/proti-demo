// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Use the real policy implementation with fresh counters for each test.
vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/security/rate-limit")>();
  return { ...actual, limitApiRequest: vi.fn(actual.createApiRateLimiter()) };
});
import {
  API_RATE_POLICIES,
  createApiRateLimiter,
  limitApiRequest,
} from "@/lib/security/rate-limit";
import { POST } from "./route";
import {
  MAX_CSP_REPORT_BYTES,
  MAX_CSP_REPORTS,
} from "@/lib/security/csp-report";

const legacy = {
  "csp-report": {
    "effective-directive": "connect-src",
    "blocked-uri": "https://api.example.com/private?token=secret#fragment",
    "document-uri": "https://site.example/private?secret=1",
    "script-sample": "private script",
    disposition: "report",
  },
};
const modern = [
  {
    type: "csp-violation",
    body: {
      effectiveDirective: "img-src",
      blockedURL: "data:image/png;base64,secret",
      disposition: "report",
    },
  },
];

function request(
  body: unknown = legacy,
  mediaType = "application/csp-report",
  headers: Record<string, string> = {},
) {
  return new Request("http://localhost/api/csp-report", {
    method: "POST",
    headers: { "content-type": mediaType, ...headers },
    body: JSON.stringify(body),
  });
}

describe("POST /api/csp-report", () => {
  beforeEach(() => {
    vi.mocked(limitApiRequest).mockImplementation(createApiRateLimiter());
    vi.stubEnv("PROTI_CSP_REPORT_LOGGING", "0");
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    [legacy, "application/csp-report"],
    [legacy, "application/csp-report; charset=UTF-8"],
    [modern, "application/reports+json"],
    [
      { "csp-report": { ...legacy["csp-report"], disposition: "enforce" } },
      "application/csp-report",
    ],
    [
      [{ ...modern[0], body: { ...modern[0].body, disposition: "enforce" } }],
      "application/reports+json",
    ],
    [
      { "csp-report": { "violated-directive": "img-src 'self'" } },
      "application/csp-report",
    ],
  ] as const)(
    "accepts supported reports without logging by default (%j)",
    async (body, type) => {
      const response = await POST(request(body, type));
      expect(response.status).toBe(204);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
      expect(console.info).not.toHaveBeenCalled();
    },
  );

  it.each(
    [
      null,
      {},
      [],
      { "csp-report": {} },
      { "csp-report": { "effective-directive": "bad\nfield" } },
      {
        "csp-report": {
          "effective-directive": "img-src",
          disposition: "invalid",
        },
      },
      { "csp-report": { "effective-directive": "img-src", "blocked-uri": {} } },
    ].map((body) => ({ body })),
  )("rejects invalid legacy payloads ($body)", async ({ body }) => {
    expect((await POST(request(body))).status).toBe(400);
    expect(console.info).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each(
    [
      [],
      [{ type: "deprecation", body: {} }],
      Array(MAX_CSP_REPORTS + 1).fill(modern[0]),
    ].map((body) => ({ body })),
  )("rejects invalid or excessive modern batches ($body)", async ({ body }) => {
    expect((await POST(request(body, "application/reports+json"))).status).toBe(
      400,
    );
  });

  it("rejects wrong media types, malformed JSON and empty bodies", async () => {
    expect((await POST(request(legacy, "application/json"))).status).toBe(415);
    for (const body of ["{", "", new Uint8Array([0xff])]) {
      expect(
        (
          await POST(
            new Request("http://localhost/api/csp-report", {
              method: "POST",
              headers: { "content-type": "application/csp-report" },
              body,
            }),
          )
        ).status,
      ).toBe(400);
    }
  });

  it("enforces declared and actual byte limits", async () => {
    expect(
      (
        await POST(
          request(legacy, "application/csp-report", {
            "content-length": String(MAX_CSP_REPORT_BYTES + 1),
          }),
        )
      ).status,
    ).toBe(413);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_CSP_REPORT_BYTES));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const init = {
      method: "POST",
      headers: {
        "content-type": "application/csp-report",
        "content-length": "1",
      },
      body: stream,
      duplex: "half" as const,
    };
    expect(
      (await POST(new Request("http://localhost/api/csp-report", init))).status,
    ).toBe(413);
  });

  it("limits opted-in diagnostics, strips sensitive data and resets the local budget", async () => {
    vi.stubEnv("PROTI_CSP_REPORT_LOGGING", "1");
    const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
    for (let i = 0; i < 12; i++)
      expect((await POST(request())).status).toBe(204);
    expect(console.info).toHaveBeenCalledTimes(10);
    expect(console.info).toHaveBeenCalledWith(
      JSON.stringify({
        source: "proti.csp",
        event: "violation",
        violations: [
          {
            directive: "connect-src",
            blockedOrigin: "https://api.example.com",
            disposition: "report",
          },
        ],
      }),
    );
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toMatch(
      /secret|private|fragment/,
    );
    now.mockReturnValue(160_000);
    expect(
      (await POST(request(modern, "application/reports+json"))).status,
    ).toBe(204);
    expect(console.info).toHaveBeenCalledTimes(11);
    expect(console.info).toHaveBeenLastCalledWith(
      JSON.stringify({
        source: "proti.csp",
        event: "violation",
        violations: [
          {
            directive: "img-src",
            blockedOrigin: "data:",
            disposition: "report",
          },
        ],
      }),
    );
  });

  it("rejects excessive reports before reading or logging them", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("PROTI_CSP_REPORT_LOGGING", "1");
    const req = request(legacy, "application/csp-report", {
      "x-vercel-forwarded-for": "192.0.2.1",
    });
    for (let i = 0; i < API_RATE_POLICIES.cspReport.perClient; i++)
      expect(limitApiRequest("cspReport", req)).toBeNull();
    const response = await POST(req);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBeTruthy();
    expect(req.bodyUsed).toBe(false);
    expect(console.info).not.toHaveBeenCalled();
  });
  it("times out stalled report bodies without logging them", async () => {
    vi.useFakeTimers();
    try {
      const stream = new ReadableStream<Uint8Array>({ start() {} });
      const init = {
        method: "POST",
        headers: { "content-type": "application/csp-report" },
        body: stream,
        duplex: "half" as const,
      };
      const pending = POST(
        new Request("http://localhost/api/csp-report", init),
      );
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await pending).status).toBe(408);
      expect(console.info).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
