import { readBoundedRequestBody } from "@/lib/security/request-body";

const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const OPTION_ID = /^[A-Za-z0-9_]{1,128}$/;

export type PollVote = {
  siteId: string;
  locale: string;
  pollKey: string;
  optionId: string;
  attemptId?: string;
};

export function parsePollVote(body: unknown): PollVote | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  const allowed = ["siteId", "locale", "pollKey", "optionId", "attemptId"];
  if (Object.keys(value).some((key) => !allowed.includes(key))) return null;
  if (
    ![value.siteId, value.locale, value.pollKey].every(
      (part) => typeof part === "string" && ID.test(part),
    )
  )
    return null;
  if (typeof value.optionId !== "string" || !OPTION_ID.test(value.optionId))
    return null;
  if (
    Object.hasOwn(value, "attemptId") &&
    (typeof value.attemptId !== "string" ||
      !/^[a-f0-9]{32}$/.test(value.attemptId))
  )
    return null;
  return value as PollVote;
}

export async function readPollVoteBody(
  request: Request,
  maxBytes = 2048,
  timeoutMs = 10_000,
): Promise<
  { status: "ok"; value: unknown } | { status: "invalid" | "large" | "timeout" }
> {
  const body = await readBoundedRequestBody(request, maxBytes, timeoutMs);
  if (body.status !== "ok") return body;
  try {
    return {
      status: "ok",
      value: JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(body.bytes),
      ) as unknown,
    };
  } catch {
    return { status: "invalid" };
  }
}

export function pollOriginAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = process.env.POLL_ALLOWED_ORIGINS?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (process.env.NODE_ENV === "production" && !allowed?.length) return false;
  return (allowed?.length ? allowed : [new URL(request.url).origin]).includes(
    origin,
  );
}
