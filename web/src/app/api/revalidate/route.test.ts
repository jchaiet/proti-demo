// @vitest-environment node
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RevalidationDocumentType } from "@/cms/revalidation/types";

const {
  parseBodyMock,
  revalidatePathMock,
  revalidateTagMock,
  resolveRevalidationPlanMock,
} = vi.hoisted(() => ({
  parseBodyMock: vi.fn(),
  revalidatePathMock: vi.fn<(path: string) => void>(),
  revalidateTagMock: vi.fn(),
  resolveRevalidationPlanMock: vi.fn<
    (payload: unknown) => Promise<{
      documentId: string;
      documentType: RevalidationDocumentType;
      paths: string[];
    } | null>
  >(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
  revalidateTag: revalidateTagMock,
}));

vi.mock("next-sanity/webhook", () => ({
  parseBody: parseBodyMock,
}));

vi.mock("@/cms/revalidation/dependencies", () => ({
  resolveRevalidationPlan: resolveRevalidationPlanMock,
}));

import {
  PUBLIC_SEARCH_DATASET_TAG,
  PUBLIC_SEARCH_SITE_LOOKUP_TAG,
} from "@/sanity/cache-tags";
import { POST } from "./route";

const validBody = {
  after: {
    _id: "singleton-a",
    _type: "singleton",
  },
};

function createRequest(
  body: unknown = validBody,
  extraHeaders: HeadersInit = {},
) {
  const headers = new Headers({
    "content-type": "application/json",
    "sanity-webhook-signature": "test-signature",
  });
  new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
  return new NextRequest("http://localhost/api/revalidate", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("POST /api/revalidate", () => {
  beforeEach(() => {
    process.env.SANITY_REVALIDATE_SECRET = "test-secret";
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    parseBodyMock.mockReset();
    revalidatePathMock.mockReset();
    revalidateTagMock.mockReset();
    resolveRevalidationPlanMock.mockReset();

    parseBodyMock.mockResolvedValue({
      isValidSignature: true,
      body: validBody,
    });
  });

  afterEach(() => {
    delete process.env.SANITY_REVALIDATE_SECRET;
  });

  it("validates the native Sanity webhook signature and enables query propagation delay", async () => {
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "singleton-a",
      documentType: "singleton",
      paths: ["/"],
    });

    const request = createRequest();

    await POST(request);

    expect(parseBodyMock).toHaveBeenCalledTimes(1);
    const [forwarded, secret, wait] = parseBodyMock.mock.calls[0];
    expect(forwarded).not.toBe(request);
    expect(secret).toBe("test-secret");
    expect(wait).toBe(true);
    expect(forwarded.headers.get("sanity-webhook-signature")).toBe(
      "test-signature",
    );
    expect(await forwarded.text()).toBe(JSON.stringify(validBody));
  });

  it("rejects an invalid Sanity webhook signature", async () => {
    parseBodyMock.mockResolvedValueOnce({
      isValidSignature: false,
      body: validBody,
    });

    const response = await POST(createRequest());

    expect(response.status).toBe(401);
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it("fails closed when the server secret is missing", async () => {
    delete process.env.SANITY_REVALIDATE_SECRET;

    const response = await POST(createRequest());

    expect(response.status).toBe(503);
    expect(parseBodyMock).not.toHaveBeenCalled();
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
  });

  it("revalidates every path in the dependency plan", async () => {
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "singleton-a",
      documentType: "singleton",
      paths: ["/", "/products", "/es-us/products"],
    });

    const response = await POST(createRequest());
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(revalidatePathMock.mock.calls).toEqual([
      ["/"],
      ["/products"],
      ["/es-us/products"],
    ]);
    expect(json).toMatchObject({
      revalidated: true,
      documentId: "singleton-a",
      count: 3,
    });
    expect(revalidateTagMock).toHaveBeenCalledExactlyOnceWith(
      PUBLIC_SEARCH_DATASET_TAG,
      { expire: 0 },
    );
  });

  it("immediately expires the public Search Site cache for a signed Site change", async () => {
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "site-a",
      documentType: "site",
      paths: ["/", "/sitemap.xml"],
    });

    const siteBody = { after: { _id: "site-a", _type: "site" } };
    parseBodyMock.mockResolvedValueOnce({
      isValidSignature: true,
      body: siteBody,
    });
    const response = await POST(createRequest(siteBody));

    expect(response.status).toBe(200);
    expect(revalidateTagMock.mock.calls).toEqual([
      [PUBLIC_SEARCH_SITE_LOOKUP_TAG, { expire: 0 }],
      [PUBLIC_SEARCH_DATASET_TAG, { expire: 0 }],
    ]);
    expect(revalidatePathMock).toHaveBeenCalledTimes(2);
  });

  it.each(["page", "blog", "author", "taxonomy", "singleton"] as const)(
    "expires published Search data on a signed %s deletion even with no paths",
    async (type) => {
      const body = { before: { _id: "deleted-doc", _type: type }, after: null };
      parseBodyMock.mockResolvedValueOnce({ isValidSignature: true, body });
      resolveRevalidationPlanMock.mockResolvedValueOnce({
        documentId: "deleted-doc",
        documentType: type,
        paths: [],
      });
      expect((await POST(createRequest(body))).status).toBe(200);
      expect(revalidateTagMock).toHaveBeenCalledExactlyOnceWith(
        PUBLIC_SEARCH_DATASET_TAG,
        { expire: 0 },
      );
      expect(revalidatePathMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    "modal",
    "redirect",
    "navigationHeader",
    "navigationFooter",
    "navigationSet",
  ] as const)(
    "does not expire Search sources for unrelated %s updates",
    async (type) => {
      const body = { after: { _id: "other-doc", _type: type } };
      parseBodyMock.mockResolvedValueOnce({ isValidSignature: true, body });
      resolveRevalidationPlanMock.mockResolvedValueOnce({
        documentId: "other-doc",
        documentType: type,
        paths: ["/"],
      });
      expect((await POST(createRequest(body))).status).toBe(200);
      expect(revalidateTagMock).not.toHaveBeenCalled();
    },
  );

  it("returns a sanitized failure when Search tag registration fails", async () => {
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "singleton-a",
      documentType: "singleton",
      paths: [],
    });
    revalidateTagMock.mockImplementationOnce(() => {
      throw new Error("private failure");
    });
    const response = await POST(createRequest());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      revalidated: false,
      message: "Webhook revalidation failed.",
    });
    expect(
      JSON.parse(String(vi.mocked(console.error).mock.calls[0][0])),
    ).toMatchObject({
      event: "invalidation_failed",
      searchDatasetTagRegistered: false,
    });
  });

  it.each(["drafts.page-a", "versions.release-a.page-a"])(
    "rejects signed non-published document %s without invalidation",
    async (_id) => {
      const snapshot = { _id, _type: "page" };
      for (const body of [
        { before: null, after: snapshot },
        { before: snapshot, after: snapshot },
        { before: snapshot, after: null },
      ]) {
        parseBodyMock.mockResolvedValueOnce({ isValidSignature: true, body });
        const response = await POST(createRequest(body));
        expect(response.status).toBe(400);
        expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
        expect(revalidatePathMock).not.toHaveBeenCalled();
        expect(revalidateTagMock).not.toHaveBeenCalled();
      }
    },
  );

  it("does not expire the Site cache for invalid webhook signatures", async () => {
    parseBodyMock.mockResolvedValueOnce({
      isValidSignature: false,
      body: validBody,
    });
    expect((await POST(createRequest())).status).toBe(401);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it("rejects a payload that does not identify a supported document", async () => {
    parseBodyMock.mockResolvedValueOnce({
      isValidSignature: true,
      body: {},
    });
    const response = await POST(createRequest({}));

    expect(response.status).toBe(400);
    expect(revalidatePathMock).not.toHaveBeenCalled();
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
  });

  it("rejects malformed webhook bodies", async () => {
    parseBodyMock.mockRejectedValueOnce(new Error("Invalid body"));

    const response = await POST(createRequest());

    expect(response.status).toBe(400);
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
  });

  it("rejects missing signatures before reading or invoking the verifier", async () => {
    const request = createRequest(validBody, {
      "sanity-webhook-signature": "",
    });
    const read = vi.spyOn(request.body!, "getReader");

    expect((await POST(request)).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(parseBodyMock).not.toHaveBeenCalled();
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it("rejects an oversized declared Content-Length before reading", async () => {
    const request = createRequest(validBody, { "content-length": "262145" });
    const read = vi.spyOn(request.body!, "getReader");

    expect((await POST(request)).status).toBe(413);
    expect(read).not.toHaveBeenCalled();
    expect(parseBodyMock).not.toHaveBeenCalled();
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it.each([undefined, "1"])(
    "rejects oversized streamed bytes with Content-Length %s",
    async (length) => {
      const headers = new Headers({
        "sanity-webhook-signature": "test-signature",
      });
      if (length !== undefined) headers.set("content-length", length);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(128 * 1024));
          controller.enqueue(new Uint8Array(128 * 1024 + 1));
          controller.close();
        },
      });
      const init = {
        method: "POST",
        headers,
        body,
        duplex: "half" as const,
      };
      const request = new NextRequest("http://localhost/api/revalidate", init);

      expect((await POST(request)).status).toBe(413);
      expect(parseBodyMock).not.toHaveBeenCalled();
      expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
      expect(revalidatePathMock).not.toHaveBeenCalled();
      expect(revalidateTagMock).not.toHaveBeenCalled();
    },
  );

  it("accepts a body exactly at the 256 KiB limit", async () => {
    const json = JSON.stringify(validBody);
    const raw = json.padEnd(256 * 1024, " ");
    const request = new NextRequest("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "sanity-webhook-signature": "test-signature" },
      body: raw,
    });
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "singleton-a",
      documentType: "singleton",
      paths: ["/"],
    });
    expect((await POST(request)).status).toBe(200);
    const [forwarded] = parseBodyMock.mock.calls[0];
    expect(await forwarded.text()).toBe(raw);
  });

  it("preserves the existing unsupported-plan response for valid snapshots", async () => {
    resolveRevalidationPlanMock.mockResolvedValueOnce(null);
    expect((await POST(createRequest())).status).toBe(400);
    expect(resolveRevalidationPlanMock).toHaveBeenCalledTimes(1);
    expect(revalidatePathMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it("rejects an empty request before invoking the verifier", async () => {
    const request = new NextRequest("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "sanity-webhook-signature": "test-signature" },
    });
    expect((await POST(request)).status).toBe(400);
    expect(parseBodyMock).not.toHaveBeenCalled();
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });

  it.each(
    [
      null,
      [],
      { after: { _id: 123, _type: "page" } },
      { after: { _id: "a", _type: "unsupported" } },
      { after: { _id: "a", _type: "page", slug: {} } },
      { after: { _id: "a", _type: "site", locales: [null] } },
      {
        before: { _id: "a", _type: "page" },
        after: { _id: "b", _type: "page" },
      },
    ].map((body) => ({ body })),
  )(
    "rejects invalid signed payload $body before planning",
    async ({ body }) => {
      parseBodyMock.mockResolvedValueOnce({ isValidSignature: true, body });
      const response = await POST(createRequest(body));
      expect(response.status).toBe(400);
      expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
      expect(revalidatePathMock).not.toHaveBeenCalled();
      expect(revalidateTagMock).not.toHaveBeenCalled();
    },
  );

  it("preserves the original UTF-8 body for the real Sanity verifier", async () => {
    const { parseBody } = await vi.importActual<
      typeof import("next-sanity/webhook")
    >("next-sanity/webhook");
    parseBodyMock.mockImplementationOnce(parseBody);
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "singleton-a",
      documentType: "singleton",
      paths: ["/"],
    });
    // Whitespace and multibyte text would be changed by JSON reserialization.
    const raw =
      '{ "before": null, "after": { "_id": "singleton-a", "_type": "singleton", "key": "café 🌱" } }\n';
    const timestamp = Date.now();
    const signature = createHmac("sha256", "test-secret")
      .update(`${timestamp}.${raw}`)
      .digest("base64url");
    const headers = {
      "sanity-webhook-signature": `t=${timestamp},v1=${signature}`,
      "idempotency-key": "event-a",
    };
    const url = "http://localhost/api/revalidate";
    const response = await POST(
      new NextRequest(url, { method: "POST", headers, body: raw }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ idempotencyKey: "event-a" });
    expect(resolveRevalidationPlanMock).toHaveBeenCalledWith({
      before: null,
      after: { _id: "singleton-a", _type: "singleton", key: "café 🌱" },
    });

    parseBodyMock.mockImplementationOnce(parseBody);
    resolveRevalidationPlanMock.mockClear();
    revalidatePathMock.mockClear();
    revalidateTagMock.mockClear();
    const tampered = await POST(
      new NextRequest(url, {
        method: "POST",
        headers,
        body: raw.replace("café", "cafe"),
      }),
    );
    expect(tampered.status).toBe(401);
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  }, 15000);

  it.each(["create", "update", "delete"] as const)(
    "logs only safe processing metadata for a successful %s",
    async (operation) => {
      const snapshot = {
        _id: "private-document-id",
        _type: "singleton",
        key: "private-key",
      };
      const body = {
        before: operation === "create" ? null : snapshot,
        after: operation === "delete" ? null : snapshot,
      };
      parseBodyMock.mockResolvedValueOnce({ isValidSignature: true, body });
      resolveRevalidationPlanMock.mockResolvedValueOnce({
        documentId: snapshot._id,
        documentType: "singleton",
        paths: ["/private-path", "/es-us/private-path"],
      });
      const response = await POST(
        createRequest(body, {
          "idempotency-key": "private-event-id",
          "x-proti-request-id": "spoofed-id",
        }),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        revalidated: true,
        documentId: snapshot._id,
        documentType: "singleton",
        count: 2,
        paths: ["/private-path", "/es-us/private-path"],
        idempotencyKey: "private-event-id",
      });
      const requestId = response.headers.get("x-proti-request-id");
      expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
      const logs = vi
        .mocked(console.info)
        .mock.calls.map(([entry]) => JSON.parse(String(entry)));
      expect(logs).toEqual([
        expect.objectContaining({
          source: "proti.revalidation",
          event: "started",
          stage: "dependencies",
          requestId,
          documentType: "singleton",
          operation,
          durationMs: expect.any(Number),
        }),
        expect.objectContaining({
          source: "proti.revalidation",
          event: "completed",
          stage: "response",
          requestId,
          documentType: "singleton",
          operation,
          status: 200,
          affectedPathCount: 2,
          registeredPathCount: 2,
          durationMs: expect.any(Number),
        }),
      ]);
      expect(logs[1].durationMs).toBeGreaterThanOrEqual(logs[0].durationMs);
      expect(JSON.stringify(logs)).not.toMatch(
        /private-|spoofed-id|test-secret|test-signature/,
      );
      expect(console.warn).not.toHaveBeenCalled();
      expect(console.error).not.toHaveBeenCalled();
    },
  );

  it.each(["throw", "reject"] as const)(
    "returns a sanitized 500 when dependency planning fails (%s)",
    async (failure) => {
      const error = new Error("private-token private-payload private-url");
      if (failure === "throw") {
        resolveRevalidationPlanMock.mockImplementationOnce(() => {
          throw error;
        });
      } else {
        resolveRevalidationPlanMock.mockRejectedValueOnce(error);
      }
      const response = await POST(createRequest());
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        revalidated: false,
        message: "Webhook revalidation failed.",
      });
      expect(revalidatePathMock).not.toHaveBeenCalled();
      expect(revalidateTagMock).not.toHaveBeenCalled();
      expect(console.info).toHaveBeenCalledTimes(1);
      expect(console.error).toHaveBeenCalledTimes(1);
      const [entry] = vi.mocked(console.error).mock.calls[0];
      expect(JSON.parse(String(entry))).toMatchObject({
        source: "proti.revalidation",
        event: "dependency_failed",
        stage: "dependencies",
        requestId: response.headers.get("x-proti-request-id"),
        status: 500,
        documentType: "singleton",
        operation: "create",
      });
      expect(String(entry)).not.toMatch(/private-|singleton-a|test-secret/);
    },
  );

  it("does not report a partial path invalidation as successful", async () => {
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "singleton-a",
      documentType: "singleton",
      paths: ["/first", "/second", "/third"],
    });
    revalidatePathMock
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        throw new Error("private cache failure /second");
      });
    const response = await POST(createRequest());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      revalidated: false,
      message: "Webhook revalidation failed.",
    });
    expect(revalidatePathMock.mock.calls).toEqual([["/first"], ["/second"]]);
    expect(revalidateTagMock).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledTimes(1);
    const [entry] = vi.mocked(console.error).mock.calls[0];
    expect(JSON.parse(String(entry))).toMatchObject({
      event: "invalidation_failed",
      stage: "invalidation",
      status: 500,
      affectedPathCount: 3,
      registeredPathCount: 1,
      requestId: response.headers.get("x-proti-request-id"),
    });
    expect(String(entry)).not.toMatch(/private|\/second/);
  });

  it("reports failed Site tag registration even after all paths were registered", async () => {
    const body = { after: { _id: "site-a", _type: "site" } };
    parseBodyMock.mockResolvedValueOnce({ isValidSignature: true, body });
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "site-a",
      documentType: "site",
      paths: ["/", "/sitemap.xml"],
    });
    revalidateTagMock.mockImplementationOnce(() => {
      throw new Error("private tag error");
    });
    const response = await POST(createRequest(body));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      revalidated: false,
      message: "Webhook revalidation failed.",
    });
    expect(revalidatePathMock).toHaveBeenCalledTimes(2);
    expect(revalidateTagMock).toHaveBeenCalledWith(
      PUBLIC_SEARCH_SITE_LOOKUP_TAG,
      { expire: 0 },
    );
    expect(console.info).toHaveBeenCalledTimes(1);
    const [entry] = vi.mocked(console.error).mock.calls[0];
    expect(JSON.parse(String(entry))).toMatchObject({
      event: "invalidation_failed",
      stage: "invalidation",
      status: 500,
      documentType: "site",
      affectedPathCount: 2,
      registeredPathCount: 2,
      siteTagRegistered: false,
    });
    expect(String(entry)).not.toMatch(/private|sitemap|site-a/);
  });

  it("records successful Site tag registration, including a zero-path plan", async () => {
    const body = { after: { _id: "site-a", _type: "site" } };
    parseBodyMock.mockResolvedValueOnce({ isValidSignature: true, body });
    resolveRevalidationPlanMock.mockResolvedValueOnce({
      documentId: "site-a",
      documentType: "site",
      paths: [],
    });
    const response = await POST(createRequest(body));
    expect(response.status).toBe(200);
    expect(revalidatePathMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).toHaveBeenCalledWith(
      PUBLIC_SEARCH_SITE_LOOKUP_TAG,
      { expire: 0 },
    );
    const [entry] = vi.mocked(console.info).mock.calls[1];
    expect(JSON.parse(String(entry))).toMatchObject({
      event: "completed",
      status: 200,
      affectedPathCount: 0,
      registeredPathCount: 0,
      siteTagRegistered: true,
      searchDatasetTagRegistered: true,
    });
  });

  it("logs a rejection without trusting unauthenticated payload metadata", async () => {
    parseBodyMock.mockResolvedValueOnce({
      isValidSignature: false,
      body: { after: { _id: "private-id", _type: "private-type" } },
    });
    const response = await POST(
      createRequest(validBody, { "idempotency-key": "private-id" }),
    );
    expect(response.status).toBe(401);
    expect(console.info).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
    const [entry] = vi.mocked(console.warn).mock.calls[0];
    expect(JSON.parse(String(entry))).toMatchObject({
      event: "rejected",
      stage: "signature",
      reason: "invalid_signature",
      status: 401,
      requestId: response.headers.get("x-proti-request-id"),
    });
    expect(JSON.parse(String(entry))).not.toHaveProperty("documentType");
    expect(String(entry)).not.toMatch(/private-|test-signature/);
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
  });

  it("logs missing configuration as an operational error", async () => {
    delete process.env.SANITY_REVALIDATE_SECRET;
    const response = await POST(createRequest());
    expect(response.status).toBe(503);
    const [entry] = vi.mocked(console.error).mock.calls[0];
    expect(JSON.parse(String(entry))).toMatchObject({
      event: "rejected",
      stage: "configuration",
      reason: "missing_configuration",
      status: 503,
    });
    expect(parseBodyMock).not.toHaveBeenCalled();
  });

  it("returns a controlled 500 for unexpected errors outside the planner and invalidation", async () => {
    const request = createRequest();
    vi.spyOn(request.body!, "getReader").mockImplementationOnce(() => {
      throw new Error("private reader failure");
    });
    const response = await POST(request);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      revalidated: false,
      message: "Webhook revalidation failed.",
    });
    const [entry] = vi.mocked(console.error).mock.calls[0];
    expect(JSON.parse(String(entry))).toMatchObject({
      event: "unexpected_error",
      stage: "request",
      status: 500,
    });
    expect(String(entry)).not.toContain("private reader failure");
    expect(parseBodyMock).not.toHaveBeenCalled();
    expect(resolveRevalidationPlanMock).not.toHaveBeenCalled();
  });

  it("processes a repeated signed delivery normally with a fresh server request ID", async () => {
    resolveRevalidationPlanMock.mockResolvedValue({
      documentId: "singleton-a",
      documentType: "singleton",
      paths: ["/"],
    });
    const headers = { "idempotency-key": "same-delivery" };
    const first = await POST(createRequest(validBody, headers));
    const second = await POST(createRequest(validBody, headers));
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.headers.get("x-proti-request-id")).not.toBe(
      second.headers.get("x-proti-request-id"),
    );
    expect(revalidatePathMock.mock.calls).toEqual([["/"], ["/"]]);
  });
});
