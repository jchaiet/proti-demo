import "server-only";

import { createHmac } from "node:crypto";

export const MAX_RECENT_VOTE_RECEIPTS = 128;
export const MAX_REVISION_ATTEMPTS = 3;

/** Domain-separated, poll-scoped digest; no raw attempt ID or visitor identity
 * is persisted. The result document can be readable on a public dataset. */
export function voteReceipt(
  documentId: string,
  attemptId: string,
  secret: string,
): string {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["proti-poll-attempt-v1", documentId, attemptId]))
    .digest("hex");
}

export function readVoteReceipts(value: unknown): string[] {
  if (value === undefined) return []; // Existing result documents.
  if (
    !Array.isArray(value) ||
    value.length > MAX_RECENT_VOTE_RECEIPTS ||
    value.some(
      (entry) => typeof entry !== "string" || !/^[a-f0-9]{64}$/.test(entry),
    ) ||
    new Set(value).size !== value.length
  ) {
    throw new Error("Invalid vote receipts");
  }
  return value as string[];
}

export function appendVoteReceipt(
  receipts: string[],
  receipt: string,
): string[] {
  return [...receipts, receipt].slice(-MAX_RECENT_VOTE_RECEIPTS);
}

export function isRevisionConflict(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "statusCode" in error &&
    error.statusCode === 409
  );
}
