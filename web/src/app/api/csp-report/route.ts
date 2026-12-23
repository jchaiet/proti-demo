import {
  logCspViolations,
  MAX_CSP_REPORT_BYTES,
  parseCspReports,
} from "@/lib/security/csp-report";
import { readBoundedRequestBody } from "@/lib/security/request-body";

import { limitApiRequest } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

function respond(status: number): Response {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  const throttled = limitApiRequest("cspReport", request);
  if (throttled) return throttled;

  const mediaType = request.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (
    mediaType !== "application/csp-report" &&
    mediaType !== "application/reports+json"
  ) {
    return respond(415);
  }

  try {
    const bounded = await readBoundedRequestBody(
      request,
      MAX_CSP_REPORT_BYTES,
      10_000,
    );
    if (bounded.status !== "ok")
      return respond(
        bounded.status === "large"
          ? 413
          : bounded.status === "timeout"
            ? 408
            : 400,
      );
    let payload: unknown;
    try {
      payload = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bounded.bytes),
      );
    } catch {
      return respond(400);
    }
    const violations = parseCspReports(payload, mediaType);
    if (!violations) return respond(400);
    // Optional diagnostics must not turn a valid browser report into a retry.
    try {
      logCspViolations(violations);
    } catch {
      /* no raw exception logging */
    }
    return respond(204);
  } catch {
    return respond(500);
  }
}
