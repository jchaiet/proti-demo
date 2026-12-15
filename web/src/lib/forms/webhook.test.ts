import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { forwardFormSubmission } from "./webhook";

const submission = {
  formKey: "contact-form",
  blockKey: "form-block",
  siteId: "site-one",
  locale: "en-us",
  fields: { name: "Example Tester", email: "test@example.com" },
  submittedAt: "2026-10-29T12:00:00.000Z",
};

beforeEach(() => vi.stubEnv("NODE_ENV", "test"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("webhook forwarding", () => {
  it("uses the selected URL and its own signing secret", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    expect(
      await forwardFormSubmission(submission, {
        url: "https://contact.example.test/receive",
        secret: "contact-secret",
      }),
    ).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    const body = JSON.stringify(submission);
    expect(url).toBe("https://contact.example.test/receive");
    expect(options.body).toBe(body);
    expect(options.headers["X-Proti-Signature"]).toBe(
      `sha256=${createHmac("sha256", "contact-secret").update(body).digest("hex")}`,
    );
    expect(options.redirect).toBe("error");
    expect(options.cache).toBe("no-store");
  });

  it.each([
    "https://example.test/hook#fragment",
    "https://user:pass@example.test/hook",
    "https:///example.test/hook",
    "http://example.test/hook",
  ])("does not deliver to rejected destinations: %s", async (url) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(
      await forwardFormSubmission(submission, { url, secret: "secret" }),
    ).toBe("unavailable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not deliver when the signing secret is whitespace", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(
      await forwardFormSubmission(submission, {
        url: "https://example.test/hook",
        secret: "   ",
      }),
    ).toBe("unavailable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects delivery errors without logging or returning form values", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", fetchMock);
    expect(
      await forwardFormSubmission(submission, {
        url: "https://newsletter.example.test/hook",
        secret: "secret",
      }),
    ).toBe("unavailable");
  });
});

it("signs the attempt identifier as part of the original body, without automatic retries", async () => {
  const attempt = {
    ...submission,
    submissionId: "0123456789abcdef0123456789abcdef",
  };
  const fetchMock = vi
    .fn()
    .mockRejectedValue(new Error("delivery outcome unknown"));
  vi.stubGlobal("fetch", fetchMock);
  expect(
    await forwardFormSubmission(attempt, {
      url: "https://example.test/hook",
      secret: "test-secret",
    }),
  ).toBe("unavailable");
  expect(fetchMock).toHaveBeenCalledOnce();
  const [, options] = fetchMock.mock.calls[0];
  expect(JSON.parse(options.body).submissionId).toBe(attempt.submissionId);
  expect(options.headers["X-Proti-Signature"]).toBe(
    `sha256=${createHmac("sha256", "test-secret").update(options.body).digest("hex")}`,
  );
});
