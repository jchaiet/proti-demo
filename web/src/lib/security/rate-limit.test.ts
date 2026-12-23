// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_RATE_POLICIES,
  createApiRateLimiter,
  type ApiRatePolicy,
} from "./rate-limit";

function request(ip?: string, extra: Record<string, string> = {}) {
  return new Request("https://proti.test/api", {
    headers: { ...(ip ? { "x-vercel-forwarded-for": ip } : {}), ...extra },
  });
}

describe("process-local API rate limits", () => {
  beforeEach(() => vi.stubEnv("VERCEL", "1"));
  afterEach(() => vi.unstubAllEnvs());

  it.each(Object.keys(API_RATE_POLICIES) as ApiRatePolicy[])(
    "enforces the %s client budget and returns an uncached retry response",
    async (policy) => {
      let now = 100;
      const limit = createApiRateLimiter(() => now);
      const req = request("192.0.2.1");
      for (let i = 0; i < API_RATE_POLICIES[policy].perClient; i++)
        expect(limit(policy, req)).toBeNull();
      const rejected = limit(policy, req)!;
      expect(rejected.status).toBe(429);
      expect(rejected.headers.get("retry-after")).toBe("60");
      expect(rejected.headers.get("cache-control")).toBe("no-store");
      expect(await rejected.json()).toEqual({
        error: "Too many requests. Please try again later.",
      });
      now += 59_001;
      expect(limit(policy, req)?.headers.get("retry-after")).toBe("1");
      now += 999;
      expect(limit(policy, req)).toBeNull();
    },
  );

  it("isolates clients and endpoint methods; rejections do not consume aggregate slots", () => {
    const limit = createApiRateLimiter();
    const a = request("192.0.2.1");
    for (let i = 0; i < 20; i++) expect(limit("pollVote", a)).toBeNull();
    for (let i = 0; i < 250; i++)
      expect(limit("pollVote", a)?.status).toBe(429);
    expect(limit("pollVote", request("192.0.2.2"))).toBeNull();
    expect(limit("pollStatus", a)).toBeNull();
    expect(limit("formSubmit", a)).toBeNull();
  });

  it("ignores spoofable headers on non-Vercel hosts and enforces the aggregate budget", () => {
    vi.stubEnv("VERCEL", "");
    const limit = createApiRateLimiter();
    for (let i = 0; i < 120; i++)
      expect(
        limit(
          "formSubmit",
          request("192.0.2.1", {
            "x-forwarded-for": `198.51.100.${i}`,
            "x-real-ip": `198.51.100.${i}`,
          }),
        ),
      ).toBeNull();
    expect(limit("formSubmit", request("192.0.2.2"))?.status).toBe(429);
  });

  it("does not substitute arbitrary forwarding headers for missing or malformed Vercel IPs", () => {
    const limit = createApiRateLimiter();
    for (const ip of [
      undefined,
      "192.0.2.1, 192.0.2.2",
      "fe80::1%eth0",
      "192.0.2.1:80",
      "not-an-ip",
    ]) {
      for (let i = 0; i < 15; i++)
        expect(
          limit(
            "formSubmit",
            request(ip, {
              "x-forwarded-for": "192.0.2.1",
              "x-real-ip": "192.0.2.1",
            }),
          ),
        ).toBeNull();
    }
    for (let i = 75; i < 120; i++)
      expect(limit("formSubmit", request())).toBeNull();
    expect(limit("formSubmit", request("192.0.2.1"))?.status).toBe(429);
  });

  it("canonicalizes equivalent IP addresses and ignores spoofed secondary headers", () => {
    const limit = createApiRateLimiter();
    for (let i = 0; i < 10; i++)
      expect(
        limit(
          "formSubmit",
          request("192.0.2.1", { "x-forwarded-for": `198.51.100.${i}` }),
        ),
      ).toBeNull();
    expect(limit("formSubmit", request("::ffff:c000:201"))?.status).toBe(429);
    for (let i = 0; i < 10; i++)
      expect(limit("formSubmit", request("2001:db8:0:0:0:0:0:1"))).toBeNull();
    expect(limit("formSubmit", request("2001:DB8::1"))?.status).toBe(429);
  });

  it("does not evict live counters when the identity capacity is reached; expires the whole window", () => {
    let now = 0;
    const limit = createApiRateLimiter(() => now);
    const a = request("2001:db8::1");
    for (let i = 0; i < 120; i++) expect(limit("pollStatus", a)).toBeNull();
    for (let i = 2; i <= 512; i++)
      expect(
        limit("pollStatus", request(`2001:db8::${i.toString(16)}`)),
      ).toBeNull();
    expect(limit("pollStatus", request("2001:db8::ffff"))?.status).toBe(429);
    expect(limit("pollStatus", a)?.status).toBe(429);
    expect(limit("pollStatus", request("2001:db8::2"))).toBeNull();
    now = 60_000;
    expect(limit("pollStatus", request("2001:db8::ffff"))).toBeNull();
    expect(limit("pollStatus", a)).toBeNull();
  });

  it("enforces the aggregate budget even with many trusted IPs", () => {
    const limit = createApiRateLimiter();
    for (let i = 1; i <= 120; i++)
      expect(limit("formSubmit", request(`192.0.2.${i}`))).toBeNull();
    expect(limit("formSubmit", request("192.0.2.121"))?.status).toBe(429);
  });
});
