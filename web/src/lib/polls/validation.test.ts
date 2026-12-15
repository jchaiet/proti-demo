import { afterEach, describe, expect, it, vi } from "vitest";

import {
  parsePollVote,
  pollOriginAllowed,
  readPollVoteBody,
} from "./validation";

const valid = {
  siteId: "site-123",
  locale: "en-us",
  pollKey: "helpfulness",
  optionId: "yes_1",
};

afterEach(() => vi.unstubAllEnvs());

describe("poll vote validation", () => {
  it("accepts ordinary published poll identifiers", () => {
    expect(parsePollVote(valid)).toEqual(valid);
  });

  it("rejects malformed, injected, or unexpected fields", () => {
    expect(parsePollVote(null)).toBeNull();
    expect(parsePollVote([])).toBeNull();
    expect(parsePollVote({ ...valid, optionId: "yes.no" })).toBeNull();
    expect(parsePollVote({ ...valid, pollKey: "../../other" })).toBeNull();
    expect(parsePollVote({ ...valid, siteId: { x: 1 } })).toBeNull();
    expect(parsePollVote({ ...valid, unused: 1 })).toBeNull();
    expect(parsePollVote({ ...valid, optionId: "a".repeat(129) })).toBeNull();
  });

  it("blocks oversized streaming JSON even without Content-Length", async () => {
    const req = new Request("http://localhost/api/poll/vote", {
      method: "POST",
      body: "x".repeat(3000),
    });
    await expect(readPollVoteBody(req)).resolves.toEqual({ status: "large" });
  });

  it("rejects malformed JSON", async () => {
    const req = new Request("http://localhost/api/poll/vote", {
      method: "POST",
      body: "{bad}",
    });
    await expect(readPollVoteBody(req)).resolves.toEqual({ status: "invalid" });
  });

  it("accepts only canonical random attempt identifiers, and permits older clients", () => {
    const attemptId = "0123456789abcdef0123456789abcdef";
    expect(parsePollVote({ ...valid, attemptId })).toEqual({
      ...valid,
      attemptId,
    });
    for (const bad of [null, "", "A".repeat(32), "a".repeat(33), 123]) {
      expect(parsePollVote({ ...valid, attemptId: bad })).toBeNull();
    }
  });

  it("rejects invalid UTF-8 before parsing JSON", async () => {
    const req = new Request("http://localhost/api/poll/vote", {
      method: "POST",
      body: new Uint8Array([34, 255, 34]),
    });
    expect(await readPollVoteBody(req)).toEqual({ status: "invalid" });
  });

  it("cancels a stalled body within its deadline", async () => {
    const cancel = vi.fn();
    const req = new Request("http://localhost/api/poll/vote", {
      method: "POST",
      body: new ReadableStream({ cancel }),
      duplex: "half",
    } as RequestInit);
    expect(await readPollVoteBody(req, 2048, 20)).toEqual({
      status: "timeout",
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("checks the exact allowlisted origin", () => {
    vi.stubEnv(
      "POLL_ALLOWED_ORIGINS",
      "https://example.com,https://preview.example.com",
    );
    const request = (origin: string) =>
      new Request("https://example.com/api/poll/vote", {
        method: "POST",
        headers: { origin },
      });
    expect(pollOriginAllowed(request("https://example.com"))).toBe(true);
    expect(
      pollOriginAllowed(request("https://example.com.attacker.test")),
    ).toBe(false);
    expect(pollOriginAllowed(request("https://preview.example.com"))).toBe(
      true,
    );
  });
});
