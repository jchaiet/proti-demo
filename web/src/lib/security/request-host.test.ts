import { describe, expect, it } from "vitest";
import { getRequestHost, normalizeRequestHost } from "./request-host";

describe("normalizeRequestHost", () => {
  it.each([
    ["example.com", "example.com", "example.com"],
    [" WWW.Example.COM. ", "www.example.com", "www.example.com"],
    ["EXAMPLE.COM.:443", "example.com:443", "example.com"],
    ["example.com:00080", "example.com:80", "example.com"],
    ["localhost:3000", "localhost:3000", "localhost"],
    ["127.0.0.1:3000", "127.0.0.1:3000", "127.0.0.1"],
    ["192.168.1.238:3000", "192.168.1.238:3000", "192.168.1.238"],
    ["[::1]:3000", "[::1]:3000", "[::1]"],
    ["[2001:0DB8:0:0:0:0:0:1]", "[2001:db8::1]", "[2001:db8::1]"],
    [
      "proti-git-feature-team.vercel.app",
      "proti-git-feature-team.vercel.app",
      "proti-git-feature-team.vercel.app",
    ],
    ["xn--bcher-kva.example", "xn--bcher-kva.example", "xn--bcher-kva.example"],
  ])("normalizes %s without losing a valid port", (input, host, hostname) => {
    expect(normalizeRequestHost(input)).toEqual({ host, hostname });
  });

  it.each([
    null,
    undefined,
    "",
    " ",
    "https://example.com",
    "example.com/path",
    "user@example.com",
    "user:pass@example.com",
    "example.com?query=1",
    "example.com#fragment",
    "example.com\\path",
    "example.com, other.test",
    "example.com\r\n",
    "example.com\t",
    "example .com",
    "example%2ecom",
    "example.com:",
    "example.com:-1",
    "example.com:0",
    "example.com:65536",
    "example.com:123456",
    "example.com:abc",
    "example..com",
    "example.com..",
    "-example.com",
    "example-.com",
    "under_score.com",
    `${"a".repeat(64)}.com`,
    Array(5).fill("a".repeat(63)).join("."),
    "127.1",
    "0x7f000001",
    "0177.0.0.1",
    "999.0.0.1",
    "::1",
    "[::1",
    "[::xyz]",
    "[::1]:-1",
    "[fe80::1%25eth0]",
    "[127.0.0.1]",
  ])("rejects invalid or ambiguous authority %s", (input) => {
    expect(normalizeRequestHost(input)).toBeNull();
  });
});

describe("getRequestHost", () => {
  it("uses the normalized Host when Vercel supplies a matching forwarded host", () => {
    expect(
      getRequestHost(
        new Headers({
          host: "EXAMPLE.COM:443",
          "x-forwarded-host": "example.com:443",
        }),
      ),
    ).toBe("example.com:443");
  });

  it.each(["other.test", "other.test, example.com", "https://other.test"])(
    "ignores an untrusted forwarded value %s",
    (forwarded) => {
      expect(
        getRequestHost(
          new Headers({
            host: "example.com",
            "x-forwarded-host": forwarded,
            forwarded: "host=other.test",
          }),
        ),
      ).toBe("example.com");
    },
  );

  it("does not use a forwarded header when Host is absent", () => {
    expect(
      getRequestHost(new Headers({ "x-forwarded-host": "example.com" })),
    ).toBeNull();
  });

  it("does not use a forwarded header when Host is malformed", () => {
    expect(
      getRequestHost(
        new Headers({
          host: "example.com, other.test",
          "x-forwarded-host": "example.com",
        }),
      ),
    ).toBeNull();
  });
});
