import { describe, expect, it, vi } from "vitest";

import {
  logRevalidationDiagnostic,
  type RevalidationDiagnosticContext,
} from "./diagnostics";

const context = {
  requestId: "00000000-0000-4000-8000-000000000001",
  stage: "invalidation",
  durationMs: 42,
  documentType: "singleton",
  operation: "update",
  affectedPathCount: 2,
  registeredPathCount: 1,
} satisfies RevalidationDiagnosticContext;

describe("revalidation diagnostics", () => {
  it("logs structured fields without copying arbitrary properties", () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const extra = {
      ...context,
      status: 200 as const,
      payload: { token: "private-token" },
      error: new Error("private error"),
      headers: { "sanity-webhook-signature": "private signature" },
      documentId: "private-id",
      paths: ["/private-path"],
    };
    logRevalidationDiagnostic("completed", extra);
    expect(log).toHaveBeenCalledTimes(1);
    const [entry] = log.mock.calls[0];
    expect(JSON.parse(String(entry))).toEqual({
      source: "proti.revalidation",
      event: "completed",
      ...context,
      status: 200,
    });
    expect(String(entry)).not.toContain("private");
  });

  it("uses warning severity for rejected requests", () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    logRevalidationDiagnostic("rejected", {
      requestId: context.requestId,
      durationMs: 0,
      stage: "signature",
      status: 401,
      reason: "missing_signature",
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual({
      source: "proti.revalidation",
      event: "rejected",
      requestId: context.requestId,
      durationMs: 0,
      stage: "signature",
      status: 401,
      reason: "missing_signature",
    });
  });

  it.each([500, 503] as const)("uses error severity for HTTP %i", (status) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    logRevalidationDiagnostic(
      status === 500 ? "invalidation_failed" : "rejected",
      { ...context, status },
    );
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
      status,
      ...context,
    });
  });
});
