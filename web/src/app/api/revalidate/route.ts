import "server-only";

import { randomUUID } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { parseBody } from "next-sanity/webhook";

import { resolveRevalidationPlan } from "@/cms/revalidation/dependencies";
import {
  logRevalidationDiagnostic,
  type RevalidationDiagnosticContext,
  type RevalidationDiagnosticEvent,
  type RevalidationDiagnosticStage,
  type RevalidationRejectionReason,
} from "@/cms/revalidation/diagnostics";
import { parseRevalidationPayload } from "@/cms/revalidation/validation";
import { readBoundedRequestBody } from "@/lib/security/request-body";
import {
  PUBLIC_SEARCH_DATASET_TAG,
  PUBLIC_SEARCH_SITE_LOOKUP_TAG,
} from "@/sanity/cache-tags";
import type { RevalidationDocumentType } from "@/cms/revalidation/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 256 * 1024;
const FAILURE_MESSAGE = "Webhook revalidation failed.";

// The Search projection dereferences Authors, Taxonomy and singleton blocks.
// Expire the entire dataset tag even for zero-path plans, deletes or moves.
const SEARCH_SOURCE_DOCUMENT_TYPES = new Set<RevalidationDocumentType>([
  "page",
  "blog",
  "author",
  "taxonomy",
  "singleton",
  "site",
]);

export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  const startedAt = performance.now();
  const responseHeaders = { "x-proti-request-id": requestId };
  let stage: RevalidationDiagnosticStage = "configuration";
  const progress: Pick<
    RevalidationDiagnosticContext,
    | "documentType"
    | "operation"
    | "affectedPathCount"
    | "registeredPathCount"
    | "siteTagRegistered"
    | "searchDatasetTagRegistered"
  > = {};

  function diagnostic(
    event: RevalidationDiagnosticEvent,
    status?: RevalidationDiagnosticContext["status"],
    reason?: RevalidationRejectionReason,
  ) {
    logRevalidationDiagnostic(event, {
      requestId,
      stage,
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      status,
      reason,
      ...progress,
    });
  }

  function reject(
    status: 400 | 401 | 413 | 503,
    reason: RevalidationRejectionReason,
    message: string,
  ) {
    diagnostic("rejected", status, reason);
    return NextResponse.json(
      { revalidated: false, message },
      { status, headers: responseHeaders },
    );
  }

  try {
    const secret = process.env.SANITY_REVALIDATE_SECRET?.trim();

    if (!secret) {
      return reject(
        503,
        "missing_configuration",
        "SANITY_REVALIDATE_SECRET is not configured.",
      );
    }

    stage = "signature";
    if (!request.headers.get("sanity-webhook-signature")?.trim()) {
      return reject(401, "missing_signature", "Invalid webhook signature.");
    }

    stage = "request";
    const bounded = await readBoundedRequestBody(request, MAX_WEBHOOK_BYTES);
    if (bounded.status !== "ok") {
      return bounded.status === "large"
        ? reject(413, "body_too_large", "Webhook payload is too large.")
        : reject(400, "invalid_body", "Invalid webhook payload.");
    }

    stage = "signature";
    let rawPayload: unknown;
    let isValidSignature = false;

    try {
      // Preserve the bounded original bytes for the native Sanity verifier.
      const headers = new Headers(request.headers);
      headers.set("content-length", String(bounded.bytes.byteLength));
      const boundedRequest = new NextRequest(request.url, {
        method: "POST",
        headers,
        body: bounded.bytes,
      });
      // The native verifier waits briefly after a valid signature so Sanity
      // GROQ queries have time to see the committed change. An immediate
      // refill could otherwise cache the pre-publish projection again.
      const parsed = await parseBody<unknown>(boundedRequest, secret, true);

      rawPayload = parsed.body;
      isValidSignature = parsed.isValidSignature === true;
    } catch {
      return reject(400, "invalid_body", "Invalid webhook payload.");
    }

    if (!isValidSignature) {
      return reject(401, "invalid_signature", "Invalid webhook signature.");
    }

    stage = "validation";
    const payload = parseRevalidationPayload(rawPayload);
    if (!payload) {
      return reject(400, "invalid_payload", "Invalid webhook payload.");
    }

    // Only authenticated, validated snapshots may contribute log metadata.
    progress.documentType = (payload.after ?? payload.before)?._type;
    progress.operation = payload.before
      ? payload.after
        ? "update"
        : "delete"
      : "create";

    stage = "dependencies";
    diagnostic("started");
    const plan = await resolveRevalidationPlan(payload);

    if (!plan) {
      return reject(
        400,
        "unsupported_document",
        "The webhook payload did not contain a supported document.",
      );
    }

    stage = "invalidation";
    progress.affectedPathCount = plan.paths.length;
    let registeredPathCount = 0;
    progress.registeredPathCount = registeredPathCount;
    for (const path of plan.paths) {
      revalidatePath(path);
      progress.registeredPathCount = ++registeredPathCount;
    }

    // Preserve immediate Site cache expiration and the existing call order.
    if (plan.documentType === "site") {
      progress.siteTagRegistered = false;
      revalidateTag(PUBLIC_SEARCH_SITE_LOOKUP_TAG, { expire: 0 });
      progress.siteTagRegistered = true;
    }

    if (SEARCH_SOURCE_DOCUMENT_TYPES.has(plan.documentType)) {
      progress.searchDatasetTagRegistered = false;
      revalidateTag(PUBLIC_SEARCH_DATASET_TAG, { expire: 0 });
      progress.searchDatasetTagRegistered = true;
    }

    stage = "response";
    const response = NextResponse.json(
      {
        revalidated: true,
        documentId: plan.documentId,
        documentType: plan.documentType,
        count: plan.paths.length,
        paths: plan.paths,
        idempotencyKey: request.headers.get("idempotency-key") ?? undefined,
      },
      { headers: responseHeaders },
    );
    diagnostic("completed", 200);
    return response;
  } catch {
    // Fail the whole delivery on a processing error, including a partial
    // invalidation. Do not expose raw exception messages or request data.
    const event =
      stage === "dependencies"
        ? "dependency_failed"
        : stage === "invalidation"
          ? "invalidation_failed"
          : "unexpected_error";
    diagnostic(event, 500);
    return NextResponse.json(
      { revalidated: false, message: FAILURE_MESSAGE },
      { status: 500, headers: responseHeaders },
    );
  }
}
