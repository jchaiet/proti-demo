import "server-only";

import { createHash } from "node:crypto";

import { NextResponse } from "next/server";

import {
  parsePollVote,
  pollOriginAllowed,
  readPollVoteBody,
} from "@/lib/polls/validation";
import {
  createPollHistoryCookie,
  getPollCookie,
  POLL_COOKIE_MAX_AGE,
  POLL_COOKIE_NAME,
  pollFingerprint,
  pollVisitorSecret,
  readPollHistory,
} from "@/lib/polls/visitor";
import { acquirePollVote } from "@/lib/polls/in-flight";
import {
  appendVoteReceipt,
  isRevisionConflict,
  MAX_REVISION_ATTEMPTS,
  readVoteReceipts,
  voteReceipt,
} from "@/lib/polls/receipts";
import { sanityClient } from "@/sanity/client";
import {
  logPollDiagnostic,
  type PollDiagnosticEvent,
  type PollDiagnosticSeverity,
  type PollDiagnosticStage,
} from "@/lib/polls/diagnostics";

import { limitApiRequest } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Vote = NonNullable<ReturnType<typeof parsePollVote>>;
type Votes = Record<string, number>;

interface PollResult {
  _type: "pollResult";
  votes?: Votes;
  _rev?: string;
  recentVoteReceipts?: string[];
}

// Only options on a published Page/Blog are eligible for querying or voting.
const VALID_POLL_QUERY = `
  count(*[
    _type in ["page", "blog"] &&
    site._ref == $siteId &&
    locale == $locale &&
    count(sections[
      _type == "pollBlock" &&
      coalesce(pollKey.current, _key) == $pollKey &&
      $optionId in options[].id
    ]) > 0
  ]) > 0
`;

function resultId(siteId: string, locale: string, pollKey: string): string {
  return `pollResult.${createHash("sha256")
    .update(`${siteId}:${locale}:${pollKey}`)
    .digest("hex")
    .slice(0, 40)}`;
}

function reply(
  error: string,
  status: number,
  event: PollDiagnosticEvent,
  stage: PollDiagnosticStage,
  severity: PollDiagnosticSeverity = status >= 500 ? "warn" : "info",
): NextResponse {
  logPollDiagnostic(event, stage, status, severity);
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function success(votes: Votes, alreadyVoted: boolean): NextResponse {
  return NextResponse.json(
    { votes, alreadyVoted },
    { headers: { "Cache-Control": "no-store" } },
  );
}

function config() {
  const secret = pollVisitorSecret();
  const token = process.env.SANITY_API_WRITE_TOKEN?.trim();
  return secret && token ? { secret, token } : null;
}

// Read using the same authenticated Sanity dataset as writes, never the CDN.
// The published perspective still excludes draft Page/Blog documents.
function client(token: string) {
  return sanityClient.withConfig({
    token,
    perspective: "published",
    useCdn: false,
  });
}

async function pollExists(
  readClient: ReturnType<typeof client>,
  vote: Vote,
): Promise<boolean> {
  return readClient.fetch<boolean>(VALID_POLL_QUERY, {
    siteId: vote.siteId,
    locale: vote.locale,
    pollKey: vote.pollKey,
    optionId: vote.optionId,
  });
}

async function getVotes(
  readClient: ReturnType<typeof client>,
  documentId: string,
): Promise<Votes | null> {
  // Direct document reads avoid GROQ indexing lag after mutations.
  const result = await readClient.getDocument<PollResult>(documentId);
  return result ? validatedVotes(result) : null;
}

function validatedVotes(result: PollResult): Votes {
  if (
    !result.votes ||
    typeof result.votes !== "object" ||
    Array.isArray(result.votes)
  ) {
    throw new Error("Poll result has no valid votes object");
  }
  // Do not disguise missing or corrupt vote data as zero totals.
  if (
    Object.values(result.votes).some(
      (value) => !Number.isSafeInteger(value) || value < 0,
    )
  ) {
    throw new Error("Poll result contains invalid vote totals");
  }
  return result.votes;
}

function voteResponse(
  votes: Votes,
  alreadyVoted: boolean,
  history: string[],
  fingerprint: string,
  secret: string,
): NextResponse {
  const response = success(votes, alreadyVoted);
  response.cookies.set(
    POLL_COOKIE_NAME,
    createPollHistoryCookie([...history, fingerprint], secret),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: POLL_COOKIE_MAX_AGE,
    },
  );
  return response;
}

/** One revision-checked patch records the receipt and increments the tally.
 * Only explicit revision conflicts are retried here. A lost response is
 * recovered when the browser repeats the same attempt ID. */
async function voteWithReceipt(
  readClient: ReturnType<typeof client>,
  documentId: string,
  vote: Vote,
  receipt: string,
): Promise<
  | { status: "accepted" | "recovered"; votes: Votes }
  | { status: "conflict" }
  | { status: "unconfirmed" }
> {
  for (let attempt = 0; attempt < MAX_REVISION_ATTEMPTS; attempt += 1) {
    let current = await readClient.getDocument<PollResult>(documentId);
    if (!current) {
      await readClient.createIfNotExists({
        _id: documentId,
        _type: "pollResult",
        pollKey: vote.pollKey,
        siteId: vote.siteId,
        locale: vote.locale,
        votes: {},
      });
      current = await readClient.getDocument<PollResult>(documentId);
    }
    if (
      !current ||
      current._type !== "pollResult" ||
      typeof current._rev !== "string" ||
      !current._rev
    ) {
      return { status: "unconfirmed" };
    }
    const votes = validatedVotes(current);
    const receipts = readVoteReceipts(current.recentVoteReceipts);
    if (receipts.includes(receipt)) {
      if (!Object.values(votes).some((count) => count > 0)) {
        return { status: "unconfirmed" };
      }
      return { status: "recovered", votes };
    }
    const votePath = `votes['${vote.optionId}']`;
    try {
      const result = (await readClient
        .patch(documentId)
        .ifRevisionId(current._rev)
        .set({ recentVoteReceipts: appendVoteReceipt(receipts, receipt) })
        .setIfMissing({ [votePath]: 0 })
        .inc({ [votePath]: 1 })
        .commit({ returnDocuments: true })) as PollResult;
      const confirmed = validatedVotes(result);
      const previousCount = Object.hasOwn(votes, vote.optionId)
        ? votes[vote.optionId]
        : 0;
      if (
        !readVoteReceipts(result.recentVoteReceipts).includes(receipt) ||
        !Object.hasOwn(confirmed, vote.optionId) ||
        confirmed[vote.optionId] !== previousCount + 1
      ) {
        return { status: "unconfirmed" };
      }
      return { status: "accepted", votes: confirmed };
    } catch (error) {
      if (!isRevisionConflict(error)) throw error;
    }
  }
  return { status: "conflict" };
}

/** Cookie-aware read-only status check on page load; never increments votes. */
export async function GET(request: Request) {
  const throttled = limitApiRequest("pollStatus", request);
  if (throttled) return throttled;

  const params = new URL(request.url).searchParams;
  const vote = parsePollVote({
    siteId: params.get("siteId"),
    locale: params.get("locale"),
    pollKey: params.get("pollKey"),
    optionId: params.get("optionId"),
  });
  if (!vote)
    return reply(
      "Invalid poll status query.",
      400,
      "status_query_rejected",
      "request",
    );

  const settings = config();
  if (!settings)
    return reply(
      "Poll voting is not configured.",
      503,
      "configuration_unavailable",
      "configuration",
    );

  const history = readPollHistory(getPollCookie(request), settings.secret);
  const alreadyVoted = history.includes(
    pollFingerprint(vote.siteId, vote.locale, vote.pollKey),
  );
  const readClient = client(settings.token);

  let stage: PollDiagnosticStage = "lookup";
  try {
    if (!(await pollExists(readClient, vote)))
      return reply(
        "Poll or option not found.",
        404,
        "published_poll_missing",
        "lookup",
      );

    stage = "results";
    const votes = await getVotes(
      readClient,
      resultId(vote.siteId, vote.locale, vote.pollKey),
    );
    // If a signed cookie exists but the result is missing/empty, do not claim
    // that the poll received zero votes. Surface a real error instead.
    if (alreadyVoted && (!votes || Object.keys(votes).length === 0)) {
      return reply(
        "Poll results are temporarily unavailable.",
        503,
        "results_unavailable",
        "results",
      );
    }
    return success(votes ?? {}, alreadyVoted);
  } catch {
    // No raw errors or request/visitor identifiers in diagnostic output.
    return reply(
      "Poll results are temporarily unavailable.",
      503,
      stage === "lookup"
        ? "published_poll_lookup_failed"
        : "results_read_failed",
      stage,
      "error",
    );
  }
}

/** Mutates totals only for a browser without this poll in its signed cookie. */
export async function POST(request: Request) {
  const throttled = limitApiRequest("pollVote", request);
  if (throttled) return throttled;

  if (!pollOriginAllowed(request))
    return reply(
      "Voting origin is not allowed.",
      403,
      "origin_rejected",
      "request",
    );
  if (
    !/^application\/json(?:\s*;|\s*$)/i.test(
      request.headers.get("content-type") ?? "",
    )
  ) {
    return reply("Expected JSON.", 415, "content_type_rejected", "request");
  }

  const parsed = await readPollVoteBody(request);
  if (parsed.status !== "ok") {
    if (parsed.status === "timeout")
      return reply(
        "Vote request timed out.",
        408,
        "body_read_timeout",
        "request",
      );
    return parsed.status === "large"
      ? reply("Vote request is too large.", 413, "body_too_large", "request")
      : reply("Invalid request body.", 400, "invalid_body", "request");
  }
  const vote = parsePollVote(parsed.value);
  if (!vote)
    return reply(
      "Invalid poll vote data.",
      400,
      "vote_data_rejected",
      "request",
    );

  const settings = config();
  if (!settings)
    return reply(
      "Poll voting is not configured.",
      503,
      "configuration_unavailable",
      "configuration",
    );

  const history = readPollHistory(getPollCookie(request), settings.secret);
  const fingerprint = pollFingerprint(vote.siteId, vote.locale, vote.pollKey);
  const readClient = client(settings.token);

  const documentId = resultId(vote.siteId, vote.locale, vote.pollKey);
  const receipt = vote.attemptId
    ? voteReceipt(documentId, vote.attemptId, settings.secret)
    : undefined;
  const guard = acquirePollVote(receipt);
  if (guard.status !== "acquired") {
    return guard.status === "duplicate"
      ? reply(
          "Vote is already being processed.",
          409,
          "vote_in_flight",
          "request",
        )
      : reply(
          "Poll voting is temporarily unavailable.",
          503,
          "vote_capacity_reached",
          "request",
        );
  }
  try {
    try {
      if (!(await pollExists(readClient, vote)))
        return reply(
          "Poll or option not found.",
          404,
          "published_poll_missing",
          "lookup",
        );
    } catch {
      return reply(
        "Poll voting is temporarily unavailable.",
        503,
        "published_poll_lookup_failed",
        "lookup",
        "error",
      );
    }

    const isDuplicate = history.includes(fingerprint);
    const stage: PollDiagnosticStage = isDuplicate ? "results" : "mutation";
    try {
      if (isDuplicate) {
        const votes = await getVotes(readClient, documentId);
        if (!votes || Object.keys(votes).length === 0) {
          return reply(
            "Poll results are temporarily unavailable.",
            503,
            "results_unavailable",
            "results",
          );
        }
        logPollDiagnostic("duplicate_vote", "results", 200, "info");
        return success(votes, true);
      }

      if (receipt) {
        const outcome = await voteWithReceipt(
          readClient,
          documentId,
          vote,
          receipt,
        );
        if (outcome.status === "conflict") {
          return reply(
            "Vote is temporarily busy. Please retry.",
            409,
            "vote_revision_conflict",
            "mutation",
          );
        }
        if (outcome.status === "unconfirmed") {
          return reply(
            "Poll voting is temporarily unavailable.",
            503,
            "mutation_unconfirmed",
            "mutation",
          );
        }
        if (outcome.status === "recovered") {
          logPollDiagnostic("vote_receipt_recovered", "mutation", 200, "info");
        }
        return voteResponse(
          outcome.votes,
          outcome.status === "recovered",
          history,
          fingerprint,
          settings.secret,
        );
      }

      // Compatibility for cached older clients without an attempt identifier.
      await readClient.createIfNotExists({
        _id: documentId,
        _type: "pollResult",
        pollKey: vote.pollKey,
        siteId: vote.siteId,
        locale: vote.locale,
        votes: {},
      });

      // JSONMatch bracket notation supports numeric option IDs too.
      const votePath = `votes['${vote.optionId}']`;
      const result = (await readClient
        .patch(documentId)
        .setIfMissing({ [votePath]: 0 })
        .inc({ [votePath]: 1 })
        .commit({ returnDocuments: true })) as PollResult;

      // Never issue a voted cookie if Sanity doesn't confirm the new count.
      const votes = result.votes;
      if (
        !votes ||
        !Object.hasOwn(votes, vote.optionId) ||
        !Number.isSafeInteger(votes[vote.optionId]) ||
        votes[vote.optionId] < 1
      ) {
        return reply(
          "Poll voting is temporarily unavailable.",
          503,
          "mutation_unconfirmed",
          "mutation",
        );
      }

      return voteResponse(votes, false, history, fingerprint, settings.secret);
    } catch {
      // A mutation may complete before its response is lost. New clients can
      // recover a recent receipt with the same attempt ID. Never log raw errors.
      return reply(
        "Poll voting is temporarily unavailable.",
        503,
        isDuplicate ? "results_read_failed" : "mutation_failed",
        stage,
        "error",
      );
    }
  } finally {
    guard.release();
  }
}
