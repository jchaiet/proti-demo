import { describe, expect, it } from "vitest";
import {
  appendVoteReceipt,
  isRevisionConflict,
  MAX_RECENT_VOTE_RECEIPTS,
  readVoteReceipts,
  voteReceipt,
} from "./receipts";

const secret = "a-synthetic-poll-secret-not-used-in-production";
const id = "0123456789abcdef0123456789abcdef";

describe("bounded poll attempt receipts", () => {
  it("scopes the digest to a poll and secret, not a visitor", () => {
    const first = voteReceipt("poll-a", id, secret);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(voteReceipt("poll-a", id, secret)).toBe(first);
    expect(voteReceipt("poll-b", id, secret)).not.toBe(first);
    expect(voteReceipt("poll-a", id, secret + "2")).not.toBe(first);
  });
  it("supports legacy documents and retains only the latest receipts", () => {
    expect(readVoteReceipts(undefined)).toEqual([]);
    const ids = Array.from({ length: MAX_RECENT_VOTE_RECEIPTS + 1 }, (_, i) =>
      voteReceipt("poll-a", String(i), secret),
    );
    const receipts = appendVoteReceipt(ids.slice(0, -1), ids.at(-1)!);
    expect(receipts).toEqual(ids.slice(1));
    expect(readVoteReceipts(receipts)).toEqual(receipts);
    for (const corrupt of [null, {}, ["bad"], [ids[0], ids[0]], ids]) {
      expect(() => readVoteReceipts(corrupt)).toThrow();
    }
  });
  it("only retries an explicit revision conflict", () => {
    expect(isRevisionConflict({ statusCode: 409 })).toBe(true);
    for (const error of [
      null,
      new Error("timeout"),
      { statusCode: 429 },
      { statusCode: 503 },
    ]) {
      expect(isRevisionConflict(error)).toBe(false);
    }
  });
});
