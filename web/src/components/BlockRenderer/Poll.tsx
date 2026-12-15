"use client";

import { useEffect, useRef, useState } from "react";

import { PollBlock } from "mino-ui/blocks/PollBlock";
import type { PollOption } from "mino-ui/blocks/PollBlock";
import type { MappedPollBlockProps } from "@/cms/mappers/blocks";

interface VoteResponse {
  votes: Record<string, number>;
  alreadyVoted: boolean;
}

type VoteStatus =
  | { state: "checking" }
  | { state: "error" }
  | { state: "ready"; result: VoteResponse };

export function Poll(props: MappedPollBlockProps) {
  // Remount if the authored Poll changes, so pending attempts cannot be reused
  // for a different Poll or update its UI after a response arrives.
  return (
    <PollInstance
      key={JSON.stringify([
        props.siteId,
        props.locale,
        props.pollKey,
        props.options[0]?.id,
      ])}
      {...props}
    />
  );
}

function parseVoteResponse(value: unknown): VoteResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid poll response");
  }
  const result = value as Partial<VoteResponse>;
  if (
    typeof result.alreadyVoted !== "boolean" ||
    !result.votes ||
    typeof result.votes !== "object" ||
    Array.isArray(result.votes) ||
    Object.values(result.votes).some(
      (count) => !Number.isSafeInteger(count) || count < 0,
    )
  ) {
    throw new Error("Invalid poll response");
  }
  return result as VoteResponse;
}

function optionCount(votes: Record<string, number>, id: string): number {
  return Object.hasOwn(votes, id) ? votes[id] : 0;
}

function createAttemptId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function PollInstance({
  pollKey,
  siteId,
  locale,
  options,
  ...props
}: MappedPollBlockProps) {
  const firstOptionId = options[0]?.id;
  const attemptId = useRef<string | null>(null);
  const votePromise = useRef<Promise<PollOption[]> | null>(null);
  const [status, setStatus] = useState<VoteStatus>({ state: "checking" });

  useEffect(() => {
    const controller = new AbortController();
    if (!firstOptionId) return;

    const params = new URLSearchParams({
      pollKey,
      siteId,
      locale,
      optionId: firstOptionId,
    });

    async function restoreVote() {
      try {
        const response = await fetch(`/api/poll/vote?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok)
          throw new Error(`Poll status failed: ${response.status}`);
        const result = parseVoteResponse(await response.json());
        if (!controller.signal.aborted) setStatus({ state: "ready", result });
      } catch {
        if (!controller.signal.aborted) setStatus({ state: "error" });
      }
    }

    void restoreVote();
    return () => controller.abort();
  }, [siteId, locale, pollKey, firstOptionId]);

  const handleVote = async (optionId: string): Promise<PollOption[]> => {
    // A ref lock is synchronous even before React commits a state update.
    // All overlapping callers receive the same result, not a second POST.
    if (votePromise.current) return votePromise.current;
    if (status.state !== "ready") throw new Error("Poll status unavailable");
    if (status.result.alreadyVoted) {
      return options.map((option) => ({
        ...option,
        votes: optionCount(status.result.votes, option.id),
      }));
    }
    attemptId.current ??= createAttemptId();
    const id = attemptId.current;
    const pending = (async () => {
      const response = await fetch("/api/poll/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        credentials: "same-origin",
        body: JSON.stringify({
          pollKey,
          siteId,
          locale,
          optionId,
          attemptId: id,
        }),
      });
      if (!response.ok) throw new Error(`Poll vote failed: ${response.status}`);
      const data = parseVoteResponse(await response.json());
      setStatus({
        state: "ready",
        result: { votes: data.votes, alreadyVoted: true },
      });
      return options.map((option) => ({
        ...option,
        votes: optionCount(data.votes, option.id),
      }));
    })();
    votePromise.current = pending;
    try {
      // Keep a successful promise for the mounted Poll. On failure retain the
      // attempt ID even if the visitor changes options: the first commit wins.
      return await pending;
    } catch (error) {
      votePromise.current = null;
      throw error;
    }
  };

  const votes = status.state === "ready" ? status.result.votes : {};
  const displayOptions = options.map((option) => ({
    ...option,
    votes: optionCount(votes, option.id),
  }));

  return (
    <PollBlock
      {...props}
      options={displayOptions}
      onVote={handleVote}
      initiallyVoted={status.state === "ready" && status.result.alreadyVoted}
      checkingVoteStatus={status.state === "checking"}
      voteStatusError={status.state === "error"}
    />
  );
}
