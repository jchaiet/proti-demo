export type BoundedRequestBody =
  | { status: "ok"; bytes: ArrayBuffer }
  | { status: "invalid" | "large" | "timeout" };

/**
 * Read the actual stream, not just Content-Length. Return original bytes so
 * callers can verify signed payloads without parsing or reserializing JSON.
 */
export async function readBoundedRequestBody(
  request: Request,
  maxBytes: number,
  timeoutMs?: number,
): Promise<BoundedRequestBody> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError("Invalid request body limit.");
  }

  if (
    timeoutMs !== undefined &&
    (!Number.isSafeInteger(timeoutMs) ||
      timeoutMs <= 0 ||
      timeoutMs > 2_147_483_647)
  ) {
    throw new RangeError("Invalid request body timeout.");
  }

  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) return { status: "invalid" };
    if (Number(declared) > maxBytes) return { status: "large" };
  }

  if (!request.body || request.bodyUsed || request.body.locked) {
    return { status: "invalid" };
  }

  const reader = request.body.getReader();
  let bytes = new Uint8Array(Math.min(maxBytes, 4096));
  let size = 0;

  // Cancellation resolves a pending read without waiting for the producer's
  // cancellation promise. The deadline covers the entire body, not each chunk.
  let timedOut = false;
  const timer =
    timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          timedOut = true;
          void reader.cancel().catch(() => undefined);
        }, timeoutMs);

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) return { status: "timeout" };
      if (done) break;
      if (value.byteLength > maxBytes - size) {
        // Stop consuming the stream. Do not wait for a producer's cancellation
        // promise before returning a rejection to the caller.
        void reader.cancel().catch(() => undefined);
        return { status: "large" };
      }
      const nextSize = size + value.byteLength;
      if (nextSize > bytes.length) {
        const grown = new Uint8Array(
          Math.min(maxBytes, Math.max(nextSize, bytes.length * 2)),
        );
        grown.set(bytes);
        bytes = grown;
      }
      bytes.set(value, size);
      size = nextSize;
    }

    if (size === 0) return { status: "invalid" };
    return {
      status: "ok",
      bytes: size === bytes.length ? bytes.buffer : bytes.slice(0, size).buffer,
    };
  } catch {
    return { status: timedOut ? "timeout" : "invalid" };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    reader.releaseLock();
  }
}
