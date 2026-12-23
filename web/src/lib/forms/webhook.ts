import "server-only";

import { createHmac } from "node:crypto";
import type { SubmittedValues } from "./validation";
import {
  parseFormWebhookUrl,
  type FormWebhookDestination,
} from "./destinations";

export interface FormSubmission {
  formKey: string;
  blockKey: string;
  siteId: string;
  locale: string;
  fields: SubmittedValues;
  submittedAt: string;
  /** Optional opaque client attempt identifier, covered by the body HMAC. */
  submissionId?: string;
}

export async function forwardFormSubmission(
  submission: FormSubmission,
  destination: FormWebhookDestination,
): Promise<"ok" | "unavailable"> {
  const secret = destination.secret;

  if (!destination.url || !secret) {
    return "unavailable";
  }

  const url = parseFormWebhookUrl(destination.url);
  if (!url || !secret.trim()) return "unavailable";

  const payload = JSON.stringify(submission);

  const signature = createHmac("sha256", secret).update(payload).digest("hex");

  try {
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Proti-Signature": `sha256=${signature}`,
      },
      body: payload,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });

    return response.ok ? "ok" : "unavailable";
  } catch {
    return "unavailable";
  }
}
