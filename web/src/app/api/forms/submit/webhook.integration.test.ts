// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { startTestWebhook } from "../../../../../../scripts/proti-test-webhook.mjs";
import { findPublishedForm } from "@/lib/forms/published-form";
import { POST } from "./route";

// Real route, origin/field validation, rate limiter, guard, destination resolver,
// HMAC sender and HTTP receiver. Only the published CMS lookup is mocked.
vi.mock("@/lib/forms/published-form", () => ({ findPublishedForm: vi.fn() }));

const id = "0123456789abcdef0123456789abcdef";
const secret = "synthetic-route-integration-secret";
const payload = {
  formKey: "contact",
  blockKey: "block-1",
  siteId: "site-1",
  locale: "en-us",
  fields: { email: "synthetic@example.invalid" },
  submissionId: id,
  honeypot: "",
};

function request(overrides: Partial<typeof payload> = {}) {
  return new Request("http://localhost:3000/api/forms/submit", {
    method: "POST",
    headers: {
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...payload, ...overrides }),
  });
}

afterEach(() => vi.unstubAllEnvs());

it("authenticates real webhook delivery, retries failures and silently discards traps", async () => {
  const logs: string[] = [];
  const receiver = await startTestWebhook({
    secret,
    port: 0,
    log: (message) => logs.push(message),
  });
  try {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("FORM_ALLOWED_ORIGINS", "http://localhost:3000");
    vi.stubEnv("FORM_WEBHOOK_URL", receiver.url);
    vi.stubEnv("FORM_WEBHOOK_SECRET", secret);
    vi.stubEnv("FORM_WEBHOOK_DESTINATIONS", "");
    const find = vi.mocked(findPublishedForm);
    find.mockResolvedValue({
      _key: "block-1",
      fields: [
        {
          _type: "formInputField",
          name: "email",
          required: true,
          type: "email",
        },
      ],
    });

    expect((await POST(request({ honeypot: "filled" }))).status).toBe(200);
    expect(find).not.toHaveBeenCalled();
    expect(logs).toEqual([]);
    expect((await POST(request({ fields: { email: "" } }))).status).toBe(400);
    expect(logs).toEqual([]);

    receiver.setFailure(true);
    expect((await POST(request())).status).toBe(502);
    receiver.setFailure(false);
    expect((await POST(request())).status).toBe(200);
    expect(logs).toEqual([
      `Signature valid | submissionId: ${id} | returning 500`,
      `Signature valid | submissionId: ${id} | returning 200`,
    ]);

    vi.stubEnv("FORM_WEBHOOK_SECRET", "different-synthetic-secret");
    expect((await POST(request())).status).toBe(502);
    expect(logs.at(-1)).toBe("Rejected: invalid webhook signature.");
    expect(logs.join()).not.toContain(payload.fields.email);
    expect(logs.join()).not.toContain(secret);
  } finally {
    await receiver.close();
  }
}, 15_000);
