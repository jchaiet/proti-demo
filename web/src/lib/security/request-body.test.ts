// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { readBoundedRequestBody } from "./request-body";

const url = "http://localhost/api/revalidate";

function streamRequest(
  body: ReadableStream<Uint8Array>,
  headers?: HeadersInit,
) {
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    body,
    headers,
    duplex: "half",
  };
  return new Request(url, init);
}

describe("readBoundedRequestBody", () => {
  it("preserves bytes across chunks, including split UTF-8 code points", async () => {
    const raw = new TextEncoder().encode("é🌱");
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of raw) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    const result = await readBoundedRequestBody(
      streamRequest(body),
      raw.length,
    );
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(new Uint8Array(result.bytes)).toEqual(raw);
    }
  });

  it("rejects declared oversize before opening a reader", async () => {
    const request = new Request(url, {
      method: "POST",
      body: "a",
      headers: { "content-length": "9" },
    });
    const reader = vi.spyOn(request.body!, "getReader");
    expect(await readBoundedRequestBody(request, 8)).toEqual({
      status: "large",
    });
    expect(reader).not.toHaveBeenCalled();
  });

  it.each([undefined, "1"])(
    "enforces actual streamed bytes with length %s",
    async (length) => {
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(4));
          controller.enqueue(new Uint8Array(5));
        },
        cancel,
      });
      const request = streamRequest(
        body,
        length ? { "content-length": length } : undefined,
      );
      expect(await readBoundedRequestBody(request, 8)).toEqual({
        status: "large",
      });
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(request.body?.locked).toBe(false);
    },
  );

  it.each(["-1", "1.5", "abc", "1, 2"])(
    "rejects malformed length %s",
    async (length) => {
      const request = new Request(url, {
        method: "POST",
        body: "a",
        headers: { "content-length": length },
      });
      expect(await readBoundedRequestBody(request, 8)).toEqual({
        status: "invalid",
      });
    },
  );

  it("rejects an absent or empty body", async () => {
    for (const body of [undefined, ""]) {
      expect(
        await readBoundedRequestBody(
          new Request(url, { method: "POST", body }),
          8,
        ),
      ).toEqual({ status: "invalid" });
    }
  });

  it("handles a stream read failure and releases the lock", async () => {
    const request = streamRequest(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(new Error("stream interrupted"));
        },
      }),
    );
    expect(await readBoundedRequestBody(request, 8)).toEqual({
      status: "invalid",
    });
    expect(request.body?.locked).toBe(false);
  });

  it("rejects a previously consumed body", async () => {
    const request = new Request(url, { method: "POST", body: "a" });
    await request.text();
    expect(await readBoundedRequestBody(request, 8)).toEqual({
      status: "invalid",
    });
  });
});

describe("optional body deadline", () => {
  it("cancels a stalled reader without waiting for a producer cancellation promise", async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const request = streamRequest(new ReadableStream<Uint8Array>({ cancel }));
    vi.useFakeTimers();
    try {
      const result = readBoundedRequestBody(request, 8, 25);
      await vi.advanceTimersByTimeAsync(25);
      expect(await result).toEqual({ status: "timeout" });
      expect(cancel).toHaveBeenCalledOnce();
      expect(request.body?.locked).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the deadline after a successful read", async () => {
    vi.useFakeTimers();
    try {
      const request = new Request(url, { method: "POST", body: "abc" });
      expect((await readBoundedRequestBody(request, 8, 25)).status).toBe("ok");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
